// entimorali.it's properties (DOMAIN_RULES.md §2.3): the «aste selezionate»
// area's Enti morali group. Classification, blocco, calendar, refresh
// metadata, the sale's state and the stored document's shape, in one place.
import { describe, it, expect } from 'vitest';
import { classifyListing } from './classify.js';
import { bloccoKey } from './blocco.js';
import { isEligibleForCalendar } from './calendar.js';
import { mapRefreshMetadata } from './refreshMeta.js';
import { statoVenditaEnteMorale } from './entiMorali.js';
import { areaScopeOf, areaSlugForScope, isRealEstateScope } from '../constants/areas.js';
import { SELEZIONATE_CLUSTERS } from '../constants/clusters.js';
import { ListingSchema } from '../schemas/partA/listing.js';
import { ClusterBlockSchema, ListingRowSchema } from '../schemas/api/snapshot.js';

describe('scope entimorali', () => {
  it('lives in the selezionate area and is real estate', () => {
    expect(areaScopeOf('entimorali')).toBe('selezionate');
    expect(areaSlugForScope('entimorali')).toBe('selezionate');
    expect(isRealEstateScope('entimorali')).toBe(true);
  });

  it('is the Enti morali group, one list for all Italy, never excluded', () => {
    for (const regione of ['Lombardia', 'Sicilia', null]) {
      const c = classifyListing({ scope: 'entimorali', regione, cod_tipo_rito: 'ESIM' });
      expect(c.area).toBe('selezionate');
      expect(c.clusterKey).toBe('enti_morali');
      expect(c.clusterNumber).toBe(3);
      expect(c.bucket).toBe('entimorali');
      expect(c.excluded).toBe(false);
    }
    expect(SELEZIONATE_CLUSTERS.map((c) => c.key)).toEqual([
      'grandi_citta',
      'occupati',
      'enti_morali',
    ]);
  });

  it('is never in a blocco nor drawn for the calendar', () => {
    const lotto = {
      scope: 'entimorali' as const,
      tipo_procedura: 'Gara di offerte',
      tribunale: 'X',
      numero: '1',
      anno: '2026',
    };
    expect(bloccoKey(lotto)).toBeNull();
    expect(
      isEligibleForCalendar(
        { scope: 'entimorali', archived_at: null, cod_tipo_rito: null },
        { hasAssignmentEntry: false },
      ),
    ).toBe(false);
  });

  it('shows its run in the selezionate header only', () => {
    const meta = {
      last_success_at: '2026-12-18T06:40:00Z',
      total_active: 30,
      total_stored: 30,
      detail_errors: 0,
    };
    expect(
      mapRefreshMetadata({ scope: 'selezionate', meta: null, entimoraliMeta: meta }).entimorali,
    ).toEqual({ last_success_at: '2026-12-18T06:40:00Z', total_active: 30 });
    expect(
      mapRefreshMetadata({ scope: 'immobili', meta: null, entimoraliMeta: meta }).entimorali,
    ).toBeNull();
    expect(mapRefreshMetadata({ scope: 'selezionate', meta: null }).entimorali).toBeNull();
  });
});

describe('the sale state', () => {
  const oggi = '2026-12-18';
  it('tells an open tender from one whose offers are closed; the deadline day is open', () => {
    expect(statoVenditaEnteMorale('gara', '2027-01-30', oggi)).toBe('gara_aperta');
    expect(statoVenditaEnteMorale('gara', '2026-12-18', oggi)).toBe('gara_aperta');
    expect(statoVenditaEnteMorale('gara', '2026-12-17', oggi)).toBe('offerte_chiuse');
    expect(statoVenditaEnteMorale('gara', null, oggi)).toBe('gara');
  });

  it('keeps the site’s other states, and marks an unknown one', () => {
    for (const s of [
      'attesa_esito',
      'compralo_subito',
      'aggiudicato',
      'assegnato',
      'venduto',
      'ritirato',
    ]) {
      expect(statoVenditaEnteMorale(s, '2026-01-01', oggi)).toBe(s);
    }
    expect(statoVenditaEnteMorale('sospeso', null, oggi)).toBe('altro');
  });
});

describe('the stored document', () => {
  // As the scraper writes it (pvp-scraper DATA_MODEL.md §3.9).
  const doc = {
    id: 'em-658',
    scope: 'entimorali',
    tipo_bene: 'Villa',
    cod_tipo_categ_lotto: null,
    tipo_procedura: 'Gara di offerte',
    cod_tipo_rito: null,
    cod_tipo_registro: null,
    numero: null,
    anno: null,
    tribunale: null,
    valore_richiesto: 240000,
    data_pubblicazione: null,
    data_vendita: '2026-09-30',
    regione: 'Lombardia',
    provincia: 'Varese',
    comune: 'Varese',
    link: 'https://www.entimorali.it/scheda.asp?idd=658',
    disponibilita: 'Libero',
    descrizione: 'Villa su due piani.',
    allegati: [],
    cod_esito: null,
    aste_precedenti: [],
    archived_at: null,
    first_seen_at: '2026-12-18T06:40:00Z',
    last_seen_at: '2026-12-18T06:40:00Z',
    content_hash: 'h',
    ente_morale: {
      id_immobile: '658',
      modalita: 'gara di offerte',
      stato: 'attesa_esito',
      scadenza_gara: '2026-09-30',
      indirizzo: 'VIA ROMA, 1',
      tipologia: 'Villa',
      superficie_mq: 210,
      locali: 6,
      bagni: 2,
      dotazioni: ['Giardino', 'Posto auto'],
      stato_occupazione: 'libero',
      dati_catastali: 'Fg. 1, part. 2',
      classe_energetica: 'G',
      latitudine: 45.8,
      longitudine: 8.8,
      foto: 'https://www.entimorali.it/Foto/Small/658.jpg',
    },
  };

  it('parses, with its string id and its block', () => {
    const l = ListingSchema.parse(doc);
    expect(l.id).toBe('em-658');
    expect(l.ente_morale?.stato).toBe('attesa_esito');
    expect(l.ente_morale?.dotazioni).toEqual(['Giardino', 'Posto auto']);
  });

  it('a block from a newer scraper, with fields we do not know, still parses', () => {
    const l = ListingSchema.parse({
      ...doc,
      ente_morale: { id_immobile: '1', stato: 'gara', nuovo_campo: 1 },
    });
    expect(l.ente_morale?.dotazioni).toEqual([]);
  });

  it('an older server’s row and block, without the new fields, default', () => {
    const block = ClusterBlockSchema.parse({
      key: 'grandi_citta',
      number: 1,
      name: 'x',
      buckets: { principali: [], fallimenti: [] },
    });
    expect(block.buckets.entimorali).toEqual([]);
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
      link: 'x',
      blocco_key: null,
      archived_at: null,
      has_procedura_concorsuale: false,
    });
    expect(row.ente_morale).toBeNull();
  });
});
