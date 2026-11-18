// Part B — the "Ricerche Sister" view (DATA_MODEL.md §21): a natural person,
// known by their codice fiscale, and the properties the cadastre (SISTER, the
// Agenzia delle Entrate's portal, through the visura-api service) lists under
// that code. One document per person in `sister_persone`, generated id: the
// code is personal data and must never appear in a URL.
//
//   - `ricerca_nazionale`: the nationwide lookup — which provinces hold
//     buildings (F) or land (T) of the person, and how many;
//   - `province`: one entry per province and register the nationwide lookup
//     found, keyed `<sigla>-<F|T>`, with the properties once fetched;
//   - `in_corso`: a short-lived reservation, so two clicks cannot search the
//     same person at once (SISTER allows one session).
import { z } from 'zod';
import { instant } from '../common.js';
import { codiceFiscalePersonaValido, normalizzaCodiceFiscale } from '../../domain/codiceFiscale.js';

export const TIPI_CATASTO = ['F', 'T'] as const;
export const STATI_RICERCA_PROVINCIA = ['da_cercare', 'pronta', 'errore'] as const;
export const ESITI_RICERCA_NAZIONALE = ['trovato', 'nessun_immobile'] as const;

export const TipoCatastoSchema = z.enum(TIPI_CATASTO);

const testo = z.string().nullable();

/** One property as SISTER lists it. Text as written there (SISTER's own
 *  formats: "Euro 516,46", "5,5 vani"); only the rent is also a number. */
export const ImmobileSisterSchema = z.object({
  tipo_catasto: TipoCatastoSchema,
  comune: testo,
  /** Belfiore code of the municipality, e.g. "H501". */
  codice_comune: testo,
  sezione: testo,
  foglio: testo,
  particella: testo,
  /** Buildings only. */
  subalterno: testo,
  /** Buildings: the category ("A/2"); land: the quality ("SEMINATIVO"). */
  categoria: testo,
  classe: testo,
  consistenza: testo,
  superficie: testo,
  /** Buildings: the cadastral rent as written. */
  rendita: testo,
  rendita_euro: z.number().nonnegative().nullable(),
  /** Land: the two incomes, as written. */
  reddito_dominicale: testo,
  reddito_agrario: testo,
  indirizzo: testo,
  partita: testo,
  /** "Proprieta' per 1/2" — the right and the share, as written. */
  titolarita: testo,
  /** The share alone, read from `titolarita`: "1/2". */
  quota: testo,
});

/** Who SISTER says the code belongs to. */
export const NominativoSisterSchema = z.object({
  cognome: testo,
  nome: testo,
  /** As SISTER writes it ("01/01/1980"). */
  data_nascita: testo,
  luogo_nascita: testo,
});

export const ProvinciaNazionaleSchema = z.object({
  /** Province code, e.g. "RM". */
  provincia: z.string().regex(/^[A-Z]{2}$/),
  denominazione: testo,
  fabbricati: z.number().int().nonnegative(),
  terreni: z.number().int().nonnegative(),
});

export const RicercaNazionaleSchema = z.object({
  at: instant,
  by: z.string(),
  esito: z.enum(ESITI_RICERCA_NAZIONALE),
  nominativo: NominativoSisterSchema.nullable(),
  province: z.array(ProvinciaNazionaleSchema),
});

export const RicercaProvinciaSchema = z.object({
  provincia: z.string().regex(/^[A-Z]{2}$/),
  denominazione: testo,
  tipo_catasto: TipoCatastoSchema,
  stato: z.enum(STATI_RICERCA_PROVINCIA),
  /** How many the nationwide lookup announced. */
  attesi: z.number().int().nonnegative(),
  /** The last fetch; null until the first one. */
  at: instant.nullable(),
  by: z.string().nullable(),
  immobili: z.array(ImmobileSisterSchema).default([]),
  /** The error code of the last failed fetch. */
  errore: z.string().nullable(),
});

/** Portfolio of credits the person belongs to: free text like the pratiche's
 *  ("Augusto", "Diocleziano") — new portfolios appear, a list would block
 *  data entry the day one does. */
const portafoglio = z.string().trim().min(1).max(80);

/** A natural person's code: spaces removed, upper-cased, check character right. */
export const CodiceFiscalePersonaSchema = z
  .string()
  .transform(normalizzaCodiceFiscale)
  .refine(codiceFiscalePersonaValido, 'codice fiscale non valido');

