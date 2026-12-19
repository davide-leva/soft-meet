import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { isIP } from "node:net";
import { resolve } from "node:path";
import express from "express";
import { createApp } from "./server.mjs";
import { openDB } from "./db.mjs";
import { localRtc } from "./local-rtc.mjs";

const dev = process.argv.includes("--dev");
const env = { ...process.env };
for (const name of ["ADMIN_PASSWORD", "LIVEKIT_API_SECRET"]) {
  if (env[name + "_FILE"])
    env[name] = readFileSync(env[name + "_FILE"], "utf8").trimEnd();
}
const port = Number(env.PORT || (dev ? 5174 : 8080));
const bundled = env.LIVEKIT_BUNDLED === "true" && !dev;
const appURL = new URL(env.APP_URL);
const liveURL = new URL(env.LIVEKIT_URL);
if (
  !["http:", "https:"].includes(appURL.protocol) ||
  !["ws:", "wss:"].includes(liveURL.protocol)
)
  throw Error("Controlla APP_URL e LIVEKIT_URL");
if (
  appURL.protocol !== "https:" &&
  !["localhost", "127.0.0.1"].includes(appURL.hostname)
)
  throw Error("APP_URL richiede HTTPS per gli host pubblici");
if (appURL.protocol === "https:" && liveURL.protocol !== "wss:")
  throw Error("LIVEKIT_URL richiede WSS");
if (
  !/^[a-zA-Z0-9_-]+$/.test(env.LIVEKIT_API_KEY || "") ||
  !/^[a-zA-Z0-9_+=/-]{32,}$/.test(env.LIVEKIT_API_SECRET || "")
)
  throw Error("Configura LIVEKIT_API_KEY e LIVEKIT_API_SECRET");
if (bundled) {
  if (isIP(env.LIVEKIT_RTC_IP || "") !== 4)
    throw Error("Imposta LIVEKIT_RTC_IP");
  env.LIVEKIT_INTERNAL_URL = "http://127.0.0.1:7880";
}
const data = resolve(env.DATA_DIR || "data");
mkdirSync(data, { recursive: true, mode: 0o700 });
const db = await openDB(resolve(data, "softmeet.sqlite"), env);
const { app, close } = createApp(db, env, { dev });
const http = createServer(app);
let vite,
  child,
  closing = false;
if (dev) {
  const { createServer: createVite } = await import("vite");
  vite = await createVite({
    configFile: "frontend/vite.config.mjs",
    server: { middlewareMode: true, ws: { server: http } },
  });
  app.use(vite.middlewares);
  localRtc(http, env.LIVEKIT_RTC_IP);
} else {
  app.use(
    "/assets",
    express.static(resolve("frontend/dist/assets"), {
      immutable: true,
      maxAge: "1y",
    }),
  );
  app.use(express.static(resolve("frontend/dist"), { maxAge: 0 }));
  app.get(/^\/[a-z0-9]{7}\/?$/i, (_req, res) =>
    res.sendFile(resolve("frontend/dist/index.html")),
  );
}
async function shutdown(code) {
  if (closing) return;
  closing = true;
  const timeout = setTimeout(() => process.exit(1), 12000);
  timeout.unref();
  close();
  await vite?.close();
  child?.kill("SIGTERM");
  http.close(() => {
    db.close();
    process.exitCode = code;
  });
}
process.once("SIGINT", () => shutdown(0));
process.once("SIGTERM", () => shutdown(0));
if (bundled) {
  child = spawn(
    "/usr/local/bin/livekit-server",
    [
      "--bind",
      "0.0.0.0",
      "--node-ip",
      env.LIVEKIT_RTC_IP,
      "--udp-port",
      "7882",
    ],
    {
      stdio: "inherit",
      env: {
        LIVEKIT_KEYS: env.LIVEKIT_API_KEY + ": " + env.LIVEKIT_API_SECRET,
      },
    },
  );
  child.once("error", (err) => {
    console.error(err.message);
    shutdown(1);
  });
  child.once("exit", () => shutdown(1));
}
http.on("error", (err) => {
  console.error(err.message);
  shutdown(1);
});
http.listen(port, dev ? "localhost" : env.HOST || "0.0.0.0", () =>
  console.log("SoftMeet HTTP in ascolto sulla porta", port),
);
