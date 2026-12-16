// The notaries' notices in the immobili snapshot (DOMAIN_RULES.md §2.2):
// their own tab in their region's zone, their half of the archive, the
// «anche sul PVP» flag, never a blocco, the run in the header. Pure — drives
// `assembleSnapshot` directly, no emulator.
import { describe, it, expect } from 'vitest';
import type { Listing } from '@pvp/shared';
import { assembleSnapshot } from './build.js';

function lotto(over: Partial<Listing> & { id: string }): Listing {
  return {
    scope: 'immobili',
    tipo_bene: 'Appartamento',
    cod_tipo_categ_lotto: null,
    tipo_procedura: 'Esecuzione Immobiliare',
    cod_tipo_rito: null,
    cod_tipo_registro: null,
    numero: '120',
    anno: '2022',
    tribunale: 'Tribunale di FIRENZE',
    valore_richiesto: 150_000,
    data_pubblicazione: '2026-11-20',
    data_vendita: '2027-01-15',
    regione: 'Toscana',
    provincia: 'Firenze',
    comune: 'Firenze',
    link: 'https://example.test',
    disponibilita: 'Libero',
    descrizione: '',
    allegati: [],
    aste_precedenti: [],
    archived_at: null,
    first_seen_at: '2026-12-16T06:30:00.000Z',
    last_seen_at: '2026-12-16T06:30:00.000Z',
    content_hash: 'h',
    ...over,
  };
}

const pvp = lotto({ id: '4627633' });
const gemello = lotto({
  id: 'an-gast-4627633',
  scope: 'notarili',
  notarile: { origine: 'GAST', id_avviso: '4627633', pvp_id: 4627633, numero_beni: 1 },
});
const dismissione = lotto({
  id: 'an-gav-64894',
  scope: 'notarili',
  tipo_procedura: 'Dismissioni',
  numero: null,
  anno: null,
  tribunale: null,
  regione: 'Lazio',
  provincia: 'Roma',
  comune: 'Roma',
  notarile: {
    origine: 'GAV',
    id_avviso: '64894',
    tipo: 'Dismissioni',
    ente: 'INVIMIT',
    fine_offerte: '2027-01-10T12:00',
    pvp_id: null,
    numero_beni: 1,
  },
});
const archiviato = lotto({
  id: 'an-gav-1',
  scope: 'notarili',
  archived_at: '2026-12-01T06:30:00.000Z',
  notarile: { origine: 'GAV', id_avviso: '1', pvp_id: null, numero_beni: 1 },
});

const meta = {
  last_success_at: '2026-12-16T06:00:00Z',
  total_active: 1,
  total_stored: 1,
  detail_errors: 0,
};
const metaNotarili = { ...meta, last_success_at: '2026-12-16T06:30:00Z', total_active: 3 };

function build() {
  return assembleSnapshot(
    'immobili',
    [pvp, gemello, dismissione],
    [archiviato],
    {},
    {},
    meta,
    null,
    metaNotarili,
  ).snapshot;
}

describe('notices in the immobili snapshot', () => {
  it('sit in the notarili bucket of their region zone, the PVP lot in principali', () => {
    const s = build();
    const ids = (bucket: 'principali' | 'fallimenti' | 'notarili') =>
      s.clusters.flatMap((c) => c.buckets[bucket].map((r) => r.id)).sort();
    expect(ids('principali')).toEqual(['4627633']);
    expect(ids('notarili')).toEqual(['an-gast-4627633', 'an-gav-64894']);
    const zonaDi = (id: string) =>
      s.clusters.find((c) => c.buckets.notarili.some((r) => r.id === id))?.key;
    const zonaPvp = s.clusters.find((c) => c.buckets.principali.length > 0)?.key;
    expect(zonaDi('an-gast-4627633')).toBe(zonaPvp); // same region, same zone
  });

  it('a court sale whose PVP twin is ours says so; a public body sale has no twin', () => {
    const rows = build().clusters.flatMap((c) => c.buckets.notarili);
    const gast = rows.find((r) => r.id === 'an-gast-4627633')!;
    const gav = rows.find((r) => r.id === 'an-gav-64894')!;
    expect(gast.notarile).toMatchObject({ origine: 'GAST', pvp_id: 4627633, gemello: true });
    expect(gav.notarile).toMatchObject({
      origine: 'GAV',
      ente: 'INVIMIT',
      fine_offerte: '2027-01-10T12:00',
      pvp_id: null,
      gemello: false,
    });
    // A PVP lot carries no notarial block.
    const pvpRow = build().clusters.flatMap((c) => c.buckets.principali)[0]!;
    expect(pvpRow.notarile).toBeNull();
  });

  it('never joins the blocco of its twin', () => {
    const s = build();
    const gast = s.clusters
      .flatMap((c) => c.buckets.notarili)
      .find((r) => r.id.startsWith('an-gast'));
    expect(gast?.blocco_key).toBeNull();
    for (const entry of Object.values(s.blocco_index)) {
      expect(entry.listing_ids).not.toContain('an-gast-4627633');
    }
  });

  it('an archived notice is in the archive with its zone of origin', () => {
    const row = build().archive.find((r) => r.id === 'an-gav-1');
    expect(row?.notarile?.origine).toBe('GAV');
    expect(row?.cluster_key).toBeTruthy();
  });

  it('a repeated notice shows its attempt and cut; its archived earlier notice reads re-offered', () => {
    // INVIMIT's earlier notice an-gav-1 (ours, archived) was awarded, then
    // the property came back: not sold after all (DOMAIN_RULES.md §14).
    const ripetuto = {
      ...dismissione,
      valore_richiesto: 112_500,
      aste_precedenti: [
        {
          id: 'an-gav-1',
          data_vendita: '2026-06-09',
          valore_richiesto: 150_000,
          offerta_minima: null,
          cod_esito: 'AGGIU',
        },
      ],
    };
    const s = assembleSnapshot(
      'immobili',
      [pvp, gemello, ripetuto],
      [{ ...archiviato, cod_esito: 'AGGIU' }],
      {},
      {},
      meta,
      null,
      metaNotarili,
    ).snapshot;
    const row = s.clusters.flatMap((c) => c.buckets.notarili).find((r) => r.id === 'an-gav-64894')!;
    expect(row.esperimento).toBe(2);
    expect(row.ribasso).toBeCloseTo(0.25);
    const vecchio = s.archive.find((r) => r.id === 'an-gav-1')!;
    expect(vecchio.riproposto).toBe(true);
  });

  it("the header carries the notices' run; the PVP's figures stay the PVP's", () => {
    const m = build().meta;
    expect(m.notarili).toEqual({ last_success_at: '2026-12-16T06:30:00Z', total_active: 3 });
    expect(m.total_active).toBe(1);
  });
});
