// Announcements (home page) and changelog (user menu), end to end. The API boundary
// (who may write, sanitizing) is asserted in
// modules/bacheca/bacheca.integration.test.ts; what only a browser shows is
// where the two panels sit, that the rich text survives the round trip, and
// that an operator reads without write controls.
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

test('announcements open the home page; an operator reads them there', async ({
  page,
  context,
}) => {
  await loginAsAdmin(page);

  // The operator first, while nothing is published yet.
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

  // Nothing published: no empty box at the top for an operator...
  await expect(bPage.getByRole('heading', { name: 'Scegli una vista' })).toBeVisible();
  await expect(pannello(bPage, 'Annunci')).toHaveCount(0);

  // ...while the admin gets it, because that is where the first one is written.
  await page.goto('/');
  const annunci = pannello(page, 'Annunci');
  await expect(annunci).toBeVisible();

  // Announcements open the page; the changelog is not on it at all.
  const sopra = async (a: ReturnType<Page['locator']>, b: ReturnType<Page['locator']>) =>
    ((await a.boundingBox())?.y ?? 0) < ((await b.boundingBox())?.y ?? 0);
  const titolo = page.getByRole('heading', { name: 'Scegli una vista' });
  expect(await sopra(annunci, page.getByText(/^Aggiornato/))).toBe(true);
  expect(await sopra(annunci, titolo)).toBe(true);
  await expect(pannello(page, 'Changelog')).toHaveCount(0);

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

  // Now published: the operator sees it at the top, with no controls.
  await bPage.reload();
  const letti = pannello(bPage, 'Annunci');
  const vista = letti.locator('.bacheca-voce', { hasText: `${TITOLO} (rinviata)` });
  await expect(vista.locator('strong')).toHaveText('offline');
  await expect(letti.getByRole('button', { name: 'Nuovo annuncio' })).toHaveCount(0);
  await expect(vista.getByRole('button', { name: 'Modifica' })).toHaveCount(0);
  await bPage.waitForTimeout(400);
  await bPage.screenshot({ path: `${SHOTS}/home-operatore-telefono.png`, fullPage: true });
  await bContext.close();

  // Deleting asks first, then the entry is gone.
  await rinviata.getByRole('button', { name: 'Elimina' }).click();
  const dialog = page.locator('.ui-confirm');
  await expect(dialog).toContainText('sparirà per tutti');
  await dialog.getByRole('button', { name: 'Elimina', exact: true }).click();
  await expect(annunci.getByText('Eliminato.')).toBeVisible();
  await expect(page.locator('.bacheca-voce', { hasText: TITOLO })).toHaveCount(0);
});

test('the changelog is a page in the user menu, with every entry on it', async ({ page }) => {
  await loginAsAdmin(page);
  await openUserMenuItem(page, 'admin', 'Changelog');
  await expect(page).toHaveURL(/\/changelog$/);
  const changelog = pannello(page, 'Changelog');
  await expect(changelog.getByRole('heading', { name: 'Changelog', level: 1 })).toBeVisible();

  for (const n of [1, 2, 3, 4]) {
    await changelog.getByRole('button', { name: 'Nuova voce' }).click();
    await changelog.getByLabel('Titolo').fill(`Versione ${n} ${RUN_ID}`);
    await changelog.getByLabel('Versione').fill(`9.${n}.0`);
    const editor = changelog.getByRole('textbox', { name: 'Testo' });
    await editor.click();
    await editor.pressSequentially(`Novità numero ${n}.`);
    await changelog.getByRole('button', { name: 'Pubblica' }).click();
    await expect(changelog.locator('.bacheca-voce', { hasText: `Versione ${n} ` })).toBeVisible();
  }

  // The label sits beside the title, and the form offers the latest as a hint.
  await expect(changelog.locator('.bacheca-voce').first().locator('.bacheca-versione')).toHaveText(
    'v9.4.0',
  );
  await changelog.getByRole('button', { name: 'Nuova voce' }).click();
  await expect(changelog.getByLabel('Versione')).toHaveAttribute('placeholder', 'Ultima: 9.4.0');
  await changelog.getByRole('button', { name: 'Annulla' }).click();

  // Newest first, and on its own page nothing is folded away.
  await expect(changelog.locator('.bacheca-voce').first()).toContainText(`Versione 4 ${RUN_ID}`);
  await expect(changelog.locator('.bacheca-voce', { hasText: RUN_ID.toString() })).toHaveCount(4);
  await expect(changelog.getByRole('button', { name: /Mostra tutte/ })).toHaveCount(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/changelog-pagina.png`, fullPage: true });

  // None of it reached the home page's announcements.
  await page.goto('/');
  await expect(page.locator('.bacheca-voce', { hasText: 'Versione' })).toHaveCount(0);
});
