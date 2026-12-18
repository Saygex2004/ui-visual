// The street shown for a lot (DATA_MODEL.md §3.1.1, DOMAIN_RULES.md §2.4).
import type { Listing } from '../schemas/partA/listing.js';

/** The scraper's own `indirizzo`: the first street of the listing, with its
 *  house number when the listing has one. A property of entimorali.it keeps
 *  its address in its own block, and so does a notarial notice stored before
 *  the field existed: those are used when the field is missing. Null when no
 *  street is known — every lot archived before 2026-12, for one. */
export function indirizzoDaMostrare(
  listing: Pick<Listing, 'indirizzo' | 'ente_morale' | 'notarile'>,
): string | null {
  const scelto =
    listing.indirizzo ?? listing.ente_morale?.indirizzo ?? listing.notarile?.indirizzo ?? null;
  const pulito = scelto?.trim();
  return pulito ? pulito : null;
}
