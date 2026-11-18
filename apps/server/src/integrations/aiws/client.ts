// InfoCamere AIWS client (manual "Web Services AIWS – Servizi disponibili"
// v20) — the three calls the curator's-report feature needs:
//   - `cercaAtti`: the company's acts with one act code (§5.2.7, paid);
//   - `richiediDocumento`: one act's PDF, prepared asynchronously (paid);
//   - `scaricaLotto`: the prepared batch (§5.5; 404 while not ready).
// Internet access authenticates with the Telemaco username and password as
// request headers (§3.1.2–3.1.3). They come from Secret Manager through the
// config and are never logged. HTTP statuses map to the manual's table (§3).
import type { AttoRelazione, IdentificativoRelazione, Partecipazione } from '@pvp/shared';
import {
  contaPosizioniSoci,
  diceNessunRisultato,
  estraiAtti,
  estraiPartecipazioni,
  haDati,
  leggiXml,
  messaggio,
  pdfDalLotto,
  primoValore,
  rispostaDelLotto,
  strutturaAnonima,
} from './parse.js';

export const AIWS_ERRORI = [
  'credenziali',
  'credito',
  'non_abilitato',
  'richiesta_errata',
  'scaduto',
  'limite',
  'timeout',
  'indisponibile',
  'formato',
] as const;
export type AiwsErrore = (typeof AIWS_ERRORI)[number];

export class AiwsError extends Error {
  constructor(
    readonly codice: AiwsErrore,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AiwsError';
  }
}

export interface RisultatoRicerca {
  atti: AttoRelazione[];
  idRichiesta: string | null;
}

export type RisultatoLotto = { stato: 'non_pronto' } | { stato: 'pronto'; pdf: Uint8Array };

/** A shareholders lookup: how many positions with the code hold at least one
 *  share in a company (0 = none, or the code is not on the register; null =
 *  found, not counted). */
export interface RisultatoSoci {
  posizioni: number | null;
  idRichiesta: string | null;
}

/** The shareholdings data: the list, or nothing to report. */
export type RisultatoPartecipazioni =
  { esito: 'trovato'; partecipazioni: Partecipazione[] } | { esito: 'nessun_risultato' };

export interface AiwsClient {
  cercaAtti(id: { tipo: IdentificativoRelazione; valore: string }): Promise<RisultatoRicerca>;
  richiediDocumento(kdoc: string, idRichiesta: string | null): Promise<{ lotto: string }>;
  scaricaLotto(lotto: string): Promise<RisultatoLotto>;
  /** Assetti proprietari: positions of a code holding shares (paid). */
  cercaSoci(codiceFiscale: string): Promise<RisultatoSoci>;
  /** Assetti proprietari: the current shareholdings (block PAR) as data,
   *  online (paid). */
  datiPartecipazioni(codiceFiscale: string): Promise<RisultatoPartecipazioni>;
}

