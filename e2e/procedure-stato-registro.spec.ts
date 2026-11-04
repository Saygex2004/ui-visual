// "Stato al registro del tribunale" end to end: the guide points at the
// Ministry's public consultation with the data to type, and what the operator
// read is saved with who checked and when. The application never queries the
// public page (it asks for a CAPTCHA). Screenshots go to aste-shots/.
import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

// One procedure per run: the scheda keeps what was saved.
const PROCEDURA = { light: 'fc-seedBari55Aa', dark: 'fc-seedMilano99Cc' } as const;

for (const theme of ['light', 'dark'] as const) {
  test(`recording the status read on the registry — ${theme}`, async ({ page }) => {
    await loginAsAdmin(page);
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);
    await page.goto(`/procedure?procedura=${PROCEDURA[theme]}&pannello=dettagli`);

    const blocco = page.locator('.procedure-registro');
    await expect(blocco.locator('.procedure-registro-stato')).toHaveText(
      'Mai verificato sul registro pubblico.',
    );

    // The guide: the public page, the office as the PST names it, the numbers.
    await blocco.getByText('Come verificarlo (gratis, sul sito del Ministero)').click();
    const link = blocco.getByRole('link', { name: 'Apri la consultazione pubblica dei registri' });
    await expect(link).toHaveAttribute(
      'href',
      'https://servizipst.giustizia.it/PST/it/pst_2_6_1.wp',
    );
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(blocco).toContainText('«Tribunale Ordinario - ');
    await expect(blocco).toContainText('«Procedure Concorsuali»');
    await blocco.screenshot({ path: `aste-shots/13-registro-guida-${theme}.png` });

    // What the operator read: closed, on a date.
    await blocco.getByLabel('Stato letto sul registro').selectOption('chiusa');
    await blocco.getByLabel('Data di chiusura (se indicata)').fill('2026-03-12');
    await blocco.getByRole('button', { name: 'Salva la verifica' }).click();

    await expect(blocco.locator('.procedure-registro-stato')).toHaveText('Chiusa il 12/03/2026');
    await expect(blocco.locator('.procedure-registro-meta')).toContainText('da admin');
    await blocco.screenshot({ path: `aste-shots/14-registro-salvato-${theme}.png` });

    // It is in the history.
    await page.getByRole('tab', { name: 'Storico' }).click();
    await expect(page.getByText('stato al registro', { exact: false }).first()).toBeVisible();
  });
}

test('the registry block on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await loginAsAdmin(page);
  await page.goto(`/procedure?procedura=${PROCEDURA.light}&pannello=dettagli`);
  const blocco = page.locator('.procedure-registro');
  await blocco.getByText('Come verificarlo (gratis, sul sito del Ministero)').click();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await blocco.screenshot({ path: 'aste-shots/15-registro-mobile.png' });
});
