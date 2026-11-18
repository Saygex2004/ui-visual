// Part B — named groups of items of a view (DATA_MODEL.md §23): people of the
// "Ricerche Sister" view, procedures of the "Procedure concorsuali" view. One
// collection for both, `gruppi`, told apart by `vista`. Shared by everyone
// holding the view; an item may sit in several groups. The members are ids
// of the view's items, never personal data.
import { z } from 'zod';
import { instant } from '../common.js';

export const VISTE_GRUPPI = ['sister', 'procedure'] as const;
export type VistaGruppi = (typeof VISTE_GRUPPI)[number];

/** At most this many members: a group is a working set, not an archive. */
export const MAX_MEMBRI_GRUPPO = 2000;

export const NomeGruppoSchema = z.string().trim().min(1).max(80);

export const GruppoSchema = z.object({
  id: z.string(),
  vista: z.enum(VISTE_GRUPPI),
  nome: NomeGruppoSchema,
  /** The name lower-cased and squeezed: unique within a view. */
  nome_chiave: z.string(),
  membri: z.array(z.string()).max(MAX_MEMBRI_GRUPPO).default([]),
  creato_at: instant,
  creato_by: z.string(),
  modificato_at: instant.nullable().default(null),
  modificato_by: z.string().nullable().default(null),
});

export type Gruppo = z.infer<typeof GruppoSchema>;

/** "  Portafoglio  Marzo " and "portafoglio marzo" are the same name. */
export function chiaveNomeGruppo(nome: string): string {
  return nome.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it');
}
