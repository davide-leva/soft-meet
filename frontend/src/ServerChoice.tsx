import { Capacitor, registerPlugin } from "@capacitor/core";
import { Button, Card } from "@avel/ui";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import Brand from "./Brand";

const server = registerPlugin<{
  select(options: { origin: string }): Promise<void>;
}>("SoftMeetServer");
export const canSelectServer = Capacitor.getPlatform() === "android";
export const needsServer =
  canSelectServer && location.hostname === "setup.invalid";

export function ServerForm() {
  const [address, setAddress] = useState(needsServer ? "" : location.origin);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function connect(reset = false) {
    if (busy) return;
    setError("");
    let origin = "";
    if (!reset) {
      try {
        const value = address.trim();
        const url = new URL(value.includes("://") ? value : "https://" + value);
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.pathname !== "/" ||
          url.search ||
          url.hash ||
          url.hostname === "setup.invalid" ||
          url.port === "0"
        )
          throw Error();
        origin = url.origin;
      } catch {
        setError(
          "Inserisci il dominio o l’indirizzo HTTPS del server senza percorso.",
        );
        return;
      }
    }
    setBusy(true);
    try {
      await server.select({ origin });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Impossibile collegarsi al server.",
      );
      setBusy(false);
    }
  }
  return (
    <form
      className="fields server-form"
      onSubmit={(event) => {
        event.preventDefault();
        void connect();
      }}
    >
      <label>
        Server SoftMeet
        <input
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="off"
          placeholder="https://meet.example.org"
          required
          value={address}
          disabled={busy}
          onChange={(v) => {
            setAddress(v.target.value);
            setError("");
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <Button
        type="submit"
        disabled={busy || !address.trim() || address.trim() === location.origin}
      >
        {busy
          ? "Verifica in corso…"
          : needsServer
            ? "Connetti"
            : "Cambia server"}
        <ArrowRight />
      </Button>
      {!needsServer && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => void connect(true)}
        >
          Dimentica indirizzo
        </Button>
      )}
    </form>
  );
}

export default function ServerChoice() {
  return (
    <main className="server-choice">
      <Card>
        <Brand />
        <h1>Connettiti al tuo server</h1>
        <p>
          Inserisci l’indirizzo della tua istanza SoftMeet. Potrai cambiarlo
          nelle Preferenze.
        </p>
        <ServerForm />
      </Card>
    </main>
  );
}
