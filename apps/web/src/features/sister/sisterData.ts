// The person list's filtering and sorting, pure.
import {
  normalizzaCodiceFiscale,
  type PersonaSisterRow,
  type StatoPersonaSister,
} from '@pvp/shared';

export const SORT_PERSONE = [
  'codice_fiscale',
  'nominativo',
  'portafoglio',
  'fabbricati',
  'terreni',
  'stato',
  'ultima_ricerca',
] as const;
export type SortPersone = (typeof SORT_PERSONE)[number];

export interface FiltriPersone {
  q?: string;
  portafoglio?: string;
  stato?: StatoPersonaSister;
}

export function filtraPersone(
  righe: readonly PersonaSisterRow[],
  f: FiltriPersone,
): PersonaSisterRow[] {
  const q = (f.q ?? '').trim().toUpperCase();
  const qCf = normalizzaCodiceFiscale(q);
  return righe.filter((r) => {
    if (f.portafoglio && r.portafoglio !== f.portafoglio) return false;
    if (f.stato && r.stato !== f.stato) return false;
    if (q && !r.codice_fiscale.includes(qCf) && !(r.nominativo ?? '').toUpperCase().includes(q)) {
      return false;
    }
    return true;
  });
}

const ORDINE_STATO: Record<StatoPersonaSister, number> = {
  errore: 0,
  da_completare: 1,
  mai_cercata: 2,
  completa: 3,
  nessun_immobile: 4,
};

/** Newest search first by default: the person just searched is on top. */
export function ordinaPersone(
  righe: readonly PersonaSisterRow[],
  sort: SortPersone | undefined,
  dir: 'asc' | 'desc',
): PersonaSisterRow[] {
  const segno = dir === 'asc' ? 1 : -1;
  const testo = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '', 'it');
  const quando = (r: PersonaSisterRow) => Date.parse(r.ultima_ricerca_at ?? r.creata_at);
  const confronto = (a: PersonaSisterRow, b: PersonaSisterRow): number => {
    switch (sort) {
      case 'codice_fiscale':
        return segno * testo(a.codice_fiscale, b.codice_fiscale);
      case 'nominativo':
        return segno * testo(a.nominativo, b.nominativo);
      case 'portafoglio':
        return segno * testo(a.portafoglio, b.portafoglio);
      case 'fabbricati':
        return segno * (a.fabbricati - b.fabbricati);
      case 'terreni':
        return segno * (a.terreni - b.terreni);
      case 'stato':
        return segno * (ORDINE_STATO[a.stato] - ORDINE_STATO[b.stato]);
      case 'ultima_ricerca':
        return segno * (quando(a) - quando(b));
      default:
        return quando(b) - quando(a);
    }
  };
  return [...righe].sort((a, b) => confronto(a, b) || testo(a.codice_fiscale, b.codice_fiscale));
}

export function portafogliPresenti(righe: readonly PersonaSisterRow[]): string[] {
  return [...new Set(righe.map((r) => r.portafoglio))].sort((a, b) => a.localeCompare(b, 'it'));
}
