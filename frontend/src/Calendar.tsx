import PeoplePicker from "./PeoplePicker";
import { useState } from "react";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Input,
} from "@avel/ui";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Trash2,
  Video,
} from "lucide-react";
import { icons, type User } from "./data";
import { request } from "./meetingApi";

import "./calendar.css";

type Draft = {
  id?: string;
  version?: number;
  title: string;
  icon: number;
  local: string;
  minutes: number;
  zone: string;
  guests: string[];
};
export type Appointment = Draft & {
  id: string;
  start: number;
  organizer: string;
  room: string | null;
};
type Props = {
  me: User;
  people: User[];
  events: Appointment[];
  refresh: () => Promise<void>;
  join: (id: string) => void;
};
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = Array.from(
  new Set([
    localZone,
    "Europe/Rome",
    "UTC",
    ...Intl.supportedValuesOf("timeZone"),
  ]),
);
const key = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString("it", { hour: "2-digit", minute: "2-digit" });

export default function Calendar({ me, people, events, refresh, join }: Props) {
  const [day, select] = useState(() => {
    const ms = Number(new URLSearchParams(location.search).get("calendar"));
    return ms > 0 && ms <= 8640000000000000 ? new Date(ms) : new Date();
  });
  const [draft, edit] = useState<Draft>();
  const [removing, remove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = people.filter((p) => p.email !== me.email);
  const year = day.getFullYear(),
    month = day.getMonth();
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const cells = Array.from(
    {
      length:
        Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7,
    },
    (_, i) => new Date(year, month, i + 1 - offset),
  );
  const today = new Date();
  const selected = key(day);
  const visible = events.filter((e) => key(new Date(e.start)) === selected);
  function open(event?: Appointment, cancel = false) {
    setError("");
    remove(cancel);
    const start = new Date(day);
    start.setHours(9, 0, 0, 0);
    if (start < today)
      start.setTime(Math.ceil((Date.now() + 60000) / 1800000) * 1800000);
    edit(
      event ?? {
        title: "",
        icon: [0, 2, 3, 4, 5, 1, 6, 7][visible.length % 8],
        local: key(start) + "T" + clock(start.getTime()),
        zone: localZone,
        minutes: 60,
        guests: [],
      },
    );
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await request<{ start?: number }>(
        "/events",
        removing ? "DELETE" : "POST",
        draft,
      );
      if (data.start) select(new Date(data.start));
      edit(undefined);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Salvataggio non riuscito");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="calendar">
      <div className="toolbar">
        <h2>Calendario</h2>
        <Button onClick={() => open()}>
          <Plus />
          Programma incontro
        </Button>
      </div>
      <div className="calendar-layout">
        <Card className="month">
          <div className="month-bar">
            <h3>
              {first.toLocaleDateString("it", {
                month: "long",
                year: "numeric",
              })}
            </h3>
            <Button variant="secondary" onClick={() => select(today)}>
              Oggi
            </Button>
            <Button
              variant="ghost"
              aria-label="Mese precedente"
              onClick={() => select(new Date(year, month - 1, 1))}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              aria-label="Mese successivo"
              onClick={() => select(new Date(year, month + 1, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
          <div className="days">
            {["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"].map((d) => (
              <small key={d}>{d}</small>
            ))}
            {cells.map((d) => {
              const date = key(d);
              const items = events.filter(
                (e) => key(new Date(e.start)) === date,
              );
              return (
                <button
                  key={date}
                  className={d.getMonth() !== month ? "outside" : ""}
                  aria-current={date === key(today) ? "date" : undefined}
                  aria-pressed={date === selected}
                  aria-label={
                    d.toLocaleDateString("it", { dateStyle: "full" }) +
                    ", incontri: " +
                    items.length
                  }
                  onClick={() => select(d)}
                >
                  <span>{d.getDate()}</span>
                  {!!items.length && (
                    <span
                      className="event-dots"
                      title={items
                        .map((e) => clock(e.start) + " " + e.title)
                        .join("\n")}
                    >
                      {items.slice(0, 4).map((e) => (
                        <i key={e.id} className={"event-dot c" + e.icon} />
                      ))}
                      {items.length > 4 && <em>+{items.length - 4}</em>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </Card>
        <div className="agenda">
          <h3>
            {day.toLocaleDateString("it", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </h3>
          <small>Orari in {localZone}</small>
          {!visible.length && (
            <Card className="empty-day">
              <CalendarDays />
              Nessun incontro in programma
            </Card>
          )}
          {visible.map((e) => {
            const own = e.organizer === me.email;
            const Icon = icons[e.icon];
            const opens = new Date(e.start - 600000);
            const end = e.start + e.minutes * 60000;
            return (
              <Card className="event" key={e.id}>
                <div className="event-heading">
                  <div className={"tile c" + e.icon}>
                    <Icon />
                  </div>
                  <div>
                    <strong>
                      {clock(e.start)} – {clock(end)} · {e.minutes} min
                    </strong>
                    <h3>{e.title}</h3>
                  </div>
                </div>
                <small>
                  {e.room
                    ? "Codice stanza · " + e.room
                    : end <= Date.now()
                      ? "Incontro concluso"
                      : "Apertura stanza · " +
                        (key(opens) !== selected
                          ? opens.toLocaleDateString("it") + " · "
                          : "") +
                        clock(opens.getTime())}
                </small>
                <small>
                  {own
                    ? "Organizzi tu · " + e.guests.length + " invitati"
                    : e.organizer}
                </small>
                {e.zone !== localZone && (
                  <small>
                    {e.local.replace("T", " ")} · {e.zone}
                  </small>
                )}
                <div className="event-tools">
                  {e.room && (
                    <Button onClick={() => join(e.room!)}>
                      <Video />
                      Entra
                    </Button>
                  )}
                  <a
                    aria-label="Scarica calendario ICS"
                    title="Scarica calendario ICS"
                    href={"/api/events/" + e.id + "/ics"}
                    download
                  >
                    <Download />
                  </a>
                  {own && (
                    <>
                      <Button
                        variant="ghost"
                        aria-label="Modifica incontro"
                        title="Modifica incontro"
                        onClick={() => open(e)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label="Annulla incontro"
                        title="Annulla incontro"
                        onClick={() => open(e, true)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </div>
      <Dialog
        open={!!draft}
        onOpenChange={(v) => {
          if (!v && !busy) edit(undefined);
        }}
      >
        {draft && (
          <DialogContent>
            <DialogTitle>
              {removing
                ? "Annullare l’incontro?"
                : draft.id
                  ? "Modifica incontro"
                  : "Programma incontro"}
            </DialogTitle>
            <DialogDescription>
              {removing
                ? draft.title +
                  " sarà rimosso dal calendario. Se la stanza è già aperta, verrà chiusa per tutti."
                : "La stanza privata sarà creata automaticamente 10 minuti prima dell’inizio."}
            </DialogDescription>
            <form
              className="fields schedule"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              {!removing && (
                <>
                  <label>
                    Titolo
                    <Input
                      required
                      maxLength={100}
                      value={draft.title}
                      onValueChange={(title) => edit({ ...draft, title })}
                    />
                  </label>
                  <div className="event-icons">
                    <strong>Icona e colore della stanza</strong>
                    <div className="choices">
                      {icons.map((Icon, i) => (
                        <button
                          key={i}
                          type="button"
                          className={"tile c" + i}
                          aria-label={"Icona " + (i + 1)}
                          aria-pressed={draft.icon === i}
                          onClick={() => edit({ ...draft, icon: i })}
                        >
                          <Icon />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="schedule-time">
                    <label>
                      Data e ora
                      <input
                        required
                        type="datetime-local"
                        value={draft.local}
                        onChange={(e) =>
                          edit({ ...draft, local: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Durata (min)
                      <input
                        required
                        type="number"
                        min={5}
                        max={1440}
                        value={draft.minutes || ""}
                        onChange={(e) =>
                          edit({ ...draft, minutes: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    Fuso orario
                    <select
                      value={draft.zone}
                      onChange={(e) => edit({ ...draft, zone: e.target.value })}
                    >
                      {zones.map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </select>
                  </label>
                  {!!options.length && (
                    <PeoplePicker
                      label="Invitati interni"
                      people={options}
                      value={draft.guests}
                      limit={100}
                      onChange={(guests) => edit({ ...draft, guests })}
                    />
                  )}
                  <small>
                    Solo tu e gli invitati interni vedrete l’incontro in
                    calendario e potrete entrare nella stanza.
                  </small>
                </>
              )}
              {error && <p role="alert">{error}</p>}
              <div className="actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => edit(undefined)}
                >
                  Indietro
                </Button>
                <Button
                  type="submit"
                  variant={removing ? "danger" : "primary"}
                  disabled={busy}
                >
                  {removing
                    ? "Annulla incontro"
                    : draft.id
                      ? "Salva modifiche"
                      : "Salva incontro"}
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
