import { pushService } from "./push.mjs";
import { calendarService } from "./calendar.mjs";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { parse, serialize } from "cookie";
import {
  address,
  check,
  text,
  digest,
  secret,
  matches,
  passwordHash,
} from "./db.mjs";
import { read, roomById, save, visible, view, removeUser } from "./rooms.mjs";
import { meetingService } from "./meeting.mjs";

export function createApp(db, env, { dev = false, sendPush } = {}) {
  const app = express();
  const origin = new URL(env.APP_URL).origin;
  const secure = origin.startsWith("https:");
  const cookie = secure ? "__Host-softmeet" : "softmeet";
  const cookieOptions = { path: "/", httpOnly: true, sameSite: "lax", secure };
  const deviceCookie = cookie + "-device";
  const push = pushService(db, env, sendPush);
  const calendar = calendarService(db, env, push);
  const meetings = meetingService(db, env, push);
  const timer = setInterval(meetings.cleanup, 5000);
  timer.unref();
  const proxy = env.TRUSTED_PROXIES?.trim();
  if (proxy)
    app.set(
      "trust proxy",
      proxy.split(",").map((ip) => ip.trim()),
    );
  app.disable("x-powered-by");
  app.use(
    helmet({
      strictTransportSecurity: secure ? undefined : false,
      contentSecurityPolicy: dev
        ? false
        : {
            directives: {
              "connect-src": [
                "'self'",
                new URL(env.LIVEKIT_URL).origin,
                new URL(env.LIVEKIT_URL.replace(/^ws/, "http")).origin,
              ],
              "media-src": ["'self'", "blob:"],
              "img-src": ["'self'", "data:", "blob:"],
              "worker-src": ["'self'", "blob:"],
              "frame-ancestors": ["'none'"],
              "upgrade-insecure-requests": secure ? [] : null,
            },
          },
    }),
  );
  app.get("/healthz", (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ ok: true });
  });
  const api = express.Router();
  app.use("/api", api);
  const limit = (count, windowMs = 60000) =>
    rateLimit({
      limit: count,
      windowMs,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { error: "Troppe richieste. Riprova tra poco." },
    });
  api.use(
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (req.method !== "GET") {
        check(!req.get("origin") || req.get("origin") === origin, 403);
        check(req.is("application/json"), 415);
      }
      next();
    },
    limit(1800),
    express.json({ limit: "64kb", inflate: false }),
    (req, res, next) => {
      if (req.method !== "GET")
        check(
          req.body && typeof req.body === "object" && !Array.isArray(req.body),
        );
      const hash = digest(parse(req.headers.cookie || "")[cookie] || "");
      const me = db
        .prepare(
          "SELECT u.email,u.name,u.admin FROM sessions s JOIN users u ON s.email=u.email WHERE s.hash=? AND s.expires>?",
        )
        .get(hash, Date.now());
      if (me) me.admin = !!me.admin;
      const device = parse(req.headers.cookie || "")[deviceCookie];
      res.locals = { hash, me, device: device ? digest(device) : "" };
      next();
    },
  );
  const auth = (_req, res, next) => {
    check(res.locals.me, 401, "Accedi di nuovo");
    next();
  };
  const admin = (_req, res, next) => {
    check(res.locals.me?.admin, 403);
    next();
  };
  api.get("/push", auth, (_req, res) =>
    res.json(push.settings(res.locals.device, res.locals.me.email)),
  );
  api.post("/push", auth, limit(40), (req, res) => {
    const token = secret();
    const device = res.locals.device || digest(token);
    push.subscribe(device, res.locals.me.email, req.body);
    if (!res.locals.device)
      res.append(
        "Set-Cookie",
        serialize(deviceCookie, token, { ...cookieOptions, maxAge: 31536000 }),
      );
    res.json({});
  });
  api.delete("/push", auth, (_req, res) => {
    push.forget(res.locals.device);
    res.json({});
  });
  api.post("/push/test", auth, limit(5), async (_req, res) => {
    await push.test(res.locals.device, res.locals.me.email);
    res.json({});
  });
  api.post("/login", limit(15, 60000), async (req, res) => {
    const email = address(req.body?.email);
    const row = db
      .prepare("SELECT password FROM users WHERE email=?")
      .get(email);
    check(
      await matches(req.body.password, row?.password),
      401,
      "Email o password errata",
    );
    const value = secret();
    const ttl = 12 * 3600;
    db.prepare("DELETE FROM sessions WHERE hash=?").run(res.locals.hash);
    check(
      db
        .prepare(
          "INSERT INTO sessions SELECT ?,email,? FROM users WHERE email=? AND password=?",
        )
        .run(digest(value), Date.now() + ttl * 1000, email, row.password)
        .changes,
      401,
    );
    push.forget(res.locals.device, email);
    res
      .set(
        "Set-Cookie",
        serialize(cookie, value, { ...cookieOptions, maxAge: ttl }),
      )
      .json({});
  });
  api.post("/password", auth, limit(8), async (req, res) => {
    const email = res.locals.me.email;
    const { password } = db
      .prepare("SELECT password FROM users WHERE email=?")
      .get(email);
    check(
      await matches(req.body.current, password),
      403,
      "Password attuale errata",
    );
    const updated = await passwordHash(req.body.next);
    check(
      db
        .prepare("UPDATE users SET password=? WHERE email=? AND password=?")
        .run(updated, email, password).changes,
      409,
    );
    db.prepare("DELETE FROM sessions WHERE email=? AND hash<>?").run(
      email,
      res.locals.hash,
    );
    res.json({});
  });
  api.post("/logout", (_req, res) => {
    push.forget(res.locals.device);
    db.prepare("DELETE FROM sessions WHERE hash=?").run(res.locals.hash);
    res
      .set("Set-Cookie", serialize(cookie, "", { ...cookieOptions, maxAge: 0 }))
      .json({});
  });
  api.get("/state", (_req, res) => {
    const { me } = res.locals;
    if (!me) return res.json({ me: null, people: [], rooms: [] });
    const people = db
      .prepare("SELECT name,email,admin FROM users ORDER BY admin DESC,name")
      .all()
      .map((row) => ({ ...row, admin: !!row.admin }));
    const rooms = db
      .prepare(
        "SELECT rooms.*, EXISTS(SELECT 1 FROM events WHERE room=rooms.id AND start+minutes*60000>?) AS scheduled FROM rooms WHERE expires=0 OR expires>? ORDER BY rowid DESC",
      )
      .all(Date.now(), Date.now())
      .map(read)
      .filter((r) => visible(r, me))
      .map((r) => view(r, me));
    res.json({ me, people, rooms, ...calendar.list(me) });
  });
  api.get("/events/:id/ics", auth, (req, res) => {
    const data = calendar.exportFile(res.locals.me, req.params.id);
    res.attachment("softmeet.ics").type("text/calendar").send(data);
  });
  const calendarLimit = limit(30);
  for (const method of ["post", "delete"]) {
    api[method]("/events", auth, calendarLimit, (req, res) => {
      res.json(calendar.change(res.locals.me, req.body, method === "delete"));
    });
  }
  api.post("/users", auth, admin, async (req, res) => {
    const email = address(req.body.email);
    const name = text(req.body.name);
    const hash = await passwordHash(req.body.password);
    check(
      db
        .prepare(
          "INSERT OR IGNORE INTO users(email,name,password) VALUES(?,?,?)",
        )
        .run(email, name, hash).changes,
      409,
      "Email già presente",
    );
    res.status(201).json({});
  });
  api.delete("/users", auth, admin, (req, res) => {
    removeUser(db, res.locals.me, address(req.body.email));
    res.json({});
  });
  api.get("/rooms/:id", (req, res) =>
    res.json(view(roomById(db, req.params.id), res.locals.me)),
  );
  api.post("/rooms", auth, (req, res) => {
    const id = save(db, res.locals.me, req.body);
    res.json(view(roomById(db, id), res.locals.me));
  });
  api.delete("/rooms/:id", auth, (req, res) => {
    const room = roomById(db, req.params.id);
    check(room.organizer === res.locals.me.email, 403);
    check(
      !db
        .prepare("SELECT 1 FROM events WHERE room=? AND start+minutes*60000>?")
        .get(room.id, Date.now()),
      409,
      "Annulla prima gli incontri in calendario",
    );
    db.prepare("DELETE FROM rooms WHERE id=?").run(room.id);
    res.json({});
  });
  const requestLimit = limit(30);
  api.post(
    "/meeting",
    (req, res, next) =>
      req.body?.action === "request" ? requestLimit(req, res, next) : next(),
    async (req, res) => {
      res.json(await meetings.handle(res.locals.me, req.body, res.locals.hash));
    },
  );
  api.use((_req, res) =>
    res.status(404).json({ error: "Risorsa non disponibile" }),
  );
  api.use((err, _req, res, _next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error("API error", err.code || err.name);
    res.status(status).json({
      error:
        status === 500
          ? "Errore interno"
          : err.type
            ? "Richiesta non valida"
            : err.message,
    });
  });
  return {
    app,
    close: () => {
      clearInterval(timer);
      calendar.close();
      push.close();
    },
  };
}
