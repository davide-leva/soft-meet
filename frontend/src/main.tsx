import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Button,
  Card,
  Input,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@avel/ui";
import {
  LayoutGrid,
  Users,
  ChevronDown,
  Plus,
  ArrowRight,
  Search,
  SlidersHorizontal,
  Ellipsis,
  Repeat,
  Clock3,
  Globe2,
  LockKeyhole,
  Link2,
  Video,
  LogOut,
  Trash2,
  Pencil,
  UserPlus,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@avel/ui/styles.css";
import "./style.css";
import { active, icons, initials, link, type Room, type User } from "./data";
import Meeting from "./Meeting";
import SelectField from "./SelectField";
import { request } from "./meetingApi";
type State = { me: User | null; people: User[]; rooms: Room[] };
type Panel =
  | "room"
  | "remove"
  | "password"
  | "account"
  | "user"
  | "join"
  | "login"
  | "missing"
  | "deleteUser"
  | "";
function App() {
  const [{ me, people, rooms: list }, setState] = useState<State>({
    me: null,
    people: [],
    rooms: [],
  });
  const email = me?.email;
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const sequence = useRef(0);
  async function refresh() {
    const seq = ++sequence.current;
    try {
      const data = await request<State>("/state");
      if (seq === sequence.current) {
        setState(data);
        setUnavailable(false);
      }
    } catch {
      if (seq === sequence.current) setUnavailable(true);
    }
  }
  async function submit(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await action();
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Operazione non riuscita");
    } finally {
      setBusy(false);
    }
  }
  const [team, setTeam] = useState(false);
  const [query, search] = useState("");
  const [filter, setFilter] = useState("Tutte");
  const [menu, toggle] = useState("");
  const [panel, show] = useState<Panel>("");
  const [draft, setDraft] = useState<Room>({
    id: "",
    name: "",
    icon: 0,
    public: false,
    expires: 0,
  });
  const [person, setPerson] = useState<User>({ email: "", name: "" });
  const [guest, setGuest] = useState("");
  const [invite, setInvite] = useState("");
  const [joined, enter] = useState(false);
  const [toast, say] = useState("");
  const [, tick] = useState(0);
  const current =
    list.find((r) => r.id === draft.id && active(r)) ??
    (panel === "join" && active(draft)
      ? draft.public && !me
        ? draft
        : { ...draft, denied: true, organizer: undefined }
      : undefined);
  const host = !!current?.public && !!me && current.organizer === email;
  const askName = current?.public && !host;
  const allowed =
    current &&
    (current.public || (!!me && !current.denied && current.organizer));
  const organizer = draft.organizer ?? email;
  const candidates = people.filter((u) => u.email !== organizer);
  const selected = candidates.filter((u) =>
    draft.recipients?.includes(u.email),
  );
  const needsRecipient =
    !draft.public && !!draft.recipients && !selected.length;
  const admin = me?.admin;
  async function openRoom(id: string) {
    setGuest("");
    setMessage("");
    try {
      const room = await request<Room>("/rooms/" + encodeURIComponent(id));
      setDraft(room);
      show("join");
    } catch {
      show("missing");
    }
  }
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      tick(Date.now());
      void refresh();
    }, 3000);
    function route() {
      enter(false);
      show("");
      if (location.hash) void openRoom(location.hash.slice(1));
    }
    if (location.hash) route();
    const close = () => toggle("");
    window.addEventListener("hashchange", route);
    window.addEventListener("click", close);
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", escape);
    return () => {
      clearInterval(timer);
      window.removeEventListener("hashchange", route);
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => say(""), 2400);
      return () => clearTimeout(t);
    }
  }, [toast]);
  function dismiss() {
    setMessage("");
    show("");
    enter(false);
    history.replaceState(null, "", location.pathname);
  }
  async function copy(r: Room) {
    try {
      await navigator.clipboard.writeText(link(r));
      say("Link copiato");
    } catch {
      prompt("Copia il link", link(r));
    }
  }
  const match = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const filtered = list.filter(
    (r) =>
      active(r) &&
      match(r.name) &&
      (filter === "Tutte" ||
        (filter === "Quotidiane" && !r.expires) ||
        (filter === "Temporanee" && r.expires > 0) ||
        (filter === "Pubbliche" && r.public) ||
        (filter === "Interne" && !r.public)),
  );
  const loginForm = (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        void submit(async () => {
          await request("/login", "POST", fields);
          setTeam(false);
          search("");
          if (panel === "join") {
            await refresh();
            await openRoom(draft.id);
          } else dismiss();
        });
      }}
    >
      <label>
        Email
        <Input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Password
        <Input
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <Button disabled={busy} type="submit">
        Accedi
      </Button>
    </form>
  );
  const joinForm = (
    <form
      className="join"
      onSubmit={(e) => {
        e.preventDefault();
        openRoom(invite.trim().split("#").pop()!.toLowerCase());
      }}
    >
      <Link2 />
      <Input
        aria-label="Link o codice"
        placeholder="Inserisci link o codice"
        value={invite}
        onValueChange={setInvite}
        required
      />
      <Button aria-label="Partecipa" variant="ghost" type="submit">
        <ArrowRight />
      </Button>
    </form>
  );
  if (joined && current && allowed)
    return (
      <Meeting
        key={current.id + ":" + String(current.version)}
        room={current}
        host={host}
        name={askName ? guest.trim() : me!.name}
        leave={dismiss}
      />
    );
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <svg viewBox="0 0 40 40">
              <rect width="40" height="40" rx="12" fill="currentColor" />
              <path
                fill="white"
                d="M8 15q0-3 3-3h10q3 0 3 3v10q0 3-3 3H11q-3 0-3-3zm18 2 5-3q1-1 1 1v10q0 2-1 1l-5-3Z"
              />
            </svg>
            SoftMeet
          </div>
          {me ? (
            <>
              <nav>
                {["Stanze", "Utenti"].map((t, i) => (
                  <button
                    key={t}
                    className={team === !!i ? "selected" : ""}
                    onClick={() => {
                      setTeam(!!i);
                      search("");
                    }}
                  >
                    {i ? <Users /> : <LayoutGrid />}
                    {t}
                  </button>
                ))}
              </nav>
              <button className="profile" onClick={() => show("account")}>
                <b>{initials(me.name)}</b>
                <span>{me.name}</span>
                <ChevronDown />
              </button>
            </>
          ) : (
            <Button onClick={() => show("login")}>Accedi</Button>
          )}
        </div>
      </header>
      <main className="wrap">
        {unavailable && (
          <p role="alert">
            Server non raggiungibile. Nuovo tentativo in corso…
          </p>
        )}
        {!team && (
          <section className="hero">
            <h1>
              {me
                ? "Ciao, " + me.name.split(" ")[0] + "!"
                : "Benvenuto su SoftMeet"}
            </h1>
            <p>
              {me
                ? "Crea una nuova stanza o partecipa a un meeting."
                : "Inserisci il link o il codice della stanza per partecipare."}
            </p>
            <div className="actions">
              {me && (
                <Button
                  onClick={() => {
                    setDraft({
                      name: "",
                      public: false,
                      expires: 0,
                      icon: 0,
                      id: "",
                    });
                    show("room");
                  }}
                >
                  <Plus />
                  Nuova stanza
                </Button>
              )}
              {joinForm}
            </div>
          </section>
        )}
        {me && (
          <>
            <div className="toolbar">
              <h2>{team ? "Utenti" : "Le tue stanze"}</h2>
              <div className="search">
                <Search />
                <Input
                  aria-label="Cerca"
                  placeholder={team ? "Cerca utenti..." : "Cerca stanze..."}
                  value={query}
                  onValueChange={search}
                />
              </div>
              {team ? (
                admin && (
                  <Button
                    onClick={() => {
                      setPerson({ email: "", name: "" });
                      show("user");
                    }}
                  >
                    <UserPlus />
                    Aggiungi utente
                  </Button>
                )
              ) : (
                <div className="relative">
                  <Button
                    variant="secondary"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(menu === "filter" ? "" : "filter");
                    }}
                  >
                    <SlidersHorizontal />
                    {filter === "Tutte" ? "Filtri" : filter}
                    <ChevronDown />
                  </Button>
                  {menu === "filter" && (
                    <div className="menu">
                      {[
                        "Tutte",
                        "Quotidiane",
                        "Temporanee",
                        "Pubbliche",
                        "Interne",
                      ].map((f) => (
                        <button
                          className={filter === f ? "selected" : ""}
                          key={f}
                          onClick={() => setFilter(f)}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            {team ? (
              <Card>
                {people
                  .filter((u) => match(u.name + " " + u.email))
                  .map((u) => (
                    <div className="row" key={u.email}>
                      <b>{initials(u.name)}</b>
                      <div>
                        {u.name}
                        <small>{u.email}</small>
                      </div>
                      {u.admin
                        ? "Admin"
                        : admin && (
                            <Button
                              variant="ghost"
                              aria-label="Rimuovi utente"
                              onClick={() => {
                                setPerson(u);
                                show("deleteUser");
                              }}
                            >
                              <Trash2 />
                            </Button>
                          )}
                    </div>
                  ))}
                {!people.some((u) => match(u.name + " " + u.email)) && (
                  <p>Nessun utente trovato</p>
                )}
              </Card>
            ) : (
              <div className="grid">
                {filtered.map((r) => {
                  const Icon = icons[r.icon];
                  return (
                    <Card className="room" key={r.id}>
                      <div className="top">
                        <div className={"tile c" + r.icon}>
                          <Icon />
                        </div>
                        {r.organizer === email && (
                          <div className="relative">
                            <Button
                              variant="ghost"
                              aria-label={"Opzioni " + r.name}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle(menu === r.id ? "" : r.id);
                              }}
                            >
                              <Ellipsis />
                            </Button>
                            {menu === r.id && (
                              <div className="menu">
                                <button
                                  onClick={() => {
                                    setDraft(r);
                                    show("room");
                                  }}
                                >
                                  <Pencil />
                                  Modifica
                                </button>
                                <button
                                  onClick={() => {
                                    setDraft(r);
                                    show("remove");
                                  }}
                                >
                                  <Trash2 />
                                  Elimina
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      <h3>{r.name}</h3>
                      <div className="meta">
                        {r.expires ? (
                          <span
                            title={
                              "Scade il " +
                              new Date(r.expires).toLocaleString("it")
                            }
                          >
                            <Clock3 />
                            Temporanea
                          </span>
                        ) : (
                          <span>
                            <Repeat />
                            Quotidiana
                          </span>
                        )}
                        <i />
                        {r.public ? (
                          <span>
                            <Globe2 />
                            Pubblica
                          </span>
                        ) : (
                          <span>
                            <LockKeyhole />
                            {r.restricted ? "Su invito" : "Interna"}
                          </span>
                        )}
                      </div>
                      <footer>
                        <Button variant="ghost" onClick={() => copy(r)}>
                          <Link2 />
                          Copia link
                        </Button>
                        <Button className="go" onClick={() => openRoom(r.id)}>
                          <Video />
                          Entra
                        </Button>
                      </footer>
                    </Card>
                  );
                })}
              </div>
            )}
            {!team && !filtered.length && <p>Nessuna stanza trovata.</p>}
          </>
        )}
      </main>
      <Dialog
        open={!!panel || joined}
        onOpenChange={(v) => {
          if (!v) dismiss();
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>
            {
              {
                room: draft.id ? "Modifica stanza" : "Nuova stanza",
                remove: "Elimina stanza",
                user: "Aggiungi utente",
                deleteUser: "Rimuovi utente",
                join: allowed
                  ? current?.name
                  : current
                    ? "Accesso alla stanza"
                    : "Stanza non disponibile",
                account: me?.name,
                password: "Cambia password",
                login: "Accedi",
                missing: "Stanza non trovata",
                "": "",
              }[panel]
            }
          </DialogTitle>
          {panel === "account" && (
            <>
              <p>{me?.email}</p>
              <Button onClick={() => show("password")}>Cambia password</Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  submit(async () => {
                    await request("/logout", "POST", {});
                    setTeam(false);
                    search("");
                    dismiss();
                  })
                }
              >
                <LogOut />
                Esci
              </Button>
            </>
          )}
          {panel === "password" && me && (
            <form
              className="fields"
              onSubmit={(event) => {
                event.preventDefault();
                const fields = Object.fromEntries(
                  new FormData(event.currentTarget),
                );
                void submit(async () => {
                  await request("/password", "POST", fields);
                  dismiss();
                  say("Password aggiornata");
                });
              }}
            >
              <label>
                Password attuale
                <Input
                  type="password"
                  name="current"
                  required
                  autoComplete="current-password"
                />
              </label>
              <label>
                Nuova password
                <Input
                  type="password"
                  name="next"
                  required
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={256}
                  placeholder="Almeno 12 caratteri"
                />
              </label>
              <Button disabled={busy} type="submit">
                Salva password
              </Button>
            </form>
          )}
          {panel === "login" && loginForm}
          {(panel === "missing" || (panel === "join" && !current)) && (
            <p>
              Controlla il codice. La stanza potrebbe essere scaduta o
              eliminata.
            </p>
          )}
          {panel === "join" &&
            current &&
            (allowed ? (
              <form
                className="fields"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (askName ? guest.trim() : me) enter(true);
                }}
              >
                <p>
                  {current.public ? "Pubblica" : "Interna"} · Codice{" "}
                  {current.id}
                  {current.expires
                    ? " · Scade il " +
                      new Date(current.expires).toLocaleString("it")
                    : ""}
                </p>
                {!askName && me ? (
                  <span>Partecipi come {me.name}</span>
                ) : (
                  <label>
                    Il tuo nome
                    <Input
                      required
                      maxLength={60}
                      pattern=".*\S.*"
                      value={guest}
                      onValueChange={setGuest}
                    />
                    <small>
                      Il creatore vedrà questo nome e deciderà se ammetterti.
                    </small>
                  </label>
                )}
                <small>
                  Microfono e videocamera saranno disattivati all’ingresso.
                </small>
                <Button type="submit">
                  <Video />
                  {askName ? "Chiedi di entrare" : "Entra nella stanza"}
                </Button>
              </form>
            ) : me ? (
              <p>Non sei tra i destinatari di questa riunione.</p>
            ) : (
              <>
                <p>Questa stanza è riservata agli utenti interni.</p>
                {loginForm}
              </>
            ))}
          {panel === "remove" &&
            me &&
            current &&
            (!current.organizer || current.organizer === email) && (
              <>
                <p>Vuoi eliminare la stanza “{draft.name}”?</p>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() =>
                    submit(async () => {
                      await request("/rooms/" + current.id, "DELETE", {});
                      dismiss();
                    })
                  }
                >
                  Elimina
                </Button>
              </>
            )}
          {panel === "deleteUser" && admin && (
            <>
              <p>Rimuovere {person.name}?</p>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() =>
                  submit(async () => {
                    await request("/users", "DELETE", { email: person.email });
                    dismiss();
                  })
                }
              >
                Rimuovi
              </Button>
            </>
          )}
          {panel === "user" && admin && (
            <form
              className="fields"
              onSubmit={(e) => {
                e.preventDefault();
                const password = new FormData(e.currentTarget).get("password");
                void submit(async () => {
                  await request("/users", "POST", { ...person, password });
                  dismiss();
                  search("");
                });
              }}
            >
              <label>
                Nome e cognome
                <Input
                  required
                  pattern=".*\S.*"
                  maxLength={60}
                  value={person.name}
                  onValueChange={(name) => setPerson({ ...person, name })}
                />
              </label>
              <label>
                Email
                <Input
                  required
                  type="email"
                  value={person.email}
                  onValueChange={(email) =>
                    setPerson({ ...person, email: email.toLowerCase() })
                  }
                />
              </label>
              {people.some((u) => u.email === person.email) &&
                "Email già presente"}
              <label>
                Password iniziale
                <Input
                  type="password"
                  name="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={256}
                  placeholder="Almeno 12 caratteri"
                  required
                />
              </label>
              <Button disabled={busy} type="submit">
                Aggiungi
              </Button>
            </form>
          )}
          {panel === "room" && me && (
            <form
              className="fields"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!draft.name.trim() || needsRecipient) return;
                if (
                  draft.id &&
                  (!current ||
                    (current.organizer && current.organizer !== email))
                )
                  return;
                const r = {
                  ...draft,
                  organizer,
                  recipients:
                    draft.public || !draft.recipients
                      ? undefined
                      : selected.map((u) => u.email),
                  name: draft.name.trim(),
                  id: draft.id,
                };
                if (!active(r)) {
                  say("Seleziona una nuova durata");
                  return;
                }
                await submit(async () => {
                  await request("/rooms", "POST", r);
                  search("");
                  setFilter("Tutte");
                  dismiss();
                });
              }}
            >
              <label>
                Nome stanza
                <Input
                  required
                  pattern=".*\S.*"
                  placeholder="Es. Riunione di team"
                  maxLength={55}
                  value={draft.name}
                  onValueChange={(name) => setDraft({ ...draft, name })}
                />
              </label>
              Icona
              <div className="choices">
                {icons.map((Icon, i) => (
                  <button
                    type="button"
                    aria-label={"Icona " + (i + 1)}
                    key={i}
                    className={"tile c" + i}
                    aria-pressed={i === draft.icon}
                    onClick={() => setDraft({ ...draft, icon: i })}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
              <SelectField
                label="Tipo di stanza"
                value={draft.expires ? "temp" : "daily"}
                options={[
                  ["daily", "Quotidiana · link permanente"],
                  ["temp", "Temporanea"],
                ]}
                onChange={(value) =>
                  setDraft({
                    ...draft,
                    expires: value === "temp" ? Date.now() + 3600000 : 0,
                  })
                }
              />
              {!!draft.expires && (
                <SelectField
                  label="Scadenza"
                  value=""
                  placeholder={new Date(draft.expires).toLocaleString("it")}
                  options={[15, 30, 60, 120, 240, 1440].map((m) => [
                    String(m),
                    "Tra " + (m < 60 ? m + " minuti" : m / 60 + " h"),
                  ])}
                  onChange={(value) =>
                    setDraft({
                      ...draft,
                      expires: Date.now() + Number(value) * 60000,
                    })
                  }
                />
              )}
              <SelectField
                label="Accesso"
                value={String(draft.public)}
                options={[
                  ["false", "Interna · solo utenti registrati"],
                  ["true", "Pubblica · ingresso su approvazione"],
                ]}
                onChange={(value) =>
                  setDraft({ ...draft, public: value === "true" })
                }
              />
              {!draft.public && (
                <>
                  <SelectField
                    label="Destinatari"
                    value={draft.recipients ? "selected" : "all"}
                    options={[
                      ["all", "Tutti gli utenti interni"],
                      ["selected", "Solo utenti selezionati"],
                    ]}
                    onChange={(value) =>
                      setDraft({
                        ...draft,
                        recipients: value === "all" ? undefined : [],
                      })
                    }
                  />
                  {draft.recipients && (
                    <div>
                      <div className="recipients">
                        {candidates.map((u) => (
                          <label key={u.email}>
                            <input
                              type="checkbox"
                              checked={selected.includes(u)}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  recipients: e.target.checked
                                    ? [...draft.recipients!, u.email]
                                    : draft.recipients!.filter(
                                        (id) => id !== u.email,
                                      ),
                                })
                              }
                            />
                            <span>
                              {u.name}
                              <small>{u.email}</small>
                            </span>
                          </label>
                        ))}
                      </div>
                      <small>
                        {!candidates.length
                          ? "Serve un altro profilo. L’amministratore può aggiungerlo in Utenti."
                          : needsRecipient
                            ? "Seleziona almeno un destinatario."
                            : "Destinatari selezionati: " +
                              selected.length}{" "}
                        Come organizzatore hai sempre accesso.
                      </small>
                    </div>
                  )}
                </>
              )}
              <Button type="submit" disabled={busy || needsRecipient}>
                {draft.id ? "Salva modifiche" : "Crea stanza"}
              </Button>
            </form>
          )}
          {message && <p role="alert">{message}</p>}
        </DialogContent>
      </Dialog>
      {toast && <div role="status">{toast}</div>}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
