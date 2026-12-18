// The selezionate area's Enti morali group (DOMAIN_RULES.md §2.3): URL state,
// the session's past-sale moves, the columns, sorting and searching. No React.
import { describe, it, expect } from 'vitest';
import type { ClusterBlock, EnteMoraleRow, ListingRow } from '@pvp/shared';
import { areaSearchSchema } from './urlState.js';
import { computeSessionMoves } from './sessionArchive.js';
import { applyFilterModel } from './filterModel.js';
import { getColumns } from './DataTable/columns.js';
import { formatSuperficie } from './DataTable/formatting.js';

function enteMorale(over: Partial<EnteMoraleRow> = {}): EnteMoraleRow {
  return { stato: 'gara', indirizzo: 'VIA ROMA, 1', superficie_mq: 120, ...over };
}

function row(overrides: Partial<ListingRow>): ListingRow {
  return {
    id: 'em-1',
    tipo_bene: 'Trilocale',
    tipo_procedura: 'Gara di offerte',
    disponibilita: 'Libero',
    descrizione_excerpt: '',
    numero: null,
    anno: null,
    tribunale: null,
    regione: 'Lombardia',
    provincia: 'Varese',
    comune: 'Varese',
    indirizzo: null,
    valore_richiesto: 100000,
    band: 'media',
    data_pubblicazione: '2026-12-18',
    data_vendita: '2027-01-30',
    link: 'https://www.entimorali.it/scheda.asp?idd=1',
    blocco_key: null,
    archived_at: null,
    has_procedura_concorsuale: false,
    esperimento: 1,
    ribasso: null,
    cod_esito: null,
    riproposto: false,
    notarile: null,
    ente_morale: enteMorale(),
    ...overrides,
  };
}

const search = (over: Record<string, unknown> = {}) => areaSearchSchema.parse(over);

describe('URL state', () => {
  it('tab=entimorali and fonte=entimorali round-trip', () => {
    expect(search({ tab: 'entimorali' }).tab).toBe('entimorali');
    expect(search({ fonte: 'entimorali' }).fonte).toBe('entimorali');
  });
});

describe('session moves', () => {
  it('a property past its deadline stays: it awaits the outcome, it is not sold', () => {
    const block: ClusterBlock = {
      key: 'enti_morali',
      number: 3,
      name: 'Enti morali',
      buckets: {
        principali: [],
        fallimenti: [],
        notarili: [],
        entimorali: [
          row({ id: 'scaduta', data_vendita: '2026-01-01', ente_morale: enteMorale() }),
          row({
            id: 'subito',
            data_vendita: null,
            ente_morale: enteMorale({ stato: 'compralo_subito' }),
          }),
        ],
      },
    };
    const { clusters, moved } = computeSessionMoves([block], '2026-06-01');
    expect(clusters[0]!.buckets.entimorali.map((r) => r.id)).toEqual(['scaduta', 'subito']);
    expect(moved).toEqual([]);
  });
});

describe('columns, filter and sort', () => {
  it('its own columns: no procedure, no blocco, no cluster of origin even in the archive', () => {
    const keys = getColumns('real_estate', { entimorali: true }).map((c) => c.key);
    expect(keys).toEqual([
      'tipo_indirizzo',
      'stato_vendita',
      'disponibilita',
      'comune_provincia',
      'superficie',
      'valore_richiesto',
      'data_pubblicazione',
      'data_vendita',
    ]);
    expect(
      getColumns('real_estate', { entimorali: true, showClusterColumn: true }).map((c) => c.key),
    ).toEqual(keys);
  });

  it('sorts by the offers’ deadline; one with none goes first ascending', () => {
    const rows = [
      row({ id: 'tardi', data_vendita: '2027-03-01' }),
      row({ id: 'subito', data_vendita: null }),
      row({ id: 'presto', data_vendita: '2027-01-10' }),
    ];
    const asc = applyFilterModel(rows, search({ sort: 'vendita', dir: 'asc' })).rows;
    expect(asc.map((r) => r.id)).toEqual(['subito', 'presto', 'tardi']);
  });

  it('the free search finds the street address', () => {
    // The server copies the property's address into the row's `indirizzo`.
    const rows = [
      row({
        id: 'a',
        indirizzo: 'VIA FRA SERAFINO MANNONE',
        ente_morale: enteMorale({ indirizzo: 'VIA FRA SERAFINO MANNONE' }),
      }),
      row({ id: 'b' }),
    ];
    expect(applyFilterModel(rows, search({ q: 'mannone' })).rows.map((r) => r.id)).toEqual(['a']);
  });

  it('a floor area reads in square metres', () => {
    expect(formatSuperficie(145)).toBe('145 m²');
    expect(formatSuperficie(12345.4)).toBe('12.345 m²');
    expect(formatSuperficie(null)).toBe('N/D');
  });
});
