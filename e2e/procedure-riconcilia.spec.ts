// A Fallco procedure's codice fiscale corrected and put back, and a procedure
// entered by hand while its Fallco twin was removed, reconciled with it
// (DOMAIN_RULES.md §13), as seen in the browser. What moves where, the chat
// counters, who may do it and the refusals are asserted in
// modules/procedure/riconcilia.integration.test.ts. Screenshots go to
// aste-shots/.
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

// Fallco's Milano 99/2020. Reconciling restores it, so it ends listed as it
// began, with no correction and never verified on the registry
// (procedure-rimozione and procedure-stato-registro use it next); it keeps the
// verdict given to the entry made by hand.
const NOME = 'MANIFATTURA LOMBARDA';
const A_MANO = 'MANIF. LOMBARDA SNC';
const CF_FALLCO = 'RSSMRA70A01F205X';
const CF_CORRETTO = '01234567890';

const riga = (page: Page, testo: string) =>
  page.locator('.procedure-table .data-table-body-row').filter({ hasText: testo });

// In «Dati della procedura»: the one in use. (The Fallco panel below keeps
// Fallco's own.)
const valoreCodiceFiscale = (page: Page) =>
  page
    .locator('.procedure-drawer dl', { has: page.locator('dt', { hasText: 'Fonte' }) })
    .locator('dt', { hasText: 'Codice fiscale' })
    .locator('+ dd');

