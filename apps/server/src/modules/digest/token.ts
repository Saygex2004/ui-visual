// Who may ask for the daily digest (DOMAIN_RULES.md §18): the scraper, which
// sends a Google identity token minted from its service account — no secret
// to share with the Mac it runs on. Checked with Google's tokeninfo endpoint
// (two calls a day: no library needed): issued by Google, for our audience,
// to a verified service account of this project, not expired.

/** The caller's service-account email, or null when the token is not one. */
export type VerificaToken = (token: string) => Promise<string | null>;

const EMITTENTI = new Set(['https://accounts.google.com', 'accounts.google.com']);

export function verificaTokenGoogle(opts: {
  audience: string;
  progetto: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): VerificaToken {
  const { audience, progetto, fetchImpl = fetch, timeoutMs = 10_000 } = opts;
  const dominio = `@${progetto}.iam.gserviceaccount.com`;
  return async (token) => {
    // In the body, not the query string: a token never goes in a URL.
    const res = await fetchImpl('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id_token: token }).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const c = (await res.json()) as Record<string, unknown>;
    const email = typeof c.email === 'string' ? c.email : '';
    const verificata = c.email_verified === true || c.email_verified === 'true';
    const scade = Number(c.exp) * 1000;
    if (!EMITTENTI.has(String(c.iss))) return null;
    if (c.aud !== audience) return null;
    if (!verificata || !email.endsWith(dominio)) return null;
    if (!Number.isFinite(scade) || scade < Date.now()) return null;
    return email;
  };
}
