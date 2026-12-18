// Where a property of entimorali.it stands (DOMAIN_RULES.md §2.3), as its
// row and detail word it. The site's own state is coarse: a tender stays
// «gara» from its opening until the site moves it to «attesa esito», so the
// offers' deadline tells an open tender from one whose offers are closed.
// Pure: the caller passes the viewer's today.
import { isPastSale } from './pastSale.js';

export const STATI_VENDITA_ENTE_MORALE = [
  'gara_aperta', // a tender whose offers are still open
  'offerte_chiuse', // a tender past its deadline, not yet «attesa esito»
  'gara', // a tender with no known deadline
  'attesa_esito', // offers closed, the body is judging them
  'compralo_subito', // a fixed price
  'aggiudicato',
  'assegnato',
  'venduto',
  'ritirato', // gone from the site without being marked sold
  'altro', // a state the site has not used before
] as const;
export type StatoVenditaEnteMorale = (typeof STATI_VENDITA_ENTE_MORALE)[number];

const COME_SCRITTO: ReadonlySet<string> = new Set([
  'attesa_esito',
  'compralo_subito',
  'aggiudicato',
  'assegnato',
  'venduto',
  'ritirato',
]);

/** The sale's state for display. `scadenza`: the offers' deadline,
 *  YYYY-MM-DD (the lot's `data_vendita`); the deadline day itself is open. */
export function statoVenditaEnteMorale(
  stato: string,
  scadenza: string | null | undefined,
  oggi: string,
): StatoVenditaEnteMorale {
  if (stato === 'gara') {
    if (scadenza == null) return 'gara';
    return isPastSale(scadenza, oggi) ? 'offerte_chiuse' : 'gara_aperta';
  }
  return COME_SCRITTO.has(stato) ? (stato as StatoVenditaEnteMorale) : 'altro';
}
