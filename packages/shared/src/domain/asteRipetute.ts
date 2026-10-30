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
