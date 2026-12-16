// «Avvisi notarili» (DOMAIN_RULES.md §2.2), as seen in the browser: the
// immobili area's third tab in a zone, a notice's scheda, a court sale with
// its PVP twin, the archive's own half — in light, dark and at phone width
// (aste-shots/53–59), and a repeated auction: the INVIMIT notice is at its
// second attempt after a deserted notice of its own, the court sale at its
// third on the PVP. Classification, rows and the detail payload are
// asserted in cache/notarili.test.ts and listings/notarili.integration.test.ts.
// Notices are written straight into the emulator and removed at the end.
import { test, expect, type Page } from '@playwright/test';
import { Timestamp } from 'firebase-admin/firestore';
import { connectDb } from '../seed/lib.js';
import { loginAsAdmin } from './helpers.js';

const db = connectDb(process.env.PVPDASH_FIRESTORE_PROJECT_ID ?? 'demo-pvp-dashboard');
const roma = { regione: 'Lazio', provincia: 'Roma', comune: 'Roma' };

const AVVISI: Record<string, Record<string, unknown>> = {
  // A public body's sale: no court, no PVP twin.
  'an-gav-9901': {
    ...roma,
    tipo_bene: 'Palazzina cielo-terra',
    tipo_procedura: 'Dismissioni',
    numero: null,
    anno: null,
    tribunale: null,
    valore_richiesto: 1_250_000,
    disponibilita: 'Libero',
    descrizione: 'Palazzina di tre piani con corte interna, in dismissione.',
    notarile: {
      origine: 'GAV',
      id_avviso: '9901',
      tipo: 'Dismissioni',
      ente: 'INVIMIT',
      tipologia_ente: 'Pubblico',
      notaio_banditore: 'Notaio Esempio',
      metodo_asta: 'Asta Telematica RAN',
      modalita_asta: 'Senza Incanto',
      inizio_offerte: '2099-02-01T09:00',
      fine_offerte: '2099-03-10T12:00',
      data_ora_vendita: '2099-03-15T10:00',
      rilancio_minimo: 10_000,
      cauzione: 125_000,
      indirizzo: 'Via Esempio 12',
      superficie_mq: 640,
      categoria: 'Fabbricato',
      numero_beni: 1,
      pvp_id: null,
    },
    // Its earlier notice on the notaries' portal went deserted.
    aste_precedenti: [
      {
        id: 'an-gav-9800',
        data_vendita: '2026-06-09',
        valore_richiesto: 1_400_000,
        offerta_minima: null,
        cod_esito: 'ASDES',
      },
    ],
  },
  // The same sale as the PVP lot 1030, published by Notartel.
  'an-gast-1030': {
    tipo_bene: 'Appartamento',
    notarile: {
      origine: 'GAST',
      id_avviso: '1030',
      tipo: 'Liquidazione Giudiziale',
      metodo_asta: 'Asincrona Telematica',
      fine_offerte: '2099-03-01T12:00',
      numero_beni: 1,
      pvp_id: 1030,
    },
    // Two earlier auctions on the PVP, the last without a published outcome.
    aste_precedenti: [
      {
        id: 4529009,
        data_vendita: '2026-03-04',
        valore_richiesto: 400_000,
        offerta_minima: 300_000,
        cod_esito: 'ASDES',
      },
      {
        id: 4589838,
        data_vendita: '2026-07-20',
        valore_richiesto: 300_000,
        offerta_minima: 225_000,
        cod_esito: null,
      },
    ],
  },
  // A past notice, in the archive's own half.
  'an-gav-9902': {
    ...roma,
    tipo_bene: 'Box auto',
    tipo_procedura: 'Vendita Diretta',
    numero: null,
    anno: null,
    tribunale: null,
    valore_richiesto: 18_000,
    archived_at: Timestamp.fromDate(new Date('2026-11-30T06:00:00Z')),
    notarile: {
      origine: 'GAV',
      id_avviso: '9902',
      tipo: 'Vendita Diretta',
      ente: 'Comune di Esempio',
      numero_beni: 1,
      pvp_id: null,
    },
  },
};

async function semina() {
  const base = (await db.collection('listings').doc('1030').get()).data()!;
  for (const [id, over] of Object.entries(AVVISI)) {
    await db
      .collection('listings')
      .doc(id)
      .set({
        ...base,
        id,
        scope: 'notarili',
        cod_tipo_rito: null,
        aste_precedenti: [],
        allegati: [],
        archived_at: null,
        // Ahead: a sale already held moves to the archive on load.
        data_vendita: '2099-03-15',
        content_hash: `e2e-${id}`,
        link: `https://www.avvisinotarili.notariato.it/dettaglio-avviso/${id}`,
        ...over,
      });
  }
  // A fresh run of the notices: the server's cache rebuilds immobili at its
  // next poll.
  await db.collection('meta').doc('notarili').set({
    last_success_at: Timestamp.now(),
    total_active: 2,
    total_stored: 2,
    detail_errors: 0,
  });
}

async function pulisci() {
  for (const id of Object.keys(AVVISI)) await db.collection('listings').doc(id).delete();
  await db.collection('meta').doc('notarili').delete();
}

const riga = (page: Page, testo: string) =>
  page.locator('.data-table-body-row').filter({ hasText: testo });

