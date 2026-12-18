// The street under the comune (DOMAIN_RULES.md §2.4), as seen in the
// browser: the real-estate table's «Comune · Indirizzo» cell, the lot's
// scheda, the free search — in light, dark and at phone width
// (aste-shots/65–68). Seed lot 1003 (Milano, Blue Chip, Fallimenti) has
// "Corso Buenos Aires, 12"; a lot without a street shows the comune alone.
// The row projection is asserted in cache/rows.test.ts.
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

const ZONA = '/aste/immobili?cluster=2&tab=fallimenti';

const riga = (page: Page, testo: string) =>
  page.locator('.data-table-body-row').filter({ hasText: testo });

test.describe('the street of a lot', () => {
  test('under the comune in the table, and in the scheda', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await page.goto(ZONA);

    await expect(page.getByRole('columnheader', { name: /comune · indirizzo/i })).toBeVisible();
    const lotto = riga(page, 'Corso Buenos Aires, 12');
    await expect(lotto).toBeVisible();
    const cella = lotto.locator('.data-table-stack', { hasText: 'Corso Buenos Aires' });
    await expect(cella.locator('.data-table-stack-primary')).toHaveText('Milano (Milano)');
    await expect(cella.locator('.data-table-stack-secondary')).toHaveText('Corso Buenos Aires, 12');
    // The whole street on the tooltip, for the long ones cut by the ellipsis.
    await expect(cella).toHaveAttribute('title', 'Corso Buenos Aires, 12');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/65-indirizzo-tabella.png' });

    // The free search finds a lot by its street.
    await page.getByLabel(/ricerca libera/i).fill('buenos');
    await expect(page.locator('.data-table-body-row')).toHaveCount(1);
    await page.getByLabel(/ricerca libera/i).fill('');

    await lotto.getByRole('cell').first().click();
    const scheda = page.getByRole('dialog');
    await expect(scheda.getByText('Indirizzo', { exact: true })).toBeVisible();
    await expect(scheda).toContainText('Corso Buenos Aires, 12');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/66-indirizzo-scheda.png' });
  });

  test('a lot without a street shows the comune alone', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    // The archive lists many seed lots; only two of them have a street.
    await page.goto('/aste/immobili?cluster=archivio');
    await expect(page.locator('.data-table-body-row').first()).toBeVisible();
    const comune = page.locator('.data-table-stack', { hasText: 'Napoli (Napoli)' }).first();
    await expect(comune).toBeVisible();
    // One line: no empty second one, no tooltip.
    await expect(comune.locator('.data-table-stack-secondary')).toHaveCount(0);
    await expect(comune).not.toHaveAttribute('title', /.*/);
  });

  test('dark theme, and it fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'dark'));
    await page.goto(ZONA);
    await expect(riga(page, 'Corso Buenos Aires, 12')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/67-indirizzo-scuro.png' });
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));

    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/aste/immobili/lotto/1003?cluster=2&pannello=dettagli');
    await expect(page.getByRole('dialog')).toContainText('Corso Buenos Aires, 12');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/68-indirizzo-telefono.png' });
  });
});
