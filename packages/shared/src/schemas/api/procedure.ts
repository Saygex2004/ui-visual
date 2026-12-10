// API — the "Procedure concorsuali" view (API_CONTRACT.md §12). Readable and
// writable by every account holding the `procedure` view.
import { z } from 'zod';
import { FONTI_PROCEDURA } from '../../constants/procedure.js';
import { BUCKETS } from '../../constants/buckets.js';
import {
  ProceduraOperatoreInputSchema,
  ProceduraOperatorePatchSchema,
  ProceduraOperatoreSchema,
  ProceduraRimossaSchema,
  SchedaProceduraRequestPatchSchema,
  SchedaProceduraSchema,
  StatoRelazioneSchema,
  TipoProceduraSchema,
  ValutazioneProceduraSchema,
} from '../partB/procedure.js';
import {
  DocumentoRelazioneSchema,
  IDENTIFICATIVI_RELAZIONE,
  RelazioneCaricataSchema,
  RicercaRelazioneSchema,
} from '../partB/relazioneCuratore.js';
import { ProceduraConcorsualeEntrySchema } from './snapshot.js';

export const FonteProceduraSchema = z.enum(FONTI_PROCEDURA);

/** One table row. Light on purpose: the table holds thousands of these, and
 *  the facts behind a row come with the detail. */
export const ProceduraRowSchema = z.object({
  /** `fc-<portal id>` for Fallco, `op-<generated id>` for an operator entry. */
  id: z.string(),
  fonte: FonteProceduraSchema,
  tipo: TipoProceduraSchema,
  bucket: z.enum(BUCKETS),
  numero: z.string().nullable(),
  anno: z.string().nullable(),
  tribunale: z.string().nullable(),
  nome: z.string(),
  /** For a Fallco procedure, the code corrected by hand when there is one,
   *  else Fallco's (DOMAIN_RULES.md §13). */
  codice_fiscale: z.string().nullable(),
  /** The code above is a correction, not Fallco's own. */
  codice_fiscale_corretto: z.boolean().default(false),
  /** The listed procedure of the other source with the same court, number,
   *  year and kind — a hand entry also on Fallco, or the reverse: one
   *  procedure listed twice until it is reconciled. */
  gemella: z.string().nullable().default(null),
  valutazione: ValutazioneProceduraSchema.nullable(),
  relazione: StatoRelazioneSchema.nullable(),
  lotti_attivi: z.number().int().nonnegative(),
  lotti_passati: z.number().int().nonnegative(),
});

export const UtenteProceduraSchema = z.object({ id: z.string(), username: z.string() });

export const ProcedureListResponseSchema = z.object({
  procedure: z.array(ProceduraRowSchema),
  /** For "chi ha valutato": the accounts that can be named. Shipped here
   *  because the only general user list is admin-only. */
  utenti: z.array(UtenteProceduraSchema),
});

/** A lot of the procedure, linking back into its area. */
export const LottoProceduraSchema = z.object({
  id: z.string(),
  area: z.enum(['immobili', 'crediti', 'selezionate']),
  cluster: z.union([z.number().int().positive(), z.literal('archivio')]),
  bucket: z.enum(BUCKETS),
  tipo_bene: z.string().nullable(),
  comune: z.string().nullable(),
  provincia: z.string().nullable(),
  valore_richiesto: z.number().nullable(),
  data_vendita: z.string().nullable(),
  // Repeated auctions and outcome (DOMAIN_RULES.md §14), as on table rows.
  esperimento: z.number().int().min(1).default(1),
  ribasso: z.number().nullable().default(null),
  cod_esito: z.string().nullable().default(null),
  riproposto: z.boolean().default(false),
});

/** The same procedure from the other source (DOMAIN_RULES.md §13). For a
 *  hand entry: the Fallco procedure, with its facts — removed ones only for an
 *  administrator; for a Fallco procedure: the hand entry. */
export const GemellaProceduraSchema = z.object({
  id: z.string(),
  nome: z.string(),
  /** A Fallco procedure an administrator removed: reconciling restores it. */
  rimossa: z.boolean(),
  fallco: ProceduraConcorsualeEntrySchema.nullable(),
});

export const ProceduraDetailSchema = z.object({
  procedura: ProceduraRowSchema,
  /** Fallco's own code, for a Fallco procedure (shown beside a correction);
   *  null for a hand entry. */
  codice_fiscale_fallco: z.string().nullable().default(null),
  gemella: GemellaProceduraSchema.nullable().default(null),
  scheda: SchedaProceduraSchema,
  /** Debtor facts from Fallco; null for an operator entry. */
  fallco: ProceduraConcorsualeEntrySchema.nullable(),
  /** The operator entry itself; null for a Fallco procedure. */
  operatore: ProceduraOperatoreSchema.nullable(),
  /** "Vende qualcosa?" — lots on sale now. */
  lotti_attivi: z.array(LottoProceduraSchema),
  /** "Vendeva qualcosa?" — lots no longer on sale. */
  lotti_passati: z.array(LottoProceduraSchema),
  utenti: z.array(UtenteProceduraSchema),
});

