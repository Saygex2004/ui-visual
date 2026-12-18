// Pure filter/sort logic (UI §4.2, TESTING.md §6) — no React, no router.
import { describe, it, expect } from 'vitest';
import type { ListingRow } from '@pvp/shared';
import { applyFilterModel, distinctValues } from './filterModel.js';
import type { AreaSearch } from './urlState.js';

function row(overrides: Partial<ListingRow>): ListingRow {
  return {
    id: '1',
    tipo_bene: 'Appartamento',
    tipo_procedura: 'Fallimentare',
    disponibilita: 'Libero',
    descrizione_excerpt: 'Un appartamento luminoso',
    numero: '10',
    anno: '2024',
    tribunale: 'Tribunale di Roma',
    regione: 'Lazio',
    provincia: 'Roma',
    comune: 'Roma',
    indirizzo: null,
    valore_richiesto: 100000,
    band: 'media',
    data_pubblicazione: '2024-01-01',
    data_vendita: '2024-06-01',
    link: 'https://pvp.example/1',
    blocco_key: null,
    archived_at: null,
    has_procedura_concorsuale: false,
    esperimento: 1,
    ribasso: null,
    cod_esito: null,
    riproposto: false,
    notarile: null,
    ente_morale: null,
    ...overrides,
  };
}

const baseSearch: AreaSearch = { cluster: 1, tab: 'principali', dir: 'asc' };

describe('applyFilterModel', () => {
  const rows: ListingRow[] = [
    row({
      id: '1',
      tipo_bene: 'Appartamento',
      valore_richiesto: 100000,
      data_pubblicazione: '2024-01-01',
    }),
    row({
      id: '2',
      tipo_bene: 'Villa',
      valore_richiesto: 500000,
      data_pubblicazione: '2024-03-01',
      tribunale: 'Tribunale di Milano',
    }),
    row({
      id: '3',
      tipo_bene: 'Terreno',
      valore_richiesto: null,
      data_pubblicazione: null,
      disponibilita: 'Occupato',
    }),
  ];

  it('returns every row unfiltered when the search has no active filters', () => {
    const result = applyFilterModel(rows, baseSearch);
    expect(result.visibleCount).toBe(3);
    expect(result.totalCount).toBe(3);
  });

  it('matches free text anywhere in the row, case-insensitively', () => {
    const result = applyFilterModel(rows, { ...baseSearch, q: 'VILLA' });
    expect(result.rows.map((r) => r.id)).toEqual(['2']);
  });

  it('filters by exact tipo match', () => {
    const result = applyFilterModel(rows, { ...baseSearch, tipo: 'Terreno' });
    expect(result.rows.map((r) => r.id)).toEqual(['3']);
  });

  it('filters by exact tribunale match', () => {
    const result = applyFilterModel(rows, { ...baseSearch, tribunale: 'Tribunale di Milano' });
    expect(result.rows.map((r) => r.id)).toEqual(['2']);
  });

  it('filters by exact disponibilita match', () => {
    const result = applyFilterModel(rows, { ...baseSearch, disponibilita: 'Occupato' });
    expect(result.rows.map((r) => r.id)).toEqual(['3']);
  });

  it('excludes rows with a null value from an active min/max range', () => {
    const result = applyFilterModel(rows, { ...baseSearch, min: 0 });
    expect(result.rows.map((r) => r.id)).toEqual(['1', '2']);
  });

  it('applies min and max together', () => {
    const result = applyFilterModel(rows, { ...baseSearch, min: 200000, max: 600000 });
    expect(result.rows.map((r) => r.id)).toEqual(['2']);
  });

  it('AND-composes multiple active filters', () => {
    const result = applyFilterModel(rows, { ...baseSearch, tipo: 'Villa', min: 0, max: 100000 });
    expect(result.rows).toHaveLength(0);
  });

  it('sorts by valore ascending with nulls lowest', () => {
    const result = applyFilterModel(rows, { ...baseSearch, sort: 'valore', dir: 'asc' });
    expect(result.rows.map((r) => r.id)).toEqual(['3', '1', '2']);
  });

  it('sorts by valore descending', () => {
    const result = applyFilterModel(rows, { ...baseSearch, sort: 'valore', dir: 'desc' });
    expect(result.rows.map((r) => r.id)).toEqual(['2', '1', '3']);
  });

  it('sorts by data_pubblicazione with nulls lowest', () => {
    const result = applyFilterModel(rows, { ...baseSearch, sort: 'pubblicazione', dir: 'asc' });
    expect(result.rows.map((r) => r.id)).toEqual(['3', '1', '2']);
  });

  it('honours the reserved blocco isolation key (Phase 5 wires the click)', () => {
    const withBlocco = [
      row({ id: '10', blocco_key: 'proc-A' }),
      row({ id: '11', blocco_key: 'proc-A' }),
      row({ id: '12', blocco_key: 'proc-B' }),
    ];
    const result = applyFilterModel(withBlocco, { ...baseSearch, blocco: 'proc-A' });
    expect(result.rows.map((r) => r.id)).toEqual(['10', '11']);
  });

  const geoRows: ListingRow[] = [
    row({ id: '20', regione: 'Lazio', provincia: 'Roma', comune: 'Roma' }),
    row({ id: '21', regione: 'Lazio', provincia: 'Roma', comune: 'Tivoli' }),
    row({ id: '22', regione: 'Puglia', provincia: 'Bari', comune: 'Bari' }),
  ];

  it('filters by regione (UI §3.2, cluster-wide geo selection)', () => {
    const result = applyFilterModel(geoRows, { ...baseSearch, regione: 'Puglia' });
    expect(result.rows.map((r) => r.id)).toEqual(['22']);
  });

  it('filters by capoluogo (comune match)', () => {
    const result = applyFilterModel(geoRows, { ...baseSearch, capoluogo: 'Roma' });
    expect(result.rows.map((r) => r.id)).toEqual(['20']);
  });

  it('filters by provincia (spans capital and non-capital comuni)', () => {
    const result = applyFilterModel(geoRows, { ...baseSearch, provincia: 'Roma' });
    expect(result.rows.map((r) => r.id)).toEqual(['20', '21']);
  });

  it('AND-composes the geo filter with a non-geo filter', () => {
    const result = applyFilterModel(geoRows, {
      ...baseSearch,
      provincia: 'Roma',
      tipo: 'Villa',
    });
    expect(result.rows).toHaveLength(0);
  });

  it('skips geo predicates entirely when includeGeo is false (Archivio, UI §9.1)', () => {
    const result = applyFilterModel(
      geoRows,
      { ...baseSearch, regione: 'Puglia' },
      {
        includeGeo: false,
      },
    );
    expect(result.rows.map((r) => r.id)).toEqual(['20', '21', '22']);
  });
});