test("a Fallco procedure's codice fiscale is corrected and put back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/procedure?tab=fallimenti');
  await riga(page, NOME).getByRole('button', { name: 'Apri scheda' }).click();
  const scheda = page.locator('.procedure-drawer');
  await expect(valoreCodiceFiscale(page)).toHaveText(CF_FALLCO);

  await scheda.getByRole('button', { name: 'Correggi codice fiscale' }).click();
  const modulo = scheda.locator('.procedure-cf');
  await expect(modulo).toContainText(`Fallco riporta ${CF_FALLCO}.`);
  const campo = modulo.getByLabel('Codice fiscale');
  await expect(campo).toHaveValue(CF_FALLCO);

  // A malformed code is refused before it is sent.
  await campo.fill('12345');
  await modulo.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(modulo).toContainText('11 cifre (società) o 16 lettere e cifre (persona)');

  // Spaces typed with it are dropped.
  await campo.fill('012 345 678 90');
  await modulo.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/44-procedura-cf-correggi.png' });
  await modulo.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(modulo).toHaveCount(0);
  await expect(valoreCodiceFiscale(page)).toContainText(CF_CORRETTO);
  await expect(valoreCodiceFiscale(page)).toContainText(`corretto a mano · Fallco: ${CF_FALLCO}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/45-procedura-cf-corretto.png' });

  // The table shows the corrected one too, after a reload.
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(riga(page, NOME)).toContainText(CF_CORRETTO);

  // Back to Fallco's.
  await riga(page, NOME).getByRole('button', { name: 'Apri scheda' }).click();
  await scheda.getByRole('button', { name: 'Correggi codice fiscale' }).click();
  await expect(campo).toHaveValue(CF_CORRETTO);
  await modulo.getByRole('button', { name: 'Usa quello di Fallco' }).click();
  await expect(modulo).toHaveCount(0);
  await expect(valoreCodiceFiscale(page)).toHaveText(CF_FALLCO);

  // The history says it changed, never what to.
  await scheda.getByRole('tab', { name: 'Storico' }).click();
  await expect(scheda.getByText(/ha modificato: codice fiscale/).first()).toBeVisible();
  await expect(scheda).not.toContainText(CF_CORRETTO);
});

test('a procedure entered by hand while Fallco’s was removed is reconciled', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/procedure?tab=fallimenti');
  const daRiconciliare = page.getByRole('button', { name: /^Da riconciliare con Fallco/ });
  await expect(riga(page, NOME)).toBeVisible();
  await expect(daRiconciliare).toHaveCount(0);

  // Fallco's is removed…
  await riga(page, NOME).getByRole('button', { name: 'Apri scheda' }).click();
  const scheda = page.locator('.procedure-drawer');
  await scheda.getByRole('button', { name: 'Rimuovi', exact: true }).click();
  await page.locator('.ui-confirm').getByRole('button', { name: 'Rimuovi', exact: true }).click();
  await expect(scheda).toHaveCount(0);
  await expect(riga(page, NOME)).toHaveCount(0);

  // …and the same procedure is entered by hand, then given a verdict.
  await page.getByRole('button', { name: 'Nuova procedura' }).click();
  const finestra = page.getByRole('dialog');
  await finestra.getByLabel('Tipo di procedura').selectOption('fallimento');
  await finestra.getByLabel('Tribunale').fill('Milano');
  await finestra.getByLabel('Numero').fill('99');
  await finestra.getByLabel('Anno').fill('2020');
  await finestra.getByLabel('Nome procedura').fill(A_MANO);
  await finestra.getByRole('button', { name: 'Crea procedura' }).click();
  await expect(page).toHaveURL(/procedura=op-/);
  const urlAMano = page.url();
  await expect(scheda.getByRole('heading', { name: A_MANO })).toBeVisible();
  const gemella = scheda.locator('.procedura-gemella');
  await expect(gemella).toContainText('Questa procedura è anche su Fallco, dove era stata rimossa');
  await scheda.getByRole('button', { name: /Da monitorare/ }).click();
  await expect(scheda.getByRole('button', { name: /Da monitorare/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/46-procedura-gemella.png' });

  // The administrators find it listed apart.
  await page.keyboard.press('Escape');
  await expect(riga(page, A_MANO)).toBeVisible();
  await expect(daRiconciliare).toHaveText('Da riconciliare con Fallco (1)');
  await daRiconciliare.click();
  const elenco = page.getByRole('dialog', { name: 'Da riconciliare con Fallco' });
  await expect(elenco).toContainText(A_MANO);
  await expect(elenco).toContainText(
    'Su Fallco era stata rimossa: riconciliandola torna in elenco.',
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/47-procedure-da-riconciliare.png' });

  // At phone width the list fits.
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: 'aste-shots/48-procedure-da-riconciliare-telefono.png' });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await elenco.getByRole('button', { name: `Apri ${A_MANO}` }).click();
  await expect(elenco).toHaveCount(0);
  await expect(scheda.getByRole('heading', { name: A_MANO })).toBeVisible();

  // The twin panel in the dark theme, and on a phone.
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'dark'));
  await page.reload();
  await expect(gemella).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'aste-shots/49-procedura-gemella-scuro.png' });
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.reload();
  await expect(gemella).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await gemella.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/50-procedura-gemella-telefono.png' });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Reconciling asks first.
  await gemella.getByRole('button', { name: 'Riconcilia con Fallco' }).click();
  const conferma = page.locator('.ui-confirm');
  await expect(conferma).toContainText('Non si può annullare.');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/51-procedura-riconcilia-conferma.png' });
  await conferma.getByRole('button', { name: 'Riconcilia', exact: true }).click();

  // Fallco's opens in its place, listed again, with the verdict and the history.
  await expect(page).toHaveURL(/procedura=fc-seedMilano99Cc/);
  await expect(scheda.getByRole('heading', { name: /MANIFATTURA LOMBARDA/ })).toBeVisible();
  await expect(gemella).toHaveCount(0);
  await expect(scheda.getByRole('button', { name: /Da monitorare/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await scheda.getByRole('tab', { name: 'Storico' }).click();
  await expect(
    scheda.getByText(`ha riconciliato con Fallco la procedura inserita a mano «${A_MANO}»`),
  ).toBeVisible();
  await expect(scheda.getByText(/ha cambiato la valutazione: — → Da monitorare/)).toBeVisible();
  await expect(scheda.getByText(/ha ripristinato la procedura nell'elenco/)).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/52-procedura-riconciliata.png' });

  await page.keyboard.press('Escape');
  await expect(riga(page, NOME)).toBeVisible();
  await expect(riga(page, A_MANO)).toHaveCount(0);
  await expect(daRiconciliare).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Procedure rimosse/ })).toHaveCount(0);

  // A link to the entry made by hand leads to Fallco's.
  await page.goto(urlAMano);
  await scheda.getByRole('button', { name: 'Apri la procedura Fallco' }).click();
  await expect(scheda.getByRole('heading', { name: /MANIFATTURA LOMBARDA/ })).toBeVisible();
});
