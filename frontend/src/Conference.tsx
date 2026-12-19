import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import AndroidShare, { androidShare } from "./AndroidShare";
import ImageShare from "./ImageShare";
import { Attachment, useAttachments } from "./Attachments";
import { api } from "./meetingApi";
import {
  Button,
  Card,
  Input,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@avel/ui";
import {
  Check,
  Copy,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MonitorOff,
  PhoneOff,
  Send,
  Users,
  UserMinus,
  Video,
  VideoOff,
  X,
  Clock3,
  Maximize2,
  Minimize2,
  LayoutGrid,
  PanelsTopLeft,
} from "lucide-react";
import { backgroundAlert } from "./PushSettings";
import Preferences, { playNotification } from "./preferences";
import { Track, RoomEvent, type Participant } from "livekit-client";
import {
  ConnectionStateToast,
  MediaDeviceMenu,
  ParticipantTile,
  RoomAudioRenderer,
  StartMediaButton,
  VideoTrack,
  useChat,
  useParticipants,
  useRoomContext,
  useTrackRefContext,
  useTracks,
  useTrackToggle,
} from "@livekit/components-react";
import Brand from "./Brand";
import { initials, link, type Room } from "./data";
import { screenLayout } from "./screenLayout";
import "./conference.css";

const hues = [219, 158, 280, 28, 340, 189, 84, 5];
type Colors = Map<string, number>;

function useParticipantColors(
  participants: ReturnType<typeof useParticipants>,
) {
  const previous = useRef<Colors>(new Map());
  const colors: Colors = new Map();
  const usage = hues.map(() => 0);
  const people = [...participants].sort(
    (a, b) =>
      (a.joinedAt?.getTime() ?? 0) - (b.joinedAt?.getTime() ?? 0) ||
      a.identity.localeCompare(b.identity),
  );
  // Preserve existing colors first. Reassign only duplicates if a color frees up.
  for (const { identity } of people) {
    const index = previous.current.get(identity);
    if (index !== undefined && !usage[index]) {
      colors.set(identity, index);
      usage[index]++;
    }
  }
  for (const { identity } of people) {
    if (colors.has(identity)) continue;
    const min = Math.min(...usage);
    const old = previous.current.get(identity);
    const index =
      old !== undefined && usage[old] === min ? old : usage.indexOf(min);
    colors.set(identity, index);
    usage[index]++;
  }
  useLayoutEffect(() => {
    previous.current = colors;
  });
  return colors;
}

function tone(colors: Colors, identity: string) {
  return { "--tone": hues[colors.get(identity) ?? 0] } as CSSProperties;
}

function TileContent() {
  const ref = useTrackRefContext();
  const person = ref.participant;
  const name = person.name || "Ospite";
  const screen = ref.source === Track.Source.ScreenShare;
  return (
    <>
      {ref.publication && <VideoTrack />}
      <div className="portrait">
        <span>{initials(name)}</span>
      </div>
      <div className="nameplate">
        {screen ? (
          <MonitorUp />
        ) : (
          <>
            <MicOff className="muted" />
            <Mic className="live" />
          </>
        )}
        <span>
          {name}
          {person.isLocal && " (tu)"}
          {screen && " · Schermo"}
        </span>
      </div>
    </>
  );
}

type Feed = ReturnType<typeof useTrackRefContext>;
const feedKey = (feed: Feed) => feed.participant.identity + ":" + feed.source;

// Balance the rows and choose the arrangement closest to a landscape camera.
function galleryLayout(count: number, width: number, height: number) {
  let rows = 1;
  let best = Infinity;
  for (let r = 1; r <= count; r++) {
    const cols = Math.ceil(count / r);
    const aspect = width / cols / (height / r);
    const cost = Math.abs(Math.log(aspect / 1.55)) + (cols * r - count) / count;
    if (cost < best) {
      rows = r;
      best = cost;
    }
  }
  return rows;
}

function Gallery({
  feeds,
  render,
}: {
  feeds: Feed[];
  render: (feed: Feed) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const { width, height } = size;
  const count = feeds.length;
  const rows = galleryLayout(count, width, height);
  const wideTrio = count === 3 && width / height > 1.45;
  const columns = Math.max(1, Math.floor(width / 155));
  const scroll = count > columns * Math.max(1, Math.floor(height / 112));
  const rowCount = scroll ? Math.ceil(count / columns) : rows;
  const small = Math.floor(count / rowCount);
  const extra = count % rowCount;
  // Each row fills the available width, including an incomplete last row.
  return (
    <div
      ref={box}
      className={
        "gallery" +
        (wideTrio && !scroll ? " trio" : "") +
        (scroll ? " scroll-grid" : "")
      }
      style={{
        gridTemplateRows:
          wideTrio && !scroll
            ? "1fr 1fr"
            : "repeat(" +
              rowCount +
              ",minmax(" +
              (scroll ? "112px" : "0") +
              ",1fr))",
      }}
    >
      {wideTrio && !scroll
        ? feeds.map(render)
        : Array.from({ length: rowCount }, (_, i) => {
            const start = i * small + Math.min(i, extra);
            return (
              <div className="gallery-row" key={i}>
                {feeds
                  .slice(start, start + small + Number(i < extra))
                  .map(render)}
              </div>
            );
          })}
    </div>
  );
}

function ScreenGallery({
  children,
  feeds,
  render,
}: {
  children: ReactNode;
  feeds: Feed[];
  render: (feed: Feed) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [ratios, setRatios] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(element);
    // Intrinsic video size changes when a shared window rotates or is resized.
    function measure() {
      const next: Record<string, number> = {};
      for (const video of element.querySelectorAll("video")) {
        const sid = video.closest<HTMLElement>("[data-share]")?.dataset.share;
        if (sid && video.videoWidth && video.videoHeight)
          next[sid] = video.videoWidth / video.videoHeight;
      }
      setRatios(next);
    }
    element.addEventListener("resize", measure, true);
    return () => {
      observer.disconnect();
      element.removeEventListener("resize", measure, true);
    };
  }, []);
  const aspects = feeds.map(({ publication }) => {
    const d = publication?.dimensions;
    return (
      ratios[publication!.trackSid] ||
      (d?.width && d.height ? d.width / d.height : 16 / 9)
    );
  });
  const { tiles, bottom, strip } = screenLayout(
    aspects,
    size.width,
    size.height,
  );
  return (
    <div
      ref={box}
      className={"feed-layout presenting" + (bottom ? " below" : "")}
      style={{ "--strip": strip + "px" } as CSSProperties}
    >
      <div className="gallery screens">
        {feeds.map((feed, i) => {
          const rect = tiles[i];
          const sid = feed.publication!.trackSid;
          return (
            <div
              className="screen-slot"
              key={sid}
              data-share={sid}
              style={
                rect && {
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                }
              }
            >
              {render(feed)}
            </div>
          );
        })}
      </div>
      {children}
    </div>
  );
}

function Stage({ gallery, colors }: { gallery: boolean; colors: Colors }) {
  const tracks = useTracks([
    { source: Track.Source.Camera, withPlaceholder: true },
    { source: Track.Source.ScreenShare, withPlaceholder: false },
  ]);
  const [pinned, setPinned] = useState<string>();
  const arrival = useRef<string[]>([]);
  const shares = tracks.filter(
    (t) => t.source === Track.Source.ScreenShare && t.publication,
  );
  const ids = shares.map((t) => t.publication!.trackSid);
  const order = [
    ...arrival.current.filter((id) => ids.includes(id)),
    ...ids.filter((id) => !arrival.current.includes(id)),
  ];
  useLayoutEffect(() => {
    arrival.current = order;
  });
  shares.sort(
    (a, b) =>
      order.indexOf(a.publication!.trackSid) -
      order.indexOf(b.publication!.trackSid),
  );
  const sharing = shares.length > 0;
  useEffect(() => {
    setPinned(undefined);
  }, [gallery, sharing]);
  const pin = tracks.find((t) => feedKey(t) === pinned);
  useEffect(() => {
    if (pinned && (!pin || tracks.length < 2)) setPinned(undefined);
  }, [pin, pinned, tracks.length]);
  const automaticScreens = !gallery && !pin && sharing;
  const ordered = [...tracks].sort(
    (a, b) =>
      Number(a.participant.isLocal) - Number(b.participant.isLocal) ||
      (a.participant.joinedAt?.getTime() ?? 0) -
        (b.participant.joinedAt?.getTime() ?? 0),
  );
  const cameraOn = (t: Feed) =>
    t.source === Track.Source.ScreenShare || t.participant.isCameraEnabled;
  const active = ordered.filter(cameraOn);
  const automaticCameras = !gallery && !pin && !sharing;
  const pair = automaticCameras && ordered.length === 2 && cameraOn(ordered[0]);
  const compact =
    automaticCameras &&
    !pair &&
    active.length > 0 &&
    active.length < ordered.length;
  const primary = pin
    ? [pin]
    : automaticScreens
      ? shares.slice(0, 4)
      : pair
        ? [ordered[0]]
        : compact
          ? active
          : ordered;
  const rest = automaticScreens
    ? [
        ...shares.slice(4),
        ...ordered.filter((t) => t.source === Track.Source.Camera),
      ]
    : ordered.filter((t) => !primary.includes(t));
  function render(feed: Feed) {
    const selected = pin === feed;
    const label = selected
      ? "Ripristina vista"
      : "Ingrandisci " + (feed.participant.name || "ospite");
    return (
      <ParticipantTile
        key={feedKey(feed)}
        trackRef={feed}
        style={tone(colors, feed.participant.identity)}
      >
        <TileContent />
        {tracks.length > 1 && (
          <button
            className="expand-feed"
            title={label}
            aria-label={label}
            onClick={() => {
              setPinned(selected ? undefined : feedKey(feed));
            }}
          >
            {selected ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
      </ParticipantTile>
    );
  }
  const strip = !pin && rest.length > 0 && (
    <div
      className="filmstrip"
      style={{ "--feeds": rest.length } as CSSProperties}
    >
      {rest.map(render)}
    </div>
  );
  return (
    <div className="stage">
      {automaticScreens ? (
        <ScreenGallery feeds={primary} render={render}>
          {strip}
        </ScreenGallery>
      ) : (
        <div
          className={
            "feed-layout" +
            (pin ? " expanded" : "") +
            (pair ? " pair" : "") +
            (compact ? " compact" : "")
          }
        >
          <Gallery feeds={primary} render={render} />
          {strip}
        </div>
      )}
    </div>
  );
}

function Timer() {
  const [start] = useState(Date.now);
  const [seconds, set] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => set(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [start]);
  return (
    <span className="duration">
      <Clock3 />
      {[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":")}
    </span>
  );
}

function MediaButton({
  source,
  fail,
}: {
  source:
    Track.Source.Camera | Track.Source.Microphone | Track.Source.ScreenShare;
  fail: (message: string) => void;
}) {
  const camera = source === Track.Source.Camera;
  const screen = source === Track.Source.ScreenShare;
  const label = camera ? "Webcam" : screen ? "Schermo" : "Microfono";
  const { buttonProps, enabled } = useTrackToggle({
    source,
    captureOptions: screen
      ? navigator.maxTouchPoints > 0 &&
        !navigator.mediaDevices.getSupportedConstraints().displaySurface
        ? { audio: false, resolution: { width: 0, height: 0 } }
        : { audio: true, selfBrowserSurface: "include" }
      : undefined,
    onDeviceError: () =>
      fail(label + " non disponibile. Controlla i permessi del browser."),
  });
  const Icon = camera
    ? enabled
      ? Video
      : VideoOff
    : screen
      ? enabled
        ? MonitorOff
        : MonitorUp
      : enabled
        ? Mic
        : MicOff;
  const action = screen
    ? enabled
      ? "Interrompi condivisione"
      : "Condividi schermo"
    : (enabled ? "Spegni " : "Accendi ") + label.toLowerCase();
  return (
    <div className="media-group" data-active={enabled}>
      <Button
        {...buttonProps}
        className="media-toggle"
        variant="ghost"
        title={action}
        aria-label={action}
      >
        <Icon />
        <span>{screen && enabled ? "Interrompi" : label}</span>
      </Button>
      {!screen && (
        <MediaDeviceMenu
          kind={camera ? "videoinput" : "audioinput"}
          aria-label={"Seleziona " + label.toLowerCase()}
        />
      )}
    </div>
  );
}

function EndMeeting({
  id,
  moderatorKey,
}: {
  id: string;
  moderatorKey: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function end() {
    setBusy(true);
    setError("");
    try {
      const result = await api("end", id, { moderatorKey });
      if (result.status === "closing")
        setError(
          "Chiusura in corso. SoftMeet riproverà automaticamente a disconnettere i partecipanti.",
        );
    } catch {
      setError("Impossibile terminare la riunione. Riprova.");
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        className="end-meeting"
        variant="danger"
        onClick={() => setOpen(true)}
      >
        <PhoneOff />
        Termina per tutti
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent>
          <DialogTitle>Terminare la riunione per tutti?</DialogTitle>
          <DialogDescription>
            Tutti i partecipanti verranno disconnessi e le richieste in attesa
            saranno chiuse. La stanza resterà disponibile con lo stesso link.
          </DialogDescription>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Annulla
            </Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={busy}
              onClick={end}
            >
              Termina per tutti
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Participants({
  room,
  moderatorKey,
  participants,
  colors,
}: {
  room: Room;
  moderatorKey?: string;
  participants: Participant[];
  colors: Colors;
}) {
  const [target, setTarget] = useState<Participant>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function moderate(
    action: "mute" | "muteAll" | "kick",
    person?: Participant,
  ) {
    if (busy || !moderatorKey) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api(action, room.id, {
        moderatorKey,
        target: person?.identity,
      });
      setNotice(
        action === "kick"
          ? (person?.name || "Partecipante") + " è stato rimosso."
          : result.muted
            ? result.muted === 1
              ? "Microfono silenziato."
              : result.muted + " microfoni silenziati."
            : "I microfoni erano già spenti.",
      );
      setTarget(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operazione non riuscita.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel-list">
      {moderatorKey && (
        <Button
          className="mute-all"
          variant="secondary"
          disabled={
            busy ||
            !participants.some((p) => !p.isLocal && p.isMicrophoneEnabled)
          }
          onClick={() => moderate("muteAll")}
        >
          <MicOff />
          Silenzia tutti gli altri
        </Button>
      )}
      {notice && <small aria-live="polite">{notice}</small>}
      {!target && error && <small role="alert">{error}</small>}
      {participants.map((p) => {
        const name = p.name || "Ospite";
        const owner = p.identity.startsWith("owner:");
        const guest = p.identity.startsWith("guest:");
        const canModerate = !!moderatorKey && !p.isLocal;
        return (
          <div
            key={p.identity}
            className="person"
            style={tone(colors, p.identity)}
          >
            <b>{initials(name)}</b>
            <div className="person-name">
              {name}
              {p.isLocal ? " (tu)" : ""}
              <small>{owner ? "Creatore" : guest ? "Ospite" : "Co-host"}</small>
            </div>
            {p.isCameraEnabled ? (
              <Video aria-label="Webcam accesa" />
            ) : (
              <VideoOff aria-label="Webcam spenta" />
            )}
            {canModerate && p.isMicrophoneEnabled ? (
              <Button
                variant="ghost"
                size="sm"
                title={"Silenzia " + name}
                aria-label={"Silenzia " + name}
                disabled={busy}
                onClick={() => moderate("mute", p)}
              >
                <Mic />
              </Button>
            ) : p.isMicrophoneEnabled ? (
              <Mic aria-label="Microfono acceso" />
            ) : (
              <MicOff aria-label="Microfono spento" />
            )}
            {canModerate && !owner && (
              <Button
                className="kick"
                variant="ghost"
                size="sm"
                title={"Espelli " + name}
                aria-label={"Espelli " + name}
                disabled={busy}
                onClick={() => {
                  setError("");
                  setNotice("");
                  setTarget(p);
                }}
              >
                <UserMinus />
              </Button>
            )}
          </div>
        );
      })}
      {moderatorKey && <EndMeeting id={room.id} moderatorKey={moderatorKey} />}
      <Dialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setTarget(undefined);
            setError("");
          }
        }}
      >
        {target && (
          <DialogContent>
            <DialogTitle>Espelli {target.name || "ospite"}?</DialogTitle>
            <DialogDescription>
              {target.identity.startsWith("guest:")
                ? "Per rientrare, l’ospite dovrà richiedere nuovamente l’accesso e ottenere l’approvazione di un co-host."
                : "Questo utente interno potrà rientrare subito se è ancora autorizzato. Il suo account resterà attivo."}
            </DialogDescription>
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setTarget(undefined)}
              >
                Annulla
              </Button>
              <Button
                variant="danger"
                loading={busy}
                onClick={() => moderate("kick", target)}
              >
                Espelli
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

export default function Conference({
  moderatorKey,
  room,
  children,
}: {
  room: Room;
  moderatorKey?: string;
  children?: ReactNode;
}) {
  const rtc = useRoomContext();
  useEffect(() => {
    const join = () => playNotification("enter");
    const leave = () => playNotification("leave");
    rtc.on(RoomEvent.ParticipantConnected, join);
    rtc.on(RoomEvent.ParticipantDisconnected, leave);
    return () => {
      rtc.off(RoomEvent.ParticipantConnected, join);
      rtc.off(RoomEvent.ParticipantDisconnected, leave);
    };
  }, [rtc]);
  const participants = useParticipants();
  const colors = useParticipantColors(participants);
  const [panel, setPanel] = useState<"people" | "chat" | null>(null);
  const [gallery, setGallery] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const { chatMessages, send, isSending } = useChat();
  const lastChat = useRef<string>(undefined);
  useEffect(() => {
    const last = chatMessages.at(-1);
    if (last && last.id !== lastChat.current) {
      lastChat.current = last.id;
      if (moderatorKey && !last.from?.isLocal)
        void backgroundAlert("chat", room.id);
    }
  }, [chatMessages, moderatorKey, room.id]);
  useEffect(() => {
    const open = (event: MessageEvent) => {
      if (event.data === "open-chat") setPanel("chat");
    };
    navigator.serviceWorker?.addEventListener("message", open);
    return () => navigator.serviceWorker?.removeEventListener("message", open);
  }, []);
  const { files, picker } = useAttachments();
  const messages = [...chatMessages, ...files].sort(
    (a, b) => a.timestamp - b.timestamp,
  );
  const [message, setMessage] = useState("");
  const [read, setRead] = useState(0);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panel === "chat") {
      setRead(messages.length);
      if (log.current) log.current.scrollTop = log.current.scrollHeight;
    }
  }, [panel, messages.length]);
  useEffect(() => {
    if (!copied && !error) return;
    const timeout = setTimeout(() => {
      setCopied(false);
      setError("");
    }, 3500);
    return () => clearTimeout(timeout);
  }, [copied, error]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link(room));
      setCopied(true);
    } catch {
      window.prompt("Copia il link", link(room));
    }
  }
  return (
    <div className="lk-video-conference call">
      <div className="call-head">
        <Brand />
        <div className="call-title">
          <h1>{room.name}</h1>
          <span>
            {room.public ? "Stanza pubblica" : "Stanza interna"} · {room.id}
          </span>
        </div>
        <Preferences inCall internal={!!moderatorKey} />
        <Button
          variant="ghost"
          className="layout-switch"
          title={gallery ? "Vista automatica" : "Vista a griglia"}
          aria-label={gallery ? "Vista automatica" : "Vista a griglia"}
          onClick={() => setGallery(!gallery)}
        >
          {gallery ? <PanelsTopLeft /> : <LayoutGrid />}
          <span>{gallery ? "Automatica" : "Griglia"}</span>
        </Button>
        <Button
          variant="secondary"
          onClick={copy}
          aria-label="Copia link"
          title="Copia link"
        >
          {copied ? <Check /> : <Copy />}
          <span>{copied ? "Copiato" : "Copia link"}</span>
        </Button>
      </div>
      {children}
      <div className="call-body">
        <Stage gallery={gallery} colors={colors} />
        {panel && (
          <Card
            className="call-panel"
            onKeyDown={(e) => {
              if (e.key === "Escape") setPanel(null);
            }}
          >
            <div className="panel-title">
              <h2>
                {panel === "chat"
                  ? "Chat"
                  : "Partecipanti · " + participants.length}
              </h2>
              <Button
                variant="ghost"
                onClick={() => setPanel(null)}
                aria-label="Chiudi pannello"
              >
                <X />
              </Button>
            </div>
            {panel === "people" ? (
              <Participants
                room={room}
                moderatorKey={moderatorKey}
                participants={participants}
                colors={colors}
              />
            ) : (
              <>
                <div className="panel-list" role="log" ref={log}>
                  {!messages.length && (
                    <div className="empty-chat">
                      <MessageSquare />
                      Nessun messaggio
                    </div>
                  )}
                  {messages.map((m) => (
                    <div className="chat-line" key={m.id}>
                      <strong>
                        {"author" in m
                          ? m.author
                          : m.from?.isLocal
                            ? "Tu"
                            : m.from?.name || "Ospite"}
                      </strong>
                      <time>
                        {new Date(m.timestamp).toLocaleTimeString("it", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                      {"author" in m ? (
                        <Attachment file={m} />
                      ) : (
                        <p>{m.message}</p>
                      )}
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!message.trim() || isSending) return;
                    try {
                      await send(message.trim());
                      setMessage("");
                    } catch {
                      setError("Invio non riuscito. Riprova.");
                    }
                  }}
                >
                  {picker}
                  <Input
                    aria-label="Messaggio"
                    value={message}
                    onValueChange={setMessage}
                    placeholder="Scrivi un messaggio…"
                    maxLength={2000}
                    disabled={isSending}
                  />
                  <Button
                    type="submit"
                    disabled={!message.trim() || isSending}
                    aria-label="Invia"
                  >
                    <Send />
                  </Button>
                </form>
              </>
            )}
          </Card>
        )}
      </div>
      <div className="lk-control-bar call-bar">
        <Timer />
        <div className="call-tools">
          <MediaButton source={Track.Source.Microphone} fail={setError} />
          <MediaButton source={Track.Source.Camera} fail={setError} />
          {androidShare ? (
            <AndroidShare fail={setError} />
          ) : typeof navigator.mediaDevices?.getDisplayMedia === "function" ? (
            <MediaButton source={Track.Source.ScreenShare} fail={setError} />
          ) : (
            <ImageShare fail={setError} />
          )}
          <Button
            className="lk-disconnect-button"
            variant="danger"
            onClick={() => void rtc.disconnect()}
            aria-label="Esci dalla riunione"
            title="Esci dalla riunione"
          >
            <PhoneOff />
            <span>Esci</span>
          </Button>
        </div>
        <div className="call-side">
          <Button
            variant={panel === "people" ? "primary" : "ghost"}
            aria-label="Partecipanti"
            title="Partecipanti"
            aria-expanded={panel === "people"}
            onClick={() => setPanel(panel === "people" ? null : "people")}
          >
            <Users />
            {participants.length}
          </Button>
          <Button
            variant={panel === "chat" ? "primary" : "ghost"}
            aria-label="Chat"
            title="Chat"
            aria-expanded={panel === "chat"}
            onClick={() => setPanel(panel === "chat" ? null : "chat")}
          >
            <MessageSquare />
            {messages.length > read && <i>{messages.length - read}</i>}
          </Button>
        </div>
      </div>
      {error && <div role="status">{error}</div>}
      <RoomAudioRenderer />
      <ConnectionStateToast />
      <StartMediaButton label="Attiva riproduzione" />
    </div>
  );
}
