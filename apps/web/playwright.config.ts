import { defineConfig, devices } from "@playwright/test";
import { requireLocalSupabase } from "../../packages/database/test/local-database";

const port = 3100;
// The administrators of the application under test: one for each project, so they do not collide.
const adminEmails = "e2e-admin-desktop@example.com,e2e-admin-mobile@example.com";
// Set to test an application that is already running, such as the Docker image.
const runningUrl = process.env.E2E_BASE_URL;
// The tests register accounts.
if (!runningUrl) requireLocalSupabase();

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
    : {
        command: `pnpm start --port ${port}`,
        url: `http://localhost:${port}`,
        env: { ADMIN_EMAILS: adminEmails },
      },
});
