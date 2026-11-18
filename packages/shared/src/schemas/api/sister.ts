// API — the "Ricerche Sister" view (API_CONTRACT.md §13). Readable and
// writable by every account holding the `sister` view.
import { z } from 'zod';
import { instant } from '../common.js';
import {
  DatiPartecipazioniSchema,
  ESITI_RICERCA_PARTECIPAZIONI,
  NominativoSisterSchema,
  RicercaPartecipazioniSchema,
  PersonaSisterInputSchema,
  PersonaSisterPatchSchema,
  RicercaNazionaleSchema,
  RicercaProvinciaSchema,
  TipoCatastoSchema,
} from '../partB/sister.js';

/** Where a person's search stands, as the table shows it. */
export const STATI_PERSONA_SISTER = [
  'mai_cercata',
  'nessun_immobile',
  'da_completare',
  'errore',
  'completa',
] as const;
export const StatoPersonaSisterSchema = z.enum(STATI_PERSONA_SISTER);

export const PersonaSisterRowSchema = z.object({
  id: z.string(),
  codice_fiscale: z.string(),
  /** "ROSSI MARIO" once SISTER has named the code; null before. */
  nominativo: z.string().nullable(),
  portafoglio: z.string(),
  stato: StatoPersonaSisterSchema,
  /** Properties fetched so far. */
  fabbricati: z.number().int().nonnegative(),
  terreni: z.number().int().nonnegative(),
  ultima_ricerca_at: instant.nullable(),
  ultima_ricerca_by_nome: z.string().nullable(),
  creata_at: instant,
  /** The shareholdings flag: asked for by the import, and where they stand. */
  partecipazioni: z.object({
    auto: z.boolean(),
    /** Null until the InfoCamere lookup ran. */
    esito: z.enum(ESITI_RICERCA_PARTECIPAZIONI).nullable(),
    /** Companies in the data, once fetched. */
    n: z.number().int().nonnegative().nullable(),
  }),
});

export const PersoneSisterListResponseSchema = z.object({
  persone: z.array(PersonaSisterRowSchema),
  /** False when the server has no SISTER service configured. */
  abilitata: z.boolean(),
});

export const PersonaSisterViewSchema = z.object({
  id: z.string(),
  codice_fiscale: z.string(),
  portafoglio: z.string(),
  stato: StatoPersonaSisterSchema,
  nominativo: NominativoSisterSchema.nullable(),
  creata_at: instant,
  creata_by_nome: z.string().nullable(),
  modificata_at: instant.nullable(),
  modificata_by_nome: z.string().nullable(),
  ricerca_nazionale: RicercaNazionaleSchema.extend({ by_nome: z.string().nullable() }).nullable(),
  /** In the order to search them: by province, buildings before land. */
  province: z.array(
    RicercaProvinciaSchema.extend({ chiave: z.string(), by_nome: z.string().nullable() }),
  ),
  in_corso: z.boolean(),
  partecipazioni_auto: z.boolean(),
});

export const PersonaSisterResponseSchema = z.object({
  persona: PersonaSisterViewSchema,
  abilitata: z.boolean(),
});

export const PortafogliSisterResponseSchema = z.object({ portafogli: z.array(z.string()) });

export const CreaPersonaSisterRequestSchema = PersonaSisterInputSchema;
export const PatchPersonaSisterRequestSchema = PersonaSisterPatchSchema;

/** Bulk insertion from a file (CSV): at most 200 rows, already checked by the
 *  page and checked again here. */
export const MAX_RIGHE_IMPORT_SISTER = 200;

export const ImportaPersoneSisterRequestSchema = z.object({
  persone: z
    .array(
      PersonaSisterInputSchema.extend({
        /** «S» in the file: fetch the shareholdings by themselves (paid). */
        partecipazioni: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(MAX_RIGHE_IMPORT_SISTER),
});

export const ImportaPersoneSisterResponseSchema = z.object({
  risultati: z.array(
    z.object({
      id: z.string(),
      codice_fiscale: z.string(),
      /** Created now, or already in the list (its portfolio left as it is). */
      esito: z.enum(['creata', 'esistente']),
    }),
  ),
});

export const CercaProvinciaSisterRequestSchema = z.object({
  provincia: z.string().regex(/^[A-Z]{2}$/),
  tipo_catasto: TipoCatastoSchema,
});

/** The shareholdings block of the scheda (§13.2). */
export const PartecipazioniSisterViewSchema = z.object({
  /** False while the InfoCamere credentials are not configured. */
  abilitata: z.boolean(),
  ricerca: RicercaPartecipazioniSchema.extend({ by_nome: z.string().nullable() }).nullable(),
  dati: DatiPartecipazioniSchema.extend({ by_nome: z.string().nullable() }).nullable(),
  in_corso: z.boolean(),
});

export const PartecipazioniSisterResponseSchema = z.object({
  partecipazioni: PartecipazioniSisterViewSchema,
});

export type StatoPersonaSister = z.infer<typeof StatoPersonaSisterSchema>;
export type PartecipazioniSisterView = z.infer<typeof PartecipazioniSisterViewSchema>;
export type PartecipazioniSisterResponse = z.infer<typeof PartecipazioniSisterResponseSchema>;
export type PersonaSisterRow = z.infer<typeof PersonaSisterRowSchema>;
export type PersoneSisterListResponse = z.infer<typeof PersoneSisterListResponseSchema>;
export type PersonaSisterView = z.infer<typeof PersonaSisterViewSchema>;
export type PersonaSisterResponse = z.infer<typeof PersonaSisterResponseSchema>;
export type PortafogliSisterResponse = z.infer<typeof PortafogliSisterResponseSchema>;
export type CreaPersonaSisterRequest = z.input<typeof CreaPersonaSisterRequestSchema>;
export type CercaProvinciaSisterRequest = z.infer<typeof CercaProvinciaSisterRequestSchema>;
export type ImportaPersoneSisterRequest = z.input<typeof ImportaPersoneSisterRequestSchema>;
export type ImportaPersoneSisterResponse = z.infer<typeof ImportaPersoneSisterResponseSchema>;
