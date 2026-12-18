// «Enti morali» (DOMAIN_RULES.md §2.3), as seen in the browser: the
// selezionate area's third group, one list of entimorali.it's properties
// with no tabs and no geography, a property's scheda, the archive's own half
// — in light, dark and at phone width (aste-shots/60–64). A tender still
// open, one whose offers are closed and awaiting the outcome (it stays in
// the list past its deadline), a fixed price, and a sold one in the archive.
// Classification, rows and the detail payload are asserted in
// cache/entimorali.test.ts and listings/entimorali.integration.test.ts.
// Properties are written straight into the emulator and removed at the end.
import { test, expect, type Page } from '@playwright/test';
import { Timestamp } from 'firebase-admin/firestore';
import { connectDb } from '../seed/lib.js';
import { loginAsAdmin } from './helpers.js';

const db = connectDb(process.env.PVPDASH_FIRESTORE_PROJECT_ID ?? 'demo-pvp-dashboard');

const ente = (id: string, over: Record<string, unknown>) => ({
  id_immobile: id,
  dotazioni: [],
  ...over,
});

const IMMOBILI: Record<string, Record<string, unknown>> = {
  // A tender whose offers are still open.
  'em-9658': {
    regione: 'Lombardia',
    provincia: 'Varese',
    comune: 'Varese',
    tipo_bene: 'Villa',
    tipo_procedura: 'Gara di offerte',
    valore_richiesto: 240_000,
    data_vendita: '2099-03-10',
    disponibilita: 'Libero',
    descrizione: 'Villa su due piani con giardino, a pochi minuti dal centro.',
    ente_morale: ente('9658', {
      modalita: 'gara di offerte',
      stato: 'gara',
      scadenza_gara: '2099-03-10',
      indirizzo: 'VIA DELLE ROSE, 12',
      tipologia: 'Villa',
      superficie_mq: 210,
      locali: 6,
      bagni: 2,
      dotazioni: ['Giardino', 'Posto auto'],
      stato_occupazione: 'libero',
      dati_catastali: 'Fg. 12, part. 345, sub. 2, cat. A/7',
      classe_energetica: 'G',
    }),
  },
  // Offers closed months ago: the body is judging them.
  'em-9610': {
    regione: 'Lazio',
    provincia: 'Roma',
    comune: 'Roma',
    tipo_bene: 'Trilocale',
    tipo_procedura: 'Gara di offerte',
    valore_richiesto: 310_000,
    data_vendita: '2026-09-30',
    disponibilita: 'Occupato',
    ente_morale: ente('9610', {
      modalita: 'gara di offerte',
      stato: 'attesa_esito',
      scadenza_gara: '2026-09-30',
      indirizzo: 'VIA ESEMPIO, 4',
      superficie_mq: 85,
      stato_occupazione: 'locato',
    }),
  },
  // A fixed price, no deadline.
  'em-9545': {
    regione: 'Sicilia',
    provincia: 'Trapani',
    comune: 'Castelvetrano',
    tipo_bene: 'Quadrilocale',
    tipo_procedura: 'Compralo subito',
    valore_richiesto: 95_000,
    data_vendita: null,
    disponibilita: 'Libero',
    ente_morale: ente('9545', {
      modalita: 'compralo subito',
      stato: 'compralo_subito',
      indirizzo: 'VIA FRA SERAFINO MANNONE',
      superficie_mq: 145,
    }),
  },
  // Sold: in the archive's own half.
  'em-9656': {
    regione: 'Piemonte',
    provincia: 'Torino',
    comune: 'Torino',
    tipo_bene: 'Negozio',
    tipo_procedura: 'Gara di offerte',
    valore_richiesto: 60_000,
    data_vendita: '2026-10-15',
    archived_at: Timestamp.fromDate(new Date('2026-11-30T06:00:00Z')),
    cod_esito: 'AGGIU',
    ente_morale: ente('9656', { stato: 'venduto', indirizzo: 'CORSO ESEMPIO, 8' }),
  },
};

async function semina() {
  const base = (await db.collection('listings').doc('1030').get()).data()!;
  for (const [id, over] of Object.entries(IMMOBILI)) {
    await db
      .collection('listings')
      .doc(id)
      .set({
        ...base,
        id,
        scope: 'entimorali',
        // What the scraper writes: none of a PVP lot's procedure facts.
        cod_tipo_categ_lotto: null,
        cod_tipo_rito: null,
        cod_tipo_registro: null,
        id_procedura: null,
        codice_lotto: null,
        offerta_minima: null,
        numero: null,
        anno: null,
        tribunale: null,
        data_pubblicazione: null,
        descrizione: '',
        aste_precedenti: [],
        allegati: [],
        archived_at: null,
        cod_esito: null,
        first_seen_at: Timestamp.fromDate(new Date('2026-12-18T06:40:00Z')),
        content_hash: `e2e-${id}`,
        link: `https://www.entimorali.it/scheda.asp?idd=${id.slice(3)}`,
        ...over,
      });
  }
  // A fresh run of entimorali.it: the server's cache rebuilds selezionate at
  // its next poll.
  await db.collection('meta').doc('entimorali').set({
    last_success_at: Timestamp.now(),
    total_active: 3,
    total_stored: 3,
    detail_errors: 0,
  });
}

