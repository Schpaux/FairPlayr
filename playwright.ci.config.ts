import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3110";

// A single guest journey, served from the CI production build, without any live service.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "ci-match-smoke.spec.ts",
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    serviceWorkers: "block",
    contextOptions: { reducedMotion: "reduce" },
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [
    {
      name: "mobile-chromium",
      use: { ...devices["iPhone SE"], browserName: "chromium", defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3110",
    url: baseURL + "/no",
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
