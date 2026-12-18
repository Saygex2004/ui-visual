// Read-time classification (DOMAIN_RULES.md §§1–5). Pure functions of stored
// listing fields; nothing is ever stored classified.
import {
  REGION_TO_CLUSTER,
  CATEG_LOTTO_TO_CLUSTER,
  REAL_ESTATE_CLUSTERS,
  CREDITS_CLUSTERS,
  SELEZIONATE_CLUSTERS,
  BLACK_ZONE_KEY,
  CREDITS_DEFAULT_CLUSTER,
  type ClusterKey,
  type RealEstateClusterKey,
  type CreditsClusterKey,
  type SelezionateClusterKey,
} from '../constants/clusters.js';
import { nelleGrandiCitta } from '../constants/luoghiTop.js';
import { FALLIMENTI_RITO_CODES, type Bucket, type PvpBucket } from '../constants/buckets.js';
import { EXCLUSION_RITO_CODES } from '../constants/exclusions.js';
import type { ListingScope, Scope } from '../constants/areas.js';
import { priceBand } from './priceBand.js';
import type { PriceBand } from '../constants/bands.js';

/** The minimal listing shape classification depends on. */
export interface ClassifyInput {
  scope: ListingScope;
  regione?: string | null;
  cod_tipo_categ_lotto?: string | null;
  cluster_corporate?: CreditsClusterKey | null;
  cod_tipo_rito?: string | null;
  valore_richiesto?: number | null;
  provincia?: string | null;
  comune?: string | null;
}

export interface ListingClassification {
  area: Scope;
  clusterKey: ClusterKey;
  clusterNumber: number;
  clusterName: string;
  bucket: Bucket;
  excluded: boolean;
  band: PriceBand;
}

const RE_CLUSTER_BY_KEY = new Map(REAL_ESTATE_CLUSTERS.map((c) => [c.key, c] as const));
const CREDITS_CLUSTER_BY_KEY = new Map(CREDITS_CLUSTERS.map((c) => [c.key, c] as const));
const SELEZIONATE_CLUSTER_BY_KEY = new Map(SELEZIONATE_CLUSTERS.map((c) => [c.key, c] as const));

/** The «aste selezionate» group (§2.1): every lot of that scope passed one of
 *  the two rules, so one outside the town rule is an occupied one. */
export function assignSelezionateCluster(listing: ClassifyInput): SelezionateClusterKey {
  return nelleGrandiCitta(listing) ? 'grandi_citta' : 'occupati';
}

/** Real-estate cluster by region — Black Zone when null/unrecognized (§2). */
export function assignRealEstateCluster(regione: string | null | undefined): RealEstateClusterKey {
  if (regione == null) return BLACK_ZONE_KEY;
  return REGION_TO_CLUSTER.get(regione) ?? BLACK_ZONE_KEY;
}

/** Credits cluster by asset code — Crediti as the defensive default (§3). */
export function assignCreditsCluster(code: string | null | undefined): CreditsClusterKey {
  if (code == null) return CREDITS_DEFAULT_CLUSTER;
  return CATEG_LOTTO_TO_CLUSTER.get(code) ?? CREDITS_DEFAULT_CLUSTER;
}

/** Bucket split (§4): FALL/NFAL → Fallimenti; null/other → Principali. */
export function assignBucket(codTipoRito: string | null | undefined): PvpBucket {
  return codTipoRito != null && FALLIMENTI_RITO_CODES.has(codTipoRito)
    ? 'fallimenti'
    : 'principali';
}

/**
 * Exclusion (§5) — real estate only. Null/unrecognized rito is never excluded
 * (fail-open). The corporate scope is never evaluated.
 */
export function isExcluded(scope: ListingScope, codTipoRito: string | null | undefined): boolean {
  if (scope !== 'immobili') return false;
  if (codTipoRito == null) return false;
  return EXCLUSION_RITO_CODES.has(codTipoRito);
}

export function classifyListing(listing: ClassifyInput): ListingClassification {
  const bucket = assignBucket(listing.cod_tipo_rito);
  const band = priceBand(listing.valore_richiesto);

  // A notice of the notaries' portal (§2.2): the immobili zone of its region,
  // its own tab, never excluded — a public body's sale has no rito, and a
  // court sale is shown as the portal publishes it.
  if (listing.scope === 'notarili') {
    const clusterKey = assignRealEstateCluster(listing.regione);
    const cluster = RE_CLUSTER_BY_KEY.get(clusterKey)!;
    return {
      area: 'immobili',
      clusterKey,
      clusterNumber: cluster.number,
      clusterName: cluster.name,
      bucket: 'notarili',
      excluded: false,
      band,
    };
  }

  // A property of entimorali.it (§2.3): the «aste selezionate» area's Enti
  // morali group, one list for all Italy, never excluded — a body's private
  // sale has no rito.
  if (listing.scope === 'entimorali') {
    const cluster = SELEZIONATE_CLUSTER_BY_KEY.get('enti_morali')!;
    return {
      area: 'selezionate',
      clusterKey: cluster.key,
      clusterNumber: cluster.number,
      clusterName: cluster.name,
      bucket: 'entimorali',
      excluded: false,
      band,
    };
  }

  if (listing.scope === 'immobili') {
    const clusterKey = assignRealEstateCluster(listing.regione);
    const cluster = RE_CLUSTER_BY_KEY.get(clusterKey)!;
    return {
      area: 'immobili',
      clusterKey,
      clusterNumber: cluster.number,
      clusterName: cluster.name,
      bucket,
      excluded: isExcluded('immobili', listing.cod_tipo_rito),
      band,
    };
  }

  if (listing.scope === 'selezionate') {
    const clusterKey = assignSelezionateCluster(listing);
    const cluster = SELEZIONATE_CLUSTER_BY_KEY.get(clusterKey)!;
    return {
      area: 'selezionate',
      clusterKey,
      clusterNumber: cluster.number,
      clusterName: cluster.name,
      bucket,
      // The scraper stores only what the rules keep: nothing to exclude.
      excluded: false,
      band,
    };
  }

  const clusterKey =
    listing.cluster_corporate ?? assignCreditsCluster(listing.cod_tipo_categ_lotto);
  const cluster = CREDITS_CLUSTER_BY_KEY.get(clusterKey)!;
  return {
    area: 'corporate',
    clusterKey,
    clusterNumber: cluster.number,
    clusterName: cluster.name,
    bucket,
    excluded: false,
    band,
  };
}
