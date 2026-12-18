import { useState, useEffect } from "react";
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
import {
  users,
  rooms,
  active,
  owner,
  icons,
  initials,
  link,
  code,
  type Room,
  type User,
} from "./data";
import Meeting from "./Meeting";

function useLocal<T>(key: string, initial: T) {
  const [value, set] = useState<T>(
    () => JSON.parse(localStorage.getItem(key) ?? "null") ?? initial,
  );
  useEffect(() => {
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify(value));
    function sync(e: StorageEvent) {
      if (e.key === key && e.newValue) set(JSON.parse(e.newValue));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  return [
    value,
    (v: T) => {
      localStorage.setItem(key, JSON.stringify(v));
      set(v);
    },
  ] as const;
}
type Panel =
  | "room"
  | "remove"
  | "account"
  | "user"
  | "join"
  | "login"
  | "missing"
  | "deleteUser"
  | "";
function App() {
  const [list, save] = useLocal("softmeet.rooms", rooms);
  const [people, setPeople] = useLocal("softmeet.users", users);
  const [email, setEmail] = useState(
    sessionStorage.getItem("softmeet.id") ?? (location.hash ? "" : owner),
  );
  const me = people.find((u) => u.email === email);
  const [team, setTeam] = useState(false);
  const [query, search] = useState("");
  const [filter, setFilter] = useState("Tutte");
  const [menu, toggle] = useState("");
  const [panel, show] = useState<Panel>("");
  const [draft, setDraft] = useState<Room>(rooms[0]);
  const [person, setPerson] = useState<User>(users[0]);
  const [guest, setGuest] = useState("");
  const [invite, setInvite] = useState("");
  const [joined, enter] = useState(false);
  const [toast, say] = useState("");
  const [, tick] = useState(0);
  const current = list.find((r) => r.id === draft.id && active(r));
  const allowed = !!me || current?.public;
  const admin = me?.email === owner;
  function openRoom(id: string) {
    const found = list.find((r) => r.id === id && active(r));
    if (!found) {
      show("missing");
      return;
    }
    setDraft(found);
    show("join");
  }
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    function route() {
      enter(false);
      show("");
      if (location.hash) {
        const latest: Room[] = JSON.parse(
          localStorage.getItem("softmeet.rooms") || "[]",
        );
        const room = latest.find(
          (r) => r.id === location.hash.slice(1) && active(r),
        );
        if (room) {
          setDraft(room);
          show("join");
        } else show("missing");
      }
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
    show("");
    enter(false);
    history.replaceState(null, "", location.pathname);
  }
  function login(id: string) {
    sessionStorage.setItem("softmeet.id", id);
    setEmail(id);
    setTeam(false);
    search("");
    if (panel !== "join") dismiss();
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
    <div className="fields">
      <p>Seleziona un profilo locale per accedere alla demo.</p>
      {people.map((u) => (
        <Button
          variant="secondary"
          key={u.email}
          onClick={() => login(u.email)}
        >
          {u.name}
        </Button>
      ))}
    </div>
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
    return <Meeting room={current} name={me?.name || guest} leave={dismiss} />;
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
                      {u.email === owner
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
                            Interna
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
                join: current?.name || "Stanza non disponibile",
                account: me?.name,
                login: "Accedi",
                missing: "Stanza non trovata",
                "": "",
              }[panel]
            }
          </DialogTitle>
          {panel === "account" && (
            <>
              <p>{me?.email}</p>
              <Button variant="secondary" onClick={() => login("")}>
                <LogOut />
                Esci
              </Button>
            </>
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
                  if (me || guest.trim()) enter(true);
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
                {me ? (
                  <span>Partecipi come {me.name}</span>
                ) : (
                  <label>
                    Il tuo nome
                    <Input
                      required
                      maxLength={50}
                      pattern=".*\S.*"
                      value={guest}
                      onValueChange={setGuest}
                    />
                  </label>
                )}
                <small>
                  Microfono e videocamera saranno disattivati all’ingresso.
                </small>
                <Button type="submit">
                  <Video />
                  Entra nella stanza
                </Button>
              </form>
            ) : (
              <>
                <p>Questa stanza è riservata agli utenti interni.</p>
                {loginForm}
              </>
            ))}
          {panel === "remove" && (
            <>
              <p>Vuoi eliminare la stanza “{draft.name}”?</p>
              <Button
                variant="danger"
                onClick={() => {
                  save(list.filter((r) => r.id !== draft.id));
                  dismiss();
                }}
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
                onClick={() => {
                  setPeople(people.filter((u) => u.email !== person.email));
                  dismiss();
                }}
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
                if (
                  person.name.trim() &&
                  !people.some((u) => u.email === person.email)
                ) {
                  setPeople([
                    ...people,
                    { ...person, name: person.name.trim() },
                  ]);
                  dismiss();
                  search("");
                }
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
              <Button type="submit">Aggiungi</Button>
            </form>
          )}
          {panel === "room" && me && (
            <form
              className="fields"
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.name.trim()) return;
                const r = {
                  ...draft,
                  name: draft.name.trim(),
                  id: draft.id || code(),
                };
                if (!active(r)) {
                  say("Seleziona una nuova durata");
                  return;
                }
                save(
                  draft.id
                    ? list.map((x) => (x.id === r.id ? r : x))
                    : [r, ...list],
                );
                search("");
                setFilter("Tutte");
                dismiss();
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
              <label>
                Tipo di stanza
                <select
                  value={draft.expires ? "temp" : "daily"}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      expires:
                        e.target.value === "temp" ? Date.now() + 3600000 : 0,
                    })
                  }
                >
                  <option value="daily">Quotidiana · link permanente</option>
                  <option value="temp">Temporanea</option>
                </select>
              </label>
              {!!draft.expires && (
                <label>
                  Scadenza
                  <select
                    value=""
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        expires: Date.now() + Number(e.target.value) * 60000,
                      })
                    }
                  >
                    <option value="" disabled>
                      {new Date(draft.expires).toLocaleString("it")}
                    </option>
                    {[15, 30, 60, 120, 240, 1440].map((m) => (
                      <option key={m} value={m}>
                        Tra {m < 60 ? m + " minuti" : m / 60 + " h"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Accesso
                <select
                  value={String(draft.public)}
                  onChange={(e) =>
                    setDraft({ ...draft, public: e.target.value === "true" })
                  }
                >
                  <option value="false">
                    Interna · solo utenti registrati
                  </option>
                  <option value="true">
                    Pubblica · chiunque abbia il link
                  </option>
                </select>
              </label>
              <Button type="submit">
                {draft.id ? "Salva modifiche" : "Crea stanza"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {toast && <div role="status">{toast}</div>}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
