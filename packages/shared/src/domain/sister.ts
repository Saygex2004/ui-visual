// The "Ricerche Sister" view's rules (DOMAIN_RULES.md §16), pure.
import type { ImmobileSister, PersonaSister, RicercaProvincia } from '../schemas/partB/sister.js';
import { CATEGORIE_CATASTALI, GRUPPI_IMMOBILI, type GruppoImmobile } from '../constants/catasto.js';
import type { StatoPersonaSister } from '../schemas/api/sister.js';

/** The activity subject of a person. Listing ids are numeric and procedures
 *  use `proc-`, so this prefix collides with neither. */
export const PREFISSO_SOGGETTO_PERSONA = 'per-';

export function soggettoPersona(personaId: string): string {
  return `${PREFISSO_SOGGETTO_PERSONA}${personaId}`;
}

export function personaDaSoggetto(soggetto: string): string | null {
  return soggetto.startsWith(PREFISSO_SOGGETTO_PERSONA) &&
    soggetto.length > PREFISSO_SOGGETTO_PERSONA.length
    ? soggetto.slice(PREFISSO_SOGGETTO_PERSONA.length)
    : null;
}

/** Province by province, buildings before land: the order the search runs
 *  and the scheda lists them. */
export function ordinaProvince<T extends Pick<RicercaProvincia, 'provincia' | 'tipo_catasto'>>(
  province: T[],
): T[] {
  return [...province].sort(
    (a, b) =>
      a.provincia.localeCompare(b.provincia) || a.tipo_catasto.localeCompare(b.tipo_catasto),
  );
}

export function statoPersonaSister(
  p: Pick<PersonaSister, 'ricerca_nazionale' | 'province'>,
): StatoPersonaSister {
  if (!p.ricerca_nazionale) return 'mai_cercata';
  const province = Object.values(p.province);
  if (province.length === 0) return 'nessun_immobile';
  if (province.some((r) => r.stato === 'errore')) return 'errore';
  if (province.some((r) => r.stato === 'da_cercare')) return 'da_completare';
  return 'completa';
}

/** "ROSSI MARIO", or null when SISTER has not named the code yet. */
export function nominativoTesto(p: Pick<PersonaSister, 'ricerca_nazionale'>): string | null {
  const n = p.ricerca_nazionale?.nominativo;
  const testo = [n?.cognome, n?.nome].filter(Boolean).join(' ').trim();
  return testo || null;
}

/** Properties fetched so far, per register. */
export function contaImmobiliSister(p: Pick<PersonaSister, 'province'>): {
  fabbricati: number;
  terreni: number;
} {
  let fabbricati = 0;
  let terreni = 0;
  for (const r of Object.values(p.province)) {
    if (r.tipo_catasto === 'F') fabbricati += r.immobili.length;
    else terreni += r.immobili.length;
  }
  return { fabbricati, terreni };
}

/** The share in a title as SISTER writes it — "Proprieta' per 1/2",
 *  "Usufrutto per 1000/1000" — or null when it names none. */
export function quotaDaTitolarita(titolarita: string | null | undefined): string | null {
  const m = /(\d+)\s*\/\s*(\d+)/.exec(titolarita ?? '');
  return m ? `${m[1]}/${m[2]}` : null;
}

/** "Euro 1.234,56" → 1234.56; null when there is no amount. */
export function importoEuro(testo: string | null | undefined): number | null {
  const m = /(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d+))?/.exec(testo ?? '');
  if (!m) return null;
  const n = Number(`${m[1]!.replace(/\./g, '')}.${m[2] ?? '0'}`);
  return Number.isFinite(n) ? n : null;
}

/** "A/2" → "Abitazione civile"; null for a code that is not a building
 *  category (a land quality such as "VIGNETO" says itself). */
export function descrizioneCategoria(categoria: string | null | undefined): string | null {
  const codice = (categoria ?? '').replace(/\s+/g, '').toUpperCase();
  return CATEGORIE_CATASTALI[codice] ?? null;
}

/** Which summary group a property falls in. */
export function gruppoImmobile(
  i: Pick<ImmobileSister, 'tipo_catasto' | 'categoria'>,
): GruppoImmobile {
  if (i.tipo_catasto === 'T') return 'terreni';
  const codice = (i.categoria ?? '').replace(/\s+/g, '').toUpperCase();
  if (codice === 'A/10') return 'uffici';
  if (codice.startsWith('A/')) return 'abitazioni';
  if (codice === 'C/1') return 'negozi';
  if (codice === 'C/6' || codice === 'C/7') return 'box';
  if (codice === 'C/2') return 'magazzini';
  if (codice.startsWith('D/') || codice === 'C/3') return 'produttivi';
  if (codice.startsWith('F/')) return 'in_costruzione';
  return 'altri_fabbricati';
}

/** "What does the debtor own": how many properties per group, groups with
 *  none left out, in display order. */
export function riepilogoImmobili(
  immobili: readonly Pick<ImmobileSister, 'tipo_catasto' | 'categoria'>[],
): { gruppo: GruppoImmobile; n: number }[] {
  const conta = new Map<GruppoImmobile, number>();
  for (const i of immobili) {
    const g = gruppoImmobile(i);
    conta.set(g, (conta.get(g) ?? 0) + 1);
  }
  return GRUPPI_IMMOBILI.filter((g) => conta.has(g)).map((gruppo) => ({
    gruppo,
    n: conta.get(gruppo)!,
  }));
}
