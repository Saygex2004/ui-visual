// The immobili area's third tab, Avvisi notarili (DOMAIN_RULES.md §2.2):
// URL state, the session's past-sale moves, sorting and searching. No React.
import { describe, it, expect } from 'vitest';
import type { ClusterBlock, ListingRow, NotarileRow } from '@pvp/shared';
import { areaSearchSchema } from './urlState.js';
import { computeSessionMoves } from './sessionArchive.js';
import { applyFilterModel } from './filterModel.js';

function notarile(over: Partial<NotarileRow> = {}): NotarileRow {
  return {
    origine: 'GAV',
    tipo: 'Dismissioni',
    ente: 'INVIMIT',
    fine_offerte: null,
    pvp_id: null,
    gemello: false,
    ...over,
  };
}

function row(overrides: Partial<ListingRow>): ListingRow {
  return {
    id: 'an-gav-1',
    tipo_bene: 'Appartamento',
    tipo_procedura: 'Dismissioni',
    disponibilita: 'Libero',
    descrizione_excerpt: '',
    numero: null,
    anno: null,
    tribunale: null,
    regione: 'Lazio',
    provincia: 'Roma',
    comune: 'Roma',
    valore_richiesto: 100000,
    band: 'media',
    data_pubblicazione: '2026-11-20',
    data_vendita: null,
    link: 'https://www.avvisinotarili.notariato.it/dettaglio-avviso/GAV/1',
    blocco_key: null,
    archived_at: null,
    has_procedura_concorsuale: false,
    esperimento: 1,
    ribasso: null,
    cod_esito: null,
    riproposto: false,
    notarile: notarile(),
    ...overrides,
  };
}

const search = (over: Record<string, unknown> = {}) => areaSearchSchema.parse(over);

describe('URL state', () => {
  it('tab=notarili and fonte=notarili round-trip; a bad fonte is dropped', () => {
    expect(search({ tab: 'notarili' }).tab).toBe('notarili');
    expect(search({ fonte: 'notarili' }).fonte).toBe('notarili');
    expect(search({ fonte: 'altro' }).fonte).toBeUndefined();
  });
});

describe('session moves', () => {
  it('a notice whose sale date has passed moves to the archive too', () => {
    const block: ClusterBlock = {
      key: 'red',
      number: 1,
      name: 'Red',
      buckets: {
        principali: [],
        fallimenti: [],
        notarili: [row({ id: 'a', data_vendita: '2026-01-01' }), row({ id: 'b' })],
      },
    };
    const { clusters, moved } = computeSessionMoves([block], '2026-06-01');
    expect(clusters[0]!.buckets.notarili.map((r) => r.id)).toEqual(['b']);
    expect(moved.map((r) => [r.id, r.cluster_key])).toEqual([['a', 'red']]);
  });
});

describe('filter and sort', () => {
  const rows = [
    row({ id: 'tardi', notarile: notarile({ fine_offerte: '2027-02-01T12:00' }) }),
    row({ id: 'nessuna', notarile: notarile({ fine_offerte: null }) }),
    row({ id: 'presto', notarile: notarile({ fine_offerte: '2027-01-10T09:30', ente: 'ANBSC' }) }),
  ];

  it('sorts by the closing of offers', () => {
    const asc = applyFilterModel(rows, search({ sort: 'offerte', dir: 'asc' })).rows;
    expect(asc.map((r) => r.id)).toEqual(['nessuna', 'presto', 'tardi']);
  });

  it('the free search finds the selling body', () => {
    expect(applyFilterModel(rows, search({ q: 'anbsc' })).rows.map((r) => r.id)).toEqual([
      'presto',
    ]);
  });
});
