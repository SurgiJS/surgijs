import { defineConfig, devices } from '@playwright/test';

const server = (name: string, command: string, port: number) => ({
  name,
  command,
  url: `http://127.0.0.1:${port}/`,
  reuseExistingServer: !process.env.CI,
  timeout: 60_000,
});

/**
 * Real pages for each integration, driven in Chromium: the Astro and Next.js examples as built by
 * their own tooling, and Vue and Angular apps built from `fixtures/`. Build them first with
 * `pnpm build` at the repository root, then `pnpm --filter @surgijs/e2e build:apps build:fixtures`.
 */
export default defineConfig({
  testDir: 'specs',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: { trace: 'retain-on-failure' },
  webServer: [
    server('astro', 'pnpm --filter @surgijs/astro-example exec astro preview --host 127.0.0.1 --port 4401', 4401),
    server('next', 'pnpm --filter @surgijs/next-example exec next start -H 127.0.0.1 -p 4402', 4402),
    server('vue', 'node serve.mjs fixtures/vue/dist 4403', 4403),
    server('angular', 'node serve.mjs fixtures/angular/dist 4404', 4404),
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
