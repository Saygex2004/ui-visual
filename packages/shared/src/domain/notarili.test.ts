// The notaries' notices (DOMAIN_RULES.md §2.2): the immobili area's third
// tab. Classification, blocco, calendar, refresh metadata and the stored
// document's shape, in one place.
import { describe, it, expect } from 'vitest';
import { classifyListing } from './classify.js';
import { bloccoKey, groupBlocchi } from './blocco.js';
import { isEligibleForCalendar, senzaGemelli } from './calendar.js';
import { mapRefreshMetadata } from './refreshMeta.js';
import { areaScopeOf, areaSlugForScope, isRealEstateScope } from '../constants/areas.js';
import { ListingSchema } from '../schemas/partA/listing.js';
import { ListingRowSchema, ClusterBlockSchema } from '../schemas/api/snapshot.js';

const procedura = {
  tipo_procedura: 'Esecuzione Immobiliare Post Legge 80',
  tribunale: 'Tribunale di FIRENZE',
  numero: '120',
  anno: '2022',
};

describe('scope notarili', () => {
  it('lives in the immobili area and is real estate', () => {
    expect(areaScopeOf('notarili')).toBe('immobili');
    expect(areaSlugForScope('notarili')).toBe('immobili');
    expect(isRealEstateScope('notarili')).toBe(true);
    expect(areaScopeOf('corporate')).toBe('corporate');
  });

  it('classifies into its region zone, the notarili bucket, never excluded', () => {
    const c = classifyListing({ scope: 'notarili', regione: 'Toscana', cod_tipo_rito: 'ESIM' });
    expect(c.area).toBe('immobili');
    expect(c.bucket).toBe('notarili');
    expect(c.excluded).toBe(false);
    // The same region puts a PVP lot in the same zone.
    expect(c.clusterKey).toBe(
      classifyListing({ scope: 'immobili', regione: 'Toscana' }).clusterKey,
    );
    // A PVP lot with that rito is excluded: the notice is not (§5 is the PVP's).
    expect(classifyListing({ scope: 'immobili', cod_tipo_rito: 'ESIM' }).excluded).toBe(true);
  });

  it('an unknown region goes to the Black Zone, like a PVP lot', () => {
    expect(classifyListing({ scope: 'notarili', regione: null }).clusterKey).toBe('black');
  });

  it('is never part of a blocco, even with the full procedure key', () => {
    expect(bloccoKey({ scope: 'immobili', ...procedura })).not.toBeNull();
    expect(bloccoKey({ scope: 'notarili', ...procedura })).toBeNull();
    const index = groupBlocchi([
      { id: '4627633', scope: 'immobili', ...procedura },
      { id: 'an-gast-4627633', scope: 'notarili', ...procedura },
    ]);
    const [entry] = Object.values(index);
    expect(entry?.listing_ids).toEqual(['4627633']);
  });
});

describe('calendar (§8)', () => {
  it('an active notice is drawable, an archived one is not', () => {
    expect(
      isEligibleForCalendar(
        { scope: 'notarili', archived_at: null },
        { hasAssignmentEntry: false },
      ),
    ).toBe(true);
    expect(
      isEligibleForCalendar(
        { scope: 'notarili', archived_at: '2026-12-01T06:00:00Z' },
        { hasAssignmentEntry: false },
      ),
    ).toBe(false);
  });

  it('a court sale whose PVP twin is drawable is left out; the rest stay', () => {
    const avvisi = [
      { id: 'an-gav-1', notarile: { pvp_id: null } },
      { id: 'an-gast-2', notarile: { pvp_id: 2 } },
      { id: 'an-gast-3', notarile: { pvp_id: 3 } },
    ];
    expect(senzaGemelli(avvisi, new Set(['2'])).map((a) => a.id)).toEqual([
      'an-gav-1',
      'an-gast-3',
    ]);
  });
});

describe('refresh metadata', () => {
  const meta = {
    last_success_at: '2026-12-16T06:30:00Z',
    total_active: 199,
    total_stored: 199,
    detail_errors: 0,
  };

  it('the immobili area reports the notices run', () => {
    const m = mapRefreshMetadata({ scope: 'immobili', meta: null, notariliMeta: meta });
    expect(m.notarili).toEqual({ last_success_at: '2026-12-16T06:30:00Z', total_active: 199 });
  });

  it('no other area does, and none before the first run', () => {
    expect(
      mapRefreshMetadata({ scope: 'corporate', meta, notariliMeta: meta }).notarili,
    ).toBeNull();
    expect(mapRefreshMetadata({ scope: 'immobili', meta }).notarili).toBeNull();
  });
});

describe('stored document and rows', () => {
  const base = {
    scope: 'notarili',
    tipo_bene: 'Appartamento',
    cod_tipo_categ_lotto: null,
    tipo_procedura: 'Dismissioni',
    cod_tipo_rito: null,
    cod_tipo_registro: null,
    numero: null,
    anno: null,
    tribunale: null,
    valore_richiesto: 120000,
    data_pubblicazione: '2026-11-20',
    data_vendita: '2027-01-15',
    regione: 'Lazio',
    provincia: 'Roma',
    comune: 'Roma',
    link: 'https://www.avvisinotarili.notariato.it/dettaglio-avviso/GAV/64894',
    disponibilita: 'Libero',
    descrizione: '',
    archived_at: null,
    first_seen_at: '2026-12-16T06:30:00Z',
    last_seen_at: '2026-12-16T06:30:00Z',
    content_hash: 'h',
  };

  it('a string id and the notarile block parse', () => {
    const l = ListingSchema.parse({
      ...base,
      id: 'an-gav-64894',
      notarile: { origine: 'GAV', id_avviso: '64894', ente: 'INVIMIT', pvp_id: null },
    });
    expect(l.id).toBe('an-gav-64894');
    expect(l.notarile?.ente).toBe('INVIMIT');
    expect(l.notarile?.numero_beni).toBe(1);
  });

  it("a PVP lot's numeric id reads as its string", () => {
    expect(ListingSchema.parse({ ...base, scope: 'immobili', id: 4627633 }).id).toBe('4627633');
  });

  it('rows and cluster blocks from an older server default the new fields', () => {
    const block = ClusterBlockSchema.parse({
      key: 'red',
      number: 1,
      name: 'Red',
      buckets: { principali: [], fallimenti: [] },
    });
    expect(block.buckets.notarili).toEqual([]);
    const row = ListingRowSchema.parse({
      id: '1',
      tipo_bene: null,
      tipo_procedura: null,
      disponibilita: 'Libero',
      descrizione_excerpt: '',
      numero: null,
      anno: null,
      tribunale: null,
      regione: null,
      provincia: null,
      comune: null,
      valore_richiesto: null,
      band: 'bassa',
      data_pubblicazione: null,
      data_vendita: null,
      link: '',
      blocco_key: null,
      archived_at: null,
      has_procedura_concorsuale: false,
    });
    expect(row.notarile).toBeNull();
  });
});
