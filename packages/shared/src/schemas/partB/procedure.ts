// Part B — the "Procedure concorsuali" view's own data (DATA_MODEL.md §19).
//
// Separate collections, because the view mixes two kinds of procedure and the
// application may write only one of them:
//   - `procedure_operatore`: procedures an operator entered by hand (today the
//     only source of concordati). App-owned, created and edited here.
//   - `procedure_schede`: the operator's questionnaire and verdict, for ANY
//     procedure — a Fallco one or an operator one. Fallco procedures live in
//     the Part A collection `procedure_concorsuali`, which the application
//     never writes (DATA_MODEL.md §1), so what operators say about them has to
//     live beside it, keyed by the same procedure id.
//   - `procedure_rimosse`: the Fallco procedures an administrator removed from
//     the view — hidden, for the same reason, rather than deleted.
//   - `procedure_correzioni`: a Fallco procedure's codice fiscale corrected by
//     hand — beside the Part A document, which the next import rewrites.
//   - `procedure_riconciliate`: the hand entries merged into the same
//     procedure on Fallco — what became of their id, and where their history
//     (append-only, never rewritten) is now read.
import { z } from 'zod';
import { calendarDate, instant } from '../common.js';
import {
  STATI_REGISTRO,
  STATI_RELAZIONE,
  TIPI_PROCEDURA,
  VALUTAZIONI_PROCEDURA,
  RISPOSTE_ASSET_INTERESSANTI,
  RISPOSTE_CREDITI_INTERESSANTI,
  RISPOSTE_SI_NO,
} from '../../constants/procedure.js';

export const TipoProceduraSchema = z.enum(TIPI_PROCEDURA);
export const ValutazioneProceduraSchema = z.enum(VALUTAZIONI_PROCEDURA);
export const StatoRelazioneSchema = z.enum(STATI_RELAZIONE);

const testoObbligatorio = (max: number) => z.string().trim().min(1).max(max);

/** Trimmed and upper-cased; blank becomes null. Not checked digit by digit: a
 *  procedure may concern a company (11 digits) or a sole trader (16
 *  characters), and an operator copying a code by hand must not be blocked by
 *  a checksum the source itself does not guarantee. */
const codiceFiscale = z
  .string()
  .trim()
  .max(16)
  .transform((v) => (v === '' ? null : v.toUpperCase()))
  .nullable();

// ---- procedure_operatore ----

const CampiProceduraOperatore = z.object({
  tipo: TipoProceduraSchema,
  tribunale: testoObbligatorio(120),
  /** As written on the register, e.g. "401" or "29-1". A string: leading
   *  zeros and composite numbers are meaningful. */
  numero: testoObbligatorio(20),
  anno: z
    .string()
    .trim()
    .regex(/^\d{4}$/),
  nome: testoObbligatorio(300),
  codice_fiscale: codiceFiscale,
});

export const ProceduraOperatoreInputSchema = CampiProceduraOperatore.extend({
  codice_fiscale: codiceFiscale.default(null),
});
export const ProceduraOperatorePatchSchema = CampiProceduraOperatore.partial();

export const ProceduraOperatoreSchema = ProceduraOperatoreInputSchema.extend({
  id: z.string(),
  created_at: instant,
  created_by: z.string(),
  updated_at: instant.nullable().default(null),
  updated_by: z.string().nullable().default(null),
});

export type ProceduraOperatoreInput = z.infer<typeof ProceduraOperatoreInputSchema>;
export type ProceduraOperatorePatch = z.infer<typeof ProceduraOperatorePatchSchema>;
export type ProceduraOperatore = z.infer<typeof ProceduraOperatoreSchema>;

// ---- procedure_rimosse ----

/** A Fallco procedure an administrator took out of the view. The record lives
 *  here, beside the Part A document it hides and never touches: every import
 *  rewrites those documents whole, so a delete there would undo itself. */
export const ProceduraRimossaSchema = z.object({
  /** The procedure id (`fc-…`), also the document id. */
  id: z.string(),
  /** Court, number, year and kind (§12's procedure-side key): the portal may
   *  publish the same procedure again under another id. */
  chiave: z.string().nullable(),
  // What it was, as listed when removed: enough to recognise it, even once
  // the portal no longer has it.
  tipo: TipoProceduraSchema,
  tribunale: z.string().nullable(),
  numero: z.string().nullable(),
  anno: z.string().nullable(),
  nome: z.string(),
  rimossa_at: instant,
  rimossa_by: z.string(),
});

export type ProceduraRimossa = z.infer<typeof ProceduraRimossaSchema>;

// ---- procedure_correzioni ----

/** A corrected code must be one a lookup can use: 11 digits (a company) or 16
 *  letters and digits (a person). Stricter than a hand entry's free field on
 *  purpose — the correction exists so that InfoCamere finds the company. */
export const CodiceFiscaleCorrettoSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, '').toUpperCase())
  .pipe(z.string().regex(/^(\d{11}|[A-Z0-9]{16})$/));

