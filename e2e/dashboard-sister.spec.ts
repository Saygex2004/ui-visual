// "Ricerche Sister" end to end, against the SISTER stand-in
// (e2e/fake-sister.ts): a person is added by codice fiscale and portfolio,
// the search runs on its own — nationwide, then each province and register —
// and the properties land in the scheda, grouped by municipality. The code
// never reaches the URL. A second insert of the same code points at the
// first. Screenshots in both themes and on a phone go to aste-shots/.
//
// Named dashboard-* so it runs after auth-flow, which needs the first login.
import { readFile } from 'node:fs/promises';
import { test, expect, type Download, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

// Fictional codes with the right check character, one per test: the
// emulator keeps what each run inserted.
const CF = {
  light: 'RSSMRA80A01H501U',
  dark: 'BNCLRA75M41F205A',
  phone: 'VRDGPP90E15L219K',
} as const;

async function scaricato(page: Page, azione: () => Promise<void>): Promise<[Download, string]> {
  const [download] = await Promise.all([page.waitForEvent('download'), azione()]);
  const percorso = await download.path();
  return [download, await readFile(percorso!, 'utf8')];
}

async function inserisci(page: Page, cf: string, portafoglio: string) {
  await page.getByRole('button', { name: 'Nuova ricerca' }).click();
  const finestra = page.getByRole('dialog', { name: 'Nuova ricerca' });
  // Typed as an operator pastes it: lower case, with spaces.
  await finestra
    .getByLabel('Codice fiscale della persona')
    .fill(`${cf.slice(0, 6).toLowerCase()} ${cf.slice(6)}`);
  await finestra.getByLabel('Portafoglio crediti').fill(portafoglio);
  await finestra.getByRole('button', { name: 'Inserisci e cerca' }).click();
}

for (const theme of ['light', 'dark'] as const) {
  test(`a person's properties from SISTER — ${theme}`, async ({ page }) => {
    await loginAsAdmin(page);
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);
    await page.goto('/sister');
    await expect(page.getByRole('heading', { name: 'Ricerche Sister' })).toBeVisible();

    // A wrong check character is refused before anything is sent.
    await page.getByRole('button', { name: 'Nuova ricerca' }).click();
    const finestra = page.getByRole('dialog', { name: 'Nuova ricerca' });
    await finestra.getByLabel('Codice fiscale della persona').fill('RSSMRA80A01H501X');
    await expect(finestra.getByRole('alert')).toHaveText(
      'Codice fiscale non valido: controlla i 16 caratteri.',
    );
    await expect(finestra.getByRole('button', { name: 'Inserisci e cerca' })).toBeDisabled();
    await finestra.getByRole('button', { name: 'Annulla' }).click();

    await inserisci(page, CF[theme], theme === 'light' ? 'Augusto' : 'Diocleziano');

    // The scheda opens and the search runs by itself to the end.
    const scheda = page.locator('.sister-drawer');
    const ricerca = scheda.locator('section[aria-labelledby="sister-ricerca-title"]');
    await expect(ricerca.locator('.ui-badge').first()).toHaveText('Completa', { timeout: 30_000 });
    await expect(scheda.getByRole('heading', { name: 'ROSSI MARIO' })).toBeVisible();
    await expect(ricerca).toContainText('Fabbricati: 3 · terreni: 1 · province: 2.');
    await expect(scheda.locator('.sister-provincia')).toHaveCount(3);
    await expect(scheda.locator('.sister-gruppo-title')).toHaveText([
      'LATINA (LT)',
      'FIUMICINO (RM)',
      'ROMA (RM)',
    ]);
    await expect(scheda.locator('.sister-immobili tbody tr')).toHaveCount(4);
    // What the debtor owns, in words: the summary and each category's meaning.
    await expect(scheda.locator('.sister-riepilogo li')).toHaveText(['Abitazioni3', 'Terreni1']);
    await expect(scheda.locator('.sister-categoria').first()).toContainText('Abitazione civile');
    await scheda
      .locator('section[aria-labelledby="sister-immobili-title"]')
      .screenshot({ path: `aste-shots/19-sister-immobili-${theme}.png` });
    await expect(scheda.locator('.sister-immobili').first()).toContainText("Proprieta' per 1/2");

    // The scheda as a file: one row per property, with its province.
    if (theme === 'light') {
      const [file, testo] = await scaricato(page, () =>
        scheda.getByRole('button', { name: 'Scarica scheda (CSV)' }).click(),
      );
      expect(file.suggestedFilename()).toMatch(/^persona_ROSSI_MARIO_\d{4}-\d{2}-\d{2}\.csv$/);
      const linee = testo.split('\r\n').filter(Boolean);
      expect(linee[0]).toBe(
        '\uFEFFCodice fiscale;Cognome;Nome;Data di nascita;Luogo di nascita;Portafoglio crediti;' +
          'Provincia;Sigla provincia;Comune;Codice comune;Tipo;Titolarità;Quota;Sezione;Foglio;' +
          'Particella;Subalterno;Categoria / qualità;Descrizione categoria;Classe;Consistenza;' +
          'Superficie;Rendita (€);Reddito dominicale (€);Reddito agrario (€);Indirizzo;Partita;' +
          'Dati del;Note',
      );
      const dati = linee.slice(1).map((l) => l.split(';'));
      // Latina, then Rome's buildings, then Rome's land.
      expect(dati.map((r) => [r[6], r[7], r[8], r[10]])).toEqual([
        ['LATINA', 'LT', 'LATINA', 'Fabbricato'],
        ['ROMA', 'RM', 'ROMA', 'Fabbricato'],
        ['ROMA', 'RM', 'ROMA', 'Fabbricato'],
        ['ROMA', 'RM', 'FIUMICINO', 'Terreno'],
      ]);
      expect(dati.every((r) => r[0] === CF.light && r[5] === 'Augusto')).toBe(true);
      expect(dati[1]!.slice(17, 23)).toEqual([
        'A/2',
        'Abitazione civile',
        '3',
        '5,5 vani',
        '',
        '1234,56',
      ]);
      expect(dati[3]!.slice(23, 25)).toEqual(['8,4', '5,1']);
    }

    // Shareholdings from InfoCamere: only when asked, each paid step confirmed —
    // from the button at the top of the scheda, or from the block itself.
    const partecipazioni = scheda.locator('section[aria-labelledby="sister-partecipazioni-title"]');
    await expect(partecipazioni).toContainText('Si cerca solo quando lo chiedi');
    await scheda
      .locator('section[aria-labelledby="sister-persona-title"]')
      .screenshot({ path: `aste-shots/21-sister-persona-${theme}.png` });
    await scheda.getByRole('button', { name: 'Cerca partecipazioni (InfoCamere)' }).click();
    await page.getByRole('button', { name: 'Cerca (a pagamento)' }).click();
    if (theme === 'light') {
      await expect(partecipazioni).toContainText('posizioni nel Registro Imprese 2');
      await partecipazioni
        .getByRole('button', { name: 'Recupera i dati delle partecipazioni' })
        .click();
      await page.getByRole('button', { name: 'Recupera (a pagamento)' }).click();
      const schede = partecipazioni.locator('.sister-partecipazione');
      await expect(schede).toHaveCount(2);
      await expect(schede.first()).toContainText('ALFA COSTRUZIONI SRL');
      await expect(schede.first()).toContainText('50%');
      await expect(schede.first()).toContainText("PROPRIETA'");
      await schede.first().getByText('Tutti i dati', { exact: false }).click();
      await expect(schede.first()).toContainText('N. REA');
      // Nothing left to ask: the top button now just shows the block.
      await expect(scheda.getByRole('button', { name: 'Vedi partecipazioni' })).toBeVisible();
    } else {
      await expect(partecipazioni).toContainText('Nessuna partecipazione su InfoCamere');
      await expect(
        partecipazioni.getByRole('button', { name: 'Recupera i dati delle partecipazioni' }),
      ).toHaveCount(0);
    }
    await partecipazioni.screenshot({ path: `aste-shots/20-sister-partecipazioni-${theme}.png` });

    // The code is personal data: never in the address.
    expect(page.url()).not.toContain(CF[theme]);
    await scheda.screenshot({ path: `aste-shots/16-sister-scheda-${theme}.png` });

    // The history says what was searched.
    await scheda.getByRole('tab', { name: 'Storico' }).click();
    await expect(
      scheda.getByText('ha cercato su SISTER in tutta Italia', { exact: false }),
    ).toBeVisible();
    await scheda.getByRole('button', { name: 'Chiudi' }).click();

    // The table row, and the portfolio filter.
    const riga = page.locator('.sister-table .data-table-body-row').filter({ hasText: CF[theme] });
    await expect(riga).toContainText('ROSSI MARIO');
    await expect(riga).toContainText('Completa');
    await page
      .getByLabel('Portafoglio', { exact: true })
      .selectOption(theme === 'light' ? 'Augusto' : 'Diocleziano');
    await expect(riga).toBeVisible();
    await page.screenshot({ path: `aste-shots/17-sister-elenco-${theme}.png` });

    // The same code again: the existing person, not a second one.
    await inserisci(page, CF[theme], 'Altro');
    const doppio = page.getByRole('dialog', { name: 'Nuova ricerca' });
    await expect(doppio).toContainText('Questa persona è già in elenco.');
    await doppio.getByRole('button', { name: 'Apri la persona già inserita' }).click();
    await expect(page.getByRole('heading', { name: 'ROSSI MARIO' })).toBeVisible();
  });
}