describe('distinctValues', () => {
  it('returns sorted, de-duplicated, non-empty values for a field', () => {
    const rows: ListingRow[] = [
      row({ tipo_bene: 'Villa' }),
      row({ tipo_bene: 'Appartamento' }),
      row({ tipo_bene: 'Villa' }),
    ];
    expect(distinctValues(rows, 'tipo_bene')).toEqual(['Appartamento', 'Villa']);
  });

  it('excludes null values', () => {
    const rows: ListingRow[] = [row({ tribunale: null }), row({ tribunale: 'Tribunale di Bari' })];
    expect(distinctValues(rows, 'tribunale')).toEqual(['Tribunale di Bari']);
  });
});

describe('applyFilterModel — repeated auctions (DOMAIN_RULES.md §14)', () => {
  const rows = [
    row({ id: 'prima', esperimento: 1 }),
    row({ id: 'seconda', esperimento: 2 }),
    row({ id: 'terza', esperimento: 3 }),
    row({ id: 'quinta', esperimento: 5 }),
  ];

  it('keeps lots from the chosen attempt on', () => {
    const result = applyFilterModel(rows, { ...baseSearch, asta: 3 });
    expect(result.rows.map((r) => r.id)).toEqual(['terza', 'quinta']);
    expect(result.totalCount).toBe(4);
  });

  it('keeps every lot when no attempt is chosen', () => {
    expect(applyFilterModel(rows, baseSearch).visibleCount).toBe(4);
  });
});

describe('applyFilterModel — outcome on the Archivio (DOMAIN_RULES.md §14)', () => {
  const rows = [
    row({ id: 'venduto', cod_esito: 'AGGIU', riproposto: false }),
    row({ id: 'riproposto', cod_esito: 'AGGIU', riproposto: true }),
    row({ id: 'deserta', cod_esito: 'ASDES' }),
    row({ id: 'nessuno', cod_esito: null }),
  ];
  const ids = (esito: AreaSearch['esito']) =>
    applyFilterModel(rows, { ...baseSearch, esito }).rows.map((r) => r.id);

  it('a sale is an award whose lot never came back', () => {
    expect(ids('venduto')).toEqual(['venduto']);
    expect(ids('riproposta')).toEqual(['riproposto']);
  });

  it('keeps deserted auctions, or lots with no published outcome', () => {
    expect(ids('deserta')).toEqual(['deserta']);
    expect(ids('nd')).toEqual(['nessuno']);
  });
});

describe('applyFilterModel — the Archivio filters (UI §9.1)', () => {
  const rows = [
    { ...row({ id: 'roma-giugno', data_vendita: '2026-06-10' }), cluster_key: 'blue_chip' },
    {
      ...row({ id: 'napoli-marzo', regione: 'Campania', provincia: 'Napoli', comune: 'Napoli' }),
      data_vendita: '2026-03-05',
      cluster_key: 'red',
    },
    { ...row({ id: 'senza-data', data_vendita: null }), cluster_key: 'blue_chip' },
  ];
  const ids = (patch: Partial<AreaSearch>) =>
    applyFilterModel(rows, { ...baseSearch, cluster: 'archivio', ...patch }).rows.map((r) => r.id);

  it('narrows to the cluster a row came from', () => {
    expect(ids({ origine: 'red' })).toEqual(['napoli-marzo']);
    expect(ids({ origine: 'blue_chip' })).toEqual(['roma-giugno', 'senza-data']);
  });

  it('keeps sales inside the date range, both ends included', () => {
    expect(ids({ dal: '2026-06-10' })).toEqual(['roma-giugno']);
    expect(ids({ al: '2026-06-10' })).toEqual(['roma-giugno', 'napoli-marzo']);
    expect(ids({ dal: '2026-03-06', al: '2026-06-09' })).toEqual([]);
  });

  it('a row with no sale date never matches a date range', () => {
    expect(ids({ dal: '2000-01-01' })).not.toContain('senza-data');
  });

  it('applies the region and province choosers', () => {
    expect(ids({ regione: 'Campania' })).toEqual(['napoli-marzo']);
    expect(ids({ provincia: 'Roma' })).toEqual(['roma-giugno', 'senza-data']);
  });
});
