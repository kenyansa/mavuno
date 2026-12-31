import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'shared', include: ['packages/shared/src/**/*.test.ts'] } },
      {
        test: {
          name: 'api',
          include: ['apps/api/{src,test}/**/*.test.ts'],
          globalSetup: 'apps/api/test/global-setup.ts',
          // Long enough to start PostgreSQL on a busy computer.
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
