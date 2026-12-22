import { defineConfig, devices } from "@playwright/test";

const port = 3100;
// Set to test an application that is already running, such as the Docker image.
const runningUrl = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: runningUrl ?? `http://localhost:${port}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  // Tests the production build, so run `pnpm build` first.
  webServer: runningUrl
    ? undefined
    : { command: `pnpm start --port ${port}`, url: `http://localhost:${port}` },
});
