import { useCallback, useEffect, useState } from "react";
import {
  LiveKitRoom,
  VideoConference,
  useParticipants,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { Button } from "@avel/ui";
import type { Devices } from "./PreJoin";
import type { Room } from "./data";
import { api } from "./meetingApi";

type Access = { url: string; token: string };
type Request = { requestId: string; name: string };

function Moderation({ room }: { room: Room }) {
  const [pending, setPending] = useState<Request[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let stopped = false;
    let timer: number;
    async function refresh() {
      try {
        const response = await api("list", room.id);
        if (!stopped) {
          setPending(response.pending);
          setError("");
        }
      } catch {
        if (!stopped)
          setError(
            "Impossibile aggiornare le richieste. Nuovo tentativo in corso…",
          );
      }
      if (!stopped) timer = window.setTimeout(refresh, 1200);
    }
    refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [room.id]);
  async function decide(requestId: string, decision: "accepted" | "rejected") {
    try {
      const result = await api("decide", room.id, { requestId, decision });
      setPending(result.pending);
    } catch {
      setError("Richiesta non disponibile. Riprova.");
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!!pending.length && (
        <aside aria-label="Richieste di ingresso" aria-live="polite">
          {pending.map(({ requestId, name }) => (
            <div className="admission" key={requestId}>
              <span>
                <strong>{name}</strong> chiede di entrare
              </span>
              <Button
                variant="secondary"
                onClick={() => decide(requestId, "rejected")}
              >
                Rifiuta
              </Button>
              <Button onClick={() => decide(requestId, "accepted")}>
                Ammetti
              </Button>
            </div>
          ))}
        </aside>
      )}
    </>
  );
}

function Conference({ room, host }: { room: Room; host: boolean }) {
  const participants = useParticipants();
  return (
    <>
      <h2>
        {room.name} · {participants.length}
      </h2>
      {host && <Moderation room={room} />}
      <VideoConference />
    </>
  );
}

export default function Meeting({
  room,
  name,
  devices,
  host,
  leave,
}: {
  room: Room;
  name: string;
  devices: Devices;
  host: boolean;
  leave: () => void;
}) {
  const [access, setAccess] = useState<Access>();
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [rejected, setRejected] = useState(false);
  const connectionError = useCallback(
    () =>
      setError(
        "Connessione a LiveKit non riuscita. Controlla la rete e riprova.",
      ),
    [],
  );
  const waiting = room.public && !host;
  useEffect(() => {
    if (!access || connected || error) return;
    const timer = window.setTimeout(connectionError, 15000);
    return () => clearTimeout(timer);
  }, [access, connected, error, connectionError]);
  useEffect(() => {
    let stopped = false;
    let ticket: string | undefined;
    let timer: number;
    function cancel() {
      if (ticket) void api("cancel", room.id, { ticket }).catch(() => {});
    }
    async function join() {
      try {
        if (stopped) return;
        if (waiting && !ticket) {
          ticket = (await api("request", room.id, { name })).ticket;
          if (stopped) {
            cancel();
            return;
          }
        }
        const data = waiting
          ? await api("poll", room.id, { ticket })
          : await api(host ? "host" : "internal", room.id);
        if (stopped) return;
        if (data.status === "waiting") {
          timer = window.setTimeout(join, 1000);
          return;
        }
        ticket = undefined;
        if (data.status === "rejected") {
          setRejected(true);
          setError(name + ", il creatore ha rifiutato la tua richiesta.");
        } else setAccess(data);
      } catch {
        if (!stopped)
          setError(
            "Impossibile entrare. Verifica che la stanza sia disponibile e riprova.",
          );
      }
    }
    join();
    window.addEventListener("pagehide", cancel);
    return () => {
      stopped = true;
      clearTimeout(timer);
      cancel();
      window.removeEventListener("pagehide", cancel);
    };
  }, [room.id, host, waiting, name, attempt]);
  if (error || !access)
    return (
      <section className="lobby">
        <h2>{room.name}</h2>
        <p aria-live="polite">
          {error ||
            (waiting
              ? name + ", attendi che il creatore ti ammetta nella riunione."
              : "Connessione in corso…")}
        </p>
        <div className="actions">
          <Button variant="secondary" onClick={leave}>
            {error ? "Chiudi" : "Annulla"}
          </Button>
          {error && !rejected && (
            <Button
              onClick={() => {
                setAccess(undefined);
                setConnected(false);
                setError("");
                setAttempt((n) => n + 1);
              }}
            >
              {waiting ? "Richiedi accesso" : "Riprova"}
            </Button>
          )}
        </div>
      </section>
    );
  return (
    <LiveKitRoom
      className="meeting"
      data-lk-theme="default"
      token={access.token}
      serverUrl={access.url}
      audio={devices.audio}
      video={devices.video}
      onDisconnected={connected ? leave : connectionError}
      onConnected={() => setConnected(true)}
      onError={connectionError}
    >
      {connected ? (
        <Conference room={room} host={host} />
      ) : (
        <div className="lobby">
          <p>Connessione in corso…</p>
          <Button variant="secondary" onClick={leave}>
            Annulla
          </Button>
        </div>
      )}
    </LiveKitRoom>
  );
}
