import { DateTime } from "luxon";
import { DatabaseSync } from "node:sqlite";
import { argon2, randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

export function nextMidnight() {
  return DateTime.now()
    .setZone("Europe/Rome")
    .plus({ days: 1 })
    .startOf("day")
    .toMillis();
}

export function newRoomId(db) {
  const exists = db.prepare("SELECT 1 FROM rooms WHERE id=?");
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let id;
  do {
    id = Array.from(randomBytes(7), (byte) => alphabet[byte & 31]).join("");
  } while (exists.get(id));
  return id;
}

export function check(condition, status = 400, message = "Dati non validi") {
  if (!condition) throw Object.assign(new Error(message), { status });
}
export function text(value, max = 60) {
  check(
    typeof value === "string" &&
      value.trim() &&
      value.length <= max &&
      !/[\x00-\x1f]/.test(value),
  );
  return value.trim();
}
export function address(value) {
  const email = text(value, 254).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, "Email non valida");
  return email;
}
export const secret = () => randomBytes(32).toString("base64url");
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
const derive = promisify(argon2);
async function key(password, salt) {
  return derive("argon2id", {
    message: password,
    nonce: salt,
    parallelism: 1,
    tagLength: 32,
    memory: 19456,
    passes: 2,
  });
}
export async function passwordHash(password) {
  check(
    typeof password === "string" &&
      password.trim().length >= 12 &&
      password.length <= 256,
    400,
    "Usa una password di almeno 12 caratteri",
  );
  const salt = randomBytes(16);
  return Buffer.concat([salt, await key(password, salt)]);
}
export async function matches(password, hash) {
  check(typeof password === "string" && password.length <= 256);
  const bytes = hash ?? Buffer.alloc(48);
  const calculated = await key(password, bytes.subarray(0, 16));
  return timingSafeEqual(calculated, bytes.subarray(16)) && !!hash;
}
export async function openDB(file, env) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(
      email TEXT PRIMARY KEY, name TEXT NOT NULL, password BLOB NOT NULL,
      admin INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions(
      hash TEXT PRIMARY KEY,email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE INDEX IF NOT EXISTS session_owner ON sessions(email);
    CREATE TABLE IF NOT EXISTS rooms(
      id TEXT PRIMARY KEY, name TEXT NOT NULL, icon INTEGER NOT NULL, public INTEGER NOT NULL,
      organizer TEXT NOT NULL REFERENCES users(email), expires INTEGER NOT NULL,
      daily INTEGER NOT NULL DEFAULT 0, recipients TEXT, channel TEXT UNIQUE NOT NULL, version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS requests(
      hash TEXT PRIMARY KEY, requestId TEXT UNIQUE NOT NULL, room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'waiting', expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS pending ON requests(room,status);
    CREATE INDEX IF NOT EXISTS request_expiry ON requests(expires);
    CREATE INDEX IF NOT EXISTS room_expiry ON rooms(expires) WHERE expires>0;
    CREATE TABLE IF NOT EXISTS retire(channel TEXT PRIMARY KEY,until INTEGER NOT NULL) STRICT;
    CREATE TRIGGER IF NOT EXISTS retire_deleted AFTER DELETE ON rooms BEGIN
      INSERT OR IGNORE INTO retire VALUES(old.channel,unixepoch()*1000+120000);
    END;
    CREATE TRIGGER IF NOT EXISTS retire_updated AFTER UPDATE OF channel ON rooms WHEN old.channel != new.channel BEGIN
      INSERT OR IGNORE INTO retire VALUES(old.channel,unixepoch()*1000+120000);
      DELETE FROM requests WHERE room=old.id;
    END;
  `);
  transaction(db, () => {
    db.exec("PRAGMA defer_foreign_keys=ON");
    const columns = db.prepare("PRAGMA table_info(events)").all();
    const legacy =
      columns.length && !columns.some((c) => c.name === "organizer");
    if (legacy) db.exec("ALTER TABLE events RENAME TO legacy_events");
    db.exec(`
      CREATE TABLE IF NOT EXISTS events(
        id TEXT PRIMARY KEY, organizer TEXT NOT NULL REFERENCES users(email),
        room TEXT UNIQUE REFERENCES rooms(id) ON DELETE SET NULL, icon INTEGER NOT NULL,
        title TEXT NOT NULL, start INTEGER NOT NULL, local TEXT NOT NULL, minutes INTEGER NOT NULL,
        zone TEXT NOT NULL, guests TEXT NOT NULL, version INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS event_start ON events(start) WHERE room IS NULL;
    `);
    if (legacy)
      db.exec(`
      INSERT INTO events(id,organizer,icon,title,start,local,minutes,zone,guests,version)
      SELECT e.id,r.organizer,r.icon,e.title,e.start,e.local,e.minutes,e.zone,
        (SELECT json_group_array(u.email) FROM users u JOIN json_each(e.guests) g ON u.email=g.value),
        e.version FROM legacy_events e JOIN rooms r ON r.id=e.room;
      DROP TABLE legacy_events;
      DROP TABLE IF EXISTS mail;
    `);
    if (
      !db
        .prepare("PRAGMA table_info(rooms)")
        .all()
        .some((c) => c.name === "daily")
    ) {
      db.exec("ALTER TABLE rooms ADD COLUMN daily INTEGER NOT NULL DEFAULT 0");
      // The former zero expiry also identified rooms created by the calendar.
      db.prepare(
        `UPDATE rooms SET daily=1,expires=? WHERE expires=0
        AND NOT EXISTS (SELECT 1 FROM events WHERE events.room=rooms.id)`,
      ).run(nextMidnight());
    }
    const rooms = db
      .prepare("SELECT id FROM rooms WHERE length(id) != 7")
      .all();
    for (const { id } of rooms) {
      const next = newRoomId(db);
      db.prepare("UPDATE rooms SET id=? WHERE id=?").run(next, id);
      db.prepare("UPDATE requests SET room=? WHERE room=?").run(next, id);
    }
  });
  if (!db.prepare("SELECT 1 FROM users WHERE admin=1").get()) {
    const pwd = await passwordHash(env.ADMIN_PASSWORD);
    db.prepare("INSERT INTO users VALUES(?,?,?,1)").run(
      address(env.ADMIN_EMAIL),
      text(env.ADMIN_NAME || "Amministratore"),
      pwd,
    );
  }
  return db;
}
export function transaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
