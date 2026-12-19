import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Button, Card, Input } from "@avel/ui";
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
  Video,
  VideoOff,
  X,
  Clock3,
  Maximize2,
  Minimize2,
  LayoutGrid,
  PanelsTopLeft,
} from "lucide-react";
import { Track } from "livekit-client";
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
import "./conference.css";

function TileContent() {
  const ref = useTrackRefContext();
  const person = ref.participant;
  const name = person.name || "Ospite";
  const screen = ref.source === Track.Source.ScreenShare;
  return (
    <>
      {ref.publication && <VideoTrack />}
      <div className="portrait" data-tone={name.charCodeAt(0) % 4}>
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

function Stage({ gallery }: { gallery: boolean }) {
  const tracks = useTracks([
    { source: Track.Source.Camera, withPlaceholder: true },
    { source: Track.Source.ScreenShare, withPlaceholder: false },
  ]);
  const [pinned, setPinned] = useState<string>();

  const share = tracks.find((t) => t.source === Track.Source.ScreenShare);
  const shareId = share?.publication?.trackSid;
  useEffect(() => {
    setPinned(undefined);
  }, [gallery, shareId]);
  const pin = tracks.find((t) => feedKey(t) === pinned);
  useEffect(() => {
    if (pinned && (!pin || tracks.length < 2)) setPinned(undefined);
  }, [pin, pinned, tracks.length]);
  const focus = pin || (!gallery ? share : undefined);
  const ordered = [...tracks].sort(
    (a, b) =>
      Number(a.participant.isLocal) - Number(b.participant.isLocal) ||
      (a.participant.joinedAt?.getTime() ?? 0) -
        (b.participant.joinedAt?.getTime() ?? 0),
  );
  const cameraOn = (t: Feed) =>
    t.source === Track.Source.ScreenShare || t.participant.isCameraEnabled;
  const active = ordered.filter(cameraOn);
  const pair =
    !gallery &&
    !focus &&
    !share &&
    ordered.length === 2 &&
    cameraOn(ordered[0]);
  const compact =
    !gallery &&
    !focus &&
    !pair &&
    active.length > 0 &&
    active.length < ordered.length;
  const primary = focus
    ? [focus]
    : pair
      ? [ordered[0]]
      : compact
        ? active
        : ordered;
  const rest = ordered.filter((t) => !primary.includes(t));
  function render(feed: Feed) {
    const selected = pin === feed;
    const label = selected
      ? "Ripristina vista"
      : "Ingrandisci " + (feed.participant.name || "ospite");
    return (
      <ParticipantTile key={feedKey(feed)} trackRef={feed}>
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
  return (
    <div className="stage">
      <div
        className={
          "feed-layout" +
          (pin ? " expanded" : "") +
          (pair ? " pair" : "") +
          (compact ? " compact" : "")
        }
      >
        <Gallery feeds={primary} render={render} />
        {!pin && rest.length > 0 && (
          <div
            className="filmstrip"
            style={{ "--feeds": rest.length } as CSSProperties}
          >
            {rest.map(render)}
          </div>
        )}
      </div>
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
      ? { audio: true, selfBrowserSurface: "include" }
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

export default function Conference({
  room,
  children,
}: {
  room: Room;
  children?: ReactNode;
}) {
  const rtc = useRoomContext();
  const participants = useParticipants();
  const [panel, setPanel] = useState<"people" | "chat" | null>(null);
  const [gallery, setGallery] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const { chatMessages, send, isSending } = useChat();
  const [message, setMessage] = useState("");
  const [read, setRead] = useState(0);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panel === "chat") {
      setRead(chatMessages.length);
      if (log.current) log.current.scrollTop = log.current.scrollHeight;
    }
  }, [panel, chatMessages.length]);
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
        <Stage gallery={gallery} />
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
              <div className="panel-list">
                {participants.map((p) => (
                  <div key={p.identity} className="person">
                    <b>{initials(p.name || "Ospite")}</b>
                    <span>
                      {p.name || "Ospite"}
                      {p.isLocal ? " (tu)" : ""}
                    </span>
                    {p.isMicrophoneEnabled ? <Mic /> : <MicOff />}
                    {p.isCameraEnabled ? <Video /> : <VideoOff />}
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="panel-list" role="log" ref={log}>
                  {!chatMessages.length && (
                    <div className="empty-chat">
                      <MessageSquare />
                      Nessun messaggio
                    </div>
                  )}
                  {chatMessages.map((m) => (
                    <div className="chat-line" key={m.id}>
                      <strong>
                        {m.from?.isLocal ? "Tu" : m.from?.name || "Ospite"}
                      </strong>
                      <time>
                        {new Date(m.timestamp).toLocaleTimeString("it", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                      <p>{m.message}</p>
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
          {typeof navigator.mediaDevices?.getDisplayMedia === "function" && (
            <MediaButton source={Track.Source.ScreenShare} fail={setError} />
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
            {chatMessages.length > read && <i>{chatMessages.length - read}</i>}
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
