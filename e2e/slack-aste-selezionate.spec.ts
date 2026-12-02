// The «Aste selezionate» area (DOMAIN_RULES.md §2.1) and the weekly Slack
// digest's preview and approval (§18), as seen in the browser. The rules
// themselves, the Monday posting and its refusals are asserted in
// modules/digest/*.test.ts and modules/listings/selezionate.integration.test.ts.
// Lots are written straight into the emulator — first seen in the week that
// is closed right now, whatever day the suite runs — and removed at the end.
import { test, expect, type Page } from '@playwright/test';
import { Timestamp } from 'firebase-admin/firestore';
import { finestraSettimana, settimanaChiusa } from '../packages/shared/src/domain/settimana.js';
import { connectDb } from '../seed/lib.js';
import { loginAsAdmin } from './helpers.js';

const db = connectDb(process.env.PVPDASH_FIRESTORE_PROJECT_ID ?? 'demo-pvp-dashboard');
const settimana = settimanaChiusa(new Date());
const inSettimana = Timestamp.fromMillis(finestraSettimana(settimana).da.getTime() + 8 * 3600_000);
const roma = { regione: 'Lazio', provincia: 'Roma', comune: 'Roma' };

const LOTTI: Record<number, Record<string, unknown>> = {
  // Immobili: four in Roma, all from 200.000 €.
  9101: { ...roma, tipo_bene: 'Villa sul lago', valore_richiesto: 2_400_000 },
  9102: { ...roma, tipo_bene: 'Attico', valore_richiesto: 1_300_000 },
  9103: { ...roma, tipo_bene: 'Negozio', valore_richiesto: 900_000 },
  9104: { ...roma, tipo_bene: 'Ufficio', valore_richiesto: 700_000 },
  // Aste selezionate: an esecuzione in Roma, an occupied one in Piemonte.
  9201: {
    ...roma,
    scope: 'selezionate',
    cod_tipo_rito: 'EICA',
    tipo_procedura: 'Espropriazione Immobiliare (cartabia)',
    tipo_bene: 'Appartamento',
    valore_richiesto: 320_000,
    disponibilita: 'Libero',
  },
  9202: {
    regione: 'Piemonte',
    provincia: 'Cuneo',
    comune: 'Alba',
    scope: 'selezionate',
    cod_tipo_rito: 'EI80',
    tipo_procedura: 'Esecuzione Immobiliare Post Legge 80',
    tipo_bene: 'Capannone',
    valore_richiesto: 480_000,
    disponibilita: 'Occupato',
  },
  // Crediti.
  9301: {
    scope: 'corporate',
    cod_tipo_categ_lotto: 'CREDITI',
    tipo_bene: 'Credito IVA',
    valore_richiesto: 85_000,
  },
};

async function semina() {
  const base = (await db.collection('listings').doc('1030').get()).data()!;
  for (const [id, over] of Object.entries(LOTTI)) {
    await db
      .collection('listings')
      .doc(id)
      .set({
        ...base,
        id: Number(id),
        scope: 'immobili',
        cod_tipo_rito: null,
        archived_at: null,
        // Ahead: a sale already held moves to the archive on load.
        data_vendita: '2099-03-15',
        first_seen_at: inSettimana,
        last_seen_at: inSettimana,
        content_hash: `e2e-${id}`,
        link: `https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=${id}`,
        ...over,
      });
  }
  // A fresh update of the new scope: the server's cache rebuilds it at its
  // next poll.
  await db.collection('meta').doc('selezionate').set({
    last_success_at: Timestamp.now(),
    total_active: 17482,
    total_stored: 2,
    detail_errors: 0,
  });
}

async function pulisci() {
  for (const id of Object.keys(LOTTI)) await db.collection('listings').doc(id).delete();
  for (const tipo of ['immobili', 'crediti']) {
    await db.collection('slack_settimanale').doc(`${tipo}-${settimana.dal}`).delete();
  }
  await db.collection('meta').doc('selezionate').delete();
}

// A table row: the filters' hidden options carry the same words.
const riga = (page: Page, testo: string) =>
  page.locator('.data-table-body-row').filter({ hasText: testo });

const sezione = (page: Page, titolo: RegExp) =>
  page.locator('.admin-slack-sezione').filter({ has: page.getByRole('heading', { name: titolo }) });

