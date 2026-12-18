// Part A — `listings` (DATA_MODEL.md §3). Scraper-owned, READ-ONLY here.
// Nullable fields are explicit; unknown extra fields are tolerated
// (passthrough — the scraper may add optional fields unilaterally, §1);
// `content_hash` is present but opaque (§1).
import { z } from 'zod';
import { calendarDate, instant, opaqueString } from '../common.js';

export const ScopeSchema = z.enum(['immobili', 'corporate', 'selezionate']);
/** The `scope` a stored listing can carry: an area's, `notarili` for a
 *  notice of the notaries' portal (DATA_MODEL.md §3.8), or `entimorali` for
 *  a property of entimorali.it (§3.9). */
export const ListingScopeSchema = z.enum([
  'immobili',
  'corporate',
  'selezionate',
  'notarili',
  'entimorali',
]);

/** What a notice of the notaries' portal adds to a lot (DATA_MODEL.md §3.8).
 *  Nothing personal: the public body, the court and the auctioneer notary. */
export const DatiNotarileSchema = z
  .object({
    // GAV: the notaries' own notices; GAST / GAST_PUB: Notartel court sales,
    // the same sale as the PVP listing `pvp_id`.
    origine: z.string(),
    id_avviso: z.string(),
    tipo: z.string().nullable().optional(),
    ente: z.string().nullable().optional(),
    tipologia_ente: z.string().nullable().optional(),
    notaio_banditore: z.string().nullable().optional(),
    metodo_asta: z.string().nullable().optional(),
    modalita_asta: z.string().nullable().optional(),
    // Local date-times as the portal writes them: YYYY-MM-DDTHH:MM, no zone.
    inizio_offerte: z.string().nullable().optional(),
    fine_offerte: z.string().nullable().optional(),
    data_ora_vendita: z.string().nullable().optional(),
    rilancio_minimo: z.number().nullable().optional(),
    cauzione: z.number().nullable().optional(),
    indirizzo: z.string().nullable().optional(),
    superficie_mq: z.number().nullable().optional(),
    categoria: z.string().nullable().optional(),
    numero_lotto: z.string().nullable().optional(),
    numero_beni: z.number().int().default(1),
    pvp_id: z.number().int().nullable().optional(),
  })
  .passthrough();

/** What a property of entimorali.it adds to a lot (DATA_MODEL.md §3.9).
 *  The site names neither the selling body nor anyone else: nothing personal
 *  here. The lot's price is the site's «prezzo di riferimento», an estimate,
 *  and its `data_vendita` the offers' deadline. */
export const DatiEnteMoraleSchema = z
  .object({
    id_immobile: z.string(), // the site's own number, scheda.asp?idd=<id>
    // "gara di offerte" or "compralo subito", as the site writes it.
    modalita: z.string().nullable().optional(),
    // gara, compralo_subito, attesa_esito; once off sale aggiudicato,
    // assegnato, venduto — or ritirato, gone from the site unsold.
    stato: z.string(),
    scadenza_gara: calendarDate.nullable().optional(),
    indirizzo: z.string().nullable().optional(),
    tipologia: z.string().nullable().optional(),
    superficie_mq: z.number().nullable().optional(),
    locali: z.number().int().nullable().optional(),
    bagni: z.number().int().nullable().optional(),
    dotazioni: z.array(z.string()).default([]),
    stato_occupazione: z.string().nullable().optional(),
    dati_catastali: z.string().nullable().optional(),
    classe_energetica: z.string().nullable().optional(),
    latitudine: z.number().nullable().optional(),
    longitudine: z.number().nullable().optional(),
    foto: z.string().nullable().optional(),
  })
  .passthrough();

/** One document published with the lot (DATA_MODEL.md §3.5). `url` is
 *  absolute and ready to download — the scraper resolves the resource host
 *  and the percent-encoding, so nothing here needs to know either. */
