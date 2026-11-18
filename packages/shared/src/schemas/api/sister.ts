// API — the "Ricerche Sister" view (API_CONTRACT.md §13). Readable and
// writable by every account holding the `sister` view.
import { z } from 'zod';
import { instant } from '../common.js';
import {
  DocumentoPartecipazioniSchema,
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
});

export const PersonaSisterResponseSchema = z.object({
  persona: PersonaSisterViewSchema,
  abilitata: z.boolean(),
});

export const PortafogliSisterResponseSchema = z.object({ portafogli: z.array(z.string()) });

export const CreaPersonaSisterRequestSchema = PersonaSisterInputSchema;
export const PatchPersonaSisterRequestSchema = PersonaSisterPatchSchema;

export const CercaProvinciaSisterRequestSchema = z.object({
  provincia: z.string().regex(/^[A-Z]{2}$/),
  tipo_catasto: TipoCatastoSchema,
});

/** The shareholdings block of the scheda (§13.2). The batch name and the
 *  Storage path stay on the server. */
export const PartecipazioniSisterViewSchema = z.object({
  /** False while the InfoCamere credentials are not configured. */
  abilitata: z.boolean(),
  ricerca: RicercaPartecipazioniSchema.extend({ by_nome: z.string().nullable() }).nullable(),
  documento: DocumentoPartecipazioniSchema.omit({ lotto: true, storage_path: true })
    .extend({ richiesto_by_nome: z.string().nullable() })
    .nullable(),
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
