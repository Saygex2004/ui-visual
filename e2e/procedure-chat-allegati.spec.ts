// Chat attachments, end to end, where the owner met the two faults
// (2026-11-23): a PDF in a procedure's chat. The file chip must read on one's
// own bubble — painted with the accent, which the link used to share — and
// the file must open only inside the app: the link is the API's own address,
// which answers nothing without a session (API_CONTRACT.md §6). The API side
// (participants only, headers) is in modules/attachments.
import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

const RUN_ID = String(Date.now()).slice(-6);
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

test('a PDF in a procedure chat: readable on its bubble, opened only with a session', async ({
  page,
  playwright,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/procedure');
  await page
    .locator('.procedure-table .data-table-body-row')
    .filter({ hasText: 'IMMOBILIARE TIBERINA' })
    .getByRole('button', { name: 'Apri scheda' })
    .click();
  const scheda = page.getByRole('dialog');
  await scheda.getByRole('tab', { name: 'Chat' }).click();

  const nomeFile = `perizia-${RUN_ID}.pdf`;
  await page.locator('.chat-composer input[type="file"]').setInputFiles({
    name: nomeFile,
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expect(page.locator('.chat-composer-pending')).toContainText(nomeFile);
  await page.locator('.chat-editor-content [contenteditable="true"]').click();
  await page.keyboard.type(`Perizia del curatore ${RUN_ID}`);
  await page.getByRole('button', { name: 'Invia' }).click();

  const messaggio = page
    .locator('.chat-message-own')
    .filter({ hasText: `Perizia del curatore ${RUN_ID}` });
  const chip = messaggio.locator('.chat-attachment-open');
  await expect(chip).toContainText(nomeFile);
  await expect(chip).toContainText(/\d+ B/);

  // The chip takes the bubble's text colour, not the accent it sits on.
  const bolla = messaggio.locator('.chat-message-bubble');
  const [testo, sfondo] = await bolla.evaluate((b) => [
    getComputedStyle(b).color,
    getComputedStyle(b).backgroundColor,
  ]);
  expect(testo).not.toBe(sfondo);
  expect(await chip.evaluate((el) => getComputedStyle(el).color)).toBe(testo);
  const scarica = messaggio.locator('a.chat-attachment-download');
  expect(await scarica.evaluate((el) => getComputedStyle(el).color)).toBe(testo);
  await expect(scarica).toHaveAccessibleName(`Scarica ${nomeFile}`);

  // The API's own address — no signed link to pass around…
  const href = await chip.getAttribute('href');
  expect(href).toMatch(/^\/api\/attachments\/[^/?]+\/file$/);
  await expect(scarica).toHaveAttribute('href', `${href}?scarica=1`);
  await expect(scarica).toHaveAttribute('download', nomeFile);

  // …which serves the file to the signed-in operator, inline or to save…
  const dentro = await page.request.get(href!);
  expect(dentro.status()).toBe(200);
  expect(dentro.headers()['content-type']).toBe('application/pdf');
  expect(dentro.headers()['cache-control']).toBe('private, no-store');
  expect((await dentro.body()).equals(PDF)).toBe(true);
  const salva = await page.request.get(`${href}?scarica=1`);
  expect(salva.headers()['content-disposition']).toMatch(/^attachment; /);

  // …and nothing to anyone else holding the link.
  const fuori = await playwright.request.newContext({ baseURL });
  const anonimo = await fuori.get(href!);
  expect(anonimo.status()).toBe(401);
  expect((await anonimo.body()).includes(Buffer.from('%PDF'))).toBe(false);
  await fuori.dispose();

  // Opening it shows the PDF in a new tab, inside the app's origin. (Not
  // clicked: headless Chromium saves a PDF instead of showing it.)
  await expect(chip).toHaveAttribute('target', '_blank');

  await messaggio.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await bolla.screenshot({ path: 'aste-shots/28-chat-allegato.png' });
  await chip.hover();
  await bolla.screenshot({ path: 'aste-shots/29-chat-allegato-hover.png' });
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'dark'));
  await page.reload();
  await page.getByRole('dialog').getByRole('tab', { name: 'Chat' }).click();
  await expect(bolla).toBeVisible();
  await page.mouse.move(0, 0);
  await bolla.screenshot({ path: 'aste-shots/30-chat-allegato-scuro.png' });
  // At phone width the chip shortens its name; the page never scrolls sideways.
  await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.reload();
  await page.getByRole('dialog').getByRole('tab', { name: 'Chat' }).click();
  await expect(bolla).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: 'aste-shots/31-chat-allegato-telefono.png' });
});
