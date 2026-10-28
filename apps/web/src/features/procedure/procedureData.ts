// Pure helpers for the procedure view: filtering, sorting, amounts. Kept out
// of the components so they can be tested without rendering anything.
import {
  isPastSale,
  type FonteProcedura,
  type LottoProcedura,
  type ProceduraRow,
  type StatoRelazione,
  type TipoProcedura,
  type ValutazioneProcedura,
} from '@pvp/shared';

// ---- filters ----

/** "Not answered" is a choice of its own in the verdict and report filters:
 *  finding the procedures nobody has looked at yet is half the point. */
export const NESSUNA = 'nessuna' as const;

export interface ProcedureFilters {
  q?: string;
  tribunale?: string;
  valutazione?: ValutazioneProcedura | typeof NESSUNA;
  tipo?: TipoProcedura;
  relazione?: StatoRelazione | typeof NESSUNA;
  fonte?: FonteProcedura;
}

export function filtriAttivi(f: ProcedureFilters): boolean {
  return Boolean(f.q?.trim() || f.tribunale || f.valutazione || f.tipo || f.relazione || f.fonte);
}

function normalizza(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function filtraProcedure(
  righe: readonly ProceduraRow[],
  f: ProcedureFilters,
): ProceduraRow[] {
  const parole = normalizza(f.q ?? '')
    .split(/\s+/)
    .filter(Boolean);
  return righe.filter((r) => {
    if (f.tribunale && r.tribunale !== f.tribunale) return false;
    if (f.tipo && r.tipo !== f.tipo) return false;
    if (f.fonte && r.fonte !== f.fonte) return false;
    if (f.valutazione && (r.valutazione ?? NESSUNA) !== f.valutazione) return false;
    if (f.relazione && (r.relazione ?? NESSUNA) !== f.relazione) return false;
    if (parole.length > 0) {
      // Every word must match somewhere: "rossi 2021" narrows, it does not widen.
      const testo = normalizza(
        [r.nome, r.codice_fiscale, r.tribunale, r.numero && r.anno ? `${r.numero}/${r.anno}` : '']
          .filter(Boolean)
          .join(' '),
      );
      if (!parole.every((p) => testo.includes(p))) return false;
    }
    return true;
  });
}

/** The courts actually present, for the filter: offering one with no rows
 *  would only produce an empty table. */
export function tribunaliPresenti(righe: readonly ProceduraRow[]): string[] {
  return [...new Set(righe.map((r) => r.tribunale).filter((t): t is string => Boolean(t)))].sort(
    (a, b) => a.localeCompare(b, 'it'),
  );
}

// ---- sorting ----

export const SORT_PROCEDURE = [
  'numero',
  'tribunale',
  'valutazione',
  'tipo',
  'relazione',
  'nome',
  'codice_fiscale',
  'fonte',
] as const;
export type SortProcedure = (typeof SORT_PROCEDURE)[number];

const ORDINE_VALUTAZIONE: Record<ValutazioneProcedura, number> = {
  ottimo_affare: 0,
  da_monitorare: 1,
  in_chiusura: 2,
  da_evitare: 3,
  impossibile: 4,
};

const ORDINE_RELAZIONE: Record<StatoRelazione, number> = {
  si_aggiornata: 0,
  si_non_aggiornata: 1,
  no: 2,
};

const confronta = (a: string, b: string) => a.localeCompare(b, 'it', { numeric: true });

/** Rows without a value go last in both directions: an unanswered verdict is
 *  not "the smallest verdict", and flipping the order should not bring a
 *  wall of blanks to the top. */
export function ordinaProcedure(
  righe: readonly ProceduraRow[],
  chiave: SortProcedure | undefined,
  dir: 'asc' | 'desc',
): ProceduraRow[] {
  if (!chiave) return [...righe];
  const segno = dir === 'asc' ? 1 : -1;
  const valore = (r: ProceduraRow): string | number | null => {
    switch (chiave) {
      case 'numero':
        return r.anno && r.numero ? `${r.anno}/${r.numero.padStart(8, '0')}` : null;
      case 'valutazione':
        return r.valutazione ? ORDINE_VALUTAZIONE[r.valutazione] : null;
      case 'relazione':
        return r.relazione ? ORDINE_RELAZIONE[r.relazione] : null;
      default:
        return r[chiave] ?? null;
    }
  };
  return [...righe].sort((a, b) => {
    const va = valore(a);
    const vb = valore(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    const c =
      typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : confronta(String(va), String(vb));
    return c * segno;
  });
}

// ---- amounts ----

/** Cents → "125.000,50", the way an Italian reads an amount. Empty for null. */
export function formatImporto(cent: number | null): string {
  if (cent == null) return '';
  return (cent / 100).toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * What an operator typed → cents. `undefined` when it is not an amount,
 * `null` when the field was left empty (a deliberate "not answered").
 *
 * Italian notation first — the dot groups thousands, the comma marks the
 * decimals — because these are claims in the hundreds of thousands, and
 * reading "125.000" as 125 euros would be the worst possible mistake. A lone
 * dot followed by anything other than exactly three digits ("12.5") is taken
 * as a decimal point, so a figure typed on a numeric keypad still works.
 */
export function parseImporto(raw: string): number | null | undefined {
  const s = raw.replace(/[€\s]/g, '');
  if (s === '') return null;
  if (!/^\d[\d.,]*$/.test(s)) return undefined;
  let normal: string;
  if (s.includes(',')) {
    if (s.indexOf(',') !== s.lastIndexOf(',')) return undefined;
    const [intero, decimali] = s.split(',') as [string, string];
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(intero)) return undefined;
    normal = `${intero.replace(/\./g, '')}.${decimali}`;
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normal = s.replace(/\./g, '');
  } else if (/^\d+(\.\d+)?$/.test(s)) {
    normal = s;
  } else {
    return undefined;
  }
  const value = Number(normal);
  if (!Number.isFinite(value)) return undefined;
  return Math.round(value * 100);
}

// ---- lots ----

/**
 * "Vende" / "Vendeva", as the viewer sees them today. The server splits by
 * what the scraper archived; a lot whose sale date has already passed is
 * moved to "vendeva" here, by the same rule that moves it to the Archivio in
 * its cluster (DOMAIN_RULES.md §11) — the two screens must not disagree.
 */
export function ripartisciLotti(
  attivi: readonly LottoProcedura[],
  passati: readonly LottoProcedura[],
  oggi: string,
): { vende: LottoProcedura[]; vendeva: LottoProcedura[] } {
  const vende = attivi.filter((l) => !isPastSale(l.data_vendita, oggi));
  const scaduti = attivi.filter((l) => isPastSale(l.data_vendita, oggi));
  const vendeva = [...scaduti, ...passati].sort((a, b) =>
    (b.data_vendita ?? '').localeCompare(a.data_vendita ?? ''),
  );
  return { vende, vendeva };
}
