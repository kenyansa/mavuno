// Fills .env from .env.example, with random passwords. Values that are there already are kept.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const root = new URL('../', import.meta.url);
const target = new URL('.env', root);

const before = existsSync(target) ? readFileSync(target, 'utf8') : '';
const values = new Map(Object.entries(parseEnv(before)));
const isNew = (line: string) => {
  const name = /^([A-Z_]+)=/.exec(line)?.[1];
  return name === undefined ? before === '' : !values.has(name);
};
const added = readFileSync(new URL('.env.example', root), 'utf8')
  .split('\n')
  .filter(isNew)
  .map((line) => {
    const [, name, value] = /^([A-Z_]+)=(.*)$/.exec(line) ?? [];
    if (!name || value === undefined) return line;
    const filled = value
      ? value.replaceAll(/\$\{([A-Z_]+)\}/g, (_, other: string) => values.get(other) ?? '')
      : randomBytes(32).toString(name === 'SECRET_KEY' ? 'base64' : 'hex');
    values.set(name, filled);
    return `${name}=${filled}`;
  });

if (added.length) {
  writeFileSync(target, [before.trimEnd(), ...added].join('\n').trim() + '\n', { mode: 0o600 });
  console.log('Updated .env. Next: npm run db, then npm run db:migrate, then npm run dev.');
} else {
  console.log('.env has everything, so nothing was changed.');
}
