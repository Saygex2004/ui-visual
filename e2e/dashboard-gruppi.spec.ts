// Named groups and the CSV downloads (DOMAIN_RULES.md §17), end to end, in
// both views that have them: rows ticked in the table go into a new group,
// the group filters the table (by id in the URL — never a codice fiscale),
// it downloads as a CSV for Italian Excel, a scheda downloads its own row,
// and the group is renamed and deleted. The API side (shared groups, names
// unique per view, a deleted item leaving its groups) is asserted in
// modules/gruppi/gruppi.integration.test.ts.
//
// Named dashboard-* so it runs after auth-flow, which needs the first login.
import { readFile } from 'node:fs/promises';
import { test, expect, type Download, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

const RUN_ID = String(Date.now()).slice(-6);
// Fictional codes with the right check character.
const CF_A = 'FRRLCU82C10H501S';
const CF_B = 'MRTGLI77D52F205B';

async function scaricato(page: Page, azione: () => Promise<void>): Promise<[Download, string]> {
  const [download] = await Promise.all([page.waitForEvent('download'), azione()]);
  const percorso = await download.path();
  return [download, await readFile(percorso!, 'utf8')];
}

async function inserisci(page: Page, cf: string) {
  await page.getByRole('button', { name: 'Nuova ricerca' }).click();
  const finestra = page.getByRole('dialog', { name: 'Nuova ricerca' });
  await finestra.getByLabel('Codice fiscale della persona').fill(cf);
  await finestra.getByLabel('Portafoglio crediti').fill('Adriano');
  await finestra.getByRole('button', { name: 'Inserisci e cerca' }).click();
  // The scheda opens on the new person; back to the list.
  await expect(finestra).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Chiudi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function nuovoGruppo(page: Page, nome: string, colore?: string) {
  await page.getByRole('button', { name: 'Aggiungi a un gruppo' }).click();
  const finestra = page.getByRole('dialog', { name: /a un gruppo/ });
  const nuovo = finestra.getByRole('radio', { name: 'Nuovo gruppo' });
  if (await nuovo.isVisible()) await nuovo.check();
  await finestra.getByLabel('Nome del gruppo').fill(nome);
  // A free colour is proposed; the operator may pick another.
  await expect(finestra.getByRole('radio', { checked: true }).last()).toBeVisible();
  if (colore) await finestra.getByRole('radio', { name: colore, exact: true }).check();
  await finestra.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  await expect(finestra).toHaveCount(0);
}

test('people: a named group, filtered and downloaded as CSV', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/sister');
  await inserisci(page, CF_A);
  await inserisci(page, CF_B);

  const riga = (cf: string) =>
    page.locator('.sister-table .data-table-body-row').filter({ hasText: cf });
  await riga(CF_A).getByRole('checkbox').check();
  await riga(CF_B).getByRole('checkbox').check();
  const barra = page.locator('.gruppi-bar');
  await expect(barra).toContainText('2 selezionati');
  // Ticking is not opening.
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const nome = `Debitori ${RUN_ID}`;
  await nuovoGruppo(page, nome, 'Viola');
  await expect(barra).not.toContainText('selezionati');

  // The rows take the group's colour; the «Gruppi» column names it.
  const righe = page.locator('.sister-table .data-table-body-row');
  await expect(riga(CF_A)).toHaveClass(/riga-gruppo/);
  await expect(riga(CF_A)).toHaveAttribute('style', /--riga-gruppo: var\(--gruppo-viola\)/);
  await expect(riga(CF_A).locator('.gruppi-chip')).toContainText(nome);
  await expect(page.locator('.sister-table thead')).toContainText('Gruppi');
  expect(await righe.count()).toBeGreaterThanOrEqual(2);

  await barra.getByLabel('Gruppo').selectOption({ label: `${nome} (2)` });
  await expect(page).toHaveURL(/gruppo=/);
  expect(page.url()).not.toContain(CF_A);
  await expect(page.locator('.sister-table .data-table-body-row')).toHaveCount(2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/24-sister-gruppo.png' });

  const [file, testo] = await scaricato(page, () =>
    barra.getByRole('button', { name: 'Scarica CSV del gruppo' }).click(),
  );
  expect(file.suggestedFilename()).toMatch(/^persone_Debitori_\d{6}_\d{4}-\d{2}-\d{2}\.csv$/);
  const linee = testo.split('\r\n');
  expect(linee[0]).toBe(
    '\uFEFFCodice fiscale;Nominativo;Portafoglio crediti;Gruppi;Fabbricati;Terreni;Partecipazioni;Stato ricerca;Ultima ricerca;Ricercata da;Inserita il',
  );
  expect(linee.filter((l) => l.startsWith(CF_A) || l.startsWith(CF_B))).toHaveLength(2);
  expect(testo).toContain(`;Adriano;${nome};`);

  // The scheda names its groups and downloads its own file: its properties
  // (dashboard-sister.spec.ts reads them), every row about this person.
  await riga(CF_A).getByRole('button', { name: 'Apri', exact: true }).click();
  const scheda = page.getByRole('dialog');
  await expect(scheda.locator('.workspace-facts')).toContainText(nome);
  const [fileScheda, unaRiga] = await scaricato(page, () =>
    scheda.getByRole('button', { name: 'Scarica scheda (CSV)' }).click(),
  );
  expect(fileScheda.suggestedFilename()).toMatch(/^persona_.+_\d{4}-\d{2}-\d{2}\.csv$/);
  const lineeScheda = unaRiga.split('\r\n').filter(Boolean);
  expect(lineeScheda[0]).toMatch(/^\uFEFFCodice fiscale;Cognome;Nome;/);
  expect(lineeScheda.length).toBeGreaterThanOrEqual(2);
  expect(lineeScheda.slice(1).every((l) => l.startsWith(`${CF_A};`))).toBe(true);
  await scheda.getByRole('button', { name: 'Chiudi' }).click();

  // On a phone the bar wraps and the page does not scroll sideways.
  await page.setViewportSize({ width: 375, height: 800 });
  await riga(CF_B).getByRole('checkbox').check();
  await expect(barra).toContainText('1 selezionato');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: 'aste-shots/26-sister-gruppo-telefono.png' });
});

