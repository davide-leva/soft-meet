import { randomBytes, randomUUID } from "node:crypto";
import { address, check, text, transaction } from "./db.mjs";

export function visible(room, user) {
  return (
    room.public ||
    (!!user &&
      (room.organizer === user.email ||
        !room.recipients ||
        room.recipients.includes(user.email)))
  );
}
export function read(row) {
  if (!row) return;
  return {
    ...row,
    public: !!row.public,
    recipients: row.recipients ? JSON.parse(row.recipients) : undefined,
  };
}
export function view(room, user) {
  const { channel, recipients, ...fields } = room;
  if (!user)
    return room.public
      ? {
          id: room.id,
          name: room.name,
          public: true,
          expires: room.expires,
          icon: room.icon,
        }
      : { id: room.id, public: false, expires: room.expires };
  if (!visible(room, user))
    return { id: room.id, public: false, expires: room.expires, denied: true };
  return {
    ...fields,
    restricted: !!recipients,
    recipients: user.email === room.organizer ? recipients : undefined,
  };
}
export function roomById(db, id) {
  check(typeof id === "string" && /^[a-z0-9-]{1,64}$/.test(id));
  const room = read(
    db
      .prepare("SELECT * FROM rooms WHERE id=? AND (expires=0 OR expires>?)")
      .get(text(id, 64), Date.now()),
  );
  check(room, 404, "Stanza non disponibile");
  return room;
}
export function save(db, user, input) {
  const { icon, expires, id, version } = input;
  const name = text(input.name, 55);
  check(
    Number.isInteger(icon) &&
      icon >= 0 &&
      icon < 8 &&
      typeof input.public === "boolean",
  );
  check(
    Number.isSafeInteger(expires) &&
      (expires === 0 || (expires > Date.now() && expires <= 8640000000000000)),
    400,
    "Scadenza non valida",
  );
  let recipients = null;
  if (!input.public && input.recipients != null) {
    check(
      Array.isArray(input.recipients) &&
        input.recipients.length > 0 &&
        input.recipients.length <= 500,
    );
    const emails = [...new Set(input.recipients.map(address))].sort();
    const exists = db.prepare("SELECT 1 FROM users WHERE email=?");
    check(
      emails.every((email) => email !== user.email && exists.get(email)),
      400,
      "Destinatari non validi",
    );
    recipients = JSON.stringify(emails);
  }
  const fields = [name, icon, Number(input.public), expires, recipients];
  if (id) {
    const old = roomById(db, id);
    check(old.organizer === user.email, 403);
    check(old.version === version, 409, "Stanza modificata. Riapri il modulo.");
    const changed =
      old.public !== input.public ||
      JSON.stringify(old.recipients ?? null) !== recipients;
    db.prepare(
      "UPDATE rooms SET name=?,icon=?,public=?,expires=?,recipients=?,channel=?,version=version+1 WHERE id=?",
    ).run(...fields, changed ? randomUUID() : old.channel, id);
    return id;
  }
  const code = randomBytes(9).toString("hex").match(/.{6}/g).join("-");
  db.prepare(
    "INSERT INTO rooms(name,icon,public,expires,recipients,id,organizer,channel) VALUES(?,?,?,?,?,?,?,?)",
  ).run(...fields, code, user.email, randomUUID());
  return code;
}
export function removeUser(db, user, email) {
  check(email !== user.email, 403);
  transaction(db, () => {
    const update = db.prepare(
      "UPDATE rooms SET organizer=?,recipients=?,channel=?,version=version+1 WHERE id=?",
    );
    for (const row of db.prepare("SELECT * FROM rooms").all()) {
      const room = read(row);
      const organizer = room.organizer === email ? user.email : room.organizer;
      if (
        room.organizer === email ||
        room.recipients?.includes(email) ||
        (!room.public && !room.recipients)
      ) {
        const recipients = room.recipients?.filter(
          (e) => e !== email && e !== organizer,
        );
        update.run(
          organizer,
          recipients ? JSON.stringify(recipients) : null,
          randomUUID(),
          room.id,
        );
      }
    }
    check(
      db.prepare("DELETE FROM users WHERE email=? AND admin=0").run(email)
        .changes,
      404,
    );
  });
}
