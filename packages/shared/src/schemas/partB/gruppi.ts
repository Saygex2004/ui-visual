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

/** A group's colour (DOMAIN_RULES.md §17): it tints its members' rows. The
 *  shades live in the theme (`--gruppo-<key>`, light and dark). */
export const COLORI_GRUPPO = [
  'blu',
  'azzurro',
  'verde',
  'giallo',
  'arancio',
  'rosa',
  'viola',
  'grigio',
] as const;
export type ColoreGruppo = (typeof COLORI_GRUPPO)[number];
export const ColoreGruppoSchema = z.enum(COLORI_GRUPPO);

/** The first colour no group of the view uses yet; when all are taken, the
 *  least used (first in palette order on a tie). */
export function coloreLibero(usati: readonly ColoreGruppo[]): ColoreGruppo {
  const conta = new Map<ColoreGruppo, number>(COLORI_GRUPPO.map((c) => [c, 0]));
  for (const c of usati) conta.set(c, (conta.get(c) ?? 0) + 1);
  return COLORI_GRUPPO.reduce((meglio, c) => (conta.get(c)! < conta.get(meglio)! ? c : meglio));
}

/** A group made before colours existed: a steady colour from its id. */
export function coloreDiRiserva(id: string): ColoreGruppo {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORI_GRUPPO[h % COLORI_GRUPPO.length]!;
}

export const GruppoSchema = z.object({
  id: z.string(),
  vista: z.enum(VISTE_GRUPPI),
  nome: NomeGruppoSchema,
  /** The name lower-cased and squeezed: unique within a view. */
  nome_chiave: z.string(),
  membri: z.array(z.string()).max(MAX_MEMBRI_GRUPPO).default([]),
  /** Absent on groups made before colours: `coloreDiRiserva` then. */
  colore: ColoreGruppoSchema.optional(),
  /** When each member was put in (the row takes the colour of the group it
   *  joined last). Absent for members added before this was kept. */
  aggiunti: z.record(z.string(), instant).default({}),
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