async function apriTab(page: Page) {
  // Up to a couple of minutes for the server's cache to see the run.
  await expect(async () => {
    await page.goto('/aste/immobili?cluster=2&tab=notarili&dir=asc');
    await expect(riga(page, 'INVIMIT')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 150_000, intervals: [5_000] });
}

test.describe('avvisi notarili', () => {
  test.beforeAll(semina);
  test.afterAll(pulisci);

  test('the third tab of a zone, and a notice’s scheda', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await apriTab(page);

    await expect(
      page.getByRole('tab', { name: 'Avvisi notarili 2', selected: true }),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Procedure principali/ })).toBeVisible();
    const gav = riga(page, 'INVIMIT');
    await expect(gav).toContainText('Palazzina cielo-terra');
    await expect(gav).toContainText('Dismissioni');
    // Published and sale dates, as in the PVP tabs; the closing of offers
    // (10/03/2099) is in the scheda, not in the row.
    await expect(gav).toContainText('15/01/2026');
    await expect(gav).toContainText('15/03/2099');
    await expect(gav).not.toContainText('10/03/2099');
    await expect(page.getByRole('columnheader', { name: /pubblicazione/i })).toBeVisible();
    // Repeated auctions: the attempt and the cut since the first one.
    await expect(gav).toContainText('2ª asta · −11%');
    await expect(riga(page, 'Liquidazione Giudiziale')).toContainText('3ª asta');
    // The court sale says it is on the PVP too; the public body's does not.
    await expect(riga(page, 'Liquidazione Giudiziale')).toContainText('PVP');
    await expect(gav.getByText('PVP', { exact: true })).toHaveCount(0);
    // The area header names the notices' run.
    await expect(page.getByText(/2 in corso/)).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/53-avvisi-notarili-zona.png' });

    await gav.getByRole('cell').first().click();
    const scheda = page.getByRole('dialog');
    await expect(scheda).toBeVisible();
    await expect(scheda.getByRole('heading', { name: 'Avviso notarile' })).toBeVisible();
    // Titled by its seller; no empty court or procedure number.
    await expect(
      scheda.getByRole('heading', { name: 'Palazzina cielo-terra — INVIMIT' }),
    ).toBeVisible();
    await expect(scheda.getByText('N° / Anno')).toHaveCount(0);
    await expect(scheda).toContainText('INVIMIT (pubblico)');
    await expect(scheda).toContainText('Notaio Esempio');
    await expect(scheda).toContainText('10/03/2099 12:00');
    await expect(scheda).toContainText('640 m²');
    await expect(
      scheda.getByRole('link', { name: /Vai all.avviso sul portale notarile/ }),
    ).toHaveAttribute('href', /avvisinotarili\.notariato\.it/);
    await expect(scheda.getByRole('link', { name: 'Vedi sul PVP' })).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/54-avviso-notarile-scheda.png' });

    // Its earlier notice, deserted, opens on the notaries' portal.
    const aste = scheda.locator('.aste-panel');
    await expect(aste.getByRole('heading', { name: 'Aste precedenti' })).toBeVisible();
    await expect(aste).toContainText('2ª asta');
    await expect(aste).toContainText('Deserta');
    await expect(aste.getByTitle(/portale notarile/)).toHaveAttribute(
      'href',
      'https://www.avvisinotarili.notariato.it/beni-immobili/dettaglio-avviso/GAV/9800',
    );
    await aste.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/59-avviso-notarile-aste-precedenti.png' });
    await page.keyboard.press('Escape');

    // The Asta filter works on the notices too.
    await page.locator('#toolbar-asta').selectOption('3');
    await expect(page.locator('.data-table-body-row')).toHaveCount(1);
    await expect(riga(page, 'Liquidazione Giudiziale')).toBeVisible();
  });

  test('a court sale links to the PVP and opens its twin', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await page.goto('/aste/immobili/lotto/an-gast-1030?cluster=2&tab=notarili&pannello=dettagli');
    const scheda = page.getByRole('dialog');
    await expect(scheda.getByRole('heading', { name: 'Avviso notarile' })).toBeVisible();
    await expect(scheda.getByText('La stessa vendita è pubblicata anche sul PVP.')).toBeVisible();
    // Notartel publishes no seller, notary or deposit: nothing empty is listed.
    await expect(scheda.getByText('Notaio banditore')).toHaveCount(0);
    await expect(scheda.getByRole('link', { name: 'Vedi sul PVP' })).toHaveAttribute(
      'href',
      /idAnnuncio=1030$/,
    );
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/55-avviso-notarile-gemello.png' });

    await scheda.getByRole('link', { name: 'Apri il lotto PVP' }).click();
    await expect(page).toHaveURL(/\/lotto\/1030\?/);
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Avviso notarile' }),
    ).toHaveCount(0);
  });

  test('the archive keeps the notices in their own half', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await apriTab(page);
    await page.goto('/aste/immobili?cluster=archivio&dir=asc');
    await expect(page.getByRole('tab', { name: /^Aste PVP/, selected: true })).toBeVisible();
    await expect(riga(page, 'Box auto')).toHaveCount(0);

    await page.getByRole('tab', { name: /^Avvisi notarili/ }).click();
    await expect(page).toHaveURL(/fonte=notarili/);
    await expect(riga(page, 'Box auto')).toContainText('Comune di Esempio');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/56-archivio-avvisi-notarili.png' });
  });

  test('dark theme, and it fits a phone', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'dark'));
    await apriTab(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/57-avvisi-notarili-scuro.png' });
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));

    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/aste/immobili/lotto/an-gav-9901?cluster=2&tab=notarili&pannello=dettagli');
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Avviso notarile' }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/58-avviso-notarile-telefono.png' });
  });
});
