import { test, expect, type Page, type Cookie } from "@playwright/test";
import { randomUUID } from "node:crypto";

const password = "softmeet-test-login";
const admin = "test@example.org";
async function login(page: Page, email = admin) {
  const res = await page.request.post("/api/login", {
    data: { email, password },
  });
  expect(res.status()).toBe(200);
}
async function internalRoom(page: Page) {
  const response = await page.request.post("/api/rooms", {
    data: { name: "Test " + randomUUID(), icon: 0, public: false, expires: 0 },
  });
  return "/" + (await response.json()).id;
}
// Keep a single admin session per worker so the suite respects the login rate limit.
let adminCookies: Cookie[];
test.beforeEach(async ({ page }) => {
  if (!adminCookies) {
    await login(page);
    adminCookies = await page.context().cookies();
  } else {
    await page.context().addCookies(adminCookies);
  }
});
test("stanza temporanea pubblica, ospite e video tra schede", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Nuova stanza" }).click();
  await page.getByPlaceholder("Es. Riunione di team").fill("Test ospiti");
  await page.getByRole("combobox", { name: "Tipo di stanza" }).click();
  await page.getByRole("option", { name: "Temporanea" }).click();
  await page.getByRole("combobox", { name: "Accesso" }).click();
  await page.getByRole("option", { name: /Pubblica/ }).click();
  await page.getByText("Crea stanza").click();
  await expect(page.getByText("Test ospiti")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Test ospiti")).toBeVisible();
  await page.locator(".room").first().getByText("Entra").click();
  const id = (await page.locator("[role=dialog] p").innerText())
    .split("Codice ")[1]
    .split(" ")[0];
  expect(id).toMatch(/^[a-z0-9]{7}$/);
  await page.getByRole("button", { name: "Webcam" }).click();
  await expect
    .poll(() =>
      page
        .getByLabel("Anteprima webcam")
        .evaluate((v: HTMLVideoElement) => v.videoWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Microfono" }).click();
  await page.getByText("Entra nella stanza").click();
  for (const source of ["camera", "microphone"]) {
    await expect(
      page.locator(`button[data-lk-source="${source}"]`),
    ).toHaveAttribute("data-lk-enabled", "true");
  }
  const other = await browser.newPage();
  await other.goto("/" + id);
  const unauthorized = await other.request.post("/api/meeting", {
    data: { action: "host", id, name: "Davide Leva" },
  });
  expect(unauthorized.status()).toBe(403);
  await other.getByLabel("Il tuo nome").fill("   ");
  await other.getByText("Chiedi di entrare").click();
  await expect(other.getByLabel("Il tuo nome")).toBeVisible();
  await other.getByLabel("Il tuo nome").fill("Marco");
  await other.getByText("Chiedi di entrare").click();
  await expect(page.getByText("Marco", { exact: true })).toBeVisible();
  await other.getByText("Annulla").click();
  await expect(page.getByText("Marco", { exact: true })).toHaveCount(0);
  await other.goto("/" + id);
  await other.getByLabel("Il tuo nome").fill("Ospite");
  await other.getByText("Chiedi di entrare").click();
  await expect(other.getByText(/attendi che/)).toBeVisible();
  await expect(page.getByText("Ospite", { exact: true })).toBeVisible();
  await expect(other.locator(".lk-video-conference")).toHaveCount(0);
  await expect(page.locator(".lk-participant-tile")).toHaveCount(1);
  await page.getByText("Rifiuta").click();
  await expect(other.getByText(/ha rifiutato/)).toBeVisible();
  await other.reload();
  await other.getByLabel("Il tuo nome").fill("Anna");
  await other.getByText("Chiedi di entrare").click();
  await page.getByText("Ammetti").click();
  await expect(page.locator(".lk-participant-tile")).toHaveCount(2);
  await expect(other.locator(".lk-participant-tile")).toHaveCount(2);
  await expect(
    other.locator('button[data-lk-source="camera"]'),
  ).toHaveAttribute("data-lk-enabled", "false");
  await expect
    .poll(() =>
      other
        .locator(
          '.lk-participant-tile[data-lk-local-participant="false"] video',
        )
        .evaluate((v: HTMLVideoElement) => v.videoWidth),
    )
    .toBeGreaterThan(0);
  await page.locator(".lk-disconnect-button").click();
  await expect(other.locator(".lk-participant-tile")).toHaveCount(1);
  await other.close();
});
test("schermo e videocamera indipendenti tra schede", async ({
  page,
  context,
}) => {
  const url = await internalRoom(page);
  await page.goto(url);

  await page.getByText("Entra nella stanza").click();
  const other = await context.newPage();
  await other.goto(url);

  await other.getByText("Entra nella stanza").click();
  await expect(page.locator(".lk-participant-tile")).toHaveCount(2);
  await page.locator('button[data-lk-source="camera"]').click();
  await expect(
    other.locator(
      '.pair .gallery .lk-participant-tile[data-lk-local-participant="false"]',
    ),
  ).toHaveCount(1);
  await expect(
    other.locator(
      '.pair .filmstrip .lk-participant-tile[data-lk-local-participant="true"]',
    ),
  ).toHaveCount(1);
  await other.locator(".gallery .expand-feed").click();
  await expect(other.locator(".lk-participant-tile")).toHaveCount(1);
  await other.getByRole("button", { name: "Ripristina vista" }).click();
  await other.getByRole("button", { name: "Vista a griglia" }).click();
  await expect(other.locator(".gallery .lk-participant-tile")).toHaveCount(2);
  await other.getByRole("button", { name: "Vista automatica" }).click();
  const share = page.locator('button[data-lk-source="screen_share"]');
  await share.click();
  const shared = other.locator(
    '.lk-participant-tile[data-lk-source="screen_share"] video',
  );
  await expect(shared).toBeVisible();
  await expect(
    other.locator(
      '.gallery .lk-participant-tile[data-lk-source="screen_share"]',
    ),
  ).toHaveCount(1);
  await expect(other.locator(".filmstrip .lk-participant-tile")).toHaveCount(2);
  await expect
    .poll(() => shared.evaluate((v: HTMLVideoElement) => v.videoWidth))
    .toBeGreaterThan(0);
  await share.click();
  await expect(shared).toHaveCount(0);
  await expect(
    other.locator(
      '.lk-participant-tile[data-lk-local-participant="false"] video',
    ),
  ).toBeVisible();
  await share.click();
  await expect(shared).toBeVisible();
  await page
    .locator('.lk-participant-tile[data-lk-source="screen_share"] video')
    .evaluate((v: HTMLVideoElement) => {
      const track = (v.srcObject as MediaStream).getVideoTracks()[0];
      track.stop();
      track.dispatchEvent(new Event("ended"));
    });
  await expect(shared).toHaveCount(0);
});
test("solo gli invitati vedono la stanza e possono entrare dal link", async ({
  page,
  browser,
}) => {
  for (const name of ["Anna", "Luca"]) {
    const res = await page.request.post("/api/users", {
      data: { email: name.toLowerCase() + "@example.org", name, password },
    });
    expect(res.status()).toBe(201);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Nuova stanza" }).click();
  await page.getByLabel("Nome stanza").fill("Colloquio");
  await page.getByRole("combobox", { name: "Destinatari" }).click();
  await page.getByRole("option", { name: "Solo utenti selezionati" }).click();
  await expect(page.getByText("Crea stanza")).toBeDisabled();
  await page.getByRole("button", { name: "Persone autorizzate" }).click();
  await page.getByRole("option", { name: /Anna/ }).click();
  await page.getByRole("button", { name: "Conferma · 1" }).click();
  await page.getByText("Crea stanza").click();
  await expect(page.getByText("Colloquio")).toBeVisible();
  const url =
    "/" + (await (await page.request.get("/api/state")).json()).rooms[0].id;
  const other = await browser.newPage();
  await login(other, "luca@example.org");
  await other.goto(url);
  await expect(other.getByText(/Non sei tra/)).toBeVisible();
  await other.keyboard.press("Escape");
  await expect(other.getByText("Colloquio")).toHaveCount(0);
  const invited = await browser.newPage();
  await login(invited, "anna@example.org");
  await invited.goto(url);

  await invited.getByText("Entra nella stanza").click();
  await expect(invited.locator(".lk-control-bar")).toBeVisible();
  await page.getByLabel("Opzioni Colloquio").click();
  await page.getByText("Modifica").click();
  await page.getByLabel("Rimuovi anna@example.org").click();
  await page.getByRole("button", { name: "Persone autorizzate" }).click();
  await page.getByRole("option", { name: /Luca/ }).click();
  await page.getByRole("button", { name: "Conferma · 1" }).click();
  await page.getByText("Salva modifiche").click();
  await expect(invited.locator(".lk-video-conference")).toHaveCount(0, {
    timeout: 10000,
  });
  await invited.goto(url);
  await invited.reload();
  await expect(invited.getByText(/Non sei tra/)).toBeVisible();
  await expect(other.getByText("Colloquio")).toBeVisible();
  await other.close();
  await invited.close();
});
test("link interno e gestione utenti", async ({ page }) => {
  const url = await internalRoom(page);
  await page.context().clearCookies();
  await page.goto(url);
  await expect(page.getByText(/riservata/)).toBeVisible();
  await page.getByLabel("Email").fill(admin);
  await page.locator('input[name="password"]').fill(password);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Accedi" })
    .click();

  await page.getByText("Entra nella stanza").click();
  await page.locator(".lk-disconnect-button").click();
  await page.getByText("Utenti").click();
  await page.getByText("Aggiungi utente").click();
  await page.getByLabel("Nome e cognome").fill("Anna Bianchi");
  await page.getByLabel("Email").fill("anna@example.com");
  await page.locator('input[name="password"]').fill(password);
  await page.getByText("Aggiungi", { exact: true }).click();
  await expect(page.getByText("Anna Bianchi")).toBeVisible();
});
test("filtro e ricerca mobile", async ({ page }) => {
  await page.request.post("/api/rooms", {
    data: { name: "Coffee", public: true, icon: 0, expires: 0 },
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page.getByText("Filtri").click();
  await page.getByText("Pubbliche").click();
  await expect(page.getByText("Coffee")).toBeVisible();
  await page.getByPlaceholder("Cerca stanze...").fill("Coffee");
  await expect(page.locator(".room")).toHaveCount(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toEqual(360);
});
test("menu della stanza su mobile e da tastiera", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/");
  await page.getByRole("button", { name: "Nuova stanza" }).click();
  const type = page.getByRole("combobox", { name: "Tipo di stanza" });
  await type.press("Enter");
  await expect(page.getByRole("option", { name: /Quotidiana/ })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("option", { name: "Temporanea" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(type).toHaveText("Temporanea");
  const expiry = page.getByRole("combobox", { name: "Scadenza" });
  const initial = await expiry.innerText();
  await expiry.click();
  await page.getByRole("option", { name: "Tra 15 minuti" }).click();
  await expect(expiry).not.toHaveText(initial);
  const access = page.getByRole("combobox", { name: "Accesso" });
  await access.click();
  await expect(page.getByRole("option", { name: /Pubblica/ })).toBeInViewport({
    ratio: 1,
  });
  await page.keyboard.press("Escape");
  await expect(access).toBeFocused();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("anteprima locale e rilascio della webcam", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(await internalRoom(page));
  const camera = page.getByRole("button", { name: "Webcam" });
  await expect(camera).toHaveAttribute("aria-pressed", "false");
  await camera.click();
  const preview = page.getByLabel("Anteprima webcam");
  await expect(preview).toBeVisible();
  const track = await preview.evaluateHandle(
    (v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0],
  );
  await expect(page.getByRole("button", { name: "Microfono" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.keyboard.press("Escape");
  await expect.poll(() => track.evaluate((t) => t.readyState)).toBe("ended");
});

test("webcam negata, ingresso con solo microfono", async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = (constraints) =>
      constraints?.video
        ? Promise.reject(new DOMException("Denied", "NotAllowedError"))
        : original(constraints);
  });
  await page.goto(await internalRoom(page));
  await page.getByRole("button", { name: "Webcam" }).click();
  await expect(page.getByText(/Webcam non disponibile/)).toBeVisible();
  await page.getByRole("button", { name: "Microfono" }).click();
  await page.getByText("Entra nella stanza").click();
  await expect(
    page.locator('button[data-lk-source="microphone"]'),
  ).toHaveAttribute("data-lk-enabled", "true");
  await expect(page.locator('button[data-lk-source="camera"]')).toHaveAttribute(
    "data-lk-enabled",
    "false",
  );
});

test("invito senza cancelletto, ricarica, chat e partecipanti", async ({
  page,
  context,
}) => {
  const path = await internalRoom(page);
  await page.goto("/");
  const url = new URL(path, page.url()).href;
  await page.getByLabel("Link o codice").fill(url);
  await page.getByRole("button", { name: "Partecipa", exact: true }).click();
  await expect(page).toHaveURL(url);
  await page.reload();
  await page.getByText("Entra nella stanza").click();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page
    .locator(".call-head")
    .getByRole("button", { name: "Copia link" })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(url);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByLabel("Messaggio", { exact: true }).fill("Ciao a tutti!");
  await page.getByRole("button", { name: "Invia", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Ciao a tutti!");
  await page.getByRole("button", { name: "Partecipanti", exact: true }).click();
  await expect(page.locator(".person")).toHaveCount(1);
  await page.getByRole("button", { name: "Esci dalla riunione" }).click();
  await expect(page).toHaveURL(new URL("/", url).href);
});

test("due condivisioni automatiche e colori distinti anche a parità di nome", async ({
  page,
  context,
}) => {
  const url = await internalRoom(page);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto(url);
    await tab.getByText("Entra nella stanza").click();
    await tab.locator('button[data-lk-source="screen_share"]').click();
  }
  const screens = page.locator(".screen-slot");
  await expect(screens).toHaveCount(2);
  const cameras = page.locator(
    '.filmstrip .lk-participant-tile[data-lk-source="camera"]',
  );
  await expect(cameras).toHaveCount(2);
  const colors = await cameras.evaluateAll((tiles) =>
    tiles.map((t) => getComputedStyle(t).getPropertyValue("--tone")),
  );
  expect(new Set(colors).size).toBe(2);
  await screens.first().getByRole("button").click();
  await expect(page.locator(".expanded .lk-participant-tile")).toHaveCount(1);
  await page.getByLabel("Ripristina vista").click();
  await expect(screens).toHaveCount(2);
  await other.locator('button[data-lk-source="screen_share"]').click();
  await expect(screens).toHaveCount(1);
});

test("un co-host ammette, silenzia ed espelle un ospite senza il creatore", async ({
  page,
  browser,
}) => {
  test.setTimeout(65000);
  const email = "moderatore@example.org";
  const created = await page.request.post("/api/users", {
    data: { email, password, name: "Giulia" },
  });
  expect(created.status()).toBe(201);
  const res = await page.request.post("/api/rooms", {
    data: { name: "Sala moderata", icon: 0, public: true, expires: 0 },
  });
  const { id } = await res.json();
  const url = "/" + id;
  const cohost = await browser.newPage();
  const guest = await browser.newPage();
  await login(cohost, email);
  await cohost.goto(url);
  await cohost.getByText("Entra nella stanza").click();
  await expect(cohost.locator(".call-bar")).toBeVisible();
  await guest.goto(url);
  await guest.getByLabel("Il tuo nome").fill("Paolo");
  await guest.getByRole("button", { name: "Microfono", exact: true }).click();
  await guest.getByText("Chiedi di entrare").click();
  await cohost.getByText("Ammetti").click();
  const mic = (p: Page) => p.locator('button[data-lk-source="microphone"]');
  await expect(mic(guest)).toHaveAttribute("data-lk-enabled", "true");
  await guest.getByLabel("Partecipanti", { exact: true }).click();
  await expect(guest.getByText("Co-host", { exact: true })).toBeVisible();
  await expect(
    guest.getByRole("button", { name: /Silenzia|Espelli/ }),
  ).toHaveCount(0);
  await cohost.getByLabel("Partecipanti", { exact: true }).click();
  await cohost.getByLabel("Silenzia Paolo").click();
  await expect(mic(guest)).toHaveAttribute("data-lk-enabled", "false");
  await mic(guest).click();
  await expect(mic(guest)).toHaveAttribute("data-lk-enabled", "true");
  await mic(cohost).click();
  await expect(mic(cohost)).toHaveAttribute("data-lk-enabled", "true");
  await cohost.getByText("Silenzia tutti gli altri").click();
  await expect(mic(guest)).toHaveAttribute("data-lk-enabled", "false");
  await expect(mic(cohost)).toHaveAttribute("data-lk-enabled", "true");
  await cohost.getByLabel("Espelli Paolo").click();
  const dialog = cohost.getByRole("dialog");
  await expect(dialog).toContainText("richiedere nuovamente");
  await dialog.getByText("Annulla").click();
  await expect(mic(guest)).toBeVisible();
  await cohost.getByLabel("Espelli Paolo").click();
  await dialog.getByRole("button", { name: "Espelli", exact: true }).click();
  await expect(guest.getByText(/Sei stato rimosso/)).toBeVisible();
  await expect(cohost.locator(".person")).toHaveCount(1);
  await guest.reload();
  await expect(guest.getByLabel("Il tuo nome")).toHaveValue("Paolo");
  await guest.getByLabel("Il tuo nome").fill("Paolo B.");
  await guest.getByText("Chiedi di entrare").click();
  await expect(cohost.getByText("Paolo B.", { exact: true })).toBeVisible();
  await cohost.getByText("Rifiuta").click();
  await expect(guest.getByText(/ha rifiutato/)).toBeVisible();
  await guest.reload();
  await expect(guest.getByLabel("Il tuo nome")).toHaveValue("Paolo");
  await guest.getByText("Dimentica nome").click();
  await guest.reload();
  await expect(guest.getByLabel("Il tuo nome")).toHaveValue("");
  await guest.close();
  await cohost.close();
});

test("nelle stanze interne il creatore è protetto e l'espulsione consente il rientro", async ({
  page,
  browser,
}) => {
  const email = "interno@example.org";
  const created = await page.request.post("/api/users", {
    data: { email, password, name: "Daniele" },
  });
  expect(created.status()).toBe(201);
  const url = await internalRoom(page);
  const member = await browser.newPage();
  await login(member, email);
  for (const tab of [page, member]) {
    await tab.goto(url);
    await tab.getByText("Entra nella stanza").click();
    await tab.getByLabel("Partecipanti", { exact: true }).click();
  }
  await expect(member.locator(".person")).toHaveCount(2);
  await expect(member.getByText("Creatore", { exact: true })).toBeVisible();
  await expect(member.getByRole("button", { name: /Espelli/ })).toHaveCount(0);
  await page.getByLabel("Espelli Daniele").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("potrà rientrare subito");
  await dialog.getByRole("button", { name: "Espelli", exact: true }).click();
  await expect(member.getByText(/Sei stato rimosso/)).toBeVisible();
  await member.reload();
  await member.getByText("Entra nella stanza").click();
  await expect(page.locator(".person")).toHaveCount(2);
  await member.close();
});

test("tema automatico, preferenze persistenti e pannelli scuri su mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveAttribute("data-theme", "light");
  await page.getByLabel("Preferenze", { exact: true }).first().click();
  await page.getByRole("combobox", { name: "Tema" }).click();
  await page.getByRole("option", { name: "Scuro" }).click();
  const sounds = page.getByRole("button", { name: "Notifiche sonore" });
  await sounds.click();
  await page.getByText("Fine", { exact: true }).click();
  await page.goto(await internalRoom(page));
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("dialog")).toHaveCSS(
    "background-color",
    "rgb(20, 27, 36)",
  );
  await page.getByText("Entra nella stanza").click();
  await page.getByLabel("Partecipanti", { exact: true }).click();
  await expect(page.locator(".call-panel")).toHaveCSS(
    "background-color",
    "rgb(20, 27, 36)",
  );
  await page.getByRole("button", { name: "Preferenze" }).click();
  await expect(sounds).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("combobox", { name: "Tema" }).click();
  await page.getByRole("option", { name: "Chiaro" }).click();
  await expect(root).toHaveAttribute("data-theme", "light");
});

test("notifiche, chiusura per tutti inclusa l'attesa e riuso del link", async ({
  page,
  browser,
}) => {
  const res = await page.request.post("/api/rooms", {
    data: { name: "Chiusura", icon: 0, public: true, expires: 0 },
  });
  const url = "/" + (await res.json()).id;
  await page.addInitScript(() => {
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (time) {
      document.documentElement.dataset.tones =
        (document.documentElement.dataset.tones || "") +
        this.frequency.value +
        ",";
      start.call(this, time);
    };
  });
  await page.goto(url);
  await page.getByText("Entra nella stanza").click();
  await page.getByLabel("Partecipanti", { exact: true }).click();
  const guest = await browser.newPage();
  const waiting = await browser.newPage();
  async function ask(tab: Page, name: string) {
    await tab.goto(url);
    await tab.getByLabel("Il tuo nome").fill(name);
    await tab.getByText("Chiedi di entrare").click();
  }
  await ask(guest, "Elena");
  await page.getByText("Ammetti").click();
  await guest.getByLabel("Partecipanti", { exact: true }).click();
  await expect(guest.getByText("Termina per tutti")).toHaveCount(0);
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-tones", "880,659,880,523,784,");
  await guest.getByLabel("Esci dalla riunione").click();
  await expect(root).toHaveAttribute(
    "data-tones",
    "880,659,880,523,784,659,440,",
  );
  await page.getByRole("button", { name: "Preferenze" }).click();
  await page.getByRole("button", { name: "Notifiche sonore" }).click();
  await page.getByText("Fine", { exact: true }).click();
  await ask(guest, "Elena Rossi");
  await page.getByText("Ammetti").click();
  await expect(guest.locator(".call-bar")).toBeVisible();
  await ask(waiting, "Andrea");
  await expect(page.getByText("Ammetti")).toBeVisible();
  await expect(root).toHaveAttribute(
    "data-tones",
    "880,659,880,523,784,659,440,",
  );
  await page.getByText("Termina per tutti").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Annulla").click();
  await expect(guest.locator(".call-bar")).toBeVisible();
  await page.getByText("Termina per tutti").click();
  await dialog.getByText("Termina per tutti", { exact: true }).click();
  for (const tab of [page, guest, waiting])
    await expect(
      tab.getByText("La riunione è terminata per tutti."),
    ).toBeVisible();
  await guest.reload();
  await expect(guest.getByLabel("Il tuo nome")).toHaveValue("Elena Rossi");
  await page.goto(url);
  await page.getByText("Entra nella stanza").click();
  await expect(page.locator(".call-bar")).toBeVisible();
  await expect(page.getByText("Ammetti")).toHaveCount(0);
  await guest.close();
  await waiting.close();
});

test("calendario mobile, programmazione, ICS, modifica e annullamento", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "Calendario", exact: true }).click();
  await page.getByText("Programma incontro").click();
  await page.getByLabel("Titolo").fill("Revisione trimestrale");
  await page.getByLabel("Data e ora").fill("2035-09-10T14:30");
  await page.getByLabel("Fuso orario").selectOption("Europe/Rome");
  await expect(page.getByLabel("Email esterne")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Stanza" })).toHaveCount(0);
  await page.getByLabel("Icona 3").click();
  await page.getByText("Salva incontro").click();
  await expect(page.getByText("Revisione trimestrale")).toBeVisible();
  await expect(page.locator(".days .event-dot.c2")).toHaveCSS(
    "background-color",
    "rgb(217, 70, 134)",
  );
  await expect(page.locator(".event .tile.c2")).toHaveCSS(
    "color",
    "rgb(217, 70, 134)",
  );
  await expect(page.locator(".event-tools").getByText("Entra")).toHaveCount(0);
  await expect(page.getByText(/Apertura stanza/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  const download = page.waitForEvent("download");
  await page.getByLabel("Scarica calendario ICS").click();
  const stream = await (await download).createReadStream();
  let ics = "";
  for await (const chunk of stream) ics += chunk.toString();
  expect(ics).toContain("DTSTART:20350910T123000Z");
  await page.getByLabel("Modifica incontro").click();
  await page.getByLabel("Titolo").fill("Revisione finale");
  await page.getByText("Salva modifiche").click();
  await expect(page.getByText("Revisione finale")).toBeVisible();
  await page.getByLabel("Annulla incontro").click();
  await page
    .getByRole("dialog")
    .getByText("Annulla incontro", { exact: true })
    .click();
  await expect(page.getByText("Nessun incontro in programma")).toBeVisible();
});

test("allegati LiveKit, download integro e nessuna cronologia per chi entra dopo", async ({
  page,
  context,
}) => {
  const url = await internalRoom(page);
  const other = await context.newPage();
  const enter = async (tab: Page) => {
    await tab.goto(url);
    await tab.getByText("Entra nella stanza").click();
    await expect(tab.locator(".call-bar")).toBeVisible();
  };
  await enter(page);
  await enter(other);
  await page.getByLabel("Chat", { exact: true }).click();
  await expect(page.getByLabel("Allega file")).toBeEnabled();
  const buffer = Buffer.from("Allegato di prova ".repeat(6000));
  const picker = page.getByLabel("File da condividere");
  await picker.setInputFiles({
    name: "test.txt",
    mimeType: "text/plain",
    buffer,
  });
  await expect(other.locator(".call-side i")).toHaveText("1");
  await other.getByLabel("Chat", { exact: true }).click();
  await expect(other.getByText("test.txt")).toBeVisible();
  const pending = other.waitForEvent("download");
  await other.getByText("Scarica").click({ timeout: 8000 });
  const downloaded = await pending;
  expect(downloaded.suggestedFilename()).toBe("test.txt");
  const parts = [];
  for await (const chunk of await downloaded.createReadStream())
    parts.push(chunk);
  expect(Buffer.concat(parts).equals(buffer)).toBeTruthy();
  await picker.setInputFiles({
    name: "vuoto.txt",
    mimeType: "text/plain",
    buffer: Buffer.alloc(0),
  });
  await expect(page.getByText(/file non vuoto/)).toBeVisible();
  const late = await context.newPage();
  await enter(late);
  await late.getByLabel("Chat", { exact: true }).click();
  await expect(late.getByText("Nessun messaggio")).toBeVisible();
});

test("multiselezione mobile con 2000 utenti, ricerca, gruppi e tastiera", async ({
  page,
}) => {
  const people = Array.from({ length: 2000 }, (_, i) => ({
    name: i < 5 ? "Nicolò Bianchi " + i : "Persona " + i,
    email: "persona" + i + "@example.org",
  }));
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    const state = await response.json();
    await route.fulfill({
      response,
      json: { ...state, people: [state.me, ...people] },
    });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.getByRole("button", { name: "Calendario", exact: true }).click();
  await page.getByText("Programma incontro").click();
  const picker = page.getByRole("button", { name: "Invitati interni" });
  await picker.click();
  const search = page.getByRole("combobox", { name: "Cerca per nome o email" });
  await expect(search).toBeFocused();
  await expect(page.getByRole("option")).toHaveCount(25);
  await page.getByLabel("Pagina successiva").click();
  await expect(page.getByText("26–50 di 2000")).toBeVisible();
  await search.fill("nicolo bian");
  await expect(page.getByRole("option")).toHaveCount(5);
  await page.getByText("Aggiungi 5").click();
  await search.fill("persona1999@");
  await search.press("Enter");
  await expect(page.getByRole("option", { selected: true })).toHaveCount(1);
  await search.fill("");
  await page.getByText("Selezionati · 6").click();
  await expect(page.getByRole("option")).toHaveCount(6);
  const dialog = page.locator(".people-dialog");
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await page.getByText("Conferma · 6").click();
  await expect(picker).toContainText("6 / 100");
  await expect(page.locator(".people-chips button")).toHaveCount(3);
  await expect(page.getByText("+3", { exact: true })).toBeVisible();
  await picker.click();
  await search.press("ArrowDown");
  await search.press("Enter");
  await expect(page.getByText("Conferma · 5")).toBeVisible();
  await search.press("Escape");
  await expect(picker).toContainText("6 / 100");
  await page.getByLabel("Rimuovi persona0@example.org").click();
  await expect(picker).toContainText("5 / 100");
});

test("una quotidiana indica la mezzanotte e si può eliminare prima", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Nuova stanza" }).click();
  await page.getByLabel("Nome stanza").fill("Fine giornata");
  await expect(
    page.getByRole("combobox", { name: "Tipo di stanza" }),
  ).toContainText("fino a mezzanotte");
  await page.getByText("Crea stanza").click();
  const card = page.locator(".room").filter({ hasText: "Fine giornata" });
  await expect(card).toContainText("Quotidiana · 00:00");
  await page.getByText("Filtri").click();
  await page.getByText("Quotidiane", { exact: true }).click();
  await card.getByLabel("Opzioni Fine giornata").click();
  await card.getByText("Modifica").click();
  await expect(
    page.getByRole("combobox", { name: "Tipo di stanza" }),
  ).toContainText("fino a mezzanotte");
  await expect(page.getByRole("combobox", { name: "Scadenza" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await card.getByLabel("Opzioni Fine giornata").click();
  await card.getByText("Elimina").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Elimina", exact: true })
    .click();
  await expect(card).toHaveCount(0);
});

test("PWA e preferenze Web Push per dispositivo", async ({ page }) => {
  // Headless Chromium lacks a vendor account and persistent notification permission.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/browser-test",
      options: { applicationServerKey: null },
      keys: { auth: "b".repeat(22), p256dh: "a".repeat(87) },
      unsubscribe: async () => {
        localStorage.removeItem("test-sub");
        return true;
      },
    };
    PushManager.prototype.getSubscription = async () =>
      localStorage.getItem("test-sub")
        ? (subscription as unknown as PushSubscription)
        : null;
    PushManager.prototype.subscribe = async (options) => {
      if (!options?.userVisibleOnly || !options.applicationServerKey)
        throw Error();
      localStorage.setItem("test-sub", "1");
      return subscription as unknown as PushSubscription;
    };
  });
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const manifest = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons)
    expect((await page.request.get(icon.src)).ok()).toBeTruthy();
  const settings = page.getByRole("button", { name: "Preferenze" });
  await settings.click();
  const toggle = page.getByRole("button", { name: "Notifiche push" });
  await toggle.click();
  const chat = page.getByRole("switch", { name: "Chat in secondo piano" });
  await expect(chat).toBeChecked();
  await chat.click();
  await expect(chat).not.toBeChecked();
  await page.reload();
  await settings.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(chat).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(
    (await (await page.request.get("/api/push")).json()).preferences,
  ).toBeNull();
});

test("tablet senza cattura schermo presenta uno screenshot solo dopo conferma", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.addInitScript(() =>
    Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", {
      value: undefined,
    }),
  );
  const url = await internalRoom(page);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto(url);
    await tab.getByText("Entra nella stanza").click();
  }
  await expect(other.locator(".lk-participant-tile")).toHaveCount(2);
  const shared = other.locator(
    '.lk-participant-tile[data-lk-source="screen_share"] video',
  );
  await page.getByRole("button", { name: "Condividi schermo" }).click();
  await page
    .getByLabel("Scegli immagine")
    .setInputFiles({
      name: "tablet.png",
      mimeType: "image/png",
      buffer: await page.screenshot(),
    });
  await expect(page.getByAltText("Anteprima dello screenshot")).toBeVisible();
  await expect(shared).toHaveCount(0);
  await page.getByRole("button", { name: "Presenta a tutti" }).click();
  await expect(shared).toBeVisible();
  await expect
    .poll(() => shared.evaluate((v: HTMLVideoElement) => v.videoWidth))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Interrompi condivisione" }).click();
  await expect(shared).toHaveCount(0);
});
