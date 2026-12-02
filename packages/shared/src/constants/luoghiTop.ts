// The «aste selezionate» places and thresholds (DOMAIN_RULES.md §2.1). They
// split the selezionate area into its two groups and make the two groups of
// the weekly Immobili message (§18). The scraper keeps the same towns to pick
// the lots (pvp-scraper CONFIGURATION.md §11): change both together.

/** Base price from which a lot in the listed places counts. */
export const SOGLIA_CITTA_EUR = 200_000;
/** Base price from which an occupied lot anywhere counts. */
export const SOGLIA_OCCUPATI_EUR = 400_000;

/** A place as PVP writes it; "/" separates a name's alternatives (South
 *  Tyrol's «Bolzano/Bozen»). No `comune`: the whole province counts. */
export interface LuogoTop {
  readonly provincia: string;
  readonly comune?: string;
}

export const LUOGHI_TOP: readonly LuogoTop[] = [
  { provincia: 'Milano' },
  { provincia: 'Roma', comune: 'Roma' },
  { provincia: 'Napoli', comune: 'Napoli' },
  { provincia: 'Torino', comune: 'Torino' },
  { provincia: 'Bologna', comune: 'Bologna' },
  { provincia: 'Firenze', comune: 'Firenze' },
  { provincia: 'Venezia', comune: 'Venezia' },
  { provincia: 'Verona', comune: 'Verona' },
  { provincia: 'Trento', comune: 'Trento' },
  { provincia: 'Bolzano/Bozen', comune: 'Bolzano/Bozen' },
  { provincia: 'Aosta', comune: 'Aosta' },
] as const;

export const NOMI_LUOGHI_TOP =
  'Milano con la provincia, Roma, Napoli, Torino, Bologna, Firenze, Venezia, Verona, Trento, Bolzano e Aosta';

function alternative(nome: string | null | undefined): Set<string> {
  return new Set(
    (nome ?? '')
      .split('/')
      .map((p) => p.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it'))
      .filter(Boolean),
  );
}

function stessoLuogo(nome: string | null | undefined, atteso: string): boolean {
  const a = alternative(nome);
  return [...alternative(atteso)].some((x) => a.has(x));
}

/** Is the lot in one of the listed places? Case, spacing and the "/"
 *  alternatives don't matter; a town needs its province too, so that a
 *  namesake elsewhere does not slip in. */
export function inLuogoTop(l: { provincia?: string | null; comune?: string | null }): boolean {
  return LUOGHI_TOP.some(
    (p) => stessoLuogo(l.provincia, p.provincia) && (!p.comune || stessoLuogo(l.comune, p.comune)),
  );
}

/** From the town threshold up, in one of the listed places. */
export function nelleGrandiCitta(l: {
  provincia?: string | null;
  comune?: string | null;
  valore_richiesto?: number | null;
}): boolean {
  return (l.valore_richiesto ?? 0) >= SOGLIA_CITTA_EUR && inLuogoTop(l);
}
