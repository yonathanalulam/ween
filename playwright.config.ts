import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: "http://127.0.0.1:3001",
    trace: "retain-on-failure",
    serviceWorkers: "block",
  },
  webServer: [
    {
      command: "npm start",
      url: "http://127.0.0.1:3001/api/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "tsx tests/offline-server.ts",
      url: "http://127.0.0.1:3002/api/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "tsx tests/offline-server.ts",
      env: { WEEN_TEST_BUNDLE: "ios", WEEN_TEST_PORT: "3003" },
      url: "http://127.0.0.1:3003/api/health",
      reuseExistingServer: !process.env.CI,
    },
  ],
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.PLAYWRIGHT_CHANNEL,
      },
    },
    {
      name: "iphone",
      use: {
        ...devices["iPhone 13"],
        defaultBrowserType: "chromium",
        channel: process.env.PLAYWRIGHT_CHANNEL,
      },
    },
    {
      name: "safari-iphone",
      use: { ...devices["iPhone 13"], browserName: "webkit" },
    },
  ],
});
