import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const password = "softmeet-test-login";
const admin = "test@example.org";
async function login(page: Page, email = admin) {
  const res = await page.request.post("/api/login", {
    data: { email, password },
  });
  expect(res.ok()).toBeTruthy();
}
async function internalRoom(page: Page) {
  const response = await page.request.post("/api/rooms", {
    data: { name: "Test " + randomUUID(), icon: 0, public: false, expires: 0 },
  });
  return "/" + (await response.json()).id;
}
test.beforeEach(async ({ page }) => login(page));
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
  await page.getByRole("checkbox", { name: /Anna/ }).check();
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
  await page.getByRole("checkbox", { name: /Anna/ }).uncheck();
  await page.getByRole("checkbox", { name: /Luca/ }).check();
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
  await page.request.post("/api/logout", { data: {} });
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
