import { generateVAPIDKeys, sendNotification } from "web-push";
import { check, text } from "./db.mjs";

const categories = ["calendar", "reminder", "arrival", "waiting", "chat"];
function validate(subscription) {
  const endpoint = text(subscription?.endpoint, 4096);
  check(URL.canParse(endpoint), 400, "Endpoint push non valido");
  const url = new URL(endpoint);
  // Only contact known browser push services, never arbitrary client URLs.
  const allowed = [
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
    "push.apple.com",
    "wns.windows.com",
  ];
  check(
    url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      (allowed.includes(url.hostname) ||
        url.hostname.endsWith(".notify.windows.com") ||
        url.hostname.endsWith(".push.apple.com")),
    400,
    "Servizio push non supportato",
  );
  const { p256dh, auth } = subscription.keys || {};
  check(
    typeof p256dh === "string" &&
      typeof auth === "string" &&
      /^[\w-]{87}$/.test(p256dh) &&
      /^[\w-]{22}$/.test(auth),
  );
  return { endpoint, keys: { p256dh, auth } };
}

export function pushService(db, env, send = sendNotification) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS vapid(id INTEGER PRIMARY KEY,publicKey TEXT NOT NULL,privateKey TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS devices(
      device TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
      endpoint TEXT UNIQUE NOT NULL, subscription TEXT NOT NULL, preferences TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS devices_email ON devices(email);
  `);
  if (!db.prepare("SELECT 1 FROM vapid WHERE id=1").get()) {
    const pair = generateVAPIDKeys();
    db.prepare("INSERT INTO vapid VALUES(1,?,?)").run(
      pair.publicKey,
      pair.privateKey,
    );
  }
  const keys = db
    .prepare("SELECT publicKey,privateKey FROM vapid WHERE id=1")
    .get();
  const vapidDetails = {
    ...keys,
    subject: env.PUSH_CONTACT || new URL(env.APP_URL).origin,
  };
  const get = db.prepare("SELECT * FROM devices WHERE device=? AND email=?");
  let closed = false;
  async function deliver(row, message, TTL) {
    try {
      await send(JSON.parse(row.subscription), JSON.stringify(message), {
        vapidDetails,
        TTL,
        timeout: 6000,
        urgency: "high",
      });
      return true;
    } catch (error) {
      if (!closed && [404, 410].includes(error.statusCode))
        db.prepare("DELETE FROM devices WHERE device=? AND subscription=?").run(
          row.device,
          row.subscription,
        );
      else console.warn("Web Push: invio fallito", error.statusCode || "rete");
      return false;
    }
  }
  const devices = db.prepare("SELECT * FROM devices WHERE email=?");
  function notify(emails, category, message, ttl = 3600) {
    for (const email of new Set(emails)) {
      for (const row of devices.all(email)) {
        if (JSON.parse(row.preferences)[category])
          void deliver(row, { ...message, category }, ttl);
      }
    }
  }
  const recent = new Map();
  function activity(email, room, category) {
    const tag = category + "-" + room.id;
    const now = Date.now();
    for (const [key, until] of recent) if (until <= now) recent.delete(key);
    const key = email + ":" + tag;
    if (recent.has(key)) return;
    recent.set(key, now + 30000);
    notify(
      [email],
      category,
      {
        tag,
        room: room.id,
        title:
          category === "waiting"
            ? "Ospite in attesa"
            : "È entrato il primo partecipante",
        body: room.name,
      },
      60,
    );
  }
  function calendar(event, old) {
    const next = event ? JSON.parse(event.guests) : [];
    const before = old ? JSON.parse(old.guests) : [];
    function alert(item, title, recipients) {
      const when = new Date(item.start).toLocaleString("it-IT", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: item.zone,
      });
      notify(recipients, "calendar", {
        title,
        body: item.title + " · " + when + " (" + item.zone + ")",
        start: item.start,
        tag: "event-" + item.id,
      });
    }
    if (old)
      alert(
        old,
        "Incontro annullato",
        before.filter((e) => !next.includes(e)),
      );
    if (event) {
      alert(
        event,
        "Nuovo invito",
        next.filter((e) => !before.includes(e)),
      );
      alert(
        event,
        "Incontro modificato",
        next.filter((e) => before.includes(e)),
      );
    }
  }
  function reminder(event, room) {
    const minutes = Math.ceil((event.start - Date.now()) / 60000);
    notify(
      [event.organizer, ...JSON.parse(event.guests)],
      "reminder",
      {
        title:
          minutes > 0
            ? "Riunione tra " +
              minutes +
              (minutes === 1 ? " minuto" : " minuti")
            : "Riunione in corso",
        body: event.title + " · La stanza è aperta",
        tag: "ready-" + event.id,
        room,
      },
      Math.max(
        1,
        Math.min(
          600,
          Math.floor((event.start + event.minutes * 60000 - Date.now()) / 1000),
        ),
      ),
    );
  }
  return {
    activity,
    calendar,
    reminder,
    settings(device, email) {
      const row = get.get(device, email);
      return {
        publicKey: keys.publicKey,
        preferences: row ? JSON.parse(row.preferences) : null,
      };
    },
    subscribe(device, email, body) {
      const subscription = validate(body.subscription);
      const preferences = {};
      for (const name of categories) {
        check(typeof body.preferences?.[name] === "boolean");
        preferences[name] = body.preferences[name];
      }
      db.prepare("INSERT OR REPLACE INTO devices VALUES(?,?,?,?,?)").run(
        device,
        email,
        subscription.endpoint,
        JSON.stringify(subscription),
        JSON.stringify(preferences),
      );
    },
    forget(device, except = "") {
      db.prepare("DELETE FROM devices WHERE device=? AND email<>?").run(
        device,
        except,
      );
    },
    async test(device, email) {
      const row = get.get(device, email);
      check(row, 404, "Attiva prima le notifiche su questo dispositivo.");
      check(
        await deliver(
          row,
          {
            title: "SoftMeet",
            body: "Le notifiche sono attive su questo dispositivo.",
            tag: "test",
          },
          60,
        ),
        409,
        "Invio non riuscito. Verifica la connessione o riattiva le notifiche.",
      );
    },
    close() {
      closed = true;
    },
  };
}