export const CreateProceduraOperatoreRequestSchema = ProceduraOperatoreInputSchema;
export const UpdateProceduraOperatoreRequestSchema = ProceduraOperatorePatchSchema;
export const PatchSchedaProceduraRequestSchema = SchedaProceduraRequestPatchSchema;

export const ProceduraDetailResponseSchema = z.object({ dettaglio: ProceduraDetailSchema });

/** For an administrator: the removed Fallco procedures, latest first. */
export const ProcedureRimosseResponseSchema = z.object({
  procedure: z.array(
    ProceduraRimossaSchema.omit({ chiave: true, rimossa_by: true }).extend({
      rimossa_by_nome: z.string(),
      /** The hand entry with the same key, if one was entered meanwhile:
       *  reconciling it brings this one back. */
      gemella: z.string().nullable().default(null),
    }),
  ),
});

export type GemellaProcedura = z.infer<typeof GemellaProceduraSchema>;
export type ProcedureRimosseResponse = z.infer<typeof ProcedureRimosseResponseSchema>;
export type ProceduraRow = z.infer<typeof ProceduraRowSchema>;
export type UtenteProcedura = z.infer<typeof UtenteProceduraSchema>;
export type ProcedureListResponse = z.infer<typeof ProcedureListResponseSchema>;
export type LottoProcedura = z.infer<typeof LottoProceduraSchema>;
export type ProceduraDetail = z.infer<typeof ProceduraDetailSchema>;
export type ProceduraDetailResponse = z.infer<typeof ProceduraDetailResponseSchema>;
export type CreateProceduraOperatoreRequest = z.infer<typeof CreateProceduraOperatoreRequestSchema>;
export type UpdateProceduraOperatoreRequest = z.infer<typeof UpdateProceduraOperatoreRequestSchema>;
export type PatchSchedaProceduraRequest = z.infer<typeof PatchSchedaProceduraRequestSchema>;

// ---- the curator's report from InfoCamere (API_CONTRACT.md §12.3) ----

/** What the scheda shows. `by` ids come with their usernames resolved; the
 *  Storage path never leaves the server — the PDF is fetched from
 *  `GET /procedure/:id/relazione/pdf`. */
export const RelazioneCuratoreViewSchema = z.object({
  /** InfoCamere lookups are possible (credentials configured). Uploading by
   *  hand works either way. */
  abilitata: z.boolean(),
  /** How the company can be looked up; null when the procedure has neither a
   *  codice fiscale nor a partita IVA. */
  identificativo: z.enum(IDENTIFICATIVI_RELAZIONE).nullable(),
  cod_atto: z.string(),
  ricerca: RicercaRelazioneSchema.extend({ by_nome: z.string().nullable() }).nullable(),
  documenti: z.array(
    DocumentoRelazioneSchema.omit({ storage_path: true, lotto: true }).extend({
      richiesto_by_nome: z.string().nullable(),
    }),
  ),
  /** Reports uploaded by hand, newest report date first. */
  caricate: z.array(
    RelazioneCaricataSchema.omit({ storage_path: true }).extend({
      caricata_by_nome: z.string().nullable(),
    }),
  ),
  in_corso: z.boolean(),
});

export const RelazioneCuratoreResponseSchema = z.object({ relazione: RelazioneCuratoreViewSchema });

export const RichiediDocumentoRelazioneRequestSchema = z.object({
  kdoc: z.string().trim().min(1).max(32),
});

export type RelazioneCuratoreView = z.infer<typeof RelazioneCuratoreViewSchema>;
export type RelazioneCuratoreResponse = z.infer<typeof RelazioneCuratoreResponseSchema>;
export type RichiediDocumentoRelazioneRequest = z.infer<
  typeof RichiediDocumentoRelazioneRequestSchema
>;

// ---- CSV export (API_CONTRACT.md §12.4) ----

/** The procedures to export: one row each, the table's facts and the
 *  questionnaire. Ids unknown to the view are left out. */
/** A lot's procedure in the view (API_CONTRACT.md §12.5): the one listing
 *  the lot, or what to enter so that one does. */
export const ProceduraDelLottoResponseSchema = z.object({
  procedura: ProceduraRowSchema.nullable(),
  proposta: z
    .object({
      tipo: TipoProceduraSchema,
      tribunale: z.string(),
      numero: z.string(),
      anno: z.string(),
    })
    .nullable(),
});

export type ProceduraDelLottoResponse = z.infer<typeof ProceduraDelLottoResponseSchema>;

export const EsportaProcedureRequestSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(2000),
});

export const EsportaProcedureResponseSchema = z.object({
  righe: z.array(
    z.object({
      procedura: ProceduraRowSchema,
      scheda: SchedaProceduraSchema,
      /** Usernames of `scheda.valutato_da`, in order. */
      valutato_da_nomi: z.array(z.string()),
      /** Username of who last checked the registry, if anyone. */
      stato_registro_verificato_by_nome: z.string().nullable(),
    }),
  ),
});

export type EsportaProcedureResponse = z.infer<typeof EsportaProcedureResponseSchema>;
