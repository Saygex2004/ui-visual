import { describe, it, expect } from 'vitest';
import type { Listing } from '@pvp/shared';
import {
  LOTTI_PER_GRUPPO,
  MAX_CARATTERI_MESSAGGIO,
  gruppoSlack,
  scegliSettimana,
  sezioniCongelate,
  testoSettimana,
} from './compose.js';

const BASE = 'https://pvp-aste.web.app';
const SETTIMANA = { dal: '2026-11-27', al: '2026-12-03' };

let prossimo = 5000;
// Ids written as numbers, as the PVP's are; a Listing carries them as text.
type Over = Omit<Partial<Listing>, 'id'> & { id?: number | string };
function lotto(over: Over = {}): Listing {
  const id = String(over.id ?? prossimo++);
  return {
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
    id,
  } as Listing;
}

const roma = { regione: 'Lazio', provincia: 'Roma', comune: 'Roma' };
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

describe('gruppoSlack', () => {
  const g = (o: Over) => gruppoSlack(lotto({ valore_richiesto: 200_000, ...o }));
  it('Grandi città: from 200.000 € in Milano and its province and ten capitals, any procedure', () => {
    expect(g({ provincia: 'Milano', comune: 'Rho' })).toBe('grandi_citta');
    expect(g({ ...roma })).toBe('grandi_citta'); // a fallimento of the Immobili cluster
    expect(g({ ...roma, scope: 'selezionate', cod_tipo_rito: 'EICA' })).toBe('grandi_citta');
    expect(g({ provincia: 'Roma', comune: 'Fiumicino' })).toBeNull();
    expect(g({ provincia: 'Bolzano/Bozen', comune: 'Bolzano' })).toBe('grandi_citta');
    expect(g({ provincia: 'Monza e della Brianza', comune: 'Monza' })).toBeNull();
    expect(g({ ...roma, valore_richiesto: 199_999 })).toBeNull();
  });

  it('Occupati: from 400.000 €, anywhere, «Occupato» — never without title, nor partly', () => {
    const fuori = { provincia: 'Cuneo', comune: 'Alba' };
    expect(g({ ...fuori, valore_richiesto: 400_000, disponibilita: 'Occupato' })).toBe('occupati');
    expect(g({ ...fuori, valore_richiesto: 399_999, disponibilita: 'Occupato' })).toBeNull();
    const senza = { ...fuori, valore_richiesto: 900_000, disponibilita: 'Occupato senza titolo' };
    expect(g(senza)).toBeNull();
    const parz = { ...fuori, valore_richiesto: 900_000, disponibilita: 'Parzialmente occupato' };
    expect(g(parz)).toBeNull();
    // An asta selezionata outside the places was kept by the Occupati rule.
    expect(g({ ...fuori, scope: 'selezionate', valore_richiesto: 450_000 })).toBe('occupati');
    expect(g({ scope: 'corporate' })).toBeNull();
  });
});

