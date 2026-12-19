import { useCallback, useEffect, useState, useRef } from "react";
import { DisconnectReason } from "livekit-client";
import { LiveKitRoom, useRoomContext } from "@livekit/components-react";
import "@livekit/components-styles";
import Conference from "./Conference";
import { Button } from "@avel/ui";
import type { Devices } from "./PreJoin";
import type { Room } from "./data";
import { backgroundAlert } from "./PushSettings";
import { playNotification, closeAudio, save } from "./preferences";
import { api } from "./meetingApi";

type Access = { url: string; token: string; moderatorKey?: string };
type Request = { requestId: string; name: string };

function Moderation({
  room,
  moderatorKey,
}: {
  room: Room;
  moderatorKey: string;
}) {
  const rtc = useRoomContext();
  const seen = useRef(new Set<string>());
  const [pending, setPending] = useState<Request[]>([]);
  const [error, setError] = useState("");

  function update(requests: Request[]) {
    if (requests.some((r) => !seen.current.has(r.requestId))) {
      playNotification("request");
      if (!rtc.localParticipant.identity.startsWith("owner:"))
        void backgroundAlert("waiting", room.id);
    }
    seen.current = new Set(requests.map((r) => r.requestId));
    setPending(requests);
  }
  useEffect(() => {
    let stopped = false;
    let timer: number;
    async function refresh() {
      try {
        const response = await api("list", room.id, { moderatorKey });
        if (!stopped) {
          update(response.pending);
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
  }, [room.id, moderatorKey]);
  async function decide(requestId: string, decision: "accepted" | "rejected") {
    try {
      const result = await api("decide", room.id, {
        moderatorKey,
        requestId,
        decision,
      });
      update(result.pending);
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

export default function Meeting({
  room,
  name,
  devices,
  guest,
  leave,
}: {
  room: Room;
  name: string;
  devices: Devices;
  guest: boolean;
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
  const waiting = guest;
  useEffect(() => closeAudio, []);
  const ended = useCallback(() => {
    setRejected(true);
    setError("La riunione è terminata per tutti.");
  }, []);
  useEffect(() => {
    if (!access || connected || error) return;
    const timer = window.setTimeout(connectionError, 15000);
    return () => clearTimeout(timer);
  }, [access, connected, error, connectionError]);
  useEffect(() => {
    let stopped = false;
    let ticket: string | undefined;
    let meetingId: string | undefined;
    let timer: number;
    function cancel() {
      if (ticket) void api("cancel", room.id, { ticket }).catch(() => {});
    }
    async function join() {
      try {
        if (stopped) return;
        if (waiting && !ticket) {
          ({ ticket, meetingId } = await api("request", room.id, { name }));
          if (stopped) {
            cancel();
            return;
          }
        }
        const data = waiting
          ? await api("poll", room.id, { ticket, meetingId })
          : await api(room.public ? "host" : "internal", room.id);
        if (stopped) return;
        if (data.status === "waiting") {
          timer = window.setTimeout(join, 1000);
          return;
        }
        ticket = undefined;
        if (data.status === "ended") ended();
        else if (data.status === "rejected") {
          setRejected(true);
          setError(name + ", un co-host ha rifiutato la tua richiesta.");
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
  }, [room.id, room.public, waiting, name, attempt, ended]);
  if (error || !access)
    return (
      <section className="lobby">
        <h2>{room.name}</h2>
        <p aria-live="polite">
          {error ||
            (waiting
              ? name + ", attendi che un co-host ti ammetta nella riunione."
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
      onDisconnected={(reason) => {
        if (
          reason === DisconnectReason.ROOM_DELETED ||
          reason === DisconnectReason.ROOM_CLOSED
        )
          ended();
        else if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
          setRejected(true);
          setError(
            "Sei stato rimosso dalla riunione. " +
              (waiting
                ? "Per rientrare devi chiedere nuovamente l’accesso."
                : "Puoi rientrare se hai ancora accesso alla stanza."),
          );
        } else if (connected) leave();
        else connectionError();
      }}
      onConnected={() => {
        if (guest) save("guestName", name);
        else if (access.moderatorKey)
          void api("arrived", room.id, {
            moderatorKey: access.moderatorKey,
          }).catch(() => {});
        setConnected(true);
      }}
      onError={connectionError}
    >
      {connected ? (
        <Conference room={room} moderatorKey={access.moderatorKey}>
          {room.public && access.moderatorKey && (
            <Moderation room={room} moderatorKey={access.moderatorKey} />
          )}
        </Conference>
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
