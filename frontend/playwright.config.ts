import { defineConfig } from "@playwright/test";
const external = process.env.E2E_URL;
const baseURL = external || "http://localhost:5184";
export default defineConfig({
  workers: 1,
  timeout: 45000,
  use: {
    baseURL,
    launchOptions: {
      executablePath: process.env.CHROME,
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
  webServer: external
    ? undefined
    : {
        cwd: "..",
        command: "node --env-file=.env server/index.mjs",
        env: {
          ADMIN_EMAIL: "test@example.org",
          ADMIN_PASSWORD: "softmeet-test-login",
          ADMIN_NAME: "Test Admin",
          DATA_DIR: "frontend/test-results/db-" + process.pid,
          PORT: "5184",
          APP_URL: baseURL,
          HOST: "localhost",
          LIVEKIT_BUNDLED: "false",
        },
        url: baseURL + "/healthz",
      },
});
