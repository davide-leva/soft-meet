import { generateVAPIDKeys, generateRequestDetails } from "web-push";
import { calendarService } from "../calendar.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import {
  TokenVerifier,
  RoomServiceClient,
  TrackSource,
} from "livekit-server-sdk";
import { openDB, secret, nextMidnight } from "../db.mjs";
import { createApp } from "../server.mjs";

const password = secret();
const env = {
  APP_URL: "https://meet.example.org",
  LIVEKIT_URL: "wss://rtc.example.org",
  LIVEKIT_API_SECRET: secret(),
  LIVEKIT_API_KEY: "test",
  ADMIN_EMAIL: "admin@example.org",
  ADMIN_PASSWORD: password,
};
const admin = env.ADMIN_EMAIL,
  anna = "anna@example.org",
  luca = "luca@example.org";
async function fixture(t, file = ":memory:", sendPush) {
  const db = await openDB(file, env);
  const { app, close } = createApp(db, env, { sendPush });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  let closed = false;
  function stop() {
    if (!closed) {
      closed = true;
      server.close();
      close();
      db.close();
    }
  }
  t.after(stop);
  const client = () => {
    const cookies = new Map();
    return async (
      path,
      body,
      status = 200,
      method = body ? "POST" : "GET",
      origin = env.APP_URL,
    ) => {
      const res = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method,
          headers: {
            "Content-Type": "application/json",
            cookie: [...cookies.values()].join("; "),
            origin,
          },
          body: JSON.stringify(body),
        },
      );
      const result = await res.json();
      assert.equal(res.status, status, path + " " + (result.error ?? ""));
      if (res.headers.has("set-cookie")) {
        const value = res.headers.get("set-cookie");
        assert.match(value, /HttpOnly; Secure; SameSite=Lax/);
        cookies.set(value.split("=")[0], value.split(";")[0]);
      }
      return result;
    };
  };
  const host = client();
  await host("login", { email: admin, password });
  return { db, client, host, stop };
}
const room = { name: "Daily", icon: 1, expires: 0, public: false };
test("login, profili, ACL e revoca delle sessioni", async (t) => {
  const { client, host } = await fixture(t);
  const guest = client();
  assert.deepEqual((await guest("state")).people, []);
  await guest("login", { email: admin, password: "wrong" }, 401);
  await host("rooms", room, 403, "POST", "https://other.example.org");
  await guest("rooms", room, 401);
  for (const email of [anna, luca])
    await host("users", { name: email, email, password }, 201);
  await guest("login", { email: luca, password });
  await guest("users", { name: "x", email: anna, password }, 403);
  const saved = await host("rooms", {
    ...room,
    organizer: luca,
    recipients: [anna],
  });
  assert.equal(saved.organizer, admin);
  assert.equal((await guest("state")).rooms.length, 0);
  assert.equal((await guest("rooms/" + saved.id)).denied, true);
  await guest("rooms", saved, 403);
  await guest("rooms/" + saved.id, {}, 403, "DELETE");
  const join = { action: "internal", id: saved.id };
  await guest("meeting", join, 403);
  const friend = client();
  await friend("login", { email: anna, password });
  assert.ok((await friend("meeting", join)).token);
  await host("rooms", { ...saved, recipients: [luca] });
  await host("rooms", saved, 409);
  await friend("meeting", join, 403);
  await host("users", { email: luca }, 200, "DELETE");
  assert.equal((await guest("state")).me, null);
  await guest("meeting", join, 403);
  await host("rooms/" + saved.id, {}, 200, "DELETE");
  await host("meeting", join, 404);
  await host("logout", {});
  assert.equal((await host("state")).me, null);
});
test("richieste pubbliche individuali e token monouso per l'ammissione", async (t) => {
  const { host, client } = await fixture(t);
  const { id } = await host("rooms", { ...room, public: true });
  const guest = client();
  const ask = (action, body = {}, status) =>
    guest("meeting", { id, action, ...body }, status);
  await ask("host", {}, 403);
  await ask("internal", {}, 403);
  await ask("list", {}, 403);
  await ask("request", { name: "  " }, 400);
  const a = await ask("request", { name: "Anna" }),
    b = await ask("request", { name: "Anna" });
  assert.deepEqual(await ask("poll", a), { status: "waiting" });
  const verifier = new TokenVerifier(
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  );
  const access = await host("meeting", { id, action: "host" });
  const moderatorKey = access.moderatorKey;
  const owner = await verifier.verify(access.token);
  t.mock.method(RoomServiceClient.prototype, "listParticipants", async () => [
    { identity: owner.sub },
  ]);
  const { pending } = await host("meeting", {
    id,
    action: "list",
    moderatorKey,
  });
  const decide = {
    id,
    action: "decide",
    moderatorKey,
    requestId: pending[0].requestId,
    decision: "accepted",
  };
  await guest("meeting", decide, 403);
  await host("meeting", decide);
  await host("meeting", {
    ...decide,
    requestId: pending[1].requestId,
    decision: "rejected",
  });
  const result = await ask("poll", a);
  const grant = await verifier.verify(result.token);
  assert.equal(grant.name, "Anna");
  assert.equal(
    grant.video.room,
    (
      await verifier.verify(
        (await host("meeting", { id, action: "host" })).token,
      )
    ).video.room,
  );
  await ask("poll", a, 404);
  assert.deepEqual(await ask("poll", b), { status: "rejected" });
});
test("persistenza SQLite e scadenza verificata dal server", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "softmeet-"));
  const file = join(folder, "test.sqlite");
  try {
    const first = await fixture(t, file);
    const { id } = await first.host("rooms", {
      ...room,
      expires: Date.now() + 60000,
    });
    first.stop();
    const next = await fixture(t, file);
    assert.equal((await next.host("state")).rooms[0].id, id);
    next.db.prepare("UPDATE rooms SET expires=1").run();
    await next.host("meeting", { action: "internal", id }, 404);
    assert.deepEqual((await next.host("state")).rooms, []);
    next.stop();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("cambio password invalida le altre sessioni e mantiene quella corrente", async (t) => {
  const { client, host } = await fixture(t);
  const old = client();
  await old("login", { email: admin, password });
  const next = secret();
  await host("password", { current: "errata", next }, 403);
  await host("password", { current: password, next });
  assert.equal((await old("state")).me, null);
  assert.equal((await host("state")).me.email, admin);
  await old("login", { email: admin, password }, 401);
  await old("login", { email: admin, password: next });
});
test("trasferimento delle stanze e invalidazione della sala di attesa", async (t) => {
  const { client, host } = await fixture(t);
  await host("users", { email: anna, password, name: "Anna" }, 201);
  const user = client(),
    guest = client();
  await user("login", { email: anna, password });
  const { id } = await user("rooms", { ...room, public: true });
  const { ticket } = await guest("meeting", {
    action: "request",
    id,
    name: "Ospite",
  });
  await host("users", { email: anna }, 200, "DELETE");
  assert.equal((await host("rooms/" + id)).organizer, admin);
  await guest("meeting", { action: "poll", ticket, id }, 404);
  await user("meeting", { action: "host", id }, 403);
  assert.ok((await host("meeting", { action: "host", id })).token);
});

test("codici di sette caratteri e sostituzione dei link precedenti", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "softmeet-id-"));
  const file = join(folder, "test.sqlite");
  try {
    const first = await fixture(t, file);
    const saved = await first.host("rooms", { ...room, public: true });
    assert.match(saved.id, /^[a-z0-9]{7}$/);
    const old = "abcdef-123456-abcdef";
    first.db.prepare("UPDATE rooms SET id=?").run(old);
    first.db
      .prepare(
        "INSERT INTO requests(hash,requestId,room,name,expires) VALUES(?,?,?,?,?)",
      )
      .run("hash", "req", old, "Ospite", Date.now() + 60000);
    first.stop();
    const next = await fixture(t, file);
    const [updated] = (await next.host("state")).rooms;
    assert.match(updated.id, /^[a-z0-9]{7}$/);
    assert.equal(updated.name, saved.name);
    assert.equal(
      next.db.prepare("SELECT room FROM requests").get().room,
      updated.id,
    );
    await next.host("rooms/" + old, undefined, 400, "GET");
    next.stop();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("moderazione limitata alla stanza e alla sessione attiva, mai riattivazione remota", async (t) => {
  const { client, host } = await fixture(t);
  await host("users", { email: anna, name: "Anna", password }, 201);
  const member = client(),
    guest = client(),
    otherSession = client();
  await member("login", { email: anna, password });
  await otherSession("login", { email: anna, password });
  const { id } = await host("rooms", room);
  const verifier = new TokenVerifier(
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  );
  const access = await member("meeting", { action: "internal", id });
  const cohost = await verifier.verify(access.token);
  const owner = await verifier.verify(
    (await host("meeting", { action: "internal", id })).token,
  );
  assert.match(cohost.sub, /^cohost:/);
  assert.match(owner.sub, /^owner:/);
  assert.ok(!cohost.video.roomAdmin);
  const microphone = {
    sid: "mic",
    source: TrackSource.MICROPHONE,
    muted: false,
  };
  const participants = [
    {
      identity: owner.sub,
      tracks: [
        microphone,
        { sid: "screen", source: TrackSource.SCREEN_SHARE_AUDIO },
      ],
    },
    { identity: cohost.sub, tracks: [microphone] },
    { identity: "cohost:second", tracks: [microphone] },
    { identity: "cohost:muted", tracks: [{ ...microphone, muted: true }] },
  ];
  const rpc = RoomServiceClient.prototype;
  t.mock.method(rpc, "listParticipants", async (channel) =>
    channel === cohost.video.room ? participants : [],
  );
  const mute = t.mock.method(rpc, "mutePublishedTrack", async () => ({}));
  const kick = t.mock.method(rpc, "removeParticipant", async () => {});
  const body = { id, action: "muteAll", moderatorKey: access.moderatorKey };
  await guest("meeting", body, 403);
  await otherSession("meeting", body, 403);
  await member("meeting", { ...body, moderatorKey: secret() }, 403);
  const different = await host("rooms", { ...room, name: "Altra" });
  await member("meeting", { ...body, id: different.id }, 403);
  await member("meeting", { ...body, action: "mute", target: cohost.sub }, 403);
  await member(
    "meeting",
    { ...body, action: "unmute", target: owner.sub },
    403,
  );
  assert.equal(mute.mock.callCount(), 0);
  assert.equal((await member("meeting", body)).muted, 2);
  assert.deepEqual(
    mute.mock.calls.map((c) => c.arguments),
    [owner.sub, "cohost:second"].map((who) => [
      cohost.video.room,
      who,
      "mic",
      true,
    ]),
  );
  const remove = { ...body, action: "kick" };
  await member("meeting", { ...remove, target: owner.sub }, 403);
  await member("meeting", { ...remove, target: cohost.sub }, 403);
  await member("meeting", { ...remove, target: "missing" }, 409);
  assert.equal(kick.mock.callCount(), 0);
  await member("meeting", { ...remove, target: "cohost:second" });
  assert.equal(kick.mock.callCount(), 1);
  participants.splice(1, 1);
  await member("meeting", body, 403);
});

test("terminare richiede un co-host presente e invalida ammissioni e chiavi precedenti", async (t) => {
  const { host, client } = await fixture(t);
  const guest = client();
  const { id } = await host("rooms", { ...room, public: true });
  const ticket = await guest("meeting", {
    id,
    action: "request",
    name: "Anna",
  });
  const access = await host("meeting", { id, action: "host" });
  const verifier = new TokenVerifier(
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  );
  const owner = await verifier.verify(access.token);
  const active = [];
  t.mock.method(
    RoomServiceClient.prototype,
    "listParticipants",
    async () => active,
  );
  const remove = t.mock.method(
    RoomServiceClient.prototype,
    "deleteRoom",
    async () => {},
  );
  const end = { id, action: "end", moderatorKey: access.moderatorKey };
  await guest("meeting", end, 403);
  await host("meeting", end, 403);
  active.push({ identity: owner.sub });
  await host("meeting", end);
  await host("meeting", end, 403);
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(remove.mock.calls[0].arguments[0], owner.video.room);
  assert.deepEqual(await guest("meeting", { id, action: "poll", ...ticket }), {
    status: "ended",
  });
  await guest("meeting", { id, action: "poll", ticket: ticket.ticket }, 404);
  const next = await host("meeting", { id, action: "host" });
  assert.notEqual(
    (await verifier.verify(next.token)).video.room,
    owner.video.room,
  );
});

test("calendario privato, fuso, permessi, scadenze e conflitti", async (t) => {
  const { client, host } = await fixture(t);
  await host("users", { name: "Anna", email: anna, password }, 201);
  await host("users", { name: "Luca", email: luca, password }, 201);
  const member = client(),
    other = client();
  await member("login", { email: anna, password });
  await other("login", { email: luca, password });

  const event = {
    icon: 3,
    title: "Piano",
    local: "2035-09-10T14:30",
    zone: "Europe/Rome",
    minutes: 60,
    guests: [anna],
  };
  await client()("events", event, 401);

  await host("events", { ...event, icon: 8 }, 400);
  await host("events", { ...event, guests: ["esterno@example.net"] }, 400);
  await host("events", { ...event, zone: "Fake/City" }, 400);
  await host("events", { ...event, local: "2035-03-25T02:30" }, 400);
  const { id, start } = await host("events", event);
  assert.equal(new Date(start).toISOString(), "2035-09-10T12:30:00.000Z");
  assert.deepEqual((await other("state")).events, []);
  const [entry] = (await member("state")).events;
  assert.equal(entry.id, id);
  assert.deepEqual(entry.guests, []);
  await other("events/" + id + "/ics", undefined, 403);
  await member("events", entry, 403, "DELETE");
  assert.equal(entry.room, null);
  assert.equal(entry.icon, 3);
  assert.deepEqual((await host("state")).rooms, []);
  await host("events", { ...event, id, version: 0, guests: [] });
  assert.deepEqual((await member("state")).events, []);
  await host("events", { ...event, id, version: 0 }, 409);
  await host("events", { id, version: 1 }, 200, "DELETE");
  const next = await host("events", event);
  await host("users", { email: anna }, 200, "DELETE");
  const updated = (await host("state")).events.find((e) => e.id === next.id);
  assert.deepEqual(updated.guests, []);
  await host("events", updated, 200, "DELETE");
  assert.equal((await host("state")).rooms.length, 0);
});

test("creazione automatica esattamente a -10 minuti, riavvio, rinvio e annullamento", async (t) => {
  const db = await openDB(":memory:", env);
  t.after(() => db.close());
  const start = Date.parse("2035-09-10T12:30Z");
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start - 660000 });
  const owner = { email: admin };
  let c = calendarService(db, env);
  t.after(() => c.close());
  const data = {
    title: "Progetto",
    icon: 4,
    local: "2035-09-10T14:30",
    zone: "Europe/Rome",
    minutes: 60,
    guests: [],
  };
  const { id } = c.change(owner, data);
  const rooms = () => db.prepare("SELECT * FROM rooms").all();
  assert.equal(rooms().length, 0);
  assert.ok(!c.exportFile(owner, id).includes("URL:"));
  t.mock.timers.tick(59999);
  assert.equal(rooms().length, 0);
  t.mock.timers.tick(1);
  assert.equal(rooms().length, 1);
  const r = rooms()[0];
  assert.equal(r.name, data.title);
  assert.equal(r.icon, 4);
  assert.equal(r.recipients, "[]");
  assert.ok(
    c.exportFile(owner, id).includes("URL:" + env.APP_URL + "/" + r.id),
  );
  c.close();
  c = calendarService(db, env);
  assert.equal(rooms().length, 1);
  c.change(owner, { ...data, id, version: 0, local: "2035-09-10T15:00" });
  assert.equal(rooms().length, 0);
  c.close();
  t.mock.timers.tick(31 * 60000);
  c = calendarService(db, env);
  assert.equal(rooms().length, 1);
  assert.notEqual(rooms()[0].id, r.id);
  c.change(owner, { id, version: 1 }, true);
  assert.equal(rooms().length, 0);
  assert.deepEqual(c.list(owner).events, []);
});

