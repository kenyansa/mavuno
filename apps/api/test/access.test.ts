import Fastify from 'fastify';
import { expect, test } from 'vitest';
import { requireAccessRules } from '../src/lib/access.ts';

function app() {
  const instance = Fastify();
  requireAccessRules(instance);
  return instance;
}

test('a route must say who may use it', () => {
  expect(() => app().get('/api/secret', () => 'x')).toThrow('does not say who may use it');
});

test('a public route must be on the list', () => {
  expect(() => app().get('/api/secret', { config: { access: 'public' } }, () => 'x')).toThrow('not on the list');
});