export const PersonaSisterSchema = z.object({
  id: z.string(),
  codice_fiscale: z.string(),
  portafoglio: z.string(),
  creata_at: instant,
  creata_by: z.string(),
  modificata_at: instant.nullable().default(null),
  modificata_by: z.string().nullable().default(null),
  ricerca_nazionale: RicercaNazionaleSchema.nullable().default(null),
  province: z.record(z.string(), RicercaProvinciaSchema).default({}),
  in_corso: z.object({ at: instant, by: z.string() }).nullable().default(null),
  /** Shareholdings from InfoCamere to be fetched by themselves, after the
   *  SISTER search (a file row with «S», DOMAIN_RULES.md §16). Paid: set only
   *  by an import the operator confirmed. */
  partecipazioni_auto: z.boolean().default(false),
});

export const PersonaSisterInputSchema = z.object({
  codice_fiscale: CodiceFiscalePersonaSchema,
  portafoglio,
});

export const PersonaSisterPatchSchema = z.object({ portafoglio });

/** The key of one province and register in `province`. */
export function chiaveProvinciaSister(provincia: string, tipo: TipoCatasto): string {
  return `${provincia}-${tipo}`;
}

// ---- sister_partecipazioni (DATA_MODEL.md §22) ----
// The person's shareholdings in companies, from the Registro Imprese through
// InfoCamere AIWS ("Assetti proprietari", block PAR, read as data). Asked for
// by hand only: every call is paid on the Telemaco account.

export const ESITI_RICERCA_PARTECIPAZIONI = ['trovato', 'nessun_risultato'] as const;

export const RicercaPartecipazioniSchema = z.object({
  at: instant,
  by: z.string(),
  esito: z.enum(ESITI_RICERCA_PARTECIPAZIONI),
  /** Positions on the register with this code holding at least one share;
   *  null when InfoCamere answered with data it did not count. */
  posizioni: z.number().int().nonnegative().nullable(),
  /** InfoCamere's id of the lookup. */
  id_richiesta: z.string().nullable(),
});

/** One field of a shareholding as InfoCamere sent it, labelled for reading. */
export const CampoPartecipazioneSchema = z.object({
  etichetta: z.string(),
  valore: z.string(),
});

/** One shareholding: the main facts when recognised, and every field read. */
export const PartecipazioneSchema = z.object({
  /** The company's name. */
  impresa: z.string().nullable(),
  /** The company's codice fiscale / partita IVA. */
  codice_fiscale: z.string().nullable(),
  /** The share: percentage or nominal value, as written. */
  quota: z.string().nullable(),
  /** The right held: ownership, bare ownership, usufruct, pledge… */
  diritto: z.string().nullable(),
  campi: z.array(CampoPartecipazioneSchema),
});

/** The shareholdings data (block PAR, XML, online). */
export const DatiPartecipazioniSchema = z.object({
  at: instant,
  by: z.string(),
  esito: z.enum(ESITI_RICERCA_PARTECIPAZIONI),
  partecipazioni: z.array(PartecipazioneSchema),
});

export const PartecipazioniSisterSchema = z.object({
  persona_id: z.string(),
  ricerca: RicercaPartecipazioniSchema.nullable().default(null),
  dati: DatiPartecipazioniSchema.nullable().default(null),
  in_corso: z.object({ at: instant, by: z.string() }).nullable().default(null),
});

export type TipoCatasto = z.infer<typeof TipoCatastoSchema>;
export type ImmobileSister = z.infer<typeof ImmobileSisterSchema>;
export type NominativoSister = z.infer<typeof NominativoSisterSchema>;
export type ProvinciaNazionale = z.infer<typeof ProvinciaNazionaleSchema>;
export type RicercaNazionale = z.infer<typeof RicercaNazionaleSchema>;
export type RicercaProvincia = z.infer<typeof RicercaProvinciaSchema>;
export type PersonaSister = z.infer<typeof PersonaSisterSchema>;
export type PersonaSisterInput = z.infer<typeof PersonaSisterInputSchema>;
export type PersonaSisterPatch = z.infer<typeof PersonaSisterPatchSchema>;
export type RicercaPartecipazioni = z.infer<typeof RicercaPartecipazioniSchema>;
export type CampoPartecipazione = z.infer<typeof CampoPartecipazioneSchema>;
export type Partecipazione = z.infer<typeof PartecipazioneSchema>;
export type DatiPartecipazioni = z.infer<typeof DatiPartecipazioniSchema>;
export type PartecipazioniSister = z.infer<typeof PartecipazioniSisterSchema>;
