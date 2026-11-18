// "Ricerche Sister" end to end, against the SISTER stand-in
// (e2e/fake-sister.ts): a person is added by codice fiscale and portfolio,
// the search runs on its own — nationwide, then each province and register —
// and the properties land in the scheda, grouped by municipality. The code
// never reaches the URL. A second insert of the same code points at the
// first. Screenshots in both themes and on a phone go to aste-shots/.
//
// Named dashboard-* so it runs after auth-flow, which needs the first login.
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

// Fictional codes with the right check character, one per test: the
// emulator keeps what each run inserted.
const CF = {
  light: 'RSSMRA80A01H501U',
  dark: 'BNCLRA75M41F205A',
  phone: 'VRDGPP90E15L219K',
} as const;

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
