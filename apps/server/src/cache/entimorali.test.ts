// entimorali.it's properties in the selezionate snapshot (DOMAIN_RULES.md
// §2.3): one list in the Enti morali group, whatever the region; their half
// of the archive with the sale's outcome; the day we first saw them as the
// row's date; never a blocco; the run in the header. Pure — drives
// `assembleSnapshot` directly, no emulator.
import { describe, it, expect } from 'vitest';
import type { Listing } from '@pvp/shared';
import { assembleSnapshot } from './build.js';

function lotto(over: Partial<Listing> & { id: string }): Listing {
  return {
    scope: 'selezionate',
    tipo_bene: 'Appartamento',
    cod_tipo_categ_lotto: null,
    tipo_procedura: 'Esecuzione Immobiliare',
    cod_tipo_rito: null,
    cod_tipo_registro: null,
    numero: '120',
    anno: '2022',
    tribunale: 'Tribunale di MILANO',
    valore_richiesto: 450_000,
    data_pubblicazione: '2026-11-20',
    data_vendita: '2027-01-15',
    regione: 'Lombardia',
    provincia: 'Milano',
    comune: 'Milano',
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

function immobile(over: Partial<Listing> & { id: string }, stato = 'gara'): Listing {
  return lotto({
    scope: 'entimorali',
    tipo_bene: 'Villa',
    tipo_procedura: 'Gara di offerte',
    numero: null,
    anno: null,
    tribunale: null,
    valore_richiesto: 240_000,
    data_pubblicazione: null,
    data_vendita: '2027-01-30',
    // 23:30 UTC is already the next day in Italy.
    first_seen_at: '2026-12-17T23:30:00.000Z',
    ente_morale: {
      id_immobile: over.id.replace('em-', ''),
      stato,
      indirizzo: 'VIA ROMA, 1',
      superficie_mq: 210,
      dotazioni: [],
    },
    ...over,
  });
}

const pvp = lotto({ id: '4627633' });
const varese = immobile({ id: 'em-658', regione: 'Lombardia', comune: 'Varese' });
const trapani = immobile(
  { id: 'em-545', regione: 'Sicilia', comune: 'Castelvetrano', data_vendita: null },
  'compralo_subito',
);
const senzaRegione = immobile({ id: 'em-1', regione: null, provincia: null, comune: null });
const venduto = immobile(
  { id: 'em-656', archived_at: '2026-12-10T06:40:00.000Z', cod_esito: 'AGGIU' },
  'venduto',
);

const meta = {
  last_success_at: '2026-12-18T06:00:00Z',
  total_active: 1,
  total_stored: 1,
  detail_errors: 0,
};
const metaEnti = { ...meta, last_success_at: '2026-12-18T06:40:00Z', total_active: 30 };

function build() {
  return assembleSnapshot(
    'selezionate',
    [pvp, varese, trapani, senzaRegione],
    [venduto],
    {},
    {},
    meta,
    null,
    null,
    metaEnti,
  ).snapshot;
}

describe('entimorali.it in the selezionate snapshot', () => {
  it('every property is in the Enti morali group, one list; the PVP lot stays in its group', () => {
    const s = build();
    expect(s.clusters.map((c) => c.key)).toEqual(['grandi_citta', 'occupati', 'enti_morali']);
    const enti = s.clusters.find((c) => c.key === 'enti_morali')!;
    expect(enti.number).toBe(3);
    expect(enti.buckets.entimorali.map((r) => r.id).sort()).toEqual(['em-1', 'em-545', 'em-658']);
    expect(enti.buckets.principali).toEqual([]);
    const grandi = s.clusters.find((c) => c.key === 'grandi_citta')!;
    expect(grandi.buckets.principali.map((r) => r.id)).toEqual(['4627633']);
    expect(grandi.buckets.entimorali).toEqual([]);
  });

  it('a row carries the sale state, the address, the area, and the day first seen in Italy', () => {
    const rows = build().clusters.flatMap((c) => c.buckets.entimorali);
    const r = rows.find((x) => x.id === 'em-658')!;
    expect(r.ente_morale).toEqual({ stato: 'gara', indirizzo: 'VIA ROMA, 1', superficie_mq: 210 });
    expect(r.data_pubblicazione).toBe('2026-12-18');
    expect(r.data_vendita).toBe('2027-01-30');
    expect(r.blocco_key).toBeNull();
    expect(r.notarile).toBeNull();
    // A PVP lot carries no such block.
    const pvpRow = build().clusters.flatMap((c) => c.buckets.principali)[0]!;
    expect(pvpRow.ente_morale).toBeNull();
    expect(pvpRow.data_pubblicazione).toBe('2026-11-20');
  });

  it('a sold property is in the archive with its outcome and group', () => {
    const row = build().archive.find((r) => r.id === 'em-656')!;
    expect(row.ente_morale?.stato).toBe('venduto');
    expect(row.cluster_key).toBe('enti_morali');
  });

  it("the header carries entimorali.it's run; the PVP's figures stay the PVP's", () => {
    const m = build().meta;
    expect(m.entimorali).toEqual({ last_success_at: '2026-12-18T06:40:00Z', total_active: 30 });
    expect(m.notarili).toBeNull();
    expect(m.total_active).toBe(1);
  });

  it('the immobili snapshot has an empty entimorali bucket everywhere', () => {
    const s = assembleSnapshot('immobili', [], [], {}, {}, meta, null).snapshot;
    for (const c of s.clusters) expect(c.buckets.entimorali).toEqual([]);
    expect(s.meta.entimorali).toBeNull();
  });
});