export const AllegatoSchema = z
  .object({
    nome: z.string(),
    tipo: z.string().nullable().optional(),
    dimensione: z.number().int().nullable().optional(),
    url: z.string(),
  })
  .passthrough();

/** An earlier auction of the same lot (DATA_MODEL.md §3.6). Self-contained:
 *  most of these sales were never stored as listings. */
export const AstaPrecedenteSchema = z
  .object({
    // The PVP sale id; for a notarial notice's earlier notice, that notice's
    // id as notices are stored ("an-gav-58328", DATA_MODEL.md §3.8).
    id: z.union([z.number().int(), z.string().min(1)]),
    data_vendita: calendarDate.nullable(),
    valore_richiesto: z.number().nullable(),
    offerta_minima: z.number().nullable(),
    // ASDES deserta, AGGIU aggiudicata, SOSPE sospesa; null for older
    // auctions whose outcome the portal never recorded.
    cod_esito: z.string().nullable(),
  })
  .passthrough();

export const ListingSchema = z
  .object({
    // A PVP lot's id is a number; a notarial notice's or an entimorali.it
    // property's is a string with its source in it ("an-gav-64894",
    // "em-658"). Read as the string the document id is.
    id: z.union([z.number().int(), z.string().min(1)]).transform(String),
    scope: ListingScopeSchema,
    tipo_bene: z.string().nullable(),
    cod_tipo_categ_lotto: z.string().nullable(),
    tipo_procedura: z.string().nullable(),
    cod_tipo_rito: z.string().nullable(),
    cod_tipo_registro: z.string().nullable(),
    numero: z.string().nullable(),
    anno: z.string().nullable(),
    tribunale: z.string().nullable(),
    // Legitimately 0 for many credits — zero is a value, not a gap (§3.1).
    valore_richiesto: z.number().nullable(),
    data_pubblicazione: calendarDate.nullable(),
    data_vendita: calendarDate.nullable(),
    regione: z.string().nullable(),
    provincia: z.string().nullable(),
    comune: z.string().nullable(),
    // The first street of the listing, with its house number when it has one
    // (DATA_MODEL.md §3.1.1). Absent on lots stored before 2026-12 and on
    // credits.
    indirizzo: z.string().nullable().optional(),
    link: z.string(),
    disponibilita: z.string(),
    descrizione: z.string(), // may be empty, never null
    // Always a list, empty when the lot publishes no documents. Defaulted
    // because listings written before this field existed simply lack it.
    allegati: z.array(AllegatoSchema).default([]),
    // Set by the scraper for corporate listings, from the category code
    // and the description. Absent on listings written before 2026-09.
    cluster_corporate: z
      .enum(['crediti', 'partecipazioni', 'marchi_brevetti'])
      .nullable()
      .optional(),
    // The lot's history (DATA_MODEL.md §3.6), added 2026-10: absent on
    // listings written before then, hence optional/defaulted.
    id_procedura: z.number().int().nullable().optional(),
    codice_lotto: z.string().nullable().optional(),
    offerta_minima: z.number().nullable().optional(),
    // Published by the portal after the auction; copied onto archived
    // listings later, so always null while a listing is active.
    cod_esito: z.string().nullable().optional(),
    aste_precedenti: z.array(AstaPrecedenteSchema).default([]),
    // Only on the scope `notarili`.
    notarile: DatiNotarileSchema.nullable().optional(),
    // Only on the scope `entimorali`.
    ente_morale: DatiEnteMoraleSchema.nullable().optional(),
    archived_at: instant.nullable(),
    first_seen_at: instant,
    last_seen_at: instant,
    content_hash: opaqueString,
  })
  .passthrough();

export type Allegato = z.infer<typeof AllegatoSchema>;
export type DatiNotarile = z.infer<typeof DatiNotarileSchema>;
export type DatiEnteMorale = z.infer<typeof DatiEnteMoraleSchema>;
export type AstaPrecedente = z.infer<typeof AstaPrecedenteSchema>;
export type Listing = z.infer<typeof ListingSchema>;