test.describe('aste selezionate and the weekly Slack digest', () => {
  test.beforeAll(semina);
  test.afterAll(pulisci);

  test('the area: Grandi città and Occupati', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    await expect(page.getByRole('link', { name: /Aste selezionate/ })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/36-landing-aste-selezionate.png' });

    // Up to a minute for the server's cache to see the update.
    await expect(async () => {
      await page.goto('/aste/selezionate?cluster=1&tab=principali&dir=asc');
      await expect(riga(page, 'Appartamento')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 150_000, intervals: [5_000] });
    await expect(page.getByRole('heading', { name: 'Aste selezionate', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Grandi città — da 200\.000 €/ })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/37-aste-selezionate-grandi-citta.png' });

    await page.goto('/aste/selezionate?cluster=2&tab=principali&dir=asc');
    await expect(page.getByRole('heading', { name: /Occupati — da 400\.000 €/ })).toBeVisible();
    await expect(riga(page, 'Capannone')).toBeVisible();
    await expect(riga(page, 'Capannone')).toContainText('Occupato');
    await page.screenshot({ path: 'aste-shots/38-aste-selezionate-occupati.png' });
  });

  test("an admin reviews, trims and approves the week's messages", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loginAsAdmin(page);
    const avviso = page.getByRole('status').filter({ hasText: 'aspetta la tua approvazione' });
    await expect(avviso).toBeVisible();
    await avviso.getByRole('link', { name: 'Rivedi e approva' }).click();

    await expect(
      page.getByRole('heading', { name: 'Riepilogo Slack settimanale', level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: /Immobili.*Da approvare/ })).toBeVisible();
    // No zones: Grandi città takes every lot from 200.000 € in Roma, whichever
    // area it is in (four of Immobili, one asta selezionata).
    const grandi = sezione(page, /Grandi città/);
    await expect(grandi.locator('.admin-slack-lotto')).toHaveCount(5);
    await expect(grandi).toContainText('Villa sul lago');
    await expect(grandi).toContainText('Appartamento');
    await expect(sezione(page, /^Occupati/)).toContainText('Capannone');
    await expect(page.getByRole('heading', { name: /Zone/ })).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/39-slack-anteprima.png', fullPage: true });

    // Taken out, and put back.
    await grandi.getByRole('button', { name: 'Togli Villa sul lago dal messaggio' }).click();
    await expect(grandi.locator('.admin-slack-lotto')).toHaveCount(4);
    const tolte = sezione(page, /^Aste tolte$/);
    await expect(tolte).toContainText('Villa sul lago');
    await tolte.getByRole('button', { name: 'Rimetti Villa sul lago nel messaggio' }).click();
    await expect(tolte).toHaveCount(0);
    await expect(grandi.locator('.admin-slack-lotto')).toHaveCount(5);

    // The Slack text, as it will go out.
    await page
      .getByText(/^Testo Slack/)
      .first()
      .click();
    await expect(page.locator('.admin-slack-testo pre').first()).toContainText('🏠 *Immobili');

    await page.getByRole('button', { name: /^Approva/ }).click();
    await expect(page.getByRole('tab', { name: /Immobili.*Approvato/ })).toBeVisible();
    await expect(page.getByText(/Approvato da admin il/)).toBeVisible();
    await expect(grandi.getByRole('button', { name: /^Togli/ })).toHaveCount(5);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/40-slack-approvato.png' });

    // Crediti waits for its own approval.
    await page.getByRole('tab', { name: /Crediti/ }).click();
    await expect(sezione(page, /Crediti — Cessione di Crediti/)).toContainText('Credito IVA');
    await expect(page.getByRole('tab', { name: /Crediti.*Da approvare/ })).toBeVisible();

    // Dark, and at phone width it fits.
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'dark'));
    await page.reload();
    await expect(page.getByRole('tab', { name: /Immobili.*Approvato/ })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'aste-shots/41-slack-scuro.png' });
    await page.evaluate(() => localStorage.setItem('pvpdash.theme', 'light'));
    await page.setViewportSize({ width: 375, height: 800 });
    await page.reload();
    await expect(page.getByRole('tab', { name: /Immobili/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    await page.screenshot({ path: 'aste-shots/42-slack-telefono.png', fullPage: true });

    // The week still running: its own preview, to send early by hand.
    await page.getByRole('button', { name: /^In corso/ }).click();
    await expect(page.getByRole('button', { name: /^In corso/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByText(/La settimana non è finita/)).toBeVisible();
    await page.screenshot({ path: 'aste-shots/43-slack-settimana-in-corso.png' });
    await page.getByRole('button', { name: /^Chiusa/ }).click();
    await expect(page.getByRole('tab', { name: /Immobili.*Approvato/ })).toBeVisible();
    // No Slack webhook in the test stack: nothing can be posted, so no «Invia ora».
    await expect(page.getByRole('button', { name: 'Invia ora' })).toHaveCount(0);

    // Withdrawn again: the message would not go out.
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Annulla approvazione' }).click();
    await expect(page.getByRole('tab', { name: /Immobili.*Da approvare/ })).toBeVisible();
  });
});
