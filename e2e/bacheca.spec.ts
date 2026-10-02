// Announcements and changelog, end to end. The API boundary (who may write,
// sanitizing) is asserted in modules/bacheca/bacheca.integration.test.ts;
// what only a browser shows is that the menu reaches both lists, the rich
// text survives the round trip, and an operator reads without write controls.
import { test, expect } from '@playwright/test';
import { loginAsAdmin, openUserMenuItem } from './helpers.js';

const RUN_ID = Date.now();
const TITOLO = `Manutenzione ${RUN_ID}`;
const OPERATORE = `lettore${RUN_ID}`.slice(0, 20);
const TEMP_PASSWORD = 'TempLettore1!';
const FINAL_PASSWORD = 'FinaleLettore1!';
const SHOTS = process.env.BACHECA_SHOTS_DIR ?? 'bacheca-shots';

test('an admin publishes an announcement and an operator reads it', async ({ page, context }) => {
  await loginAsAdmin(page);

  await openUserMenuItem(page, 'admin', 'Annunci');
  await expect(page.getByRole('heading', { name: 'Annunci', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Nuovo annuncio' }).click();
  await page.getByLabel('Titolo').fill(TITOLO);
  const editor = page.getByRole('textbox', { name: 'Testo' });
  await editor.click();
  await editor.pressSequentially('Sabato la piattaforma sarà ');
  await page.getByRole('button', { name: 'Grassetto' }).click();
  await editor.pressSequentially('offline');
  await page.getByRole('button', { name: 'Pubblica' }).click();
  await expect(page.getByText('Pubblicato.')).toBeVisible();

  const voce = page.locator('.bacheca-voce', { hasText: TITOLO });
  await expect(voce).toContainText('admin');
  await expect(voce.locator('strong')).toHaveText('offline');

  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);
    await page.reload();
    await expect(voce).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/annunci-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));

  // Editing loads the stored text into the editor, not an empty one.
  await voce.getByRole('button', { name: 'Modifica' }).click();
  await expect(page.getByRole('textbox', { name: 'Testo' })).toContainText('offline');
  await page.screenshot({ path: `${SHOTS}/annunci-modifica.png`, fullPage: true });
  await page.getByLabel('Titolo').fill(`${TITOLO} (rinviata)`);
  await page.getByRole('button', { name: 'Pubblica' }).click();
  await expect(page.locator('.bacheca-voce', { hasText: `${TITOLO} (rinviata)` })).toContainText(
    'modificato il',
  );

  // An operator with no views at all still reads it, and gets no controls.
  await openUserMenuItem(page, 'admin', 'Amministrazione');
  await page.getByLabel('Nome utente').fill(OPERATORE);
  await page.getByLabel('Password', { exact: true }).fill(TEMP_PASSWORD);
  await page.getByRole('button', { name: 'Crea account' }).click();
  await expect(page.getByText(`Account "${OPERATORE}" creato.`)).toBeVisible();

  const bContext = await context.browser()!.newContext();
  const bPage = await bContext.newPage();
  await bPage.goto('/login');
  await bPage.getByLabel('Nome utente').fill(OPERATORE);
  await bPage.getByLabel('Password', { exact: true }).fill(TEMP_PASSWORD);
  await bPage.getByRole('button', { name: 'Entra' }).click();
  await bPage.getByLabel('Password attuale').fill(TEMP_PASSWORD);
  await bPage.getByLabel('Nuova password', { exact: true }).fill(FINAL_PASSWORD);
  await bPage.getByLabel('Conferma nuova password').fill(FINAL_PASSWORD);
  await bPage.getByRole('button', { name: 'Salva e continua' }).click();

  await openUserMenuItem(bPage, OPERATORE, 'Annunci');
  const vista = bPage.locator('.bacheca-voce', { hasText: `${TITOLO} (rinviata)` });
  await expect(vista.locator('strong')).toHaveText('offline');
  await expect(bPage.getByRole('button', { name: 'Nuovo annuncio' })).toHaveCount(0);
  await expect(vista.getByRole('button', { name: 'Modifica' })).toHaveCount(0);
  await bPage.screenshot({ path: `${SHOTS}/annunci-operatore.png`, fullPage: true });
  await bContext.close();

  // Deleting asks first, then the entry is gone.
  await page.goto('/annunci');
  await page
    .locator('.bacheca-voce', { hasText: `${TITOLO} (rinviata)` })
    .getByRole('button', { name: 'Elimina' })
    .click();
  const dialog = page.locator('.ui-confirm');
  await expect(dialog).toContainText('sparirà per tutti');
  await dialog.getByRole('button', { name: 'Elimina', exact: true }).click();
  await expect(page.getByText('Eliminato.')).toBeVisible();
  await expect(page.locator('.bacheca-voce', { hasText: TITOLO })).toHaveCount(0);
});

test('the changelog is its own list', async ({ page }) => {
  await loginAsAdmin(page);
  await openUserMenuItem(page, 'admin', 'Changelog');
  await expect(page.getByRole('heading', { name: 'Changelog', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Nuova voce' }).click();
  await page.getByLabel('Titolo').fill(`Cluster Marchi e Brevetti ${RUN_ID}`);
  const editor = page.getByRole('textbox', { name: 'Testo' });
  await editor.click();
  await editor.pressSequentially('Nuovo cluster nell’area Crediti.');
  await page.getByRole('button', { name: 'Pubblica' }).click();
  await expect(page.locator('.bacheca-voce', { hasText: 'Marchi e Brevetti' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/changelog.png`, fullPage: true });

  await page.goto('/annunci');
  await expect(page.locator('.bacheca-voce', { hasText: 'Marchi e Brevetti' })).toHaveCount(0);
});
