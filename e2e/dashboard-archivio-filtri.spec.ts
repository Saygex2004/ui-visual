// The Archivio's filters (UI §9.1), end to end on the seed. Seen from
// 2026-09-15 the archive holds three lots: 1050 (Napoli) and 1051 (Milano),
// withdrawn from the portal, and 1001 (Napoli), whose 2020 sale moves it in
// for the session. Screenshots in both themes go to aste-shots/.
// Named to sort after auth-flow.spec.ts, which must be the first to sign in
// as the bootstrap admin (helpers.ts, loginAsAdmin).
import { test, expect } from '@playwright/test';
import { loginAsAdmin, selectCluster } from './helpers.js';

for (const theme of ['light', 'dark'] as const) {
  test(`filtering the Archivio — ${theme}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-09-15T10:00:00'));
    await loginAsAdmin(page);
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);

    await page.goto('/aste/immobili?cluster=archivio');
    const count = page.locator('.dashboard-toolbar-count');
    const toolbar = page.locator('.dashboard-toolbar');
    await expect(count).toHaveText('3 listing');
    await toolbar.screenshot({ path: `aste-shots/07-archivio-filtri-${theme}.png` });

    // A region narrows the table and the provinces on offer.
    await page.getByLabel('Regione', { exact: true }).selectOption('Campania');
    await expect(page).toHaveURL(/regione=Campania/);
    await expect(count).toHaveText('2 / 3 listing');
    await expect(page.getByLabel('Provincia', { exact: true }).locator('option')).toHaveText([
      'Tutte',
      'Napoli',
    ]);

    // Sold by the end of 2025: only the 2020 sale.
    await page.getByLabel('Vendita al', { exact: true }).fill('2025-12-31');
    await expect(page).toHaveURL(/al=2025-12-31/);
    await expect(count).toHaveText('1 / 3 listing');
    await toolbar.screenshot({ path: `aste-shots/08-archivio-filtri-attivi-${theme}.png` });

    // "Reset filtri" clears the region too: here it is a toolbar filter.
    await page.getByRole('button', { name: 'Reset filtri' }).click();
    await expect(count).toHaveText('3 listing');
    await expect(page).not.toHaveURL(/regione=/);

    // The cluster each lot came from.
    await page.getByLabel('Provenienza', { exact: true }).selectOption('blue_chip');
    await expect(count).toHaveText('1 / 3 listing');

    // Filters only the Archivio has do not follow into a cluster.
    await page.getByLabel('Esito', { exact: true }).selectOption('venduto');
    await expect(page).toHaveURL(/esito=venduto/);
    await selectCluster(page, /Blue Chip/);
    await expect(page).not.toHaveURL(/esito=|origine=/);
  });
}

for (const width of [320, 375] as const) {
  test(`the Archivio toolbar on a ${width}px phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.setFixedTime(new Date('2026-09-15T10:00:00'));
    await loginAsAdmin(page);
    await page.goto('/aste/immobili?cluster=archivio');
    const toolbar = page.locator('.dashboard-toolbar');
    await expect(page.locator('.dashboard-toolbar-count')).toHaveText('3 listing');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await toolbar.screenshot({ path: `aste-shots/09-archivio-filtri-${width}.png` });
  });
}
