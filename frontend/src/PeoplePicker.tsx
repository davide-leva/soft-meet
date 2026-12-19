import { useId, useMemo, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@avel/ui";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { initials, type User } from "./data";
import "./peoplePicker.css";

type Props = {
  label: string;
  people: User[];
  value: string[];
  limit: number;
  onChange: (emails: string[]) => void;
};

const pageSize = 25;
const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function PeoplePicker({
  label,
  people,
  value,
  limit,
  onChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(new Set<string>());
  const [query, search] = useState("");
  const [onlySelected, filter] = useState(false);
  const [index, move] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const byEmail = useMemo(
    () => new Map(people.map((person) => [person.email, person])),
    [people],
  );
  const selected = value.filter((email) => byEmail.has(email));
  const directory = useMemo(
    () =>
      open
        ? people.map((person) => ({
            ...person,
            searchText: normalize(person.name + " " + person.email),
          }))
        : [],
    [open, people],
  );
  const results = useMemo(() => {
    const terms = normalize(query).trim().split(/\s+/);
    return directory.filter(
      (person) =>
        (!onlySelected || pending.has(person.email)) &&
        terms.every((term) => person.searchText.includes(term)),
    );
  }, [directory, query, onlySelected, pending]);
  const active = Math.min(index, results.length - 1);
  const offset = Math.max(0, Math.floor(active / pageSize) * pageSize);
  const page = results.slice(offset, offset + pageSize);
  const remaining = useMemo(
    () => results.filter((p) => !pending.has(p.email)),
    [results, pending],
  );
  const full = pending.size >= limit;

  function reset() {
    move(0);
    if (list.current) list.current.scrollTop = 0;
  }
  function toggle(email: string) {
    const next = new Set(pending);
    if (!next.delete(email) && next.size < limit) next.add(email);
    setPending(next);
    input.current?.focus({ preventScroll: true });
  }
  function navigate(next: number) {
    const position = Math.max(0, Math.min(next, results.length - 1));
    move(position);
    input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() =>
      document
        .getElementById(id + "-" + position)
        ?.scrollIntoView({ block: "nearest" }),
    );
  }

  return (
    <div className="people-picker">
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (v) {
            setPending(new Set(selected));
            search("");
            filter(false);
            reset();
          }
          setOpen(v);
        }}
      >
        <DialogTrigger asChild>
          <button
            className="people-trigger"
            type="button"
            disabled={!people.length}
            aria-label={label}
          >
            <UserPlus />
            {label}
            <span>
              {selected.length ? selected.length + " / " + limit : "Seleziona"}
            </span>
          </button>
        </DialogTrigger>
        <DialogContent className="people-dialog" aria-describedby={undefined}>
          <DialogTitle>{label}</DialogTitle>
          <div className="people-search">
            <Search />
            <input
              ref={input}
              role="combobox"
              aria-label="Cerca per nome o email"
              placeholder="Cerca per nome o email"
              autoComplete="off"
              aria-expanded="true"
              aria-controls={id}
              aria-autocomplete="list"
              aria-activedescendant={
                active >= 0 ? id + "-" + active : undefined
              }
              value={query}
              onChange={(e) => {
                search(e.target.value);
                reset();
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  navigate(active + (e.key === "ArrowDown" ? 1 : -1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (results[active]) toggle(results[active].email);
                }
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="Cancella ricerca"
                onClick={() => {
                  search("");
                  reset();
                  input.current?.focus();
                }}
              >
                <X />
              </button>
            )}
          </div>
          <div className="people-filters">
            <button
              type="button"
              aria-pressed={!onlySelected}
              onClick={() => {
                filter(false);
                reset();
              }}
            >
              Tutti
            </button>
            <button
              type="button"
              aria-pressed={onlySelected}
              onClick={() => {
                filter(true);
                reset();
              }}
            >
              Selezionati · {pending.size}
            </button>
            {onlySelected ? (
              <button
                type="button"
                disabled={!results.length}
                onClick={() => {
                  const next = new Set(pending);
                  results.forEach((p) => next.delete(p.email));
                  setPending(next);
                  reset();
                }}
              >
                {query.trim() ? "Rimuovi risultati" : "Svuota"}
              </button>
            ) : (
              remaining.length > 0 &&
              remaining.length + pending.size <= limit && (
                <button
                  type="button"
                  onClick={() =>
                    setPending(
                      new Set([...pending, ...remaining.map((p) => p.email)]),
                    )
                  }
                >
                  Aggiungi {remaining.length}
                </button>
              )
            )}
          </div>
          <div
            className="people-list"
            ref={list}
            role="listbox"
            aria-label={label}
            aria-multiselectable="true"
            id={id}
          >
            {page.map((p, i) => {
              const checked = pending.has(p.email);
              return (
                <div
                  key={p.email}
                  id={id + "-" + (offset + i)}
                  role="option"
                  aria-selected={checked}
                  aria-disabled={full && !checked}
                  aria-setsize={results.length}
                  aria-posinset={offset + i + 1}
                  data-active={active === offset + i}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    move(offset + i);
                    toggle(p.email);
                  }}
                >
                  <span
                    className={
                      "person-avatar c" +
                      (Array.from(p.email).reduce(
                        (sum, c) => sum + c.charCodeAt(0),
                        0,
                      ) %
                        6)
                    }
                    aria-hidden
                  >
                    {initials(p.name)}
                  </span>
                  <div>
                    <strong>{p.name}</strong>
                    <small>{p.email}</small>
                  </div>
                  {checked && <Check />}
                </div>
              );
            })}
            {!page.length && (
              <div className="people-empty">
                {query.trim()
                  ? "Nessun risultato"
                  : "Nessuna persona selezionata"}
              </div>
            )}
          </div>
          <div className="people-count" aria-live="polite">
            {full
              ? "Limite di " + limit + " raggiunto"
              : results.length > pageSize
                ? offset +
                  1 +
                  "–" +
                  (offset + page.length) +
                  " di " +
                  results.length
                : results.length === 1
                  ? "1 persona"
                  : results.length + " persone"}
            {results.length > pageSize && (
              <>
                <button
                  type="button"
                  aria-label="Pagina precedente"
                  disabled={!offset}
                  onClick={() => navigate(offset - pageSize)}
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  aria-label="Pagina successiva"
                  disabled={offset + pageSize >= results.length}
                  onClick={() => navigate(offset + pageSize)}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
          <div className="people-actions">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Annulla
            </Button>
            <Button
              onClick={() => {
                onChange([...pending].filter((e) => byEmail.has(e)));
                setOpen(false);
              }}
            >
              Conferma · {pending.size}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {!!selected.length && (
        <div className="people-chips">
          {selected.slice(0, 3).map((email) => (
            <button
              type="button"
              title={email}
              key={email}
              aria-label={"Rimuovi " + email}
              onClick={() => onChange(selected.filter((e) => e !== email))}
            >
              <span>{byEmail.get(email)?.name}</span>
              <X />
            </button>
          ))}
          {selected.length > 3 && <span>+{selected.length - 3}</span>}
        </div>
      )}
    </div>
  );
}