async function pulisci() {
  for (const id of Object.keys(IMMOBILI)) await db.collection('listings').doc(id).delete();
  await db.collection('meta').doc('entimorali').delete();
}

const riga = (page: Page, testo: string) =>
  page.locator('.data-table-body-row').filter({ hasText: testo });

async function apriGruppo(page: Page) {
  // Up to a couple of minutes for the server's cache to see the run.
  await expect(async () => {
    await page.goto('/aste/selezionate?cluster=3&dir=asc');
    await expect(riga(page, 'VIA DELLE ROSE')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 150_000, intervals: [5_000] });
}

test.describe('enti morali', () => {
  test.beforeAll(semina);
  test.afterAll(pulisci);

  test('the third group of the aste selezionate: one list, and a property’s scheda', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await apriGruppo(page);

    await expect(
      page.getByRole('heading', { name: /Cluster 3: Enti morali — tutta Italia/ }),
    ).toBeVisible();
    // One list: no tabs, no geographic drill-down.
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Regione' })).toHaveCount(0);
    await expect(page.locator('.data-table-body-row')).toHaveCount(3);

    const villa = riga(page, 'VIA DELLE ROSE');
    await expect(villa).toContainText('Villa');
    await expect(villa).toContainText('Gara aperta');
    await expect(villa).toContainText('210 m²');
    await expect(villa).toContainText('240.000');
    await expect(villa).toContainText('18/12/2026'); // in elenco dal
    await expect(villa).toContainText('10/03/2099'); // scadenza offerte
    // Past its deadline it awaits the outcome: still in the list.
    await expect(riga(page, 'VIA ESEMPIO, 4')).toContainText('Attesa esito');
    await expect(riga(page, 'MANNONE')).toContainText('Compralo subito');
    await expect(page.getByRole('columnheader', { name: /prezzo di riferimento/i })).toBeVisible();
    // The area header names entimorali.it's run.
    await expect(page.getByText(/3 in elenco/)).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/60-enti-morali-elenco.png' });

    // The modality chooser filters the list.
    await page.locator('#toolbar-procedura').selectOption('Compralo subito');
    await expect(page.locator('.data-table-body-row')).toHaveCount(1);
    await page.locator('#toolbar-procedura').selectOption('');

    await villa.getByRole('cell').first().click();
    const scheda = page.getByRole('dialog');
    await expect(scheda.getByRole('heading', { name: 'Ente morale' })).toBeVisible();
    await expect(scheda.getByRole('heading', { name: 'Villa — Varese' })).toBeVisible();
    // No court, procedure number or PVP procedure type.
    await expect(scheda.getByText('N° / Anno')).toHaveCount(0);
    await expect(scheda.getByText('Tipo di procedura')).toHaveCount(0);
    await expect(scheda).toContainText('Prezzo di riferimento');
    await expect(scheda).toContainText('In elenco dal');
    await expect(scheda).toContainText('Gara di offerte');
    await expect(scheda).toContainText('Giardino, Posto auto');
    await expect(scheda).toContainText('Fg. 12, part. 345');
    await expect(scheda).toContainText("non è una base d'asta");
    await expect(scheda.getByText('Offerta minima')).toHaveCount(0);
    await expect(scheda.getByRole('link', { name: 'Apri su entimorali.it' })).toHaveAttribute(
      'href',
      'https://www.entimorali.it/scheda.asp?idd=9658',
    );
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/61-ente-morale-scheda.png' });
  });

  test('the archive keeps entimorali.it in its own half', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await apriGruppo(page);
    await page.goto('/aste/selezionate?cluster=archivio&dir=asc');
    await expect(page.getByRole('tab', { name: /^Aste PVP/, selected: true })).toBeVisible();
    await expect(riga(page, 'CORSO ESEMPIO')).toHaveCount(0);

    await page.getByRole('tab', { name: /^Enti morali/ }).click();
    await expect(page).toHaveURL(/fonte=entimorali/);
    await expect(riga(page, 'CORSO ESEMPIO')).toContainText('Venduto');
    // Nothing of the closed tender: it is still on sale.
    await expect(riga(page, 'VIA ESEMPIO, 4')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/62-archivio-enti-morali.png' });
  });

  test('dark theme, and it fits a phone', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'dark'));
    await apriGruppo(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/63-enti-morali-scuro.png' });
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));

    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/aste/selezionate/lotto/em-9658?cluster=3&pannello=dettagli');
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Ente morale' }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/64-ente-morale-telefono.png' });
  });
});
