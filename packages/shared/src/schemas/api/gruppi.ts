// API — named groups of a view (API_CONTRACT.md §14), under each view's own
// prefix and gate: /sister/gruppi, /procedure/gruppi.
import { z } from 'zod';
import { instant } from '../common.js';
import { ColoreGruppoSchema, MAX_MEMBRI_GRUPPO, NomeGruppoSchema } from '../partB/gruppi.js';

export const GruppoViewSchema = z.object({
  id: z.string(),
  nome: z.string(),
  /** Ids of the view's items still present (a deleted one is left out). */
  membri: z.array(z.string()),
  colore: ColoreGruppoSchema,
  /** Member id → when it was put in, for the members that have it. */
  aggiunti: z.record(z.string(), instant),
  creato_at: instant,
  creato_by_nome: z.string().nullable(),
  modificato_at: instant.nullable(),
});

export const GruppiListResponseSchema = z.object({ gruppi: z.array(GruppoViewSchema) });
export const GruppoResponseSchema = z.object({ gruppo: GruppoViewSchema });

const ids = z.array(z.string().min(1)).max(MAX_MEMBRI_GRUPPO);

export const CreaGruppoRequestSchema = z.object({
  nome: NomeGruppoSchema,
  membri: ids.default([]),
  /** Absent = a colour no other group of the view uses. */
  colore: ColoreGruppoSchema.optional(),
});
/** Rename, recolour, or both. */
export const ModificaGruppoRequestSchema = z
  .object({ nome: NomeGruppoSchema.optional(), colore: ColoreGruppoSchema.optional() })
  .refine((v) => v.nome !== undefined || v.colore !== undefined);
export const MembriGruppoRequestSchema = z.object({
  aggiungi: ids.default([]),
  togli: ids.default([]),
});

export type GruppoView = z.infer<typeof GruppoViewSchema>;
export type GruppiListResponse = z.infer<typeof GruppiListResponseSchema>;
export type GruppoResponse = z.infer<typeof GruppoResponseSchema>;
export type CreaGruppoRequest = z.input<typeof CreaGruppoRequestSchema>;
export type MembriGruppoRequest = z.input<typeof MembriGruppoRequestSchema>;
export type ModificaGruppoRequest = z.input<typeof ModificaGruppoRequestSchema>;
