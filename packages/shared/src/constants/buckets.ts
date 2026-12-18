// Bucket split (DOMAIN_RULES.md §4): within every cluster, PVP listings split
// into Fallimenti (old-law bankruptcy rito codes) vs Procedure principali (all
// else, including null/unknown rito). In the immobili area a third bucket,
// Avvisi notarili, holds the notices of the notaries' portal (§2.2). In the
// «aste selezionate» area the Enti morali group is one list of its own, the
// bucket `entimorali` (§2.3).

/** The two buckets of the PVP lots — every area has them. */
export type PvpBucket = 'principali' | 'fallimenti';
export type Bucket = PvpBucket | 'notarili' | 'entimorali';

export const BUCKETS: readonly PvpBucket[] = ['principali', 'fallimenti'] as const;
/** Every bucket a cluster block carries, in display order. */
export const ALL_BUCKETS: readonly Bucket[] = [
  'principali',
  'fallimenti',
  'notarili',
  'entimorali',
] as const;

/** rito codes that route a listing to the Fallimenti bucket. */
export const FALLIMENTI_RITO_CODES: ReadonlySet<string> = new Set(['FALL', 'NFAL']);
