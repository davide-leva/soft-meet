import { randomUUID } from "node:crypto";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { check, text, secret, digest } from "./db.mjs";
import { visible, roomById } from "./rooms.mjs";

export function meetingService(db, env) {
  const {
    LIVEKIT_API_KEY: key,
    LIVEKIT_API_SECRET: password,
    LIVEKIT_URL: url,
  } = env;
  const service = new RoomServiceClient(
    env.LIVEKIT_INTERNAL_URL || url.replace(/^ws/, "http"),
    key,
    password,
  );
  let busy = false;
  async function cleanup() {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
      db.prepare("DELETE FROM requests WHERE expires<=?").run(now);
      db.prepare("DELETE FROM rooms WHERE expires>0 AND expires<=?").run(now);
      if (!db.prepare("SELECT 1 FROM retire").get()) return;
      const live = new Set((await service.listRooms()).map((r) => r.name));
      for (const row of db.prepare("SELECT * FROM retire").all()) {
        if (live.has(row.channel)) await service.deleteRoom(row.channel);
        if (row.until < now)
          db.prepare("DELETE FROM retire WHERE channel=?").run(row.channel);
      }
    } catch {
      console.warn("LiveKit: pulizia stanze rinviata");
    } finally {
      busy = false;
    }
  }
  async function connect(room, name) {
    const ttl = room.expires
      ? Math.min(60, Math.floor((room.expires - Date.now()) / 1000))
      : 60;
    check(ttl > 0, 410);
    const token = new AccessToken(key, password, {
      identity: randomUUID(),
      name,
      ttl,
    });
    token.addGrant({ roomJoin: true, room: room.channel });
    return { token: await token.toJwt(), url };
  }
  function handle(user, body) {
    const { action, id, ticket, decision, requestId } = body;
    const room = roomById(db, id);
    const host = user?.email === room.organizer;
    if (action === "internal") {
      check(!room.public && visible(room, user), 403);
      return connect(room, user.name);
    }
    check(room.public, 403);
    if (action === "host") {
      check(host, 403);
      return connect(room, user.name);
    }
    const now = Date.now();
    if (action === "request") {
      const name = text(body.name);
      check(
        db
          .prepare("SELECT count(*) n FROM requests WHERE room=? AND expires>?")
          .get(id, now).n < 100,
        429,
        "Sala di attesa piena",
      );
      const ticket = secret();
      db.prepare(
        "INSERT INTO requests(hash,requestId,room,name,expires) VALUES(?,?,?,?,?)",
      ).run(digest(ticket), randomUUID(), id, name, now + 60000);
      return { ticket };
    }
    if (action === "poll" || action === "cancel") {
      const hash = digest(text(ticket));
      const request = db
        .prepare("SELECT * FROM requests WHERE hash=? AND room=? AND expires>?")
        .get(hash, id, now);
      check(request, 404);
      if (action === "cancel" || request.status !== "waiting")
        db.prepare("DELETE FROM requests WHERE hash=?").run(hash);
      else
        db.prepare("UPDATE requests SET expires=? WHERE hash=?").run(
          now + 60000,
          hash,
        );
      if (action === "cancel") return {};
      if (request.status === "accepted") return connect(room, request.name);
      return { status: request.status };
    }
    check(host, 403);
    if (action === "decide") {
      check(["accepted", "rejected"].includes(decision));
      check(
        db
          .prepare(
            "UPDATE requests SET status=?,expires=? WHERE requestId=? AND room=? AND status='waiting' AND expires>?",
          )
          .run(decision, now + 60000, text(requestId), id, now).changes,
        409,
      );
    }
    check(action === "decide" || action === "list");
    return {
      pending: db
        .prepare(
          "SELECT requestId,name FROM requests WHERE room=? AND expires>? AND status='waiting' ORDER BY rowid",
        )
        .all(id, now),
    };
  }
  return { handle, cleanup };
}
