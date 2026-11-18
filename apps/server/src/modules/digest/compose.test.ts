import { describe, it, expect } from 'vitest';
import { EXCLUSION_RITO_CODES, type Listing } from '@pvp/shared';
import { MAX_CARATTERI_MESSAGGIO, componiDigest, nelTop } from './compose.js';

const BASE = 'https://pvp-aste.web.app';
const QUANDO = new Date('2026-11-19T06:00:12Z');

let prossimo = 5000;
function lotto(over: Partial<Listing> = {}): Listing {
  const id = over.id ?? prossimo++;
  return {
    id,
    scope: 'immobili',
    tipo_bene: 'Appartamento',
    cod_tipo_categ_lotto: null,
    tipo_procedura: 'Fallimentare',
    cod_tipo_rito: null,
    cod_tipo_registro: null,
    numero: '55',
    anno: '2023',
    tribunale: 'Tribunale di Bari',
    valore_richiesto: 150_000,
    data_pubblicazione: '2026-11-18',
    data_vendita: '2027-01-15',
    regione: 'Puglia',
    provincia: 'Bari',
    comune: 'Modugno',
    link: `https://pvp.giustizia.it/lotto/${id}`,
    disponibilita: 'Libero',
    descrizione: '',
    allegati: [],
    aste_precedenti: [],
    archived_at: null,
    first_seen_at: '2026-11-19T06:05:00.000Z',
    last_seen_at: '2026-11-19T06:05:00.000Z',
    content_hash: 'h',
    ...over,
  } as Listing;
}

const tutto = (m: string[]) => m.join('\n');

describe('nelTop', () => {
  it('the chosen places from 200.000 €; Napoli and Torino as towns only', () => {
    const top = (o: Partial<Listing>) => nelTop(lotto({ valore_richiesto: 200_000, ...o }));
    expect(top({ regione: 'Lazio', provincia: 'Roma', comune: 'Fiumicino' })).toBe(true);
    expect(top({ provincia: 'Bolzano/Bozen', comune: 'Merano' })).toBe(true);
    expect(top({ provincia: 'Napoli', comune: 'Napoli' })).toBe(true);
    expect(top({ provincia: 'Napoli', comune: 'Pozzuoli' })).toBe(false);
    expect(top({ provincia: 'Torino', comune: 'Moncalieri' })).toBe(false);
    expect(top({ provincia: 'Vicenza', comune: 'Bolzano Vicentino' })).toBe(false);
    expect(top({ provincia: 'Roma', comune: 'Roma', valore_richiesto: 199_999 })).toBe(false);
  });
});

