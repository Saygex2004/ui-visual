// The immobili area's third tab, Avvisi notarili (DOMAIN_RULES.md §2.2):
// URL state, the session's past-sale moves, sorting and searching. No React.
import { describe, it, expect } from 'vitest';
import type { ClusterBlock, ListingRow, NotarileRow } from '@pvp/shared';
import { areaSearchSchema } from './urlState.js';
import { computeSessionMoves } from './sessionArchive.js';
import { applyFilterModel } from './filterModel.js';
import { getColumns } from './DataTable/columns.js';
import { linkAsta } from '../workspace/AstePrecedentiPanel.js';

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
    indirizzo: null,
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
    ente_morale: null,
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
        entimorali: [],
      },
    };
    const { clusters, moved } = computeSessionMoves([block], '2026-06-01');
    expect(clusters[0]!.buckets.notarili.map((r) => r.id)).toEqual(['b']);
    expect(moved.map((r) => [r.id, r.cluster_key])).toEqual([['a', 'red']]);
  });
});

describe('columns, filter and sort', () => {
  const rows = [
    row({ id: 'tardi', data_pubblicazione: '2026-12-01' }),
    row({ id: 'nessuna', data_pubblicazione: null }),
    row({ id: 'presto', data_pubblicazione: '2026-10-07', notarile: notarile({ ente: 'ANBSC' }) }),
  ];

  it('shows publication and sale dates, as the PVP tabs do', () => {
    const keys = getColumns('real_estate', { notarili: true }).map((c) => c.key);
    expect(keys.slice(-2)).toEqual(['data_pubblicazione', 'data_vendita']);
    expect(keys).not.toContain('fine_offerte');
  });

  it('sorts by publication date', () => {
    const asc = applyFilterModel(rows, search({ sort: 'pubblicazione', dir: 'asc' })).rows;
    expect(asc.map((r) => r.id)).toEqual(['nessuna', 'presto', 'tardi']);
  });

  it('an old link sorted by the closing of offers falls back to no sort', () => {
    expect(areaSearchSchema.parse({ sort: 'offerte' }).sort).toBeUndefined();
  });

  it('the free search finds the selling body', () => {
    expect(applyFilterModel(rows, search({ q: 'anbsc' })).rows.map((r) => r.id)).toEqual([
      'presto',
    ]);
  });
});

describe('earlier auctions', () => {
  it('a PVP sale opens on the PVP, a notarial notice on the notaries’ portal', () => {
    expect(linkAsta(4529009)).toEqual({
      href: 'https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=4529009',
      portale: 'pvp',
    });
    expect(linkAsta('an-gav-64156')).toEqual({
      href: 'https://www.avvisinotarili.notariato.it/beni-immobili/dettaglio-avviso/GAV/64156',
      portale: 'notarile',
    });
    expect(linkAsta('qualcosa')).toBeNull();
  });

  it('the Asta filter keeps the notices from the n-th attempt on', () => {
    const rows = [row({ id: 'prima', esperimento: 1 }), row({ id: 'terza', esperimento: 3 })];
    expect(applyFilterModel(rows, search({ asta: 2 })).rows.map((r) => r.id)).toEqual(['terza']);
  });
});
