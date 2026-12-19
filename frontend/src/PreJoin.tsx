import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mic, MicOff, Video, VideoOff } from "lucide-react";
import { Button } from "@avel/ui";

export type Devices = { audio: boolean; video: boolean };

function usePreview(kind: keyof Devices) {
  const [enabled, setEnabled] = useState(false);
  const [stream, setStream] = useState<MediaStream>();
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let media: MediaStream | undefined;
    function failed() {
      if (cancelled) return;
      setStream(undefined);
      setEnabled(false);
      setError(true);
    }
    async function start() {
      try {
        media = await navigator.mediaDevices.getUserMedia({ [kind]: true });
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        media.getTracks()[0].addEventListener("ended", failed);
        setStream(media);
      } catch {
        failed();
      }
    }
    void start();
    return () => {
      cancelled = true;
      media?.getTracks().forEach((track) => track.stop());
    };
  }, [enabled, kind]);

  function toggle() {
    setError(false);
    setStream(undefined);
    setEnabled(!enabled);
  }
  return { stream, enabled, toggle, error, pending: enabled && !stream };
}

export default function PreJoin({
  children,
  askName,
  onJoin,
}: {
  children: ReactNode;
  askName: boolean;
  onJoin: (devices: Devices) => void;
}) {
  const camera = usePreview("video");
  const mic = usePreview("audio");
  const video = useRef<HTMLVideoElement>(null);
  const pending = camera.pending || mic.pending;
  useEffect(() => {
    if (video.current) video.current.srcObject = camera.stream ?? null;
  }, [camera.stream]);

  return (
    <form
      className="fields"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) onJoin({ video: !!camera.stream, audio: !!mic.stream });
      }}
    >
      {children}
      <div className="device-preview">
        {camera.stream ? (
          <video
            ref={video}
            aria-label="Anteprima webcam"
            autoPlay
            muted
            playsInline
          />
        ) : (
          <span>
            <VideoOff />
            {camera.pending ? "Avvio webcam…" : "Webcam spenta"}
          </span>
        )}
        <div className="device-controls">
          <Button
            variant="secondary"
            type="button"
            aria-label="Webcam"
            aria-pressed={camera.enabled}
            onClick={camera.toggle}
          >
            {camera.enabled ? <Video /> : <VideoOff />}
            {camera.enabled ? "Spegni webcam" : "Accendi webcam"}
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-label="Microfono"
            aria-pressed={mic.enabled}
            onClick={mic.toggle}
          >
            {mic.enabled ? <Mic /> : <MicOff />}
            {mic.enabled ? "Spegni microfono" : "Accendi microfono"}
          </Button>
        </div>
      </div>
      {pending && (
        <small role="status">
          Consenti l’accesso nel browser o spegni il dispositivo per continuare.
        </small>
      )}
      {camera.error && (
        <small role="alert">
          Webcam non disponibile. Controlla i permessi o entra senza video.
        </small>
      )}
      {mic.error && (
        <small role="alert">
          Microfono non disponibile. Controlla i permessi o entra senza audio.
        </small>
      )}
      <Button type="submit" disabled={pending}>
        {askName ? "Chiedi di entrare" : "Entra nella stanza"}
      </Button>
    </form>
  );
}
