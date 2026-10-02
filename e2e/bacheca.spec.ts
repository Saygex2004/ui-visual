// Announcements and changelog on the home page, end to end. The API boundary
// (who may write, sanitizing) is asserted in
// modules/bacheca/bacheca.integration.test.ts; what only a browser shows is
// that both panels sit on the home page, the rich text survives the round
// trip, and an operator reads without write controls.
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin, openUserMenuItem } from './helpers.js';

const RUN_ID = Date.now();
const TITOLO = `Manutenzione ${RUN_ID}`;
const OPERATORE = `lettore${RUN_ID}`.slice(0, 20);
const TEMP_PASSWORD = 'TempLettore1!';
const FINAL_PASSWORD = 'FinaleLettore1!';
const SHOTS = process.env.BACHECA_SHOTS_DIR ?? 'bacheca-shots';

const pannello = (page: Page, nome: 'Annunci' | 'Changelog') =>
  page.getByRole('region', { name: nome });

test('an admin publishes on the home page and an operator reads it there', async ({
  page,
  context,
}) => {
  await loginAsAdmin(page);
  await page.goto('/');

  const annunci = pannello(page, 'Annunci');
  await expect(annunci).toBeVisible();
  await expect(pannello(page, 'Changelog')).toBeVisible();

  await annunci.getByRole('button', { name: 'Nuovo annuncio' }).click();
  await annunci.getByLabel('Titolo').fill(TITOLO);
  const editor = annunci.getByRole('textbox', { name: 'Testo' });
  await editor.click();
  await editor.pressSequentially('Sabato la piattaforma sarà ');
  await annunci.getByRole('button', { name: 'Grassetto' }).click();
  await editor.pressSequentially('offline');
  await annunci.getByRole('button', { name: 'Pubblica' }).click();
  await expect(annunci.getByText('Pubblicato.')).toBeVisible();

  const voce = annunci.locator('.bacheca-voce', { hasText: TITOLO });
  await expect(voce).toContainText('admin');
  await expect(voce.locator('strong')).toHaveText('offline');

  // Editing loads the stored text into the editor, not an empty one.
  await voce.getByRole('button', { name: 'Modifica' }).click();
  await expect(annunci.getByRole('textbox', { name: 'Testo' })).toContainText('offline');
  await page.screenshot({ path: `${SHOTS}/home-modifica.png`, fullPage: true });
  await annunci.getByLabel('Titolo').fill(`${TITOLO} (rinviata)`);
  await annunci.getByRole('button', { name: 'Pubblica' }).click();
  const rinviata = annunci.locator('.bacheca-voce', { hasText: `${TITOLO} (rinviata)` });
  await expect(rinviata).toContainText('modificato il');

  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);
    await page.reload();
    await expect(rinviata).toBeVisible();
    await page.waitForTimeout(400); // let the page's entry fade finish
    await page.screenshot({ path: `${SHOTS}/home-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));

  // An operator with no views at all still reads it, and gets no controls.
  await openUserMenuItem(page, 'admin', 'Amministrazione');
  await page.getByLabel('Nome utente').fill(OPERATORE);
  await page.getByLabel('Password', { exact: true }).fill(TEMP_PASSWORD);
  await page.getByRole('button', { name: 'Crea account' }).click();
  await expect(page.getByText(`Account "${OPERATORE}" creato.`)).toBeVisible();

  const bContext = await context.browser()!.newContext({ viewport: { width: 390, height: 844 } });
  const bPage = await bContext.newPage();
  await bPage.goto('/login');
  await bPage.getByLabel('Nome utente').fill(OPERATORE);
  await bPage.getByLabel('Password', { exact: true }).fill(TEMP_PASSWORD);
  await bPage.getByRole('button', { name: 'Entra' }).click();
  await bPage.getByLabel('Password attuale').fill(TEMP_PASSWORD);
  await bPage.getByLabel('Nuova password', { exact: true }).fill(FINAL_PASSWORD);
  await bPage.getByLabel('Conferma nuova password').fill(FINAL_PASSWORD);
  await bPage.getByRole('button', { name: 'Salva e continua' }).click();

  const letti = pannello(bPage, 'Annunci');
  const vista = letti.locator('.bacheca-voce', { hasText: `${TITOLO} (rinviata)` });
  await expect(vista.locator('strong')).toHaveText('offline');
  await expect(letti.getByRole('button', { name: 'Nuovo annuncio' })).toHaveCount(0);
  await expect(vista.getByRole('button', { name: 'Modifica' })).toHaveCount(0);
  await bPage.waitForTimeout(400);
  await bPage.screenshot({ path: `${SHOTS}/home-operatore-telefono.png`, fullPage: true });
  await bContext.close();

  // Deleting asks first, then the entry is gone.
  await page.goto('/');
  await pannello(page, 'Annunci')
    .locator('.bacheca-voce', { hasText: `${TITOLO} (rinviata)` })
    .getByRole('button', { name: 'Elimina' })
    .click();
  const dialog = page.locator('.ui-confirm');
  await expect(dialog).toContainText('sparirà per tutti');
  await dialog.getByRole('button', { name: 'Elimina', exact: true }).click();
  await expect(pannello(page, 'Annunci').getByText('Eliminato.')).toBeVisible();
  await expect(page.locator('.bacheca-voce', { hasText: TITOLO })).toHaveCount(0);
});

test('the changelog is its own panel, and long lists fold to the latest three', async ({
  page,
}) => {
  await loginAsAdmin(page);
  await page.goto('/');
  const changelog = pannello(page, 'Changelog');

  for (const n of [1, 2, 3, 4]) {
    await changelog.getByRole('button', { name: 'Nuova voce' }).click();
    await changelog.getByLabel('Titolo').fill(`Versione ${n} ${RUN_ID}`);
    const editor = changelog.getByRole('textbox', { name: 'Testo' });
    await editor.click();
    await editor.pressSequentially(`Novità numero ${n}.`);
    await changelog.getByRole('button', { name: 'Pubblica' }).click();
    await expect(changelog.locator('.bacheca-voce', { hasText: `Versione ${n} ` })).toBeVisible();
  }

  // Newest first, three shown, the oldest behind the toggle.
  await expect(changelog.locator('.bacheca-voce').first()).toContainText(`Versione 4 ${RUN_ID}`);
  await expect(changelog.locator('.bacheca-voce', { hasText: `Versione 1 ${RUN_ID}` })).toHaveCount(
    0,
  );
  await changelog.getByRole('button', { name: /Mostra tutte/ }).click();
  await expect(changelog.locator('.bacheca-voce', { hasText: `Versione 1 ${RUN_ID}` })).toHaveCount(
    1,
  );
  await page.screenshot({ path: `${SHOTS}/home-changelog.png`, fullPage: true });

  // None of it leaked into the announcements.
  await expect(
    pannello(page, 'Annunci').locator('.bacheca-voce', { hasText: 'Versione' }),
  ).toHaveCount(0);
});
