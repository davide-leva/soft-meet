import { test, expect } from "@playwright/test";
test("scadenza di una temporanea e persistenza delle quotidiane", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await expect(page.locator(".room")).toHaveCount(6);
  await page.clock.fastForward("09:00:00");
  await expect(page.locator(".room")).toHaveCount(3);
  await expect(page.getByText("Daily Standup")).toBeVisible();
});
test("stanza temporanea pubblica, ospite e video tra schede", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Nuova stanza" }).click();
  await page.getByPlaceholder("Es. Riunione di team").fill("Test ospiti");
  await page.locator("select").first().selectOption("temp");
  await page.locator("select").last().selectOption("true");
  await page.getByText("Crea stanza").click();
  await page.reload();
  await expect(page.getByText("Test ospiti")).toBeVisible();
  await page.locator(".room").first().getByText("Entra").click();
  const id = (await page.locator("[role=dialog] p").innerText())
    .split("Codice ")[1]
    .split(" ")[0];
  await page.getByText("Entra nella stanza").click();
  const other = await context.newPage();
  await other.goto("/#" + id);
  await other.getByLabel("Il tuo nome").fill("Ospite");
  await other.getByText("Entra nella stanza").click();
  await expect(page.locator(".screen")).toHaveCount(2);
  await page.getByLabel("Videocamera").click();
  await expect
    .poll(() =>
      other
        .locator("video")
        .last()
        .evaluate((v: HTMLVideoElement) => v.videoWidth),
    )
    .toBeGreaterThan(0);
  await page.getByText("Esci").click();
  await expect(other.locator(".screen")).toHaveCount(1);
});
test("link interno e gestione utenti", async ({ page }) => {
  await page.goto("/#day-std");
  await expect(page.getByText(/riservata/)).toBeVisible();
  await page.getByText("Davide Leva").click();
  await page.getByText("Entra nella stanza").click();
  await page.getByText("Esci").click();
  await page.getByText("Utenti").click();
  await page.getByText("Aggiungi utente").click();
  await page.getByLabel("Nome e cognome").fill("Anna Bianchi");
  await page.getByLabel("Email").fill("anna@example.com");
  await page.getByText("Aggiungi", { exact: true }).click();
  await expect(page.getByText("Anna Bianchi")).toBeVisible();
});
test("filtro e ricerca mobile", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page.getByText("Filtri").click();
  await page.getByText("Pubbliche").click();
  await expect(page.locator(".room")).toHaveCount(2);
  await page.getByPlaceholder("Cerca stanze...").fill("Coffee");
  await expect(page.locator(".room")).toHaveCount(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toEqual(360);
});
