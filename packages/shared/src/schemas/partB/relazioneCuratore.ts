// Part B — the curator's report fetched from the Registro Imprese through
// InfoCamere's AIWS web services (DATA_MODEL.md §20). One document per
// procedure, keyed by the procedure id (`fc-…` / `op-…`):
//   - `ricerca`: the last paid lookup of the company's acts with the configured
//     act code (A15, "Altro documento") — when, by whom, and the newest act;
//   - `documenti`: every act whose PDF was asked for, by InfoCamere document
//     key, so a PDF already paid for is never paid for again;
//   - `caricate`: reports an operator uploaded by hand;
//   - `in_corso`: a short-lived reservation, so a double click cannot pay twice.
// The PDF itself lives in the private Storage bucket and is only ever served
// through the API behind the session — there is no public or signed link.
import { z } from 'zod';
import { calendarDate, instant } from '../common.js';

export const ESITI_RICERCA_RELAZIONE = ['trovato', 'nessun_atto'] as const;
export const STATI_DOCUMENTO_RELAZIONE = ['in_preparazione', 'pronto', 'errore'] as const;
/** Which identifier the company was looked up by. */
export const IDENTIFICATIVI_RELAZIONE = ['codice_fiscale', 'partita_iva'] as const;

export const AttoRelazioneSchema = z.object({
  /** InfoCamere's document key (`KDocFisico`): what a document request takes. */
  kdoc: z.string(),
  codice: z.string().nullable(),
  descrizione: z.string().nullable(),
  /** When the act was filed with the Registro Imprese — what the operator sees. */
  data_deposito: calendarDate.nullable(),
  /** The date written on the act itself. */
  data_atto: calendarDate.nullable(),
  protocollo: z.string().nullable(),
});

export const RicercaRelazioneSchema = z.object({
  at: instant,
  by: z.string(),
  identificativo: z.enum(IDENTIFICATIVI_RELAZIONE),
  esito: z.enum(ESITI_RICERCA_RELAZIONE),
  /** The newest act found; null when there is none. */
  atto: AttoRelazioneSchema.nullable(),
  /** How many acts with the code the company has filed. */
  totale: z.number().int().nonnegative(),
  /** InfoCamere's id of the lookup: a document asked for within 150 seconds
   *  with it gets the lookup discounted (manual §5). */
  id_richiesta: z.string().nullable(),
});

export const DocumentoRelazioneSchema = z.object({
  kdoc: z.string(),
  atto: AttoRelazioneSchema,
  stato: z.enum(STATI_DOCUMENTO_RELAZIONE),
  /** InfoCamere's batch name: the PDF is prepared asynchronously ("differita")
   *  and downloaded from this batch once ready. */
  lotto: z.string().nullable(),
  richiesto_at: instant,
  richiesto_by: z.string(),
  controllato_at: instant.nullable(),
  pronto_at: instant.nullable(),
  storage_path: z.string().nullable(),
  bytes: z.number().int().nonnegative().nullable(),
  errore: z.string().nullable(),
});

/** A report an operator uploaded by hand (a PDF they got elsewhere — the PEC
 *  of the procedure, the curator, Fallco). Same private bucket, same access. */
export const RelazioneCaricataSchema = z.object({
  id: z.string(),
  /** The date of the report, as the operator states it. */
  data_relazione: calendarDate,
  /** The uploaded file's own name, kept for reference only. */
  nome_file: z.string(),
  caricata_at: instant,
  caricata_by: z.string(),
  storage_path: z.string(),
  bytes: z.number().int().nonnegative(),
});

export const RelazioneCuratoreSchema = z.object({
  procedura_id: z.string(),
  ricerca: RicercaRelazioneSchema.nullable().default(null),
  documenti: z.record(z.string(), DocumentoRelazioneSchema).default({}),
  caricate: z.record(z.string(), RelazioneCaricataSchema).default({}),
  in_corso: z.object({ at: instant, by: z.string() }).nullable().default(null),
});

export type AttoRelazione = z.infer<typeof AttoRelazioneSchema>;
export type RicercaRelazione = z.infer<typeof RicercaRelazioneSchema>;
export type DocumentoRelazione = z.infer<typeof DocumentoRelazioneSchema>;
export type RelazioneCaricata = z.infer<typeof RelazioneCaricataSchema>;
export type RelazioneCuratore = z.infer<typeof RelazioneCuratoreSchema>;
export type IdentificativoRelazione = (typeof IDENTIFICATIVI_RELAZIONE)[number];