test("incontro imminente riservato agli utenti selezionati, anche dopo una modifica", async (t) => {
  const { host, client } = await fixture(t);
  await host("users", { name: "Anna", email: anna, password }, 201);
  const member = client();
  await member("login", { email: anna, password });
  const data = {
    title: "Progetto",
    icon: 2,
    local: new Date(Date.now() + 300000).toISOString().slice(0, 16),
    zone: "UTC",
    minutes: 60,
    guests: [anna],
  };
  const { id } = await host("events", data);
  const [r] = (await member("state")).rooms;
  assert.equal(r.icon, 2);
  assert.equal(r.id, (await member("state")).events[0].room);
  await host("rooms/" + r.id, {}, 409, "DELETE");
  await host("events", { ...data, id, version: 0, guests: [], icon: 3 });
  assert.deepEqual((await member("state")).rooms, []);
  await member("meeting", { id: r.id, action: "internal" }, 403);
  assert.equal((await host("state")).rooms[0].icon, 3);
});

test("quotidiane valide fino alla mezzanotte italiana, eliminabili in anticipo", async (t) => {
  const midnight = Date.parse("2030-07-14T22:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: midnight - 60000 });
  const { host } = await fixture(t);
  const a = await host("rooms", room);
  assert.equal(a.daily, true);
  assert.equal(a.expires, midnight);
  const edited = await host("rooms", {
    ...a,
    name: "Riunione",
    expires: midnight + 86400000,
  });
  assert.equal(edited.expires, midnight);
  const b = await host("rooms", room);
  await host("rooms/" + b.id, {}, 200, "DELETE");
  await host("rooms/" + b.id, undefined, 404);
  const temp = await host("rooms", { ...room, expires: midnight + 3600000 });
  assert.equal(temp.daily, false);
  t.mock.timers.tick(59999);
  assert.equal((await host("rooms/" + a.id)).id, a.id);
  t.mock.timers.tick(1);
  await host("rooms/" + a.id, undefined, 404);
  await host("meeting", { action: "internal", id: a.id }, 404);
  assert.deepEqual(
    (await host("state")).rooms.map((r) => r.id),
    [temp.id],
  );
});

test("la scadenza segue le giornate italiane da 23 e 25 ore", async (t) => {
  const spring = Date.parse("2027-03-27T23:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: spring });
  assert.equal(nextMidnight() - spring, 23 * 3600000);
  const autumn = Date.parse("2027-10-30T22:00:00Z");
  t.mock.timers.setTime(autumn);
  assert.equal(nextMidnight() - autumn, 25 * 3600000);
});

test("aggiornamento delle quotidiane esistenti senza rinnovo al riavvio o scadenza per il calendario", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "softmeet-daily-"));
  const file = join(folder, "test.sqlite");
  try {
    const first = await fixture(t, file);
    const daily = await first.host("rooms", room);
    const temp = await first.host("rooms", {
      ...room,
      expires: Date.now() + 3600000,
    });
    await first.host("events", {
      title: "Calendario",
      icon: 1,
      local: new Date(Date.now() + 300000).toISOString().slice(0, 16),
      zone: "UTC",
      minutes: 60,
      guests: [],
    });
    const scheduled = (await first.host("state")).events[0].room;
    first.db.prepare("UPDATE rooms SET expires=0 WHERE id=?").run(daily.id);
    first.db.exec("ALTER TABLE rooms DROP COLUMN daily");
    first.stop();
    const next = await fixture(t, file);
    const updated = await next.host("rooms/" + daily.id);
    assert.equal(updated.daily, true);
    assert.ok(updated.expires > Date.now());
    assert.equal((await next.host("rooms/" + temp.id)).expires, temp.expires);
    assert.equal((await next.host("rooms/" + scheduled)).expires, 0);
    next.stop();
    t.mock.timers.enable({ apis: ["Date"], now: updated.expires + 1 });
    const after = await fixture(t, file);
    await after.host("rooms/" + daily.id, undefined, 404);
    after.stop();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

function pushBody(id) {
  return {
    subscription: {
      endpoint: "https://fcm.googleapis.com/fcm/send/" + id,
      keys: {
        p256dh: generateVAPIDKeys().publicKey,
        auth: secret().slice(0, 22),
      },
    },
    preferences: {
      calendar: true,
      reminder: true,
      arrival: true,
      waiting: true,
      chat: true,
    },
  };
}

test("push autenticato, categorie, inviti, promemoria e rimozione dispositivo", async (t) => {
  const sent = [];
  const { client, host, db } = await fixture(
    t,
    ":memory:",
    async (sub, json, options) => {
      const details = generateRequestDetails(sub, json, options);
      sent.push({
        ...JSON.parse(json),
        endpoint: details.endpoint,
        encrypted: !!details.body?.length,
      });
    },
  );
  const guest = client();
  await guest("push", undefined, 401);
  const config = await host("push");
  assert.equal(config.publicKey.length, 87);
  assert.equal(config.privateKey, undefined);
  const invalid = pushBody("invalid");
  invalid.subscription.endpoint = "https://example.net/test";
  await host("push", invalid, 400);
  const device = pushBody("one");
  await host("push", device);
  await host("push/test", {});
  assert.equal(sent[0].tag, "test");
  assert.equal(sent[0].encrypted, true);
  await host("users", { name: "Anna", email: anna, password }, 201);
  const user = client();
  await user("login", { email: anna, password });
  const second = pushBody("two");
  await user("push", second);
  const data = {
    title: "Riunione",
    icon: 1,
    local: new Date(Date.now() + 300000).toISOString().slice(0, 16),
    zone: "UTC",
    minutes: 60,
    guests: [anna],
  };
  const { id } = await host("events", data);
  assert.deepEqual(
    sent.slice(1).map((s) => s.category),
    ["calendar", "reminder", "reminder"],
  );
  assert.equal(sent[1].endpoint, second.subscription.endpoint);
  assert.equal(sent[2].room, (await host("state")).events[0].room);
  await host("events", { ...data, title: "Nuovo titolo", version: 0, id });
  assert.equal(sent.at(-1).title, "Incontro modificato");
  await host("events", { id, version: 1 }, 200, "DELETE");
  assert.equal(sent.at(-1).title, "Incontro annullato");
  const count = sent.length;
  await user("push", {
    ...second,
    preferences: { ...second.preferences, calendar: false },
  });
  await host("events", { ...data, local: "2035-09-10T12:00" });
  assert.equal(sent.length, count);
  const publicRoom = await host("rooms", { ...room, public: true });
  await guest("meeting", {
    id: publicRoom.id,
    action: "request",
    name: "Ospite",
  });
  assert.equal(sent.at(-1).category, "waiting");
  const access = await user("meeting", { id: publicRoom.id, action: "host" });
  const claims = await new TokenVerifier(
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  ).verify(access.token);
  t.mock.method(RoomServiceClient.prototype, "listParticipants", async () => [
    { identity: claims.sub },
  ]);
  await user("meeting", {
    id: publicRoom.id,
    action: "arrived",
    moderatorKey: access.moderatorKey,
  });
  assert.equal(sent.at(-1).category, "arrival");
  await host("logout", {});
  assert.equal(db.prepare("SELECT count(*) n FROM devices").get().n, 1);
  await user("push", {}, 200, "DELETE");
  assert.equal(db.prepare("SELECT count(*) n FROM devices").get().n, 0);
});

test("push scaduto, cambio account e chiavi persistenti", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "softmeet-push-"));
  const file = join(folder, "test.sqlite");
  try {
    const first = await fixture(t, file, async () => {
      throw Object.assign(Error(), { statusCode: 410 });
    });
    const { publicKey } = await first.host("push");
    await first.host("push", pushBody("gone"));
    await first.host("push/test", {}, 409);
    assert.equal((await first.host("push")).preferences, null);
    await first.host("push", pushBody("shared"));
    await first.host("users", { name: "Anna", email: anna, password }, 201);
    await first.host("login", { email: anna, password });
    assert.equal(first.db.prepare("SELECT count(*) n FROM devices").get().n, 0);
    first.stop();
    const next = await fixture(t, file);
    assert.equal((await next.host("push")).publicKey, publicKey);
    next.stop();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
