// An administrator removes a Fallco procedure from «Procedure concorsuali» and
// puts it back (DOMAIN_RULES.md §13), as seen in the browser. Who may do it,
// and that an import does not bring it back, is asserted in
// modules/procedure/procedure.integration.test.ts.
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

// Put back at the end (procedure-riconcilia and procedure-stato-registro use
// it too).
const NOME = 'MANIFATTURA LOMBARDA';

const riga = (page: Page) =>
  page.locator('.procedure-table .data-table-body-row').filter({ hasText: NOME });

test('an admin removes a Fallco procedure and puts it back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/procedure?tab=fallimenti');
  await expect(riga(page)).toBeVisible();
  const rimosse = page.getByRole('button', { name: /^Procedure rimosse/ });
  await expect(rimosse).toHaveCount(0);

  await riga(page).getByRole('button', { name: 'Apri scheda' }).click();
  const scheda = page.locator('.procedure-drawer');
  // Fallco's: removed, not edited nor deleted.
  await expect(scheda.getByRole('button', { name: 'Modifica', exact: true })).toHaveCount(0);
  await expect(scheda.getByRole('button', { name: 'Elimina', exact: true })).toHaveCount(0);
  const rimuovi = scheda.getByRole('button', { name: 'Rimuovi', exact: true });
  await rimuovi.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/32-procedura-rimuovi.png' });

  // Changing one's mind changes nothing.
  await rimuovi.click();
  const conferma = page.locator('.ui-confirm');
  await expect(conferma).toContainText('non torna con i prossimi aggiornamenti da Fallco');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/33-procedura-conferma.png' });
  await conferma.getByRole('button', { name: 'Annulla' }).click();
  await expect(conferma).toHaveCount(0);
  await expect(scheda).toBeVisible();

  await rimuovi.click();
  await conferma.getByRole('button', { name: 'Rimuovi', exact: true }).click();
  await expect(scheda).toHaveCount(0);
  await expect(riga(page)).toHaveCount(0);

  // Still gone after a reload; listed for the administrators.
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Procedure concorsuali', level: 1 }),
  ).toBeVisible();
  await expect(rimosse).toHaveText(/Procedure rimosse \(1\)/);
  await expect(riga(page)).toHaveCount(0);
  await rimosse.click();
  const finestra = page.getByRole('dialog', { name: 'Procedure rimosse' });
  await expect(finestra).toContainText(NOME);
  await expect(finestra).toContainText(/Rimossa da admin il \d{2}\/\d{2}\/\d{4}/);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'aste-shots/34-procedure-rimosse.png' });

  // At phone width it fits.
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: 'aste-shots/35-procedure-rimosse-telefono.png' });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await finestra.getByRole('button', { name: new RegExp(`^Ripristina ${NOME}`) }).click();
  await expect(finestra).toContainText('Nessuna procedura rimossa.');
  await finestra.getByRole('button', { name: 'Chiudi' }).click();
  await expect(riga(page)).toBeVisible();
  await expect(rimosse).toHaveCount(0);

  // Both steps are in its history (procedure-riconcilia removed and restored
  // it once before, so the latest come first).
  await riga(page).getByRole('button', { name: 'Apri scheda' }).click();
  await scheda.getByRole('tab', { name: 'Storico' }).click();
  await expect(scheda.getByText(/ha rimosso la procedura dall'elenco/).first()).toBeVisible();
  await expect(scheda.getByText(/ha ripristinato la procedura nell'elenco/).first()).toBeVisible();
});

test('an account that is not an admin sees neither command', async ({ page }) => {
  let richieste = 0;
  // The same session shown as an ordinary account: what the page offers (the
  // server's own refusal is asserted in the integration suite).
  await page.route('**/api/auth/me', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.user) body.user = { ...body.user, role: 'user', viste: ['procedure'] };
    await route.fulfill({ response: res, json: body });
  });
  page.on('request', (r) => {
    if (r.url().endsWith('/api/procedure/rimosse')) richieste += 1;
  });
  await loginAsAdmin(page);
  await page.goto('/procedure?tab=fallimenti');
  await riga(page).getByRole('button', { name: 'Apri scheda' }).click();
  const scheda = page.locator('.procedure-drawer');
  await expect(scheda.getByRole('button', { name: 'Scarica CSV' })).toBeVisible();
  await expect(scheda.getByRole('button', { name: 'Rimuovi', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Procedure rimosse/ })).toHaveCount(0);
  expect(richieste).toBe(0);
});
