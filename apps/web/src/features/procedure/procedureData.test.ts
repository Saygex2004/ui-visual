import { describe, it, expect } from 'vitest';
import type { LottoProcedura, ProceduraRow } from '@pvp/shared';
import {
  filtraProcedure,
  formatImporto,
  ordinaProcedure,
  parseImporto,
  ripartisciLotti,
  tribunaliPresenti,
} from './procedureData.js';

function riga(o: Partial<ProceduraRow> = {}): ProceduraRow {
  return {
    id: 'fc-1',
    fonte: 'fallco',
    tipo: 'fallimento',
    bucket: 'fallimenti',
    numero: '76',
    anno: '2021',
    tribunale: 'Milano',
    nome: 'ROSSI SRL',
    codice_fiscale: '01234567890',
    codice_fiscale_corretto: false,
    gemella: null,
    valutazione: null,
    relazione: null,
    lotti_attivi: 0,
    lotti_passati: 0,
    ...o,
  };
}

describe('parseImporto', () => {
  it('reads Italian notation, thousands included', () => {
    expect(parseImporto('125.000')).toBe(12_500_000);
    expect(parseImporto('1.250.000,50')).toBe(125_000_050);
    expect(parseImporto('€ 12,5')).toBe(1250);
    expect(parseImporto('125000')).toBe(12_500_000);
  });

  it('still takes a keypad decimal point', () => {
    expect(parseImporto('12.5')).toBe(1250);
    expect(parseImporto('12.50')).toBe(1250);
  });

  it('tells empty from invalid', () => {
    expect(parseImporto('  ')).toBeNull();
    expect(parseImporto('abc')).toBeUndefined();
    expect(parseImporto('-5')).toBeUndefined();
    expect(parseImporto('1,2,3')).toBeUndefined();
    expect(parseImporto('12.34.5')).toBeUndefined();
  });

  it('round-trips what it displays', () => {
    for (const cent of [0, 1, 99, 12_500_000, 125_000_050]) {
      expect(parseImporto(formatImporto(cent))).toBe(cent);
    }
  });
});

describe('filtraProcedure', () => {
  const righe = [
    riga({ id: 'a', nome: 'ROSSI SRL', valutazione: 'ottimo_affare' }),
    riga({ id: 'b', nome: 'BIANCHI SPA', tribunale: 'Forlì', relazione: 'no' }),
    riga({ id: 'c', nome: 'VERDI', fonte: 'operatore', tipo: 'concordato', numero: '3' }),
  ];

  it('needs every word, accents ignored', () => {
    expect(filtraProcedure(righe, { q: 'forli bianchi' }).map((r) => r.id)).toEqual(['b']);
    expect(filtraProcedure(righe, { q: 'rossi forli' })).toEqual([]);
    expect(filtraProcedure(righe, { q: '3/2021' }).map((r) => r.id)).toEqual(['c']);
  });

  it('finds the unanswered ones', () => {
    expect(filtraProcedure(righe, { valutazione: 'nessuna' }).map((r) => r.id)).toEqual(['b', 'c']);
    expect(filtraProcedure(righe, { relazione: 'no' }).map((r) => r.id)).toEqual(['b']);
  });

  it('lists the courts present, sorted', () => {
    expect(tribunaliPresenti(righe)).toEqual(['Forlì', 'Milano']);
  });
});

describe('ordinaProcedure', () => {
  it('keeps unanswered rows last both ways', () => {
    const righe = [
      riga({ id: 'x' }),
      riga({ id: 'evitare', valutazione: 'da_evitare' }),
      riga({ id: 'ottimo', valutazione: 'ottimo_affare' }),
    ];
    expect(ordinaProcedure(righe, 'valutazione', 'asc').map((r) => r.id)).toEqual([
      'ottimo',
      'evitare',
      'x',
    ]);
    expect(ordinaProcedure(righe, 'valutazione', 'desc').map((r) => r.id)).toEqual([
      'evitare',
      'ottimo',
      'x',
    ]);
  });

  it('orders numbers as numbers within the year', () => {
    const righe = [
      riga({ id: '10', numero: '10' }),
      riga({ id: '9', numero: '9' }),
      riga({ id: 'old', numero: '99', anno: '2019' }),
    ];
    expect(ordinaProcedure(righe, 'numero', 'desc').map((r) => r.id)).toEqual(['10', '9', 'old']);
  });
});

describe('ripartisciLotti', () => {
  const lotto = (id: string, data_vendita: string | null): LottoProcedura => ({
    id,
    area: 'immobili',
    cluster: 1,
    bucket: 'fallimenti',
    tipo_bene: null,
    comune: null,
    provincia: null,
    valore_richiesto: null,
    data_vendita,
    esperimento: 1,
    ribasso: null,
    cod_esito: null,
    riproposto: false,
  });

  it('moves a lot whose sale date has passed to "vendeva", like the clusters do', () => {
    const { vende, vendeva } = ripartisciLotti(
      [lotto('futuro', '2026-11-20'), lotto('scaduto', '2026-09-30'), lotto('senza', null)],
      [lotto('archiviato', '2025-01-10')],
      '2026-10-28',
    );
    expect(vende.map((l) => l.id)).toEqual(['futuro', 'senza']);
    expect(vendeva.map((l) => l.id)).toEqual(['scaduto', 'archiviato']);
  });
});
