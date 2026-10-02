// Part B — `bacheca`: announcements and the changelog. Written by an
// administrator, read by every signed-in account whatever its views: both are
// about the application itself, not about one area of it.
//
// One collection for both, told apart by `tipo`: the two differ only in where
// they are shown, so two collections would be two copies of the same code.
import { z } from 'zod';
import { instant } from '../common.js';
import { RichTextNodeSchema } from './chat.js';

export const TIPI_BACHECA = ['annuncio', 'changelog'] as const;
export type TipoBacheca = (typeof TIPI_BACHECA)[number];
export const TipoBachecaSchema = z.enum(TIPI_BACHECA);

export const BachecaInputSchema = z.object({
  titolo: z.string().trim().min(1).max(200),
  /** The chat's rich-text shape, sanitized by the server before storing. */
  testo: RichTextNodeSchema,
  /** Release label shown beside the title ("1.13.0"); used by the changelog,
   *  free text so any scheme fits. Blank or absent — every entry written
   *  before the field existed — is null. */
  versione: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v) => (v ? v : null)),
});

export const BachecaVoceSchema = BachecaInputSchema.extend({
  id: z.string(),
  tipo: TipoBachecaSchema,
  created_at: instant,
  created_by: z.string(),
  updated_at: instant.nullable(),
  updated_by: z.string().nullable(),
});

export type BachecaInput = z.infer<typeof BachecaInputSchema>;
export type BachecaVoce = z.infer<typeof BachecaVoceSchema>;