test('procedures: a named group, renamed, downloaded, deleted', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/procedure');
  const riga = (testo: string) =>
    page.locator('.procedure-table .data-table-body-row').filter({ hasText: testo });
  await riga('IMMOBILIARE TIBERINA').getByRole('checkbox').check();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const nome = `Da seguire ${RUN_ID}`;
  await nuovoGruppo(page, nome);
  const barra = page.locator('.gruppi-bar');
  await barra.getByLabel('Gruppo').selectOption({ label: `${nome} (1)` });
  await expect(page.locator('.procedure-table .data-table-body-row')).toHaveCount(1);

  const altro = `Tiberina ${RUN_ID}`;
  await barra.getByRole('button', { name: 'Rinomina' }).click();
  const finestra = page.getByRole('dialog', { name: 'Rinomina il gruppo' });
  await finestra.getByLabel('Nome del gruppo').fill(altro);
  await finestra.getByRole('button', { name: 'Rinomina' }).click();
  await expect(barra.getByLabel('Gruppo')).toContainText(`${altro} (1)`);

  // Its colour, changed: the row follows.
  await barra.getByRole('button', { name: 'Colore' }).click();
  const colori = page.getByRole('dialog', { name: /Colore del gruppo/ });
  await colori.getByRole('radio', { name: 'Verde', exact: true }).check();
  await colori.getByRole('button', { name: 'Salva colore' }).click();
  const tiberina = riga('IMMOBILIARE TIBERINA');
  await expect(tiberina).toHaveAttribute('style', /--riga-gruppo: var\(--gruppo-verde\)/);
  await expect(tiberina.locator('.gruppi-chip')).toContainText(altro);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/25-procedure-gruppo.png' });
  // The same in the dark theme.
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'dark'));
  await page.reload();
  await expect(tiberina).toHaveClass(/riga-gruppo/);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/27-procedure-gruppo-scuro.png' });
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));
  await page.reload();

  // The CSV comes from the server: the questionnaire travels with the row.
  const [file, testo] = await scaricato(page, () =>
    barra.getByRole('button', { name: 'Scarica CSV del gruppo' }).click(),
  );
  expect(file.suggestedFilename()).toMatch(/^procedure_Tiberina_\d{6}_\d{4}-\d{2}-\d{2}\.csv$/);
  const [intestazione, ...righe] = testo.split('\r\n').filter(Boolean);
  expect(intestazione).toMatch(/^\uFEFFNumero;Anno;Tribunale;Nome procedura;Codice fiscale;/);
  expect(intestazione).toContain('Credito privilegiato (€)');
  expect(righe).toHaveLength(1);
  expect(righe[0]).toContain('IMMOBILIARE TIBERINA');
  expect(righe[0]).toContain(altro);
  // The number is kept as written, not read as a number or a date.
  expect(righe[0]).toMatch(/^"=""[^"]+""";"=""\d{4}""";/);

  // The scheda downloads its own row, without a round trip.
  await riga('IMMOBILIARE TIBERINA').getByRole('button', { name: 'Apri scheda' }).click();
  const scheda = page.getByRole('dialog');
  await expect(scheda.locator('.workspace-facts')).toContainText(altro);
  const [, unaRiga] = await scaricato(page, () =>
    scheda.getByRole('button', { name: 'Scarica CSV' }).click(),
  );
  expect(unaRiga.split('\r\n').filter(Boolean)).toHaveLength(2);
  await page.keyboard.press('Escape');

  await barra.getByRole('button', { name: 'Elimina gruppo' }).click();
  await page
    .getByRole('alertdialog')
    .or(page.getByRole('dialog'))
    .getByRole('button', { name: 'Elimina gruppo' })
    .click();
  await expect(page).not.toHaveURL(/gruppo=/);
  await expect(barra.getByLabel('Gruppo')).not.toContainText(altro);
  // The procedure itself is still there.
  await expect(riga('IMMOBILIARE TIBERINA')).toBeVisible();
});
