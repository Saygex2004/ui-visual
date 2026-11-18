// The "Procedure concorsuali" view, end to end. The API boundary (view gate,
// read-only Fallco records, questionnaire rules) is asserted in
// modules/procedure/procedure.integration.test.ts; this covers what only a
// browser shows: the card, the two tabs, the scheda with its lots, saving the
// verdict and the questionnaire, history and chat, and a procedure entered by
// hand.
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

const SHOTS = process.env.BACHECA_SHOTS_DIR ?? 'procedure-shots';
const RUN_ID = String(Date.now()).slice(-6);

const riga = (page: Page, testo: string | RegExp) =>
  page.locator('.procedure-table .data-table-body-row').filter({ hasText: testo });

test('lists procedures, opens the scheda, saves the questionnaire', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);

  await page.getByRole('link', { name: /Procedure concorsuali/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Procedure concorsuali', level: 1 }),
  ).toBeVisible();

  // Liquidazioni and concordati in the main tab, fallimenti apart.
  await expect(riga(page, 'IMMOBILIARE TIBERINA')).toBeVisible();
  await expect(riga(page, 'COSTRUZIONI ADRIATICHE')).toHaveCount(0);
  await page.getByRole('tab', { name: /Fallimenti/ }).click();
  const bari = riga(page, 'COSTRUZIONI ADRIATICHE');
  await expect(bari).toBeVisible();
  await expect(bari).toContainText('55/2023');
  await expect(bari).toContainText('Fallco');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/procedure-tabella.png` });

  // The scheda: what it sells and sold.
  await bari.getByRole('button', { name: 'Apri scheda' }).click();
  const scheda = page.getByRole('dialog');
  await expect(scheda.getByRole('heading', { name: /COSTRUZIONI ADRIATICHE/ })).toBeVisible();
  await expect(scheda.getByText('Vende qualcosa?')).toBeVisible();
  await expect(scheda.getByText('Vendeva qualcosa?')).toBeVisible();
  // Lots on sale and sold, between them every lot of 55/2023: the two active
  // ones and the archived one. (Which side the active ones fall on depends on
  // today's date against the fixtures' sale dates — the clusters' own rule.)
  await expect(scheda.locator('a.procedure-lotto-link')).toHaveCount(3);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/procedure-scheda-alto.png` });

  // The verdict saves on click.
  await scheda.getByRole('button', { name: /Da monitorare/ }).click();
  await expect(scheda.getByRole('button', { name: /Da monitorare/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await scheda.getByLabel('Presenza della relazione').selectOption('si_non_aggiornata');

  // The questionnaire saves with its button; Italian thousands are thousands.
  await scheda.getByLabel('Crediti / partecipazioni interessanti?').selectOption('si');
  const chiro = scheda.getByLabel('Credito chirografario');
  await chiro.fill('125.000');
  await chiro.blur();
  await expect(chiro).toHaveValue('125.000,00');
  await scheda.getByLabel('Attività svolta?').selectOption('si');
  await scheda.getByRole('checkbox', { name: 'admin' }).check();
  await expect(scheda.getByText('Modifiche non salvate')).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/procedure-scheda.png`, fullPage: false });
  await scheda.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(scheda.getByText('Modifiche non salvate')).toHaveCount(0);
  await expect(scheda.getByLabel('Credito chirografario')).toHaveValue('125.000,00');

  // History names what changed.
  await scheda.getByRole('tab', { name: 'Storico' }).click();
  await expect(scheda.getByText(/ha cambiato la valutazione: — → Da monitorare/)).toBeVisible();
  await expect(scheda.getByText(/credito chirografario/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/procedure-storico.png` });

  // Chat, on the procedure itself.
  await scheda.getByRole('tab', { name: 'Chat' }).click();
  const editor = page.locator('.chat-editor-content [contenteditable="true"]');
  await editor.click();
  await page.keyboard.type(`Curatore da sentire ${RUN_ID}`);
  await page.getByRole('button', { name: 'Invia' }).click();
  await expect(scheda.getByText(`Curatore da sentire ${RUN_ID}`)).toBeVisible();

  // Closing shows the verdict in the table.
  await page.keyboard.press('Escape');
  await expect(bari).toContainText('Da monitorare');

  // A lot link lands on the lot's own scheda in its cluster.
  await bari.getByRole('button', { name: 'Apri scheda' }).click();
  await scheda.locator('a.procedure-lotto-link').first().click();
  await expect(page).toHaveURL(/\/aste\/immobili\/lotto\/\d+/);

  // …and back: the lot's scheda opens its procedure's.
  // One panel: the Fallco facts, the app's scheda first, Fallco's page second.
  const collegata = page.locator('.procedura-collegata');
  await expect(page.locator('.procedura-panel')).toHaveCount(1);
  await expect(collegata).toContainText('COSTRUZIONI ADRIATICHE');
  const azioni = collegata
    .locator('.procedura-panel-azioni')
    .getByRole('button')
    .or(collegata.locator('.procedura-panel-azioni').getByRole('link'));
  await expect(azioni).toHaveText([
    "Apri la scheda della procedura nell'app",
    'Vai in procedura su Fallco',
  ]);
  await collegata.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/procedure-dal-lotto.png` });
  await collegata.getByRole('button', { name: "Apri la scheda della procedura nell'app" }).click();
  await expect(page).toHaveURL(/\/procedure\?.*procedura=fc-seedBari55Aa/);
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: /COSTRUZIONI ADRIATICHE/ }),
  ).toBeVisible();
});

// A lot whose procedure is not listed yet. The seed has no such lot (every
// numbered one belongs to a Fallco procedure), so the lookup is answered here
// with what the server proposes for one (its own rule is asserted in
// procedure.integration.test.ts); the creation itself is real.
test('a lot whose procedure is not listed: entered from the lot, then opened', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  const numero = `8${RUN_ID}`;
  await page.route('**/api/procedure/lotto/1021', (route) =>
    route.fulfill({
      json: {
        procedura: null,
        proposta: { tipo: 'concordato', tribunale: 'Tribunale di Torino', numero, anno: '2024' },
      },
    }),
  );
  await page.goto('/aste/immobili/lotto/1021');
  const collegata = page.locator('.procedura-collegata');
  // In the same panel as the Fallco facts, ahead of the Fallco page.
  await expect(collegata).toContainText('Vai in procedura su Fallco');
  await collegata.getByRole('button', { name: 'Crea in Procedure concorsuali' }).click();

  const finestra = page.getByRole('dialog', { name: 'Crea la procedura del lotto' });
  await expect(finestra.getByLabel('Tribunale')).toHaveValue('Tribunale di Torino');
  await expect(finestra.getByLabel('Numero')).toHaveValue(numero);
  await expect(finestra.getByLabel('Anno')).toHaveValue('2024');
  await finestra.getByLabel('Nome procedura').fill(`VERDI ${RUN_ID} SRL`);
  await page.screenshot({ path: `${SHOTS}/procedure-crea-dal-lotto.png` });
  await finestra.getByRole('button', { name: 'Crea procedura' }).click();

  await expect(page).toHaveURL(/\/procedure\?.*procedura=op-/);
  const scheda = page.getByRole('dialog');
  await expect(scheda.getByRole('heading', { name: `VERDI ${RUN_ID} SRL` })).toBeVisible();
  await expect(scheda.getByText('Concordato', { exact: true }).first()).toBeVisible();

  // Tidy: the entry goes.
  await scheda.getByRole('button', { name: 'Elimina' }).click();
  await page.locator('.ui-confirm').getByRole('button', { name: 'Elimina' }).click();
  await expect(riga(page, `VERDI ${RUN_ID} SRL`)).toHaveCount(0);
});

test('an operator enters a concordato by hand', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/procedure');

  await page.getByRole('button', { name: 'Nuova procedura' }).click();
  const finestra = page.getByRole('dialog');
  await finestra.getByLabel('Tribunale').fill('Torino');
  await finestra.getByLabel('Numero').fill(RUN_ID);
  await finestra.getByLabel('Anno').fill('2024');
  await finestra.getByLabel('Nome procedura').fill(`ROSSI ${RUN_ID} SPA`);
  await page.screenshot({ path: `${SHOTS}/procedure-nuova.png` });
  await finestra.getByRole('button', { name: 'Crea procedura' }).click();

  // It opens straight on the new scheda, in the main tab.
  const scheda = page.getByRole('dialog');
  await expect(scheda.getByRole('heading', { name: `ROSSI ${RUN_ID} SPA` })).toBeVisible();
  await expect(scheda.getByText('Inserito da operatore')).toBeVisible();
  await page.keyboard.press('Escape');
  const nuova = riga(page, `ROSSI ${RUN_ID} SPA`);
  await expect(nuova).toContainText('Concordato');
  await expect(nuova).toContainText('Inserito da operatore');

  // The same procedure twice is refused, with a way to the existing one.
  await page.getByRole('button', { name: 'Nuova procedura' }).click();
  await finestra.getByLabel('Tribunale').fill('Tribunale di Torino');
  await finestra.getByLabel('Numero').fill(RUN_ID);
  await finestra.getByLabel('Anno').fill('2024');
  await finestra.getByLabel('Nome procedura').fill('Doppione');
  await finestra.getByRole('button', { name: 'Crea procedura' }).click();
  await expect(finestra.getByText('Questa procedura è già in elenco.')).toBeVisible();
  await finestra.getByRole('button', { name: 'Apri quella esistente' }).click();
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: `ROSSI ${RUN_ID} SPA` }),
  ).toBeVisible();

  // And it can be deleted.
  await page.getByRole('dialog').getByRole('button', { name: 'Elimina' }).click();
  await page.locator('.ui-confirm').getByRole('button', { name: 'Elimina' }).click();
  await expect(riga(page, `ROSSI ${RUN_ID} SPA`)).toHaveCount(0);
});
