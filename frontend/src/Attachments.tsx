import { useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import { Button } from "@avel/ui";
import { Download, Paperclip } from "lucide-react";

const topic = "softmeet.files";
const max = 10 * 1024 * 1024;
type Transfer = {
  id: string;
  name: string;
  size: number;
  timestamp: number;
  author: string;
  progress: number;
  blob?: Blob;
  error?: string;
};

export function useAttachments() {
  const room = useRoomContext();
  const [files, setFiles] = useState<Transfer[]>([]);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reserved = useRef(0);

  function begin(name: string, size: number, author: string) {
    const id = crypto.randomUUID();
    const error =
      !Number.isSafeInteger(size) || size <= 0 || size > max
        ? "Scegli un file non vuoto fino a 10 MB."
        : reserved.current + size > 10 * max
          ? "Limite di 100 MB per chiamata raggiunto."
          : "";
    if (!error) reserved.current += size;
    const transfer = {
      id,
      name:
        name
          .replace(/[\\/\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, "_")
          .slice(0, 200) || "allegato",
      size,
      author,
      timestamp: Date.now(),
      progress: 0,
      error,
    };
    setFiles((prev) => [...prev, transfer]);
    if (error) return;
    const update = (patch: Partial<Transfer>) =>
      setFiles((prev) =>
        prev.map((f) => (f.id === id ? { ...f, ...patch } : f)),
      );
    let last = 0;
    return {
      progress(value?: number) {
        const pct = Math.floor((value || 0) * 100);
        if (pct > last) {
          last = pct;
          update({ progress: pct });
        }
      },
      done(blob: Blob) {
        update({ blob, progress: 100 });
      },
      fail() {
        reserved.current -= size;
        update({ error: "Trasferimento non riuscito. Riprova." });
      },
    };
  }
  useEffect(() => {
    const abort = new AbortController();
    room.registerByteStreamHandler(topic, async (reader, sender) => {
      const who = room.remoteParticipants.get(sender.identity);
      const { name, size } = reader.info;
      const task = who && begin(name, size ?? 0, who.name || "Ospite");
      if (!task) {
        await reader[Symbol.asyncIterator]().return();
        return;
      }
      try {
        reader.onProgress = task.progress;
        const chunks = await reader.readAll({
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(180000)]),
        });
        const data = new Blob(
          chunks.map((c) => new Uint8Array(c)),
          { type: "application/octet-stream" },
        );
        if (data.size !== size) throw Error();
        task.done(data);
      } catch {
        task.fail();
      }
    });
    return () => {
      abort.abort();
      room.unregisterByteStreamHandler(topic);
    };
  }, [room]);

  async function send(file: File) {
    const task = begin(file.name, file.size, "Tu");
    if (!task) return;
    setSending(true);
    try {
      const destinationIdentities = [...room.remoteParticipants.keys()];
      if (!destinationIdentities.length) throw Error();
      await room.localParticipant.sendFile(file, {
        topic,
        destinationIdentities,
        onProgress: task.progress,
      });
      task.done(file.slice(0, file.size, "application/octet-stream"));
    } catch {
      task.fail();
    } finally {
      setSending(false);
    }
  }
  const picker = (
    <>
      <input
        type="file"
        hidden
        ref={input}
        aria-label="File da condividere"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void send(file);
        }}
      />
      <Button
        type="button"
        className="attach"
        variant="ghost"
        title={
          room.remoteParticipants.size
            ? "Allega file · massimo 10 MB"
            : "Attendi un altro partecipante"
        }
        aria-label="Allega file"
        disabled={sending || !room.remoteParticipants.size}
        onClick={() => input.current?.click()}
      >
        <Paperclip />
      </Button>
    </>
  );
  return { files, picker };
}

export function Attachment({ file }: { file: Transfer }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file.blob) return;
    const path = URL.createObjectURL(file.blob);
    setUrl(path);
    return () => URL.revokeObjectURL(path);
  }, [file.blob]);
  return (
    <div className="attachment">
      <strong>{file.name}</strong>
      <small>
        {file.size >= 1048576
          ? (file.size / 1048576).toFixed(1) + " MB"
          : Math.ceil(file.size / 1024) + " KB"}
      </small>
      {file.error ? (
        <small role="alert">{file.error}</small>
      ) : url ? (
        <a href={url} download={file.name}>
          <Download />
          Scarica
        </a>
      ) : (
        <>
          <progress max={100} value={file.progress} />
          {file.progress}%
        </>
      )}
    </div>
  );
}
