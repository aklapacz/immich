import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './src/ui/specs',
  testMatch: 'library-filter.e2e-spec.ts',
  workers: 1,
  retries: 0,
  use: { baseURL: 'http://127.0.0.1:2290', screenshot: 'only-on-failure' },
});
