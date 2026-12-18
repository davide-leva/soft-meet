import { defineConfig } from "@playwright/test";
export default defineConfig({
  use: {
    baseURL: "http://localhost:5174",
    launchOptions: {
      executablePath: process.env.CHROME,
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
  webServer: {
    reuseExistingServer: true,
    command: "npm run dev -- --port 5174 --strictPort",
    url: "http://localhost:5174",
  },
});
