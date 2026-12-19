import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { useRoomContext } from "@livekit/components-react";
import { Track } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@avel/ui";
import { MonitorOff, MonitorUp } from "lucide-react";

const capture = registerPlugin<{
  start(options: { offer: string }): Promise<{ answer: string }>;
  stop(): Promise<void>;
  addListener(
    event: "ended",
    callback: () => void,
  ): Promise<PluginListenerHandle>;
}>("ScreenShare");

export const androidShare =
  Capacitor.getPlatform() === "android" &&
  Capacitor.isPluginAvailable("ScreenShare");

export default function AndroidShare({
  fail,
}: {
  fail: (message: string) => void;
}) {
  const { localParticipant } = useRoomContext();
  const cleanup = useRef<(() => void) | null>(null);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const stop = () => cleanup.current?.();
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, [localParticipant]);

  async function start() {
    if (cleanup.current) return;
    setBusy(true);
    const peer = new RTCPeerConnection({ iceServers: [] });
    let listener: PluginListenerHandle | undefined;
    let track: MediaStreamTrack | undefined;
    function stop() {
      if (cleanup.current !== stop) return;
      cleanup.current = null;
      setActive(false);
      void listener?.remove();
      void capture.stop().catch(() => {});
      peer.close();
      track?.stop();
      if (track) void localParticipant.unpublishTrack(track).catch(() => {});
    }
    cleanup.current = stop;
    try {
      listener = await capture.addListener("ended", stop);
      if (cleanup.current !== stop) {
        await listener.remove();
        return;
      }
      peer.addTransceiver("video", { direction: "recvonly" });
      await peer.setLocalDescription(await peer.createOffer());
      if (cleanup.current !== stop) return;
      const { answer } = await capture.start({
        offer: peer.localDescription!.sdp,
      });
      if (cleanup.current !== stop) return;
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
      track = peer.getReceivers()[0].track;
      track.addEventListener("ended", stop, { once: true });
      track.contentHint = "detail";
      await localParticipant.publishTrack(track, {
        source: Track.Source.ScreenShare,
        simulcast: false,
      });
      if (cleanup.current !== stop)
        await localParticipant.unpublishTrack(track);
      else setActive(true);
    } catch (error) {
      if (
        cleanup.current === stop &&
        (error as { code?: string }).code !== "CANCELLED"
      )
        fail("Condivisione dello schermo non riuscita. Riprova.");
      stop();
    } finally {
      setBusy(false);
    }
  }
  const label = active ? "Interrompi condivisione" : "Condividi schermo";
  return (
    <div className="media-group" data-active={active}>
      <Button
        className="media-toggle"
        variant="ghost"
        title={label}
        aria-label={label}
        disabled={busy && !active}
        onClick={() => (active ? cleanup.current?.() : void start())}
      >
        {active ? <MonitorOff /> : <MonitorUp />}
        <span>{active ? "Interrompi" : "Schermo"}</span>
      </Button>
    </div>
  );
}
