// Areas and the slug ⇄ scope mapping (DOMAIN_RULES.md §1, FRONTEND.md §2).
// Area slugs are the user-visible URL segments (Italian); the API/storage keeps
// the raw scopes. The mapping lives here so neither app re-derives it.

/** Storage/scraper scope, stored verbatim on each listing (`scope` field).
 *  `selezionate`: real-estate lots outside the category selection that pass
 *  one of the «aste selezionate» rules (DOMAIN_RULES.md §2.1). */
export type Scope = 'immobili' | 'corporate' | 'selezionate';

/** User-visible area slug used in URLs. */
export type AreaSlug = 'immobili' | 'crediti' | 'selezionate';

export const SCOPES: readonly Scope[] = ['immobili', 'corporate', 'selezionate'] as const;
export const AREA_SLUGS: readonly AreaSlug[] = ['immobili', 'crediti', 'selezionate'] as const;

export const AREA_SLUG_TO_SCOPE: Readonly<Record<AreaSlug, Scope>> = {
  immobili: 'immobili',
  crediti: 'corporate',
  selezionate: 'selezionate',
};

export const SCOPE_TO_AREA_SLUG: Readonly<Record<Scope, AreaSlug>> = {
  immobili: 'immobili',
  corporate: 'crediti',
  selezionate: 'selezionate',
};

/** Scopes whose lots are real estate: geography, occupancy and OMI apply. */
export function isRealEstateScope(scope: Scope): boolean {
  return scope === 'immobili' || scope === 'selezionate';
}

export function scopeForAreaSlug(slug: AreaSlug): Scope {
  return AREA_SLUG_TO_SCOPE[slug];
}

export function areaSlugForScope(scope: Scope): AreaSlug {
  return SCOPE_TO_AREA_SLUG[scope];
}
