// "Relazione del curatore" end to end, against the AIWS stand-in
// (e2e/fake-aiws.ts): the lookup is confirmed and shows the newest A15 act's
// filing date; the PDF is confirmed, prepared, then opens from the scheda —
// and only for a signed-in session. Screenshots in both themes and on a phone
// go to aste-shots/.
import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

// One procedure per run — the server keeps what each lookup found, and both
// seed debtors have a codice fiscale (a company's, a person's).
const PROCEDURA = { light: 'fc-seedBari55Aa', dark: 'fc-seedMilano99Cc' } as const;

for (const theme of ['light', 'dark'] as const) {
  test(`recovering the curator's report — ${theme}`, async ({ page, browser }) => {
    await loginAsAdmin(page);
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);
    await page.goto(`/procedure?procedura=${PROCEDURA[theme]}&pannello=dettagli`);

    const blocco = page.locator('.procedure-relazione');
    await expect(blocco).toBeVisible();

    // 1. The lookup is paid: it asks first — in a dialog that is centred from
    // its very first frame (the pop-in must not move it there).
    await page.addStyleTag({ content: '.ui-confirm { animation-duration: 10s !important; }' });
    await blocco.getByRole('button', { name: 'Recupera la relazione' }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialog).toBeVisible();
    const scarto = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.ui-confirm')!;
      for (const a of el.getAnimations()) {
        a.pause();
        a.currentTime = 0;
      }
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - window.innerWidth / 2;
      const dy = r.top + r.height / 2 - window.innerHeight / 2;
      for (const a of el.getAnimations()) a.finish();
      return Math.round(Math.max(Math.abs(dx), Math.abs(dy)));
    });
    expect(scarto).toBeLessThanOrEqual(10); // the pop-in's own 6px lift, nothing more
    await expect(dialog).toContainText('a pagamento');
    await dialog.getByRole('button', { name: 'Cerca (a pagamento)' }).click();

    // 2. The newest act and its filing date.
    await expect(blocco.locator('.procedure-relazione-atto')).toHaveText(
      'Ultimo atto A15 – ALTRO DOCUMENTO – depositato il 12/05/2026',
    );
    await expect(blocco).toContainText("Ce n'è anche 1 più vecchio.");
    await blocco.screenshot({ path: `aste-shots/10-relazione-trovata-${theme}.png` });

    // 3. The PDF, also confirmed, is prepared by InfoCamere…
    await blocco.getByRole('button', { name: 'Scarica il PDF (a pagamento)' }).click();
    await dialog.getByRole('button', { name: 'Scarica (a pagamento)' }).click();
    await expect(blocco.locator('.procedure-relazione-attesa')).toContainText(
      'In preparazione presso InfoCamere',
    );

    // 4. …and once there, opens from the scheda.
    await page.reload();
    const apri = blocco.getByRole('link', { name: 'Apri la relazione del 12/05/2026' });
    await expect(apri).toBeVisible();
    await blocco.screenshot({ path: `aste-shots/11-relazione-pronta-${theme}.png` });
    const href = await apri.getAttribute('href');
    const pdf = await page.request.get(href!);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect(pdf.headers()['cache-control']).toBe('private, no-store');

    // 5. Without a session the same address gives nothing.
    const anonimo = await browser.newContext();
    const res = await anonimo.request.get(new URL(href!, page.url()).toString());
    expect(res.status()).toBe(401);
    await anonimo.close();

    // 6. The history tells who did what.
    await page.getByRole('tab', { name: 'Storico' }).click();
    await expect(page.getByText('ha cercato la relazione su InfoCamere')).toBeVisible();
  });
}

test('the report block on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await loginAsAdmin(page);
  await page.goto(`/procedure?procedura=${PROCEDURA.light}&pannello=dettagli`);
  const blocco = page.locator('.procedure-relazione');
  await expect(blocco).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await blocco.screenshot({ path: 'aste-shots/12-relazione-mobile.png' });
});