interface Log {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface AiwsClientOptions {
  baseUrl: string;
  username: string;
  password: string;
  codAtto: string;
  timeoutMs: number;
  log: Log;
  fetchImpl?: typeof fetch;
}

function erroreDaStatus(status: number, cosa: string): AiwsError {
  const codice: AiwsErrore =
    status === 401
      ? 'credenziali'
      : status === 402
        ? 'credito'
        : status === 403
          ? 'non_abilitato'
          : status === 408
            ? 'timeout'
            : status === 410
              ? 'scaduto'
              : status === 429
                ? 'limite'
                : status >= 500
                  ? 'indisponibile'
                  : 'richiesta_errata';
  return new AiwsError(codice, `${cosa}: HTTP ${status}`, status);
}

export function createAiwsClient(opts: AiwsClientOptions): AiwsClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`;

  async function get(
    percorso: string,
    parametri: Record<string, string>,
  ): Promise<{ status: number; corpo: Uint8Array }> {
    const url = new URL(percorso, base);
    for (const [k, v] of Object.entries(parametri)) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetchImpl(url, {
        headers: { username: opts.username, password: opts.password },
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } catch (err) {
      const scaduto = err instanceof Error && /timeout|abort/i.test(err.name + err.message);
      throw new AiwsError(scaduto ? 'timeout' : 'indisponibile', `${percorso}: ${String(err)}`);
    }
    const corpo = new Uint8Array(await res.arrayBuffer());
    // Path and status only: the query carries the company's tax code.
    opts.log.info({ aiws: percorso, status: res.status, bytes: corpo.length }, 'aiws call');
    return { status: res.status, corpo };
  }

  return {
    async cercaAtti({ tipo, valore }) {
      const percorso =
        tipo === 'codice_fiscale'
          ? 'registroimprese/atti/ricerca/codicefiscale'
          : 'registroimprese/atti/ricerca/partitaiva';
      const parametri: Record<string, string> =
        tipo === 'codice_fiscale'
          ? { codiceFiscale: valore, codAtto: opts.codAtto }
          : { partitaIva: valore, codAtto: opts.codAtto };
      const { status, corpo } = await get(percorso, parametri);
      const radice = corpo.length > 0 ? safeXml(corpo) : null;
      const m = radice ? messaggio(radice) : null;
      // "Nothing found" may come as 404 or as a 200 with a notice.
      if ((status === 404 || status === 200) && diceNessunRisultato(m)) {
        return { atti: [], idRichiesta: radice ? primoValore(radice, 'IdRichiesta') : null };
      }
      if (status !== 200) throw erroreDaStatus(status, 'ricerca atti');
      const atti = estraiAtti(radice);
      if (atti.length === 0 && haDati(radice)) {
        opts.log.warn(
          { aiws: percorso, struttura: strutturaAnonima(radice) },
          'aiws: lookup answer not recognised',
        );
        throw new AiwsError('formato', 'ricerca atti: risposta non riconosciuta');
      }
      if (atti.length === 0 && m?.gravita === 'E') {
        throw new AiwsError('richiesta_errata', `ricerca atti: ${m.codice ?? ''}`);
      }
      return { atti, idRichiesta: primoValore(radice, 'IdRichiesta') };
    },

    async richiediDocumento(kdoc, idRichiesta) {
      const percorso = 'registroimprese/atti/documento/chiave';
      const { status, corpo } = await get(percorso, {
        KDocFisico: kdoc,
        ...(idRichiesta ? { idRichiesta } : {}),
      });
      // 202: "will be processed later" — the expected answer for a PDF.
      if (status !== 200 && status !== 202) throw erroreDaStatus(status, 'richiesta documento');
      const radice = safeXml(corpo);
      const lotto = primoValore(radice, 'FileOutput');
      if (!lotto) {
        opts.log.warn(
          { aiws: percorso, struttura: strutturaAnonima(radice) },
          'aiws: document answer without a batch name',
        );
        throw new AiwsError('formato', 'richiesta documento: nessun lotto in risposta');
      }
      return { lotto };
    },

    async cercaSoci(codiceFiscale) {
      const percorso = 'registroimprese/assettiproprietari/soci/ricerca/codicefiscale';
      const { status, corpo } = await get(percorso, { codiceFiscale });
      const radice = corpo.length > 0 ? safeXml(corpo) : null;
      const idRichiesta = radice ? primoValore(radice, 'IdRichiesta') : null;
      // "Nothing found" may come as 404 or as a 200 with a notice.
      if (
        (status === 404 || status === 200) &&
        diceNessunRisultato(radice ? messaggio(radice) : null)
      ) {
        return { posizioni: 0, idRichiesta };
      }
      if (status !== 200) throw erroreDaStatus(status, 'ricerca soci');
      const posizioni = contaPosizioniSoci(radice);
      if (posizioni === null) {
        opts.log.warn(
          { aiws: percorso, struttura: strutturaAnonima(radice) },
          'aiws: shareholders answer without holder keys',
        );
      }
      return { posizioni, idRichiesta };
    },

    async datiPartecipazioni(codiceFiscale) {
      const percorso = 'registroimprese/assettiproprietari/partecipazioni/codicefiscale/xml';
      const { status, corpo } = await get(percorso, { codiceFiscale });
      const radice = corpo.length > 0 ? safeXml(corpo) : null;
      if (
        (status === 404 || status === 200) &&
        diceNessunRisultato(radice ? messaggio(radice) : null)
      ) {
        return { esito: 'nessun_risultato' };
      }
      if (status !== 200) throw erroreDaStatus(status, 'dati partecipazioni');
      // The PAR layout is not published: its value-free outline is logged on
      // every answer, so the labels can be refined from the real thing.
      opts.log.info({ aiws: percorso, struttura: strutturaAnonima(radice) }, 'aiws: PAR outline');
      const partecipazioni = estraiPartecipazioni(radice);
      if (partecipazioni.length > 0) return { esito: 'trovato', partecipazioni };
      if (haDati(radice)) {
        throw new AiwsError('formato', 'dati partecipazioni: risposta non riconosciuta');
      }
      return { esito: 'nessun_risultato' };
    },

    async scaricaLotto(lotto) {
      const percorso = 'storage/download';
      const { status, corpo } = await get(percorso, { nomeLotto: lotto });
      if (status === 404) return { stato: 'non_pronto' };
      if (status !== 200) throw erroreDaStatus(status, 'scarico lotto');
      const pdf = pdfDalLotto(corpo);
      if (pdf) return { stato: 'pronto', pdf };
      const risposta = rispostaDelLotto(corpo) ?? safeXml(corpo);
      opts.log.warn(
        { aiws: percorso, struttura: strutturaAnonima(risposta), messaggio: messaggio(risposta) },
        'aiws: batch without a PDF',
      );
      throw new AiwsError('formato', 'scarico lotto: nessun PDF nel lotto');
    },
  };
}

function safeXml(corpo: Uint8Array): unknown {
  try {
    return leggiXml(corpo);
  } catch {
    throw new AiwsError('formato', 'risposta non XML');
  }
}
