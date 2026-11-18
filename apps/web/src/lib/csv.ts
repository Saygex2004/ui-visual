// CSV files written by the page, for Italian Excel: «;» between cells, a BOM
// so the accents read right, CRLF line ends, decimal comma. Used by the
// people and procedure exports (DOMAIN_RULES.md §16, §17).
//
// A cell starting with «=», «+», «-», «@» (or a tab, a carriage return) is
// prefixed with «'»: Excel would otherwise run it as a formula — a company
// name or a note can carry one (CSV injection).

/** A code to keep exactly as written: see `codice`. */
export interface Codice {
  codice: string;
}

export type Cella = string | number | boolean | Codice | null | undefined;

const FORMULA = /^[=+\-@\t\r]/;
/** What Excel would turn into a number or a date: «01234567890» loses its
 *  zero, «29-1» becomes 29 January. */
const SEMBRA_NUMERO = /^[0-9][0-9/.-]*$/;

/** A partita IVA, a procedure number: Excel must show it as written. Written
 *  as the formula `="…"`, which Excel shows as plain text — safe, since only
 *  digits and «/ . -» ever go inside. */
export function codice(v: string | null | undefined): Codice | null {
  return v ? { codice: v } : null;
}

function cella(v: Cella): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    return SEMBRA_NUMERO.test(v.codice) ? `"=""${v.codice}"""` : cella(v.codice);
  }
  let s =
    typeof v === 'number'
      ? v.toLocaleString('it-IT', { useGrouping: false, maximumFractionDigits: 2 })
      : typeof v === 'boolean'
        ? v
          ? 'Sì'
          : 'No'
        : v;
  if (typeof v === 'string' && FORMULA.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function testoCsv(
  intestazioni: readonly string[],
  righe: readonly (readonly Cella[])[],
): string {
  const linee = [intestazioni, ...righe].map((r) => r.map(cella).join(';'));
  return `\uFEFF${linee.join('\r\n')}\r\n`;
}

/** `persona_ROSSI_MARIO_2026-11-18.csv`: no accents, nothing a file system
 *  refuses, spaces as underscores, today's date last so files sort. */
export function nomeFileCsv(prefisso: string, nome: string, oggi: Date = new Date()): string {
  const pulito = nome
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9.&'()-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80)
    .replace(/[._-]+$/, '');
  const data = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, '0')}-${String(oggi.getDate()).padStart(2, '0')}`;
  return `${prefisso}_${pulito || 'senza-nome'}_${data}.csv`;
}

/** Hands the file to the browser as a download. */
export function scaricaCsv(nomeFile: string, testo: string): void {
  const url = URL.createObjectURL(new Blob([testo], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeFile;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** `aaaa-mm-gg` or an ISO instant as `gg/mm/aaaa`; anything else as is. */
export function dataCsv(v: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '');
  if (!m) return v ?? '';
  if (v!.length > 10) {
    const d = new Date(v!);
    if (!Number.isNaN(d.getTime())) {
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    }
  }
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** Cents as euros, for a number cell («1234,5»). */
export function euroCsv(cent: number | null | undefined): number | null {
  return cent === null || cent === undefined ? null : cent / 100;
}
