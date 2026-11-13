// Client of our visura-api fork, the service that searches SISTER (the
// Agenzia delle Entrate's cadastral portal) for the "Ricerche Sister" view.
// Two calls, both queued on the service and polled:
//   - `ricercaNazionale`: who the code belongs to and in which provinces
//     they hold buildings or land;
//   - `immobiliProvincia`: the properties in one province and register.
// The service runs on Cloud Run without public access: each call carries a
// Google identity token for it, from the metadata server. The codice fiscale
// travels only in request bodies and is never logged.
import type { ImmobileSister, TipoCatasto } from '@pvp/shared';
import { leggiImmobili, leggiNazionale, type RisultatoNazionale } from './parse.js';

export const SISTER_ERRORI = [
  'non_raggiungibile',
  'timeout',
  'coda_piena',
  'login',
  'sessione_occupata',
  'risposta_inattesa',
] as const;
export type SisterErrore = (typeof SISTER_ERRORI)[number];

export class SisterError extends Error {
  constructor(
    readonly codice: SisterErrore,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SisterError';
  }
}

export interface SisterClient {
  ricercaNazionale(codiceFiscale: string): Promise<RisultatoNazionale>;
  immobiliProvincia(
    codiceFiscale: string,
    provincia: string,
    tipo: TipoCatasto,
  ): Promise<ImmobileSister[]>;
}

interface Log {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface SisterClientOptions {
  baseUrl: string;
  /** Ask the metadata server for an identity token (on Cloud Run). */
  idToken: boolean;
  /** The whole call, queue and polling included. */
  timeoutMs: number;
  pollMs?: number;
  log: Log;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const METADATA_IDENTITY =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity';
/** Identity tokens last an hour; take a new one well before. */
const TOKEN_VALIDO_MS = 50 * 60_000;
/** One HTTP exchange; the call's own deadline is `timeoutMs`. */
const RICHIESTA_MS = 30_000;

const ERRORI_DEL_SERVIZIO: Record<string, SisterErrore> = {
  login: 'login',
  sessione_occupata: 'sessione_occupata',
  timeout: 'timeout',
};

export function createSisterClient(opts: SisterClientOptions): SisterClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const pollMs = opts.pollMs ?? 2_000;
  const base = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`;
  const audience = new URL(base).origin;
  let token: { valore: string; scade: number } | null = null;

  async function intestazioni(): Promise<Record<string, string>> {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    if (!opts.idToken) return h;
    if (!token || token.scade < now()) {
      const url = `${METADATA_IDENTITY}?audience=${encodeURIComponent(audience)}`;
      let res: Response;
      try {
        res = await fetchImpl(url, {
          headers: { 'Metadata-Flavor': 'Google' },
          signal: AbortSignal.timeout(5_000),
        });
      } catch (err) {
        throw new SisterError('non_raggiungibile', `identity token: ${String(err)}`);
      }
      if (!res.ok) throw new SisterError('non_raggiungibile', `identity token: HTTP ${res.status}`);
      token = { valore: (await res.text()).trim(), scade: now() + TOKEN_VALIDO_MS };
    }
    h.authorization = `Bearer ${token.valore}`;
    return h;
  }

  async function chiama(
    metodo: 'GET' | 'POST',
    percorso: string,
    corpo?: object,
  ): Promise<{ status: number; json: unknown }> {
    let res: Response;
    try {
      res = await fetchImpl(new URL(percorso, base), {
        method: metodo,
        headers: await intestazioni(),
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(RICHIESTA_MS),
      });
    } catch (err) {
      if (err instanceof SisterError) throw err;
      const scaduto = err instanceof Error && /timeout|abort/i.test(err.name + err.message);
      throw new SisterError(
        scaduto ? 'timeout' : 'non_raggiungibile',
        `${percorso}: ${String(err)}`,
      );
    }
    const testo = await res.text();
    let json: unknown;
    try {
      json = testo ? JSON.parse(testo) : null;
    } catch {
      json = null;
    }
    // The path (with the queue id at most) and the status: bodies carry the code.
    opts.log.info(
      { sister: percorso.replace(/visura\/.+$/, 'visura/:id'), status: res.status },
      'sister call',
    );
    return { status: res.status, json };
  }

  /** Queues one search and waits for it, within the call's deadline. */
  async function esegui(percorso: string, corpo: object): Promise<unknown> {
    const scadenza = now() + opts.timeoutMs;
    const accodata = await chiama('POST', percorso, corpo);
    if (accodata.status === 429) throw new SisterError('coda_piena', percorso, 429);
    if (accodata.status === 503) throw new SisterError('non_raggiungibile', percorso, 503);
    const requestId = (accodata.json as { request_id?: unknown } | null)?.request_id;
    if (accodata.status !== 200 || typeof requestId !== 'string') {
      throw new SisterError(
        'risposta_inattesa',
        `${percorso}: HTTP ${accodata.status}`,
        accodata.status,
      );
    }
    for (;;) {
      if (now() >= scadenza) throw new SisterError('timeout', `${percorso}: no answer in time`);
      await sleep(pollMs);
      const r = await chiama('GET', `visura/${encodeURIComponent(requestId)}`);
      const corpoRisposta = r.json as {
        status?: string;
        data?: unknown;
        error_code?: string | null;
      } | null;
      if (r.status !== 200 || !corpoRisposta) {
        throw new SisterError('risposta_inattesa', `poll: HTTP ${r.status}`, r.status);
      }
      if (corpoRisposta.status === 'completed') return corpoRisposta.data;
      if (corpoRisposta.status === 'error') {
        const codice = ERRORI_DEL_SERVIZIO[corpoRisposta.error_code ?? ''] ?? 'risposta_inattesa';
        throw new SisterError(codice, `${percorso}: ${corpoRisposta.error_code ?? 'error'}`);
      }
    }
  }

  return {
    async ricercaNazionale(codiceFiscale) {
      const data = await esegui('soggetto/nazionale', {
        codice_fiscale: codiceFiscale,
        tipo_catasto: 'TF',
      });
      const r = leggiNazionale(data);
      if (!r) throw new SisterError('risposta_inattesa', 'soggetto/nazionale: unexpected payload');
      return r;
    },
    async immobiliProvincia(codiceFiscale, provincia, tipo) {
      const data = await esegui('soggetto/immobili', {
        codice_fiscale: codiceFiscale,
        provincia,
        tipo_catasto: tipo,
      });
      const r = leggiImmobili(data, tipo);
      if (!r) throw new SisterError('risposta_inattesa', 'soggetto/immobili: unexpected payload');
      return r;
    },
  };
}
