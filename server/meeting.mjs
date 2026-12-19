import { randomUUID } from "node:crypto";
import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
} from "livekit-server-sdk";
import { check, text, secret, digest } from "./db.mjs";
import { visible, roomById } from "./rooms.mjs";

export function meetingService(db, env, push) {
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
  // The key stays with the joining tab. Only the derived identity is public.
  function moderatorIdentity(room, user, session, key) {
    const role = user.email === room.organizer ? "owner" : "cohost";
    return role + ":" + digest([room.channel, session, key].join(":"));
  }

  async function moderate(room, actor, action, target) {
    const channel = room.channel;
    const people = await service.listParticipants(channel);
    check(
      people.some((p) => p.identity === actor),
      403,
      "Entra nella riunione per moderare.",
    );
    if (action === "end") {
      // The update trigger clears admissions and queues cleanup of the old channel.
      check(
        db
          .prepare("UPDATE rooms SET channel=? WHERE id=? AND channel=?")
          .run(randomUUID(), room.id, channel).changes,
        409,
        "La riunione è già terminata.",
      );
      try {
        await service.deleteRoom(channel);
      } catch {
        console.warn("LiveKit: chiusura rinviata alla pulizia periodica");
        return { status: "closing" };
      }
      return { status: "ended" };
    }
    const others = people.filter((p) => p.identity !== actor);
    if (action !== "muteAll") {
      check(target !== actor, 403);
      check(
        others.some((p) => p.identity === target),
        409,
        "Il partecipante ha già lasciato la riunione.",
      );
    }
    if (action === "kick") {
      check(
        !target.startsWith("owner:"),
        403,
        "Non puoi espellere il creatore.",
      );
      await service.removeParticipant(channel, target, {
        revokeTokenTs: BigInt(Math.floor(Date.now() / 1000) + 1),
      });
      return {};
    }
    const microphones = others
      .filter((p) => action === "muteAll" || p.identity === target)
      .flatMap((p) =>
        p.tracks
          .filter((t) => t.source === TrackSource.MICROPHONE && !t.muted)
          .map((t) =>
            service.mutePublishedTrack(channel, p.identity, t.sid, true),
          ),
      );
    const results = await Promise.allSettled(microphones);
    check(
      results.every((r) => r.status === "fulfilled"),
      502,
      "Alcuni microfoni non sono stati silenziati. Riprova.",
    );
    return { muted: results.length };
  }

  async function connect(room, name, user, session) {
    const moderatorKey = user ? secret() : undefined;
    const identity = user
      ? moderatorIdentity(room, user, session, moderatorKey)
      : "guest:" + randomUUID();
    const ttl = room.expires
      ? Math.min(60, Math.floor((room.expires - Date.now()) / 1000))
      : 60;
    check(ttl > 0, 410);
    const token = new AccessToken(key, password, {
      identity,
      name,
      ttl,
    });
    token.addGrant({ roomJoin: true, room: room.channel });
    return { token: await token.toJwt(), url, moderatorKey };
  }
  async function handle(user, body, session) {
    const { action, id, ticket, decision, requestId } = body;
    const room = roomById(db, id);
    const authorized = !!user && visible(room, user);
    if (action === "internal" || action === "host") {
      check(authorized && (action === "host") === room.public, 403);
      return connect(room, user.name, user, session);
    }
    if (
      ["mute", "muteAll", "kick", "end", "list", "decide", "arrived"].includes(
        action,
      )
    ) {
      check(
        authorized &&
          typeof body.moderatorKey === "string" &&
          body.moderatorKey.length === 43,
        403,
      );
      const actor = moderatorIdentity(room, user, session, body.moderatorKey);
      if (action === "arrived") {
        if (user.email !== room.organizer) {
          const people = await service.listParticipants(room.channel);
          if (
            people.length === 1 &&
            people[0].identity === actor &&
            roomById(db, id).channel === room.channel
          )
            push?.activity(room.organizer, room, "arrival");
        }
        return {};
      }
      if (action !== "list" && action !== "decide") {
        return moderate(room, actor, action, body.target);
      }
      check(room.public, 403);
      if (
        action === "list" &&
        !db
          .prepare(
            "SELECT 1 FROM requests WHERE room=? AND status='waiting' AND expires>?",
          )
          .get(id, Date.now())
      )
        return { pending: [] };
      const present = await service.listParticipants(room.channel);
      check(
        present.some((p) => p.identity === actor),
        403,
        "Devi essere nella riunione.",
      );
      check(roomById(db, id).channel === room.channel, 409);
    }
    check(room.public, 403);
    const now = Date.now();
    if (action === "request") {
      check(!user, 403);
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
      push?.activity(room.organizer, room, "waiting");
      return { ticket, meetingId: digest(room.channel) };
    }
    if (action === "poll" || action === "cancel") {
      if (
        action === "poll" &&
        body.meetingId &&
        body.meetingId !== digest(room.channel)
      )
        return { status: "ended" };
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
    check(authorized, 403);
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
