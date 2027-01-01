// The whole app on its own ports, with a database to throw away. It can run beside "npm run dev".
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startPostgres } from '../apps/api/test/postgres.ts';
import { ENV_FILE, MPESA_FILE, SMS_FILE } from './helpers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(`${root}var`, { recursive: true });
rmSync(SMS_FILE, { force: true });
rmSync(MPESA_FILE, { force: true });
const photos = `${root}var/e2e-photos`;
rmSync(photos, { recursive: true, force: true });

// People get the built app, so that is what is tested.
const run = (command: string, args: string[], env: Record<string, string> = {}): ChildProcess =>
  spawn(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
const [{ host, stop }] = await Promise.all([
  startPostgres(),
  once(run('npm', ['run', 'build', '-w', '@mavuno/web']), 'exit').then(([code]) => {
    if (code !== 0) throw new Error('The web app did not build.');
  }),
]);

const env = {
  DATABASE_URL: `postgresql://mavuno_app:test@${host}/mavuno`,
  SECRET_KEY: Buffer.alloc(32, 7).toString('base64'),
  WEB_ORIGIN: 'http://localhost:5190',
  FAKE_SMS_FILE: SMS_FILE,
  FAKE_MPESA_FILE: MPESA_FILE,
  PHOTO_FOLDER: photos,
  DEMO: 'on',
  PORT: '4210',
  WEB_PORT: '5190',
};
// Every browser here has the same address, so repeated runs would soon use up its codes for the hour.
// The limit itself is tested with the API.
const settings = new pg.Client(env.DATABASE_URL);
await settings.connect();
await settings.query(`UPDATE settings SET value = '10000' WHERE key = 'sign_in_codes_per_address_per_hour'`);
await settings.end();

writeFileSync(ENV_FILE, JSON.stringify(env));
const children = [
  run('node', ['apps/api/src/server.ts'], env),
  run('node', ['apps/api/src/worker.ts'], env),
  run('node', ['node_modules/vite/bin/vite.js', 'preview', 'apps/web', '--config', 'apps/web/vite.config.ts'], env),
];

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    for (const child of children) child.kill();
    void stop().then(() => process.exit(0));
  });
}
