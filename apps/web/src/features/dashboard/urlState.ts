// URL search-param contract for /aste/:area and /aste/:area/lotto/:id
// (FRONTEND.md §2) — the single source of truth the table, toolbar, tabs, and
// nav all read from and write to. Every field is individually wrapped in
// `.catch()` so a missing OR malformed value silently falls back to a default
// instead of failing the whole object parse — a stale/hand-edited link must
// never error (FRONTEND.md §2's binding rule). `regione`/`capoluogo`/
// `provincia`/`blocco` are reserved here (typed, round-trip-safe) but have no
// reading/writing UI control until Phase 5.
import { z } from 'zod';
import { OCCUPANCY_LABELS, calendarDate } from '@pvp/shared';

/** The Archivio's "Esito" chooser: the outcome states, plus "no outcome". */
export const ESITI_FILTRO = ['venduto', 'riproposta', 'deserta', 'sospesa', 'nd'] as const;
export type EsitoFiltro = (typeof ESITI_FILTRO)[number];

export const SORT_KEYS = ['blocco', 'valore', 'pubblicazione', 'vendita'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const SORT_DIRS = ['asc', 'desc'] as const;
export type SortDir = (typeof SORT_DIRS)[number];

/** `notarili`: the immobili area's third tab, the notaries' notices
 *  (DOMAIN_RULES.md §2.2). Elsewhere it falls back to principali.
 *  `entimorali`: the one list of the selezionate area's Enti morali group
 *  (§2.3), which has no other tab — set by the group itself, never needed
 *  in a link. */
export const BUCKET_TABS = ['principali', 'fallimenti', 'notarili', 'entimorali'] as const;
export type BucketTab = (typeof BUCKET_TABS)[number];

/** The Archivio's two halves: the PVP's sales, or — in the immobili area —
 *  the notaries' notices, or — in the selezionate area — entimorali.it's
 *  properties. Absent means the PVP's. */
export const FONTI_ARCHIVIO = ['pvp', 'notarili', 'entimorali'] as const;
export type FonteArchivio = (typeof FONTI_ARCHIVIO)[number];

export const PANEL_TABS = ['dettagli', 'storico', 'chat'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

/** The active section of an area view: a cluster's local number, or the
 *  separate Archivio section (UI §2.3). */
export type ClusterSelector = number | 'archivio';

const clusterSchema = z.union([z.coerce.number().int().positive(), z.literal('archivio')]).catch(1);

export const areaSearchSchema = z.object({
  cluster: clusterSchema,
  tab: z.enum(BUCKET_TABS).catch('principali'),
  q: z.string().optional().catch(undefined),
  tipo: z.string().optional().catch(undefined),
  procedura: z.string().optional().catch(undefined),
  disponibilita: z.enum(OCCUPANCY_LABELS).optional().catch(undefined),
  tribunale: z.string().optional().catch(undefined),
  min: z.coerce.number().nonnegative().optional().catch(undefined),
  max: z.coerce.number().nonnegative().optional().catch(undefined),
  // Repeated auctions only (DOMAIN_RULES.md §14): the lowest attempt shown,
  // e.g. 3 = "dalla 3ª asta". Values the toolbar offers: 2, 3, 4.
  asta: z.coerce.number().int().min(2).max(10).optional().catch(undefined),
  // Archivio only: how the auction ended (DOMAIN_RULES.md §14), or `nd` for
  // lots whose outcome the portal has not published.
  esito: z.enum(ESITI_FILTRO).optional().catch(undefined),
  // Archivio only: the cluster a row came from (its `cluster_key`), and the
  // sale-date range, both ends inclusive, as YYYY-MM-DD.
  origine: z.string().optional().catch(undefined),
  fonte: z.enum(FONTI_ARCHIVIO).optional().catch(undefined),
  dal: calendarDate.optional().catch(undefined),
  al: calendarDate.optional().catch(undefined),
  sort: z.enum(SORT_KEYS).optional().catch(undefined),
  dir: z.enum(SORT_DIRS).catch('asc'),
  // Reserved for Phase 5 (drill-down + blocco isolation) — round-trip-typed,
  // no control reads or writes these yet.
  regione: z.string().optional().catch(undefined),
  capoluogo: z.string().optional().catch(undefined),
  provincia: z.string().optional().catch(undefined),
  blocco: z.string().optional().catch(undefined),
});

export type AreaSearch = z.infer<typeof areaSearchSchema>;

export const listingSearchSchema = areaSearchSchema.extend({
  pannello: z.enum(PANEL_TABS).catch('dettagli'),
});

export type ListingSearch = z.infer<typeof listingSearchSchema>;

/** Clamp a requested cluster selector to a valid one for `clusterCount`
 *  clusters in this area — an out-of-range number (e.g. a stale link from
 *  before a cluster was removed) falls back to cluster 1, never errors. */
export function resolveClusterSelector(
  requested: ClusterSelector,
  clusterCount: number,
): ClusterSelector {
  if (requested === 'archivio') return 'archivio';
  if (requested < 1 || requested > clusterCount) return 1;
  return requested;
}
