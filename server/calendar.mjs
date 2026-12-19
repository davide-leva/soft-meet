import { randomUUID } from "node:crypto";
import { DateTime, IANAZone } from "luxon";
import { address, check, text, transaction, newRoomId } from "./db.mjs";

const leadTime = 10 * 60000;
const escapeText = (value) =>
  value.replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
const stamp = (ms) =>
  new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
// Fold by UTF-8 bytes without splitting accented characters.
function fold(line) {
  let result = "",
    width = 0;
  for (const c of line) {
    const bytes = Buffer.byteLength(c);
    if (width + bytes > 75) {
      result += "\r\n ";
      width = 1;
    }
    result += c;
    width += bytes;
  }
  return result;
}
function calendarFile(origin, event) {
  const link = origin + "/" + event.room;
  const when = DateTime.fromMillis(event.start, {
    zone: event.zone,
    locale: "it",
  }).toFormat("cccc d LLLL yyyy, HH:mm");
  const description = [
    event.title,
    when + " (" + event.zone + ") · " + event.minutes + " min",
    "Organizzato da " + event.organizer,
    ...(event.room
      ? ["Codice: " + event.room, link]
      : [
          "La stanza sarà disponibile in SoftMeet 10 minuti prima dell’inizio.",
        ]),
  ].join("\n");
  const calendar = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SoftMeet//Calendario//IT",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:" + event.id + "@softmeet",
    "SEQUENCE:" + event.version,
    "DTSTAMP:" + stamp(Date.now()),
    "DTSTART:" + stamp(event.start),
    "DTEND:" + stamp(event.start + event.minutes * 60000),
    "SUMMARY:" + escapeText(event.title),
    "DESCRIPTION:" + escapeText(description),
    ...(event.room ? ["URL:" + link] : []),
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
  return calendar;
}

export function calendarService(db, env, push) {
  const origin = new URL(env.APP_URL).origin;
  let timer;
  function activate(event) {
    const room = newRoomId(db);
    db.prepare(
      "INSERT INTO rooms(id,name,icon,public,organizer,expires,recipients,channel) VALUES(?,?,?,0,?,0,?,?)",
    ).run(
      room,
      event.title,
      event.icon,
      event.organizer,
      event.guests,
      randomUUID(),
    );
    db.prepare("UPDATE events SET room=? WHERE id=?").run(room, event.id);
    return room;
  }
  function schedule() {
    clearTimeout(timer);
    const now = Date.now();
    const due = db
      .prepare(
        "SELECT * FROM events WHERE room IS NULL AND start<=? AND start+minutes*60000>?",
      )
      .all(now + leadTime, now);
    if (due.length) {
      const rooms = transaction(db, () => due.map(activate));
      due.forEach((event, i) => push?.reminder(event, rooms[i]));
    }
    const next = db
      .prepare(
        "SELECT min(start) AS start FROM events WHERE room IS NULL AND start>?",
      )
      .get(now + leadTime);
    if (next.start)
      timer = setTimeout(
        schedule,
        Math.min(60000, Math.max(1, next.start - leadTime - Date.now())),
      ).unref();
  }
  schedule();

  function list(me) {
    const events = db
      .prepare(
        `SELECT * FROM events WHERE organizer=? OR EXISTS
      (SELECT 1 FROM json_each(events.guests) WHERE value=?) ORDER BY start`,
      )
      .all(me.email, me.email);
    return {
      events: events.map((e) => ({
        ...e,
        guests: e.organizer === me.email ? JSON.parse(e.guests) : [],
      })),
    };
  }
  function existing(id, me) {
    const row = db.prepare("SELECT * FROM events WHERE id=?").get(text(id));
    check(row, 404, "Incontro non disponibile");
    check(
      row.organizer === me.email || JSON.parse(row.guests).includes(me.email),
      403,
    );
    return row;
  }
  function change(me, body, cancel = false) {
    let previous;
    const result = transaction(db, () => {
      const old = body.id ? existing(body.id, me) : null;
      previous = old;
      if (old) {
        check(old.organizer === me.email, 403);
        check(
          old.version === body.version,
          409,
          "Incontro modificato. Riapri il modulo.",
        );
      }
      if (cancel) {
        check(old);
        db.prepare("DELETE FROM events WHERE id=?").run(old.id);
        if (old.room) db.prepare("DELETE FROM rooms WHERE id=?").run(old.room);
        return {};
      }
      const icon = body.icon;
      check(Number.isInteger(icon) && icon >= 0 && icon < 8);
      const title = text(body.title, 100),
        zone = text(body.zone);
      check(IANAZone.isValidZone(zone), 400, "Fuso orario non valido");
      const local = text(body.local);
      const time = DateTime.fromISO(local, { zone });
      check(
        time.isValid && time.toFormat("yyyy-MM-dd'T'HH:mm") === local,
        400,
        "Data o ora inesistente nel fuso scelto",
      );
      const start = time.toMillis(),
        minutes = body.minutes;
      check(
        Number.isInteger(minutes) && minutes >= 5 && minutes <= 1440,
        400,
        "Durata consentita da 5 a 1440 minuti",
      );
      const end = start + minutes * 60000;
      check(end > Date.now(), 400, "L’incontro è già finito");
      check(
        Array.isArray(body.guests) && body.guests.length <= 100,
        400,
        "Massimo 100 invitati",
      );
      const guests = [...new Set(body.guests.map(address))].filter(
        (e) => e !== me.email,
      );
      const user = db.prepare("SELECT 1 FROM users WHERE email=?");
      check(
        guests.every((email) => user.get(email)),
        400,
        "Seleziona solo utenti interni",
      );
      const id = old?.id ?? randomUUID(),
        version = old ? old.version + 1 : 0;
      const recipients = JSON.stringify(guests.sort());
      db.prepare(
        `INSERT INTO events(id,organizer,icon,title,start,local,minutes,zone,guests,version) VALUES(?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET icon=excluded.icon,title=excluded.title,start=excluded.start,local=excluded.local,
        minutes=excluded.minutes,zone=excluded.zone,guests=excluded.guests,version=excluded.version`,
      ).run(
        id,
        me.email,
        icon,
        title,
        start,
        local,
        minutes,
        zone,
        recipients,
        version,
      );
      if (old?.room) {
        if (start - leadTime > Date.now()) {
          db.prepare("DELETE FROM rooms WHERE id=?").run(old.room);
        } else {
          const changed = old.guests !== recipients;
          db.prepare(
            `UPDATE rooms SET name=?,icon=?,recipients=?,
            channel=CASE WHEN ? THEN ? ELSE channel END,version=version+? WHERE id=?`,
          ).run(
            title,
            icon,
            recipients,
            Number(changed),
            randomUUID(),
            Number(changed),
            old.room,
          );
        }
      } else if (start - leadTime <= Date.now()) activate(existing(id, me));
      return { id, start };
    });
    const event = cancel ? null : existing(result.id, me);
    push?.calendar(event, previous);
    if (event?.room && !previous?.room) push?.reminder(event, event.room);
    schedule();
    return result;
  }
  return {
    list,
    change,
    exportFile: (me, id) => calendarFile(origin, existing(id, me)),
    close: () => clearTimeout(timer),
  };
}
