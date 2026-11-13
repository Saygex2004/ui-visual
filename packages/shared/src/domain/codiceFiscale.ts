// The codice fiscale of a natural person (DM 23/12/1976): 16 characters,
// the last one a check character computed from the first 15. Omocodia — the
// digits replaced by letters when two people would share a code — is allowed
// wherever a digit may stand.

/** Removes spaces and upper-cases: how an operator's paste becomes a code. */
export function normalizzaCodiceFiscale(valore: string): string {
  return valore.replace(/\s+/g, '').toUpperCase();
}

// Digits, or their omocodia letters, where the code has digits.
const D = '[0-9LMNPQRSTUV]';
const FORMATO_PERSONA = new RegExp(`^[A-Z]{6}${D}{2}[ABCDEHLMPRST]${D}{2}[A-Z]${D}{3}[A-Z]$`);

// Values of a character in an odd position (1st, 3rd, …): 0-9 and A-Z share them.
const DISPARI = [
  1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23,
];

function indice(c: string): number {
  const code = c.charCodeAt(0);
  return code <= 57 ? code - 48 : code - 65;
}

/** The check character the first 15 characters call for. */
export function carattereDiControllo(primi15: string): string {
  let somma = 0;
  for (let i = 0; i < 15; i++) {
    const v = indice(primi15[i]!);
    somma += i % 2 === 0 ? DISPARI[v]! : v;
  }
  return String.fromCharCode(65 + (somma % 26));
}

/** True for a well-formed natural person's code whose check character is
 *  right. Expects a normalized code (see `normalizzaCodiceFiscale`). */
export function codiceFiscalePersonaValido(cf: string): boolean {
  return FORMATO_PERSONA.test(cf) && carattereDiControllo(cf.slice(0, 15)) === cf[15];
}

/** For logs and messages that must not carry the code: `RSS…U`. */
export function mascheraCodiceFiscale(cf: string): string {
  return cf.length < 4 ? '…' : `${cf.slice(0, 3)}…${cf.slice(-1)}`;
}
