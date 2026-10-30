// Repeated auctions (DOMAIN_RULES.md §14), end to end on the seed: listing
// 1030 has gone unsold twice and is at its third auction, 44% below the
// first. The table marks it under the price, the "Asta" chooser narrows the
// table to it, and its scheda lists the two earlier auctions. Screenshots in
// both themes go to aste-shots/ for a visual check.
// Named to sort after auth-flow.spec.ts, which must be the first to sign in
// as the bootstrap admin (helpers.ts, loginAsAdmin).
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

interface SnapshotLike {
  clusters: {
    number: number;
    buckets: { principali: { id: string }[]; fallimenti: { id: string }[] };
  }[];
}

/** The cluster number and tab that list a listing, read from the snapshot
 *  the page itself loads — the seed's classification is not repeated here. */
async function whereIs(page: Page, id: string): Promise<{ cluster: number; tab: string }> {
  const res = await page.request.get('/api/areas/immobili/snapshot');
  const snapshot = (await res.json()) as SnapshotLike;
  for (const c of snapshot.clusters) {
    if (c.buckets.principali.some((r) => r.id === id))
      return { cluster: c.number, tab: 'principali' };
    if (c.buckets.fallimenti.some((r) => r.id === id))
      return { cluster: c.number, tab: 'fallimenti' };
  }
  throw new Error(`listing ${id} not in the immobili snapshot`);
}

for (const theme of ['light', 'dark'] as const) {
  test(`a lot at its third auction — ${theme}`, async ({ page }) => {
    // The seed's sales are dated 2026-09-30; on any later day the dashboard
    // moves them to the session Archivio (DOMAIN_RULES.md §11). Seen from
    // mid-September they are still upcoming, as the seed intends.
    await page.clock.setFixedTime(new Date('2026-09-15T10:00:00'));
    await loginAsAdmin(page);
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);
    const { cluster, tab } = await whereIs(page, '1030');

    await page.goto(`/aste/immobili?cluster=${cluster}&tab=${tab}`);
    const marker = page.locator('.asta-indicator', { hasText: '3ª asta · −44%' });
    await expect(marker).toBeVisible();
    await marker.scrollIntoViewIfNeeded();
    await page
      .locator('tr.data-table-body-row', { has: marker })
      .screenshot({ path: `aste-shots/01-riga-${theme}.png` });

    // The chooser keeps only lots from the 3rd auction on.
    await page.getByLabel('Asta').selectOption('3');
    await expect(page).toHaveURL(/asta=3/);
    await expect(page.locator('tr.data-table-body-row')).toHaveCount(1);
    await expect(page.getByText(/1 \/ \d+ listing/)).toBeVisible();
    await page.screenshot({ path: `aste-shots/02-filtro-${theme}.png` });

    // The scheda lists the two deserted auctions and this one.
    await page.locator('tr.data-table-body-row').first().getByRole('cell').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Aste precedenti' })).toBeVisible();
    await expect(dialog.getByText('3ª asta')).toBeVisible();
    await expect(dialog.getByText(/base scesa del 44% dalla prima/)).toBeVisible();
    await expect(dialog.locator('.aste-item')).toHaveCount(3);
    await expect(dialog.locator('.aste-item .asta-esito', { hasText: 'Deserta' })).toHaveCount(2);
    await expect(dialog.getByText('Offerta minima')).toBeVisible();
    const pannello = dialog.locator('.aste-panel');
    await pannello.scrollIntoViewIfNeeded();
    await pannello.screenshot({ path: `aste-shots/03-pannello-${theme}.png` });
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`outcomes in the Archivio and marks in the procedure view — ${theme}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-09-15T10:00:00'));
    await loginAsAdmin(page);
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);

    // The Archivio's "Esito" chooser keeps the sold lot: 1051, awarded.
    await page.goto('/aste/immobili?cluster=archivio');
    await page.getByLabel('Esito').selectOption('venduto');
    await expect(page).toHaveURL(/esito=venduto/);
    const venduto = page.locator('.asta-esito--venduto', { hasText: 'Venduto' });
    await expect(venduto).toHaveCount(1);
    await page
      .locator('tr.data-table-body-row', { has: venduto })
      .screenshot({ path: `aste-shots/04-archivio-venduto-${theme}.png` });

    // Roma 77/2022 sells 1030, at its third auction.
    await page.goto('/procedure?procedura=fc-seedRoma77Bb&pannello=dettagli');
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.asta-indicator', { hasText: '3ª asta · −44%' })).toBeVisible();
    const lotti = dialog.locator('.procedure-lotti').first();
    await lotti.scrollIntoViewIfNeeded();
    await lotti.screenshot({ path: `aste-shots/05-procedura-vende-${theme}.png` });

    // Bari 55/2023 sold 1050 before: deserted.
    await page.goto('/procedure?procedura=fc-seedBari55Aa&pannello=dettagli');
    const passati = page.getByRole('dialog').locator('.procedure-lotti').nth(1);
    await expect(passati.locator('.asta-esito--deserta', { hasText: 'Deserta' })).toBeVisible();
    await passati.scrollIntoViewIfNeeded();
    await passati.screenshot({ path: `aste-shots/06-procedura-vendeva-${theme}.png` });
  });
}
