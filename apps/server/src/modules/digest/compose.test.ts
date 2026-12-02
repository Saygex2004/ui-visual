import { describe, it, expect } from 'vitest';
import { EXCLUSION_RITO_CODES, type Listing } from '@pvp/shared';
import {
  LOTTI_PER_GRUPPO,
  MAX_CARATTERI_MESSAGGIO,
  nelTop,
  scegliSettimana,
  sezioniCongelate,
  testoSettimana,
} from './compose.js';

const BASE = 'https://pvp-aste.web.app';
const SETTIMANA = { dal: '2026-11-27', al: '2026-12-03' };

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
    data_pubblicazione: '2026-11-28',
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
    first_seen_at: '2026-11-28T06:05:00.000Z',
    last_seen_at: '2026-11-28T06:05:00.000Z',
    content_hash: 'h',
    ...over,
  } as Listing;
}

const roma = { regione: 'Lazio', provincia: 'Roma', comune: 'Roma' };
const bergamo = { regione: 'Lombardia', provincia: 'Bergamo', comune: 'Bergamo' };
const tutto = (m: string[]) => m.join('\n');
const testo = (tipo: 'immobili' | 'crediti', lotti: Listing[], esclusi?: Set<string>) =>
  tutto(
    testoSettimana({
      tipo,
      settimana: SETTIMANA,
      sezioni: scegliSettimana(tipo, lotti, esclusi),
      baseUrl: BASE,
    }),
  );

describe('nelTop', () => {
  it('from 200.000 € in Milano and its province and in ten capitals, towns only', () => {
    const top = (o: Partial<Listing>) => nelTop(lotto({ valore_richiesto: 200_000, ...o }));
    expect(top({ provincia: 'Milano', comune: 'Rho' })).toBe(true);
    expect(top({ provincia: 'Roma', comune: 'Roma' })).toBe(true);
    expect(top({ provincia: 'Roma', comune: 'Fiumicino' })).toBe(false);
    expect(top({ provincia: 'Bolzano/Bozen', comune: 'Bolzano' })).toBe(true);
    expect(top({ provincia: 'Bolzano/Bozen', comune: 'Merano' })).toBe(false);
    expect(top({ provincia: 'Firenze', comune: 'Firenze' })).toBe(true);
    expect(top({ provincia: 'Monza e della Brianza', comune: 'Monza' })).toBe(false);
    expect(top({ provincia: 'Vicenza', comune: 'Bolzano Vicentino' })).toBe(false);
    expect(top({ ...roma, valore_richiesto: 199_999 })).toBe(false);
    // Never on the aste selezionate: their own groups say it.
    expect(top({ ...roma, scope: 'selezionate' })).toBe(false);
  });
});

