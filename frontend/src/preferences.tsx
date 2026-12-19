import { canSelectServer, ServerForm } from "./ServerChoice";
import PushSettings, { InstallApp } from "./PushSettings";
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@avel/ui";
import { Settings, Bell, BellOff } from "lucide-react";
import SelectField from "./SelectField";

const system = matchMedia("(prefers-color-scheme: dark)");
export function read(key: string) {
  try {
    return localStorage.getItem("softmeet." + key);
  } catch {
    return null;
  }
}
export function save(key: string, value: string) {
  try {
    localStorage.setItem("softmeet." + key, value);
  } catch {
    /* Session only */
  }
}
let theme = read("theme") || "auto";
let sounds = read("sounds") !== "off";
function applyTheme() {
  const dark = theme === "dark" || (theme === "auto" && system.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
system.addEventListener("change", applyTheme);
applyTheme();

let audio: AudioContext | undefined;
// Initialize on the join gesture, before asynchronous admission and LiveKit events.
export function startAudio() {
  if (!sounds || !window.AudioContext) return;
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
  } catch {
    /* Audio may be unavailable on this device. */
  }
}
export function closeAudio() {
  void audio?.close().catch(() => {});
  audio = undefined;
}
const tones = {
  enter: [523, 784],
  leave: [659, 440],
  request: [880, 659, 880],
};
export function playNotification(event: keyof typeof tones) {
  const ctx = audio;
  if (!sounds || !ctx || ctx.state !== "running") return;
  tones[event].forEach((frequency, index) => {
    const start = ctx.currentTime + 0.13 * index;
    const oscillator = ctx.createOscillator();
    const volume = ctx.createGain();
    oscillator.frequency.value = frequency;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.055, start + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.19);
    oscillator.connect(volume).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.2);
  });
}

export default function Preferences({
  inCall = false,
  internal = false,
}: {
  inCall?: boolean;
  internal?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(theme);
  const [enabled, setEnabled] = useState(sounds);
  return (
    <>
      <Button
        className="preferences"
        variant="ghost"
        aria-label="Preferenze"
        title="Preferenze"
        onClick={() => setOpen(true)}
      >
        <Settings />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Preferenze</DialogTitle>
          <DialogDescription>
            Le impostazioni vengono salvate su questo dispositivo.
          </DialogDescription>
          <div className="fields">
            <SelectField
              label="Tema"
              value={mode}
              options={[
                ["auto", "Automatico (sistema)"],
                ["light", "Chiaro"],
                ["dark", "Scuro"],
              ]}
              onChange={(value) => {
                theme = value;
                setMode(value);
                save("theme", value);
                applyTheme();
              }}
            />
            <Button
              variant="secondary"
              aria-label="Notifiche sonore"
              aria-pressed={enabled}
              onClick={() => {
                sounds = !enabled;
                setEnabled(sounds);
                save("sounds", sounds ? "on" : "off");
                if (inCall && sounds) startAudio();
                if (!sounds) closeAudio();
              }}
            >
              {enabled ? <Bell /> : <BellOff />} Notifiche sonore{" "}
              {enabled ? "attive" : "disattivate"}
            </Button>
            <small>
              Suoni per ingressi, uscite e richieste di ammissione. L’audio
              della conversazione resta invariato.
            </small>
            {canSelectServer && !inCall && <ServerForm />}
            {internal && open && <PushSettings />}
            {!inCall && <InstallApp />}
            <Button onClick={() => setOpen(false)}>Fine</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