/** What a client sends to correct a Fallco procedure's code: the code, or
 *  null to go back to Fallco's. Nothing else of a Fallco procedure is
 *  editable, hence `strict`. */
export const CorrezioneProceduraRequestSchema = z
  .object({ codice_fiscale: CodiceFiscaleCorrettoSchema.nullable() })
  .strict();

export const ProceduraCorrezioneSchema = z.object({
  /** The procedure id (`fc-…`), also the document id. */
  id: z.string(),
  codice_fiscale: z.string(),
  updated_at: instant,
  updated_by: z.string(),
});

export type CorrezioneProceduraRequest = z.infer<typeof CorrezioneProceduraRequestSchema>;
export type ProceduraCorrezione = z.infer<typeof ProceduraCorrezioneSchema>;

// ---- procedure_riconciliate ----

/** A hand entry reconciled with its Fallco twin: the entry is gone, its
 *  answers, reports, chat and groups moved to `procedura_id`. Its history is
 *  not moved — events are never rewritten — but read from here. */
export const ProceduraRiconciliataSchema = z.object({
  /** The hand entry's id (`op-…`), also the document id. */
  id: z.string(),
  /** The Fallco procedure it became (`fc-…`). */
  procedura_id: z.string(),
  // The entry as it was, so the record names it once it is gone.
  nome: z.string(),
  tribunale: z.string(),
  numero: z.string(),
  anno: z.string(),
  riconciliata_at: instant,
  riconciliata_by: z.string(),
});

export type ProceduraRiconciliata = z.infer<typeof ProceduraRiconciliataSchema>;

// ---- procedure_schede ----

/** An amount in cents: never negative, never fractional. Null = not answered,
 *  which is different from a declared zero. */
const importo = z.number().int().nonnegative().max(1e15).nullable();

/** Every field, WITHOUT defaults: the patch schema is built from this, and a
 *  default inside a patch schema silently turns "not sent" into "erase it"
 *  (the pratiche bug, schemas/partB/pratiche.ts). */
const CampiScheda = z.object({
  valutazione: ValutazioneProceduraSchema.nullable(),
  relazione: StatoRelazioneSchema.nullable(),
  crediti_partecipazioni_interessanti: z.enum(RISPOSTE_CREDITI_INTERESSANTI).nullable(),
  giudizi_in_corso: z.enum(RISPOSTE_SI_NO).nullable(),
  asset_interessanti: z.enum(RISPOSTE_ASSET_INTERESSANTI).nullable(),
  credito_privilegiato_cent: importo,
  credito_ipotecario_cent: importo,
  credito_prededuzione_cent: importo,
  credito_chirografario_cent: importo,
  cassa_cent: importo,
  attivo_min_cent: importo,
  attivo_max_cent: importo,
  /** Null = not answered yet; false = no work done; true = someone did. */
  attivita_svolta: z.boolean().nullable(),
  /** Account ids of the operators who evaluated it — ids, not names, so a
   *  renamed account stays attached. Meaningful only with `attivita_svolta`. */
  valutato_da: z.array(z.string().trim().min(1)).max(20),
  /** Status read by hand on the public registry consultation (§13); the
   *  closing date only goes with `chiusa`. */
  stato_registro: z.enum(STATI_REGISTRO).nullable(),
  stato_registro_data_chiusura: calendarDate.nullable(),
  /** Set by the server whenever the two fields above change — never sent. */
  stato_registro_verificato_at: instant.nullable(),
  stato_registro_verificato_by: z.string().nullable(),
});

export const SchedaProceduraPatchSchema = CampiScheda.partial();
/** What a client may send: the verification stamp is the server's to set. */
export const SchedaProceduraRequestPatchSchema = SchedaProceduraPatchSchema.omit({
  stato_registro_verificato_at: true,
  stato_registro_verificato_by: true,
});

export const SchedaProceduraSchema = CampiScheda.extend({
  procedura_id: z.string(),
  updated_at: instant.nullable(),
  updated_by: z.string().nullable(),
});

export type SchedaProceduraPatch = z.infer<typeof SchedaProceduraPatchSchema>;
export type SchedaProcedura = z.infer<typeof SchedaProceduraSchema>;

/** The questionnaire of a procedure nobody has touched yet. */
export function schedaVuota(proceduraId: string): SchedaProcedura {
  return {
    procedura_id: proceduraId,
    valutazione: null,
    relazione: null,
    crediti_partecipazioni_interessanti: null,
    giudizi_in_corso: null,
    asset_interessanti: null,
    credito_privilegiato_cent: null,
    credito_ipotecario_cent: null,
    credito_prededuzione_cent: null,
    credito_chirografario_cent: null,
    cassa_cent: null,
    attivo_min_cent: null,
    attivo_max_cent: null,
    attivita_svolta: null,
    valutato_da: [],
    stato_registro: null,
    stato_registro_data_chiusura: null,
    stato_registro_verificato_at: null,
    stato_registro_verificato_by: null,
    updated_at: null,
    updated_by: null,
  };
}
