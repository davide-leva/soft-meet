import { useEffect, useRef, useState } from "react";
import { Button } from "@avel/ui";
import { Mic, MicOff, Video, VideoOff, PhoneOff } from "lucide-react";
import { initials, type Room } from "./data";
type Participant = { name: string; stream: MediaStream; video: boolean };
function Tile({
  participant,
  local = false,
}: {
  participant: Participant;
  local?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    ref.current!.srcObject = participant.stream;
  }, [participant.stream]);
  return (
    <div className="screen">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={local}
        hidden={!participant.video}
      />
      {!participant.video && <b>{initials(participant.name)}</b>}
      <span>
        {participant.name}
        {local ? " (tu)" : ""}
      </span>
    </div>
  );
}
function connect(
  id: string,
  name: string,
  update: (value: Participant[]) => void,
) {
  const channel = new BroadcastChannel("softmeet-" + id);
  const self = crypto.randomUUID();
  const peers = new Map<
    string,
    { pc: RTCPeerConnection; participant: Participant }
  >();
  let video = false;
  function send(data: object, to?: string) {
    channel.postMessage({ from: self, name, video, to, ...data });
  }
  function render() {
    update([...peers.values()].map((p) => p.participant));
  }
  function remove(key: string) {
    peers.get(key)?.pc.close();
    peers.delete(key);
    render();
  }
  const tracks: Partial<Record<"audio" | "video", MediaStreamTrack>> = {};
  async function replace(kind: "audio" | "video", track?: MediaStreamTrack) {
    tracks[kind] = track;
    if (kind === "video") video = !!track;
    for (const { pc } of peers.values())
      await pc
        .getTransceivers()
        .find((t) => t.receiver.track.kind === kind)
        ?.sender.replaceTrack(track ?? null);
    send({ type: "state" });
  }
  channel.onmessage = async ({ data: m }) => {
    if (m.to && m.to !== self) return;
    const key = m.from;
    if (m.type === "leave") {
      remove(key);
      return;
    }
    if (m.type === "hello" || m.type === "offer") {
      const pc = new RTCPeerConnection();
      const participant = {
        name: m.name,
        stream: new MediaStream(),
        video: m.video,
      };
      peers.set(key, { pc, participant });
      pc.ontrack = (e) => {
        participant.stream.addTrack(e.track);
        render();
      };
      pc.onicecandidate = (e) => {
        if (e.candidate)
          send({ type: "ice", candidate: e.candidate.toJSON() }, key);
      };
      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected"
        )
          remove(key);
      };
      if (m.type === "hello") {
        for (const kind of ["audio", "video"] as const)
          pc.addTransceiver(tracks[kind] || kind, { direction: "sendrecv" });
      } else {
        await pc.setRemoteDescription(m.description);
        for (const t of pc.getTransceivers()) {
          t.direction = "sendrecv";
          await t.sender.replaceTrack(
            tracks[t.receiver.track.kind as "audio" | "video"] ?? null,
          );
        }
      }
      await pc.setLocalDescription();
      send(
        {
          type: pc.localDescription!.type,
          description: pc.localDescription!.toJSON(),
        },
        key,
      );
      render();
    } else {
      const peer = peers.get(key);
      if (!peer) return;
      if (m.type === "answer")
        await peer.pc.setRemoteDescription(m.description);
      if (m.type === "ice") await peer.pc.addIceCandidate(m.candidate);
      peer.participant.video = m.video;
      render();
    }
  };
  send({ type: "hello" });
  function close() {
    send({ type: "leave" });
    channel.close();
    peers.forEach((p) => p.pc.close());
    Object.values(tracks).forEach((t) => t?.stop());
    window.removeEventListener("pagehide", close);
  }
  window.addEventListener("pagehide", close);
  return { replace, close };
}
export default function Meeting({
  room,
  name,
  leave,
}: {
  room: Room;
  name: string;
  leave: () => void;
}) {
  const [others, setOthers] = useState<Participant[]>([]);
  const session = useRef<ReturnType<typeof connect> | null>(null);
  const [stream, setStream] = useState(() => new MediaStream());
  const [error, warn] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    session.current = connect(room.id, name, setOthers);
    return () => {
      session.current?.close();
      session.current = null;
    };
  }, [room.id, name]);
  async function toggle(kind: "audio" | "video") {
    warn("");
    setBusy(true);
    try {
      const old = stream.getTracks().find((t) => t.kind === kind);
      const next = old
        ? undefined
        : (
            await navigator.mediaDevices.getUserMedia({ [kind]: true })
          ).getTracks()[0];
      if (!session.current) {
        next?.stop();
        return;
      }
      old?.stop();
      const updated = new MediaStream(
        stream.getTracks().filter((t) => t !== old),
      );
      if (next) updated.addTrack(next);
      setStream(updated);
      await session.current.replace(kind, next);
    } catch {
      warn("Dispositivo non disponibile. Controlla i permessi del browser.");
    } finally {
      setBusy(false);
    }
  }
  const audio = !!stream.getAudioTracks().length,
    video = !!stream.getVideoTracks().length;
  return (
    <section className="meeting">
      <h2>
        {room.name} · {others.length + 1}
      </h2>
      <div className="participants">
        <Tile local participant={{ name, stream, video }} />
        {others.map((p, i) => (
          <Tile key={i} participant={p} />
        ))}
      </div>
      {error && <p>{error}</p>}
      <div className="actions">
        <Button
          disabled={busy}
          variant="secondary"
          aria-label="Microfono"
          aria-pressed={audio}
          onClick={() => toggle("audio")}
        >
          {audio ? <Mic /> : <MicOff />}
        </Button>
        <Button
          disabled={busy}
          variant="secondary"
          aria-label="Videocamera"
          aria-pressed={video}
          onClick={() => toggle("video")}
        >
          {video ? <Video /> : <VideoOff />}
        </Button>
        <Button variant="danger" onClick={leave}>
          <PhoneOff />
          Esci
        </Button>
      </div>
    </section>
  );
}
