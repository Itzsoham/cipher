import path from "node:path"

import { defineConfig, devices } from "@playwright/test"
import { config } from "dotenv"

import { E2E_ALLOWLIST, MAIL_DIR } from "./e2e/constants"

// Local runs read the root .env; CI sets the variables directly.
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true })

const PORT = 3100
const baseURL = `http://localhost:${PORT}`

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  // Local runs talk to a remote Neon dev branch (~100 ms per query, ~700 ms per
  // cold connection) while Argon2id vault setup saturates the CPU. The default
  // 5 s assertion timeout produced failures on requests that return in ~700 ms
  // when the machine is idle. CI runs the same suite against a local
  // postgres:17 container, where the defaults are fine. These bounds are
  // generous on purpose: they absorb network latency without hiding a hang.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Runs the production build, so `turbo test:e2e` builds first.
    command: `pnpm start --port ${PORT}`,
    url: `${baseURL}/sign-in`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      BETTER_AUTH_URL: baseURL,
      E2E: "1",
      MAIL_TRANSPORT: "file",
      MAIL_DIR,
      SIGNUP_ALLOWLIST: E2E_ALLOWLIST.join(","),
      CRON_SECRET: process.env.CRON_SECRET || "dev-cron-secret-for-testing-only",
    },
  },
})