describe('scegliSettimana', () => {
  it('immobili: three per zone, top lots (⭐) first, then the most valuable', () => {
    const lotti = [
      lotto({ id: 1, ...roma, valore_richiesto: 250_000 }),
      lotto({ id: 2, ...bergamo, valore_richiesto: 2e6 }),
      lotto({ id: 3, ...bergamo, valore_richiesto: 1e6 }),
      lotto({ id: 4, ...bergamo, valore_richiesto: 5e5 }),
      lotto({ id: 5, ...bergamo, valore_richiesto: 4e5 }),
    ];
    const blu = scegliSettimana('immobili', lotti).find((s) => s.chiave === 'blue_chip')!;
    expect(blu.lotti.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(blu.altri).toBe(2);
  });

  it('the aste selezionate: ten per group by value, one that passes both in Grandi città', () => {
    const occupati = Array.from({ length: 12 }, (_, i) =>
      lotto({
        id: 100 + i,
        scope: 'selezionate',
        cod_tipo_rito: 'EICA',
        provincia: 'Cuneo',
        comune: 'Alba',
        disponibilita: 'Occupato',
        valore_richiesto: 400_000 + i * 1000,
      }),
    );
    const citta = lotto({
      id: 99,
      scope: 'selezionate',
      cod_tipo_rito: 'EICA',
      ...roma,
      disponibilita: 'Occupato',
      valore_richiesto: 900_000,
    });
    const sezioni = scegliSettimana('immobili', [...occupati, citta]);
    const g = sezioni.find((s) => s.chiave === 'grandi_citta')!;
    const o = sezioni.find((s) => s.chiave === 'occupati')!;
    expect(g.lotti.map((l) => l.id)).toEqual([99]);
    expect(o.lotti).toHaveLength(LOTTI_PER_GRUPPO);
    expect(o.lotti[0]!.id).toBe(111);
    expect(o.altri).toBe(2);
    // An esecuzione is excluded from Immobili's zones, never from its own area.
    expect(EXCLUSION_RITO_CODES.has('EICA')).toBe(true);
    expect(sezioni.filter((s) => s.lotti.includes(citta))).toHaveLength(1);
  });

  it('a lot taken out lets the next one move up', () => {
    const lotti = [1, 2, 3, 4].map((i) =>
      lotto({ id: i, ...roma, valore_richiesto: 300_000 - i * 1000 }),
    );
    const blu = (esclusi?: Set<string>) =>
      scegliSettimana('immobili', lotti, esclusi).find((s) => s.chiave === 'blue_chip')!;
    expect(blu().lotti.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(blu(new Set(['2'])).lotti.map((l) => l.id)).toEqual([1, 3, 4]);
    expect(blu(new Set(['2'])).altri).toBe(0);
  });

  it('crediti: ten per cluster, by value', () => {
    const lotti = Array.from({ length: 13 }, (_, i) =>
      lotto({
        id: 300 + i,
        scope: 'corporate',
        cod_tipo_categ_lotto: 'CREDITI',
        valore_richiesto: i,
      }),
    );
    const c = scegliSettimana('crediti', lotti).find((s) => s.chiave === 'crediti')!;
    expect(c.lotti.map((l) => l.id)).toEqual([312, 311, 310, 309, 308, 307, 306, 305, 304, 303]);
    expect(c.altri).toBe(3);
  });

  it('frozen sections keep their order and drop what was withdrawn since', () => {
    const a = lotto({ id: 1 });
    const b = lotto({ id: 2, archived_at: '2026-12-05T06:00:00.000Z' });
    const perId = new Map([
      ['1', a],
      ['2', b],
    ]);
    const s = sezioniCongelate('immobili', { red: { ids: ['2', '1', '9'], altri: 4 } }, perId);
    expect(s.find((x) => x.chiave === 'red')).toMatchObject({ lotti: [a], altri: 4 });
    expect(s.find((x) => x.chiave === 'blue_chip')).toMatchObject({ lotti: [], altri: 0 });
  });
});

describe('testoSettimana', () => {
  it('immobili: the week, its zones, then the aste selezionate with their occupancy', () => {
    const t = testo('immobili', [
      lotto({ id: 1, ...roma, valore_richiesto: 250_000, tipo_bene: 'Villa' }),
      lotto({ id: 2 }),
      lotto({
        id: 3,
        scope: 'selezionate',
        cod_tipo_rito: 'EI80',
        tipo_procedura: 'Esecuzione Immobiliare Post Legge 80',
        provincia: 'Cuneo',
        comune: 'Alba',
        disponibilita: 'Occupato',
        valore_richiesto: 450_000,
      }),
    ]);
    expect(t).toContain('🏠 *Immobili — settimana dal 27/11 al 03/12/2026*');
    expect(t).toContain('3 nuovi lotti in settimana');
    expect(t).toContain('Milano con la provincia, Roma');
    expect(t).toContain('1. ⭐ 🏡 *Villa* · Roma · 💶 250.000 €');
    expect(t).toContain('🔴 *Red Zone');
    expect(t).toContain('🔑 *Aste selezionate · Occupati — da 400.000 €, tutta Italia*');
    expect(t).toContain('💶 450.000 € · 📅 asta 15/01/2027 · 🔑 Occupato');
    expect(t).toContain('⚖️ Vende: Esecuzione Immobiliare Post Legge 80');
    expect(t).toContain(`<${BASE}/aste/selezionate/lotto/3|Apri nell'app>`);
    expect(t).toContain(`<${BASE}/aste/selezionate|Apri Aste selezionate>`);
    // A section with nothing new is left out.
    expect(t).not.toContain('Grandi città');
  });

  it('says how many more a section had', () => {
    const lotti = [1, 2, 3, 4, 5].map((i) => lotto({ id: i, valore_richiesto: i * 1000 }));
    expect(testo('immobili', lotti)).toContain('_… e altri 2 nella dashboard_');
    expect(testo('immobili', lotti.slice(0, 4))).toContain('_… e un altro nella dashboard_');
  });

  it('crediti: its own title and the kind of procedure', () => {
    const t = testo('crediti', [
      lotto({ scope: 'corporate', cod_tipo_categ_lotto: 'CREDITI', tipo_bene: 'Credito IVA' }),
    ]);
    expect(t).toContain('💼 *Crediti, partecipazioni, marchi e brevetti — settimana dal 27/11');
    expect(t).toContain('1 nuovo lotto in settimana · i 10 più cari per cluster');
    expect(t).toContain('💳 *Credito IVA*');
    expect(t).toContain('⚖️ Vende un fallimento');
  });

  it('a quiet week says so; excluded lots do not count', () => {
    const escluso = lotto({ cod_tipo_rito: [...EXCLUSION_RITO_CODES][0]! });
    expect(testo('immobili', [escluso])).toContain('Nessun nuovo lotto questa settimana.');
    expect(testo('crediti', [])).toContain('Nessun nuovo lotto questa settimana.');
  });

  it('a long message goes out in several, never splitting a lot', () => {
    const lotti = ['CREDITI', 'QUOTA_SOCIETARIA', 'MARCHI'].flatMap((c, j) =>
      Array.from({ length: 10 }, (_, i) =>
        lotto({
          id: 400 + j * 10 + i,
          scope: 'corporate',
          cod_tipo_categ_lotto: c,
          tipo_procedura: 'Liquidazione Giudiziale (cci) con un nome piuttosto lungo',
          valore_richiesto: 1000 + i,
        }),
      ),
    );
    const m = testoSettimana({
      tipo: 'crediti',
      settimana: SETTIMANA,
      sezioni: scegliSettimana('crediti', lotti),
      baseUrl: BASE,
    });
    expect(m.length).toBeGreaterThan(1);
    for (const t of m) expect(t.length).toBeLessThanOrEqual(MAX_CARATTERI_MESSAGGIO);
    expect(tutto(m).match(/Apri nell'app/g)).toHaveLength(30);
    // Each message starts on a lot, a section or the closing line.
    for (const t of m.slice(1)) expect(t).toMatch(/^(\d+\. |📊|💳|💡)/u);
  });

  it('an icon for the kind of property; escapes what Slack would read as markup', () => {
    const t = testo('immobili', [
      lotto({ tipo_bene: 'Albergo' }),
      lotto({ tipo_bene: 'Box & <cantina>', ...roma, valore_richiesto: 250_000 }),
    ]);
    expect(t).toContain('🏨 *Albergo*');
    expect(t).toContain('Box &amp; &lt;cantina&gt;');
  });
});
