import { Capacitor } from "@capacitor/core";
import { useEffect, useState } from "react";
import { Button } from "@avel/ui";
import { BellRing, Download, Send } from "lucide-react";
import { request } from "./meetingApi";

const worker =
  !Capacitor.isNativePlatform() && "serviceWorker" in navigator
    ? navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null)
    : Promise.resolve(null);
const categories = {
  calendar: "Inviti, modifiche e annullamenti",
  reminder: "Apertura stanza · 10 minuti prima",
  arrival: "Primo ingresso nelle mie stanze",
  waiting: "Ospiti in attesa",
  chat: "Chat in secondo piano",
};
type Category = keyof typeof categories;
type Options = Record<Category, boolean>;
type Settings = { publicKey: string; preferences: Options | null };
const defaults: Options = {
  calendar: true,
  reminder: true,
  arrival: true,
  waiting: true,
  chat: true,
};
const supported =
  !Capacitor.isNativePlatform() &&
  "Notification" in window &&
  "PushManager" in window &&
  "serviceWorker" in navigator;
type InstallEvent = Event & { prompt: () => Promise<void> };
let install: InstallEvent | undefined;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  install = event as InstallEvent;
  window.dispatchEvent(new Event("install-ready"));
});
export function InstallApp() {
  const [available, setAvailable] = useState(!!install);
  useEffect(() => {
    const update = () => setAvailable(!!install);
    window.addEventListener("install-ready", update);
    return () => window.removeEventListener("install-ready", update);
  }, []);
  if (matchMedia("(display-mode: standalone)").matches) return null;
  if (available)
    return (
      <Button
        variant="secondary"
        onClick={async () => {
          await install?.prompt();
          install = undefined;
          setAvailable(false);
        }}
      >
        <Download />
        Installa SoftMeet
      </Button>
    );
  if (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  )
    return (
      <small>
        Per ricevere notifiche, usa Condividi → Aggiungi alla schermata Home e
        apri SoftMeet dalla nuova icona.
      </small>
    );
  return null;
}

export async function backgroundAlert(kind: "chat" | "waiting", room: string) {
  if (!document.hidden || !supported || Notification.permission !== "granted")
    return;
  try {
    const { preferences } = await request<Settings>("/push");
    if (!preferences?.[kind] || !document.hidden) return;
    const reg = await worker;
    await reg?.showNotification("SoftMeet", {
      body:
        kind === "chat"
          ? "Nuovo messaggio in riunione"
          : "Un ospite chiede di entrare",
      tag: kind + "-" + room,
      icon: "/icon-192.png",
      data: { room, chat: kind === "chat" },
    });
  } catch {
    /* Notifications must not affect media or chat. */
  }
}
export async function unsubscribeBrowser() {
  try {
    const reg = await worker;
    const sub = await reg?.pushManager?.getSubscription();
    await sub?.unsubscribe();
    const notices = await reg?.getNotifications();
    notices?.forEach((n) => n.close());
  } catch {
    /* The server also removes the device binding. */
  }
}

export default function PushSettings() {
  const [config, setConfig] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const enabled = !!config?.preferences;
  useEffect(() => {
    if (!supported) return;
    let active = true;
    async function load() {
      const settings = await request<Settings>("/push");
      const reg = await worker;
      if (!reg) throw Error();
      const sub = await reg.pushManager.getSubscription();
      if (!sub || Notification.permission !== "granted")
        settings.preferences = null;
      if (active) setConfig(settings);
    }
    load().catch(() => {
      if (active) setError("Impossibile caricare le notifiche push.");
    });
    return () => {
      active = false;
    };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof Error && !(e instanceof DOMException)
          ? e.message
          : "Operazione non riuscita. Controlla i permessi del browser.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function update(preferences: Options) {
    if (!config) return;
    if (
      Notification.permission !== "granted" &&
      (await Notification.requestPermission()) !== "granted"
    )
      throw Error("Consenti le notifiche nelle impostazioni del browser.");
    const reg = await worker;
    if (!reg) throw Error("Servizio notifiche non disponibile.");
    const key = Uint8Array.from(
      atob(config.publicKey.replace(/-/g, "+").replace(/_/g, "/")),
      (c) => c.charCodeAt(0),
    );
    let subscription = await reg.pushManager.getSubscription();
    const previous = subscription?.options.applicationServerKey;
    if (previous && new Uint8Array(previous).some((n, i) => n !== key[i])) {
      await subscription?.unsubscribe();
      subscription = null;
    }
    subscription ??= await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    await request("/push", "POST", { subscription, preferences });
    setConfig({ ...config, preferences });
  }
  async function disable() {
    await request("/push", "DELETE", {});
    setConfig(config && { ...config, preferences: null });
    await unsubscribeBrowser();
  }
  if (!supported)
    return <small>Notifiche push non disponibili in questo browser.</small>;
  return (
    <section className="push-settings">
      <Button
        variant="secondary"
        disabled={busy || !config}
        aria-pressed={enabled}
        aria-label="Notifiche push"
        onClick={() => run(() => (enabled ? disable() : update(defaults)))}
      >
        <BellRing />
        {enabled ? "Disattiva notifiche push" : "Attiva notifiche push"}
      </Button>
      <small>
        Solo su questo dispositivo. Titoli e orari possono apparire sulla
        schermata di blocco.
      </small>
      {enabled && (
        <>
          {Object.entries(categories).map(([key, label]) => {
            const option = key as Category;
            const checked = config!.preferences![option];
            return (
              <button
                type="button"
                className="push-option"
                key={key}
                role="switch"
                aria-checked={checked}
                disabled={busy}
                onClick={() =>
                  run(() =>
                    update({ ...config!.preferences!, [option]: !checked }),
                  )
                }
              >
                {label}
                <span aria-hidden />
              </button>
            );
          })}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await request("/push/test", "POST", {});
                setNotice("Notifica inviata al servizio push.");
              })
            }
          >
            <Send />
            Invia notifica di prova
          </Button>
        </>
      )}
      {error && <small role="alert">{error}</small>}
      {notice && <small aria-live="polite">{notice}</small>}
    </section>
  );
}