test('the scheda on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await loginAsAdmin(page);
  await page.goto('/sister');
  await inserisci(page, CF.phone, 'Augusto');
  const scheda = page.locator('.sister-drawer');
  await expect(
    scheda.locator('section[aria-labelledby="sister-ricerca-title"] .ui-badge').first(),
  ).toHaveText('Completa', {
    timeout: 30_000,
  });
  // The property table scrolls inside its box; the page never scrolls sideways.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await scheda.screenshot({ path: 'aste-shots/18-sister-mobile.png' });
});

// Bulk insertion from a CSV file: the rows are read and shown before anything
// is sent — the good ones, the paid InfoCamere calls «S» will make, the rows
// that cannot go in — then the people are inserted and searched one after the
// other, and the list carries the shareholdings flag.
test('bulk insertion from a CSV file', async ({ page }) => {
  test.setTimeout(150_000);
  const CON = 'GLLLGU85M15F205Z';
  const SENZA = 'NRANNA70A41L219B';
  await loginAsAdmin(page);
  await page.goto('/sister');
  await page.getByRole('button', { name: 'Carica file' }).click();
  const finestra = page.getByRole('dialog', { name: 'Carica un file di persone' });
  await finestra.getByLabel('File CSV').setInputFiles({
    name: 'persone.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `codice_fiscale;portafoglio;partecipazioni\r\n${CON};Traiano;S\r\n${SENZA};Traiano;S\r\nRSSMRA80A01H501X;Traiano;N\r\n`,
    ),
  });
  await expect(finestra).toContainText('Persone da inserire: 2');
  await expect(finestra).toContainText('fino a 4 chiamate a pagamento');
  await expect(finestra).toContainText('Riga 4: codice fiscale non valido.');
  await finestra.screenshot({ path: 'aste-shots/22-sister-import.png' });
  await finestra.getByRole('button', { name: 'Inserisci e cerca (2)' }).click();

  const coda = page.locator('.sister-coda');
  await expect(coda).toContainText('Ricerche in corso');
  await expect(coda).toContainText('Ricerche finite: 2 persone.', { timeout: 120_000 });

  const riga = (cf: string) =>
    page.locator('.sister-table .data-table-body-row').filter({ hasText: cf });
  await expect(riga(CON)).toContainText('Completa');
  await expect(riga(CON)).toContainText('2 società');
  await expect(riga(SENZA)).toContainText('Nessuna');
  // Nothing left to complete for these two.
  await page.screenshot({ path: 'aste-shots/23-sister-import-finito.png' });
});
