import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { TokenVerifier } from "livekit-server-sdk";
import { openDB, secret } from "../db.mjs";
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
async function fixture(t, file = ":memory:") {
  const db = await openDB(file, env);
  const { app, close } = createApp(db, env);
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
    let cookie = "";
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
          headers: { "Content-Type": "application/json", cookie, origin },
          body: JSON.stringify(body),
        },
      );
      const result = await res.json();
      assert.equal(res.status, status, path + " " + (result.error ?? ""));
      if (res.headers.has("set-cookie")) {
        const value = res.headers.get("set-cookie");
        assert.match(value, /HttpOnly; Secure; SameSite=Lax/);
        cookie = value.split(";")[0];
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
  const { pending } = await host("meeting", { id, action: "list" });
  const decide = {
    id,
    action: "decide",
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
  const verifier = new TokenVerifier(
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  );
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
