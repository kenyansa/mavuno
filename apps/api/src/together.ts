// The whole app in one container, for a host that gives us a single one: see docs/render.md. It prepares the
// database, and then runs the site, the API and the worker. If one of them stops, all of them stop, and the
// host starts the container again.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pino } from 'pino';
import { z } from 'zod';
import { describeError } from './lib/log.ts';
import { prepareDatabase } from './prepare-database.ts';

const logger = pino({ name: 'together' });
const API_PORT = '4200';

const settings = z
  .object({
    /** The database as its owner. The API and the worker never learn this. */
    OWNER_DATABASE_URL: z.url(),
    APP_DB_PASSWORD: z.string().min(16),
    /** Where the host sends visitors. */
    PORT: z.string().regex(/^\d+$/),
    /** Render sets the second one by itself. The first is for a domain of our own. */
    WEB_ORIGIN: z.url().optional(),
    RENDER_EXTERNAL_URL: z.url().optional(),
  })
  .refine((value) => value.WEB_ORIGIN ?? value.RENDER_EXTERNAL_URL, { path: ['WEB_ORIGIN'] })
  .safeParse(process.env);
if (!settings.success) {
  // Names only: the values are secrets.
  logger.fatal({ settings: settings.error.issues.map((issue) => issue.path.join('.')) }, 'Missing or wrong settings');
  process.exit(1);
}
const { OWNER_DATABASE_URL: ownerUrl, APP_DB_PASSWORD: password, PORT: sitePort, WEB_ORIGIN, RENDER_EXTERNAL_URL } = settings.data;

const { appUrl, added } = await prepareDatabase(ownerUrl, password).catch((error: unknown) => {
  logger.fatal({ error: describeError(error) }, 'The database could not be prepared');
  process.exit(1);
});
logger.info({ added }, 'The database is ready');

const env: NodeJS.ProcessEnv = {
  ...process.env,
  DATABASE_URL: appUrl,
  WEB_ORIGIN: WEB_ORIGIN ?? RENDER_EXTERNAL_URL,
  PORT: API_PORT,
  // Caddy, in this container.
  TRUST_PROXY: 'loopback',
};
delete env.OWNER_DATABASE_URL;
delete env.APP_DB_PASSWORD;

const parts = {
  api: spawn('node', ['apps/api/src/server.ts'], { stdio: 'inherit', env }),
  worker: spawn('node', ['apps/api/src/worker.ts'], { stdio: 'inherit', env }),
  site: spawn('caddy', ['run', '--config', '/etc/caddy/Caddyfile'], {
    stdio: 'inherit',
    // Nothing else: it has no use for our secrets.
    env: { PATH: process.env.PATH, HOME: '/tmp', SITE_PORT: sitePort, API_ADDRESS: `127.0.0.1:${API_PORT}` },
  }),
};

let isStopping = false;
function stopAll(): void {
  isStopping = true;
  for (const part of Object.values(parts)) part.kill('SIGTERM');
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, stopAll);

await Promise.all(
  Object.entries(parts).map(async ([name, part]) => {
    const [code, signal] = (await once(part, 'exit')) as [number | null, string | null];
    if (isStopping) return;
    logger.error({ part: name, code, signal }, 'One part stopped, so all of them stop');
    process.exitCode = 1;
    stopAll();
  }),
);
