import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createSocket } from "node:dgram";
import { once } from "node:events";

// Ask the OS which IPv4 address it would route from, without sending data.
const probe = createSocket("udp4");
let ip;
try {
  probe.connect(9, "192.0.2.1");
  await once(probe, "connect");
  ip = probe.address().address;
} finally {
  probe.close();
}
const rtc = "LIVEKIT_RTC_IP=" + ip;
if (process.argv.includes("--refresh-rtc")) {
  const env = readFileSync(".env", "utf8");
  writeFileSync(
    ".env",
    /^LIVEKIT_RTC_IP=/m.test(env)
      ? env.replace(/^LIVEKIT_RTC_IP=.*$/m, rtc)
      : env.trimEnd() + "\n" + rtc + "\n",
  );
  console.log(
    "Indirizzo aggiornato. Esegui docker compose -f compose.dev.yaml up -d livekit",
  );
} else {
  writeFileSync(
    ".env",
    [
      "ADMIN_EMAIL=admin@softmeet.local",
      "ADMIN_NAME=Amministratore",
      "ADMIN_PASSWORD=" + randomBytes(24).toString("base64url"),
      "APP_URL=http://localhost:5174",
      "LIVEKIT_URL=ws://127.0.0.1:7880",
      rtc,
      "LIVEKIT_API_KEY=" + randomBytes(12).toString("hex"),
      "LIVEKIT_API_SECRET=" + randomBytes(32).toString("hex"),
      "",
    ].join("\n"),
    { flag: "wx" },
  );
}
