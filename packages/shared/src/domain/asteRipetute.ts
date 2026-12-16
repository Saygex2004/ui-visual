// Repeated auctions (DOMAIN_RULES.md §14). The scraper ties each lot to its
// earlier auctions (`aste_precedenti`, oldest first, DATA_MODEL.md §3.6);
// these rules turn that list into what the dashboard shows: which attempt
// this is, and how far the price has come down since the first one.

/** The portal's outcome codes that the dashboard names; any other code is
 *  shown as it is. */
export const ESITI = {
  ASDES: 'deserta',
  AGGIU: 'aggiudicata',
  SOSPE: 'sospesa',
} as const;

export type EsitoNoto = keyof typeof ESITI;

interface ConEsito {
  cod_esito?: string | null;
}

interface AstaPrecedenteMinima extends ConEsito {
  valore_richiesto?: number | null;
}

/** Which attempt the current auction is: 1 + the earlier auctions that were
 *  actually held. A suspended auction was postponed, not lost, so it does
 *  not count. */
export function numeroEsperimento(precedenti: readonly ConEsito[] | null | undefined): number {
  if (!precedenti) return 1;
  return 1 + precedenti.filter((a) => a.cod_esito !== 'SOSPE').length;
}

/** How much lower the current base price is than the first auction's, as a
 *  fraction (0.44 = 44% less). `null` when there is no earlier auction or
 *  either price is unknown or zero (credits are often published at 0). */
export function ribassoDallaPrima(
  valoreRichiesto: number | null | undefined,
  precedenti: readonly AstaPrecedenteMinima[] | null | undefined,
): number | null {
  const prima = precedenti?.[0]?.valore_richiesto;
  if (prima == null || prima <= 0 || valoreRichiesto == null || valoreRichiesto <= 0) return null;
  const ribasso = 1 - valoreRichiesto / prima;
  // A rounding hair either way is "no change", not a cut or a rise.
  return Math.abs(ribasso) < 0.005 ? 0 : ribasso;
}

/** The outcome's label, or the raw code for one the dashboard doesn't know. */
export function etichettaEsito(codEsito: string | null | undefined): string | null {
  if (!codEsito) return null;
  return (ESITI as Record<string, string>)[codEsito] ?? codEsito;
}

/** What an auction's outcome means for the lot (DOMAIN_RULES.md §14):
 *  - `venduto`: awarded, and the lot never came back to auction;
 *  - `riproposta`: awarded, but the lot was auctioned again afterwards —
 *    the buyer did not complete, so it was not sold after all;
 *  - `deserta`, `sospesa`; `altro` for a code the dashboard doesn't know. */
export const STATI_ESITO = ['venduto', 'riproposta', 'deserta', 'sospesa', 'altro'] as const;
export type StatoEsito = (typeof STATI_ESITO)[number];

export function statoEsito(
  codEsito: string | null | undefined,
  riproposto: boolean,
): StatoEsito | null {
  if (!codEsito) return null;
  if (codEsito === 'AGGIU') return riproposto ? 'riproposta' : 'venduto';
  if (codEsito === 'ASDES') return 'deserta';
  if (codEsito === 'SOSPE') return 'sospesa';
  return 'altro';
}

/** Ids (as strings) of every sale that some listing names among its earlier
 *  auctions: those lots went back to auction after that sale. */
export function idsRiproposti(
  listings: Iterable<{ aste_precedenti?: readonly { id: number | string }[] | null }>,
): Set<string> {
  const out = new Set<string>();
  for (const listing of listings) {
    for (const asta of listing.aste_precedenti ?? []) out.add(String(asta.id));
  }
  return out;
}
