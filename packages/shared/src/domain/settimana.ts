// The weekly Slack digest's week (DOMAIN_RULES.md §18): Friday to Thursday,
// Italian time. Its preview is ready from the Friday after, and it goes out
// on the Monday after that at 09:00. Pure: the caller passes the clock.

const ROMA = 'Europe/Rome';
const GIORNO_MS = 24 * 60 * 60 * 1000;

export interface Settimana {
  /** Friday, YYYY-MM-DD (Italian calendar). Also the week's name. */
  dal: string;
  /** Thursday, YYYY-MM-DD. */
  al: string;
}

/** The date of an instant in Italy, YYYY-MM-DD. */
export function dataRoma(istante: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ROMA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(istante);
}

/** How far Italy's wall clock is ahead of UTC at an instant, in ms. */
function scartoRoma(istante: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: ROMA,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(istante)
      .map((x) => [x.type, x.value]),
  );
  const comeUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return comeUtc - Math.floor(istante.getTime() / 1000) * 1000;
}

/** The instant it is `ore`:00 in Italy on a YYYY-MM-DD date. */
export function oraRoma(data: string, ore = 0): Date {
  const [y, m, d] = data.split('-').map(Number);
  const comeUtc = Date.UTC(y!, m! - 1, d!, ore);
  let t = comeUtc - scartoRoma(new Date(comeUtc));
  // Across a clock change the first guess is an hour off: settle it.
  const scarto = scartoRoma(new Date(t));
  t = comeUtc - scarto;
  return new Date(t);
}

/** A YYYY-MM-DD date moved by whole days. */
export function spostaGiorni(data: string, giorni: number): string {
  const [y, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!) + giorni * GIORNO_MS).toISOString().slice(0, 10);
}

/** The last week already over: on a Friday, the one that ended yesterday. */
export function settimanaChiusa(adesso: Date): Settimana {
  const oggi = dataRoma(adesso);
  const [y, m, d] = oggi.split('-').map(Number);
  const giornoSett = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay(); // 0 = Sunday
  const daVenerdi = (giornoSett - 5 + 7) % 7; // days since the last Friday, today included
  const venerdi = spostaGiorni(oggi, -daVenerdi);
  return { dal: spostaGiorni(venerdi, -7), al: spostaGiorni(venerdi, -1) };
}

/** The week still running: from the last Friday (today, on a Friday) to
 *  the next Thursday. Its lots are those first seen so far. */
export function settimanaInCorso(adesso: Date): Settimana {
  const chiusa = settimanaChiusa(adesso);
  return { dal: spostaGiorni(chiusa.dal, 7), al: spostaGiorni(chiusa.al, 7) };
}

/** The period a message really covers: up to its week's Thursday, or up to
 *  `fino` (its approval) when frozen before the week was over. */
export function periodoCoperto(s: Settimana, fino: Date): Settimana {
  const giorno = dataRoma(fino);
  return { dal: s.dal, al: giorno < s.al ? giorno : s.al };
}

/** The week's lots: those first seen from Friday 00:00 to Thursday 24:00. */
export function finestraSettimana(s: Settimana): { da: Date; a: Date } {
  return { da: oraRoma(s.dal), a: oraRoma(spostaGiorni(s.al, 1)) };
}

/** When the week's messages go out: the Monday after, 09:00 in Italy. */
export function invioPrevisto(s: Settimana): Date {
  return oraRoma(spostaGiorni(s.al, 4), 9);
}
