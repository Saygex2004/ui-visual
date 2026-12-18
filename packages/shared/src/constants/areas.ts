// Areas and the slug ⇄ scope mapping (DOMAIN_RULES.md §1, FRONTEND.md §2).
// Area slugs are the user-visible URL segments (Italian); the API/storage keeps
// the raw scopes. The mapping lives here so neither app re-derives it.

/** Storage/scraper scope, stored verbatim on each listing (`scope` field).
 *  `selezionate`: real-estate lots outside the category selection that pass
 *  one of the «aste selezionate» rules (DOMAIN_RULES.md §2.1). */
export type Scope = 'immobili' | 'corporate' | 'selezionate';

/** The `scope` field a listing can carry. `notarili`: a notice of the
 *  notaries' portal (DOMAIN_RULES.md §2.2), shown in the immobili area as its
 *  third tab. `entimorali`: a property for sale on entimorali.it (§2.3),
 *  shown in the «aste selezionate» area as its own group. Neither is an area
 *  of its own: no snapshot, no URL slug, no meta of the areas — `areaScopeOf`
 *  says which area holds it. */
export type ListingScope = Scope | 'notarili' | 'entimorali';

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
export function isRealEstateScope(scope: ListingScope): boolean {
  return (
    scope === 'immobili' ||
    scope === 'selezionate' ||
    scope === 'notarili' ||
    scope === 'entimorali'
  );
}

/** The area (and snapshot) a listing belongs to: its own scope, except the
 *  notaries' notices, which live in the immobili area, and entimorali.it's
 *  properties, which live in the «aste selezionate» area. */
export function areaScopeOf(scope: ListingScope): Scope {
  if (scope === 'notarili') return 'immobili';
  if (scope === 'entimorali') return 'selezionate';
  return scope;
}

export function scopeForAreaSlug(slug: AreaSlug): Scope {
  return AREA_SLUG_TO_SCOPE[slug];
}

export function areaSlugForScope(scope: ListingScope): AreaSlug {
  return SCOPE_TO_AREA_SLUG[areaScopeOf(scope)];
}
