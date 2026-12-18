// API — GET /listings/:id (API_CONTRACT.md §3). One listing in full: every
// stored field (untrimmed descrizione), its classification, blocco siblings,
// OMI context (§9), current rating, thread summary, and header facts.
import { z } from 'zod';
import { PriceBandSchema, OmiEntrySchema, ProceduraConcorsualeEntrySchema } from './snapshot.js';
import {
  AllegatoSchema,
  AstaPrecedenteSchema,
  DatiEnteMoraleSchema,
  DatiNotarileSchema,
} from '../partA/listing.js';
import { RatingSchema } from '../partB/ratings.js';

export const ClassificationSchema = z.object({
  area: z.enum(['immobili', 'corporate', 'selezionate']),
  cluster_key: z.string(),
  cluster_number: z.number().int(),
  cluster_name: z.string(),
  bucket: z.enum(['principali', 'fallimenti', 'notarili', 'entimorali']),
  excluded: z.boolean(),
  band: PriceBandSchema,
});

export const BloccoSiblingSchema = z.object({
  id: z.string(),
  cluster_key: z.string(),
  bucket: z.enum(['principali', 'fallimenti', 'notarili', 'entimorali']),
  tipo_bene: z.string().nullable(),
  comune: z.string().nullable(),
  valore_richiesto: z.number().nullable(),
});

export const ThreadSummarySchema = z.object({
  exists: z.boolean(),
  closed: z.boolean(),
  unread: z.number().int(),
});

export const ListingDetailSchema = z.object({
  // Every stored field, verbatim (untrimmed descrizione).
  id: z.string(),
  scope: z.enum(['immobili', 'corporate', 'selezionate', 'notarili', 'entimorali']),
  tipo_bene: z.string().nullable(),
  cod_tipo_categ_lotto: z.string().nullable(),
  tipo_procedura: z.string().nullable(),
  cod_tipo_rito: z.string().nullable(),
  cod_tipo_registro: z.string().nullable(),
  numero: z.string().nullable(),
  anno: z.string().nullable(),
  tribunale: z.string().nullable(),
  valore_richiesto: z.number().nullable(),
  data_pubblicazione: z.string().nullable(),
  data_vendita: z.string().nullable(),
  regione: z.string().nullable(),
  provincia: z.string().nullable(),
  comune: z.string().nullable(),
  // The street to show (DOMAIN_RULES.md §2.4); null when unknown.
  indirizzo: z.string().nullable().default(null),
  link: z.string(),
  disponibilita: z.string(),
  descrizione: z.string(),
  // Detail-only by design: the documents are for reading a single lot, and
  // keeping them out of ListingRow leaves the snapshot payload untouched.
  allegati: z.array(AllegatoSchema).default([]),
  // The lot's history (DATA_MODEL.md §3.6); detail-only like the documents,
  // the table rows carry just the attempt number and the cut.
  offerta_minima: z.number().nullable().default(null),
  cod_esito: z.string().nullable().default(null),
  aste_precedenti: z.array(AstaPrecedenteSchema).default([]),
  archived_at: z.string().nullable(),
  // A notice of the notaries' portal (DATA_MODEL.md §3.8): what it adds to
  // a lot, plus `gemello_id`, the id of its PVP twin when that sale is one
  // of our lots too. Null on a PVP lot.
  notarile: DatiNotarileSchema.extend({ gemello_id: z.string().nullable().default(null) })
    .nullable()
    .default(null),
  // A property of entimorali.it (DATA_MODEL.md §3.9); null on any other lot.
  ente_morale: DatiEnteMoraleSchema.nullable().default(null),
  // When we first saw the lot: for an entimorali.it property, which
  // publishes no date, its «in elenco dal».
  first_seen_at: z.string().nullable().default(null),

  classification: ClassificationSchema,
  blocco: z
    .object({ key: z.string(), count: z.number().int(), siblings: z.array(BloccoSiblingSchema) })
    .nullable(),
  omi: OmiEntrySchema.nullable(),
  procedura_concorsuale: ProceduraConcorsualeEntrySchema.nullable(),
  rating: RatingSchema.nullable(),
  thread: ThreadSummarySchema,
});

export type Classification = z.infer<typeof ClassificationSchema>;
export type BloccoSibling = z.infer<typeof BloccoSiblingSchema>;
export type ThreadSummary = z.infer<typeof ThreadSummarySchema>;
export type ListingDetail = z.infer<typeof ListingDetailSchema>;
export type NotarileDetail = NonNullable<ListingDetail['notarile']>;