describe('componiDigest', () => {
  it('immobili: Top first, then each zone by value, five at most, empty zones left out', () => {
    const lotti = [
      lotto({
        id: 1,
        provincia: 'Roma',
        comune: 'Roma',
        regione: 'Lazio',
        valore_richiesto: 900_000,
        tipo_bene: 'Villa',
      }),
      lotto({
        id: 2,
        provincia: 'Milano',
        comune: 'Milano',
        regione: 'Lombardia',
        valore_richiesto: 1_250_000,
      }),
      // Blue Chip, below the threshold: in its zone, not in the Top.
      lotto({
        id: 3,
        provincia: 'Milano',
        comune: 'Rho',
        regione: 'Lombardia',
        valore_richiesto: 120_000,
      }),
      ...Array.from({ length: 7 }, (_, i) =>
        lotto({ id: 10 + i, valore_richiesto: 100_000 + i * 10_000 }),
      ),
    ];
    const m = componiDigest({ scope: 'immobili', quando: QUANDO, lotti, baseUrl: BASE });
    const t = tutto(m);
    expect(t).toMatch(/^🏠 \*Immobili — aggiornamento del 19\/11\/2026\*\n10 nuovi lotti/);
    // Top: both, highest first.
    const top = t.indexOf('⭐ *Top');
    expect(top).toBeGreaterThan(0);
    expect(t.indexOf('1.250.000 €')).toBeLessThan(t.indexOf('900.000 €'));
    expect(t).toContain('· 2 da 200.000 € in su');
    // Red Zone: 7 new, the five most valuable, then the rest pointed at.
    expect(t).toContain('🔴 *Red Zone — Core Tradizionale* · 7 nuovi');
    expect(t).toContain('160.000 €');
    expect(t).not.toContain('100.000 €');
    expect(t).toContain(`…e altri 2: <${BASE}/aste/immobili?cluster=1|vedi la zona nell'app>`);
    // Blue Chip counts all three, lists only the one not in the Top.
    expect(t).toContain('🔵 *Blue Chip Zone — Cash Flow Generativi* · 3 nuovi');
    expect(t.match(/1\.250\.000 €/g)).toHaveLength(1);
    // Nothing new in the Green, Grey and Black zones: not mentioned.
    expect(t).not.toContain('Green Zone');
    expect(t).not.toContain('Black Zone');
    // Each lot: what sells it, its scheda in the app, the PVP page.
    expect(t).toContain('🏡 *Villa* · Roma · 💶 900.000 € · 📅 asta 15/01/2027');
    expect(t).toContain('⚖️ Vende un fallimento · Tribunale di Bari · 55/2023');
    expect(t).toContain(
      `👉 <${BASE}/aste/immobili/lotto/1|Apri nell'app> · 🔗 <https://pvp.giustizia.it/lotto/1|Annuncio PVP>`,
    );
    expect(t).toContain('Rho (Milano)');
    expect(t.endsWith(`📊 <${BASE}/aste/immobili|Apri la dashboard>`)).toBe(true);
  });

  it('crediti: every new lot of every cluster, and the kind of procedure', () => {
    const lotti = Array.from({ length: 8 }, (_, i) =>
      lotto({
        id: 100 + i,
        scope: 'corporate',
        cod_tipo_categ_lotto: i < 6 ? 'CREDITI' : 'QUOTA_SOCIETARIA',
        tipo_bene: i < 6 ? 'Credito' : 'Quote societarie',
        tipo_procedura: 'Liquidazione Giudiziale',
        valore_richiesto: 10_000 * (i + 1),
      }),
    );
    const t = tutto(componiDigest({ scope: 'corporate', quando: QUANDO, lotti, baseUrl: BASE }));
    expect(t).toMatch(
      /^💼 \*Crediti, partecipazioni, marchi e brevetti — aggiornamento del 19\/11\/2026\*/,
    );
    expect(t).toContain('💳 *Crediti — Cessione di Crediti* · 6 nuovi');
    expect(t).toContain('📊 *Partecipazioni — Quote Societarie* · 2 nuovi');
    expect(t.match(/Apri nell'app/g)).toHaveLength(8);
    expect(t).not.toContain('⭐');
    expect(t).not.toContain('Marchi e Brevetti');
    expect(t).toContain('⚖️ Vende una liquidazione giudiziale');
    expect(t).toContain(`<${BASE}/aste/crediti/lotto/100|Apri nell'app>`);
  });

  it('a quiet update says so; excluded lots do not count', () => {
    const m = componiDigest({ scope: 'immobili', quando: QUANDO, lotti: [], baseUrl: BASE });
    expect(m).toHaveLength(1);
    expect(m[0]).toContain('Nessun nuovo lotto in questo aggiornamento.');
    // A lot the clusters exclude (DOMAIN_RULES.md §5) is not news either.
    const codice = [...EXCLUSION_RITO_CODES][0]!;
    const n = componiDigest({
      scope: 'immobili',
      quando: QUANDO,
      lotti: [lotto({ cod_tipo_rito: codice })],
      baseUrl: BASE,
    });
    expect(n.join('\n')).toContain('Nessun nuovo lotto in questo aggiornamento.');
  });

  it('a long digest goes out in several messages, never splitting a lot', () => {
    const lotti = Array.from({ length: 60 }, (_, i) =>
      lotto({
        id: 200 + i,
        provincia: 'Roma',
        comune: 'Roma',
        regione: 'Lazio',
        valore_richiesto: 300_000 + i,
      }),
    );
    const m = componiDigest({ scope: 'immobili', quando: QUANDO, lotti, baseUrl: BASE });
    expect(m.length).toBeGreaterThan(1);
    for (const testo of m) expect(testo.length).toBeLessThanOrEqual(MAX_CARATTERI_MESSAGGIO);
    // Every lot whole: its line, its procedure and its links together.
    expect(tutto(m).match(/Apri nell'app/g)).toHaveLength(60);
    for (const testo of m.slice(1)) expect(testo).toMatch(/^(\d+\. |📊)/);
  });

  it('escapes what Slack would read as markup', () => {
    const t = tutto(
      componiDigest({
        scope: 'immobili',
        quando: QUANDO,
        lotti: [lotto({ tipo_bene: 'Box & <cantina>' })],
        baseUrl: BASE,
      }),
    );
    expect(t).toContain('Box &amp; &lt;cantina&gt;');
  });
});
