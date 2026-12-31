// Writes .env with random passwords. Never touches one that exists.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const target = new URL('.env', root);

if (existsSync(target)) {
  console.log('.env exists already, so nothing was changed.');
} else {
  const values = new Map<string, string>();
  const lines = readFileSync(new URL('.env.example', root), 'utf8')
    .split('\n')
    .map((line) => {
      const [, name, value] = /^([A-Z_]+)=(.*)$/.exec(line) ?? [];
      if (!name || value === undefined) return line;
      const filled = value
        ? value.replaceAll(/\$\{([A-Z_]+)\}/g, (_, other: string) => values.get(other) ?? '')
        : randomBytes(32).toString(name === 'SECRET_KEY' ? 'base64' : 'hex');
      values.set(name, filled);
      return `${name}=${filled}`;
    });
  writeFileSync(target, lines.join('\n'), { mode: 0o600 });
  console.log('Wrote .env. Next: npm run db, then npm run db:migrate, then npm run dev.');
}
