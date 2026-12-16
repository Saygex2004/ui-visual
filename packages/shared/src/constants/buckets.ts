// Bucket split (DOMAIN_RULES.md §4): within every cluster, PVP listings split
// into Fallimenti (old-law bankruptcy rito codes) vs Procedure principali (all
// else, including null/unknown rito). In the immobili area a third bucket,
// Avvisi notarili, holds the notices of the notaries' portal (§2.2).

/** The two buckets of the PVP lots — every area has them. */
export type PvpBucket = 'principali' | 'fallimenti';
export type Bucket = PvpBucket | 'notarili';

export const BUCKETS: readonly PvpBucket[] = ['principali', 'fallimenti'] as const;
/** The tabs of the immobili area, in display order. */
export const ALL_BUCKETS: readonly Bucket[] = ['principali', 'fallimenti', 'notarili'] as const;

/** rito codes that route a listing to the Fallimenti bucket. */
export const FALLIMENTI_RITO_CODES: ReadonlySet<string> = new Set(['FALL', 'NFAL']);
