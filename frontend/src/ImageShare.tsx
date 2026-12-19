import { useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import { Track } from "livekit-client";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@avel/ui";
import { MonitorOff, MonitorUp } from "lucide-react";

function captureImage(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    1,
    1920 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  canvas.width = Math.max(2, 2 * Math.round((image.naturalWidth * scale) / 2));
  canvas.height = Math.max(
    2,
    2 * Math.round((image.naturalHeight * scale) / 2),
  );
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw Error();
  const draw = () =>
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  draw();
  const [track] = canvas.captureStream(2).getVideoTracks();
  // Refresh static content for participants who join later.
  const timer = window.setInterval(draw, 500);
  return {
    track,
    stop() {
      clearInterval(timer);
      track.stop();
    },
  };
}

export default function ImageShare({
  fail,
}: {
  fail: (message: string) => void;
}) {
  const { localParticipant } = useRoomContext();
  const current = useRef<ReturnType<typeof captureImage> | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [preview, setPreview] = useState("");
  const image = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(
    () => () => {
      current.current?.stop();
      current.current = null;
    },
    [localParticipant],
  );

  function close() {
    setOpen(false);
    setReady(false);
    setPreview("");
  }

  async function start() {
    if (!image.current || !ready || current.current) return;
    setBusy(true);
    try {
      const session = captureImage(image.current);
      current.current = session;
      await localParticipant.publishTrack(session.track, {
        source: Track.Source.ScreenShare,
        simulcast: false,
      });
      if (current.current !== session) {
        await localParticipant.unpublishTrack(session.track);
        return;
      }
      setActive(true);
    } catch {
      current.current?.stop();
      current.current = null;
      fail("Impossibile presentare l’immagine. Puoi inviarla in chat.");
    } finally {
      close();
      setBusy(false);
    }
  }

  async function stop() {
    const session = current.current;
    if (!session) return;
    setBusy(true);
    session.stop();
    try {
      await localParticipant.unpublishTrack(session.track);
    } catch {
      fail("Immagine interrotta. Verifica la connessione.");
    } finally {
      current.current = null;
      setActive(false);
      setBusy(false);
    }
  }

  const label = active ? "Interrompi condivisione" : "Condividi schermo";
  return (
    <>
      <div className="media-group" data-active={active}>
        <Button
          className="media-toggle"
          variant="ghost"
          aria-label={label}
          title={label}
          disabled={busy}
          onClick={() => (active ? void stop() : setOpen(true))}
        >
          {active ? <MonitorOff /> : <MonitorUp />}
          <span>{active ? "Interrompi" : "Schermo"}</span>
        </Button>
      </div>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!value && !busy) close();
        }}
      >
        <DialogContent>
          <DialogTitle>Presenta uno screenshot</DialogTitle>
          <DialogDescription>
            Questo browser non consente di trasmettere lo schermo in diretta.
            Puoi mostrare a tutti un’immagine fissa oppure entrare da un
            computer per condividere in diretta.
          </DialogDescription>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Scegli immagine"
            disabled={busy}
            style={{ maxWidth: "100%" }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              setReady(false);
              setPreview(file ? URL.createObjectURL(file) : "");
            }}
          />
          {preview && (
            <img
              key={preview}
              ref={image}
              src={preview}
              alt="Anteprima dello screenshot"
              style={{
                maxWidth: "100%",
                maxHeight: "35dvh",
                objectFit: "contain",
              }}
              onLoad={() => setReady(true)}
              onError={() => {
                close();
                fail(
                  "Immagine non leggibile. Scegli un file PNG, JPEG o WebP.",
                );
              }}
            />
          )}
          <div className="actions">
            <Button variant="secondary" disabled={busy} onClick={close}>
              Annulla
            </Button>
            <Button disabled={!ready || busy} onClick={start}>
              Presenta a tutti
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