describe('scegliSettimana', () => {
  it('immobili: no zones; the ten most valuable of each group, from both areas', () => {
    const lotti = [
      ...Array.from({ length: 11 }, (_, i) =>
        lotto({ id: 1 + i, ...roma, valore_richiesto: 300_000 + i * 1000 }),
      ),
      lotto({
        id: 50,
        scope: 'selezionate',
        cod_tipo_rito: 'EICA',
        ...roma,
        valore_richiesto: 2_000_000,
      }),
      lotto({ id: 60, valore_richiesto: 9e6 }), // Bari, free: in no group
      lotto({
        id: 70,
        provincia: 'Cuneo',
        comune: 'Alba',
        disponibilita: 'Occupato',
        valore_richiesto: 800_000,
      }),
    ];
    const sezioni = scegliSettimana('immobili', lotti);
    expect(sezioni.map((x) => x.chiave)).toEqual(['grandi_citta', 'occupati']);
    const [g, o] = sezioni;
    expect(g!.lotti.map((l) => Number(l.id))).toEqual([50, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(g!.lotti).toHaveLength(LOTTI_PER_GRUPPO);
    expect(g!.altri).toBe(2);
    expect(o!.lotti.map((l) => Number(l.id))).toEqual([70]);
  });

  it('a lot taken out lets the next one move up', () => {
    const lotti = Array.from({ length: 11 }, (_, i) =>
      lotto({ id: 1 + i, ...roma, valore_richiesto: 300_000 - i * 1000 }),
    );
    const g = (esclusi?: Set<string>) => scegliSettimana('immobili', lotti, esclusi)[0]!;
    expect(g().lotti.map((l) => Number(l.id))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(g(new Set(['2'])).lotti.map((l) => Number(l.id))).toEqual([
      1, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(g(new Set(['2'])).altri).toBe(0);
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
    expect(c.lotti.map((l) => Number(l.id))).toEqual([
      312, 311, 310, 309, 308, 307, 306, 305, 304, 303,
    ]);
    expect(c.altri).toBe(3);
  });

  it('frozen sections keep their order and drop what was withdrawn since', () => {
    const a = lotto({ id: 1 });
    const b = lotto({ id: 2, archived_at: '2026-12-05T06:00:00.000Z' });
    const perId = new Map([
      ['1', a],
      ['2', b],
    ]);
    const s = sezioniCongelate(
      'immobili',
      { grandi_citta: { ids: ['2', '1', '9'], altri: 4 } },
      perId,
    );
    expect(s.find((x) => x.chiave === 'grandi_citta')).toMatchObject({ lotti: [a], altri: 4 });
    expect(s.find((x) => x.chiave === 'occupati')).toMatchObject({ lotti: [], altri: 0 });
  });
});

describe('testoSettimana', () => {
  it('immobili: the week, its two groups, any procedure, with the occupancy', () => {
    const t = testo('immobili', [
      lotto({ id: 1, ...roma, valore_richiesto: 250_000, tipo_bene: 'Villa' }),
      lotto({ id: 2 }), // Bari, 150.000 €: in no group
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
    expect(t).toContain('2 aste nuove in settimana nei criteri, di ogni tipo di procedura');
    expect(t).toContain('Milano con la provincia, Roma');
    expect(t).toContain('🏙️ *Grandi città — da 200.000 €*');
    expect(t).toContain('1. 🏡 *Villa* · Roma · 💶 250.000 € · 📅 asta 15/01/2027 · 🔑 Libero');
    expect(t).toContain('⚖️ Vende un fallimento');
    expect(t).toContain('🔑 *Occupati — da 400.000 €, tutta Italia*');
    expect(t).toContain('💶 450.000 € · 📅 asta 15/01/2027 · 🔑 Occupato');
    expect(t).toContain('⚖️ Vende: Esecuzione Immobiliare Post Legge 80');
    expect(t).toContain(`<${BASE}/aste/immobili/lotto/1|Apri nell'app>`);
    expect(t).toContain(`<${BASE}/aste/selezionate/lotto/3|Apri nell'app>`);
    expect(t).not.toContain('/lotto/2|');
    // No zones, no stars.
    expect(t).not.toMatch(/Zone|⭐/);
  });

  it('a lot already auctioned unsold says which attempt, and the cut since the first', () => {
    const precedente = (valore: number, esito: string) => ({
      id: 1,
      data_vendita: '2026-03-01',
      valore_richiesto: valore,
      offerta_minima: null,
      cod_esito: esito,
    });
    const t = testo('immobili', [
      lotto({
        id: 1,
        ...roma,
        valore_richiesto: 365_000,
        aste_precedenti: [precedente(500_000, 'ASDES'), precedente(450_000, 'ASDES')],
      } as Over),
      lotto({ id: 2, ...roma, valore_richiesto: 300_000 }),
    ]);
    expect(t).toContain('📅 3ª asta 15/01/2027 (−27% dalla prima)');
    expect(t).toContain('💶 300.000 € · 📅 asta 15/01/2027 ·');
  });

  it('says how many more a section had', () => {
    const lotti = Array.from({ length: 12 }, (_, i) =>
      lotto({ id: 1 + i, ...roma, valore_richiesto: 300_000 + i }),
    );
    expect(testo('immobili', lotti)).toContain('_… e altri 2 nella dashboard_');
    expect(testo('immobili', lotti.slice(0, 11))).toContain('_… e un altro nella dashboard_');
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

  it('a quiet week says so', () => {
    expect(testo('immobili', [lotto({ valore_richiesto: 1 })])).toContain(
      'Nessun nuovo lotto questa settimana.',
    );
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
      lotto({ tipo_bene: 'Albergo', ...roma, valore_richiesto: 260_000 }),
      lotto({ tipo_bene: 'Box & <cantina>', ...roma, valore_richiesto: 250_000 }),
    ]);
    expect(t).toContain('🏨 *Albergo*');
    expect(t).toContain('Box &amp; &lt;cantina&gt;');
  });
});
