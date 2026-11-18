// Reading AIWS responses (InfoCamere "Web Services AIWS – Servizi disponibili",
// v20). Every response is XML with a `Testata` (request echo, `IdRichiesta`,
// `FileOutput`, an optional `Messaggio`) and an optional `dati` part; a
// deferred document arrives later as a ZIP holding `_risposta.xml` and the PDF.
//
// The manual does not publish the shape of the act list (the XSDs sit behind
// the console login), so acts are recognised by what they must carry — a
// document key (`KDocFisico`) — and their dates and labels by field NAME, in
// any case or separator style ("dtDeposito", "dt-deposito", "DataDeposito").
// When a response has data but no act can be recognised, `strutturaAnonima`
// gives a value-free outline for the log, so the reader can be corrected
// without ever logging a tax code or a name.
import { XMLParser } from 'fast-xml-parser';
import { unzipSync } from 'fflate';
import type { AttoRelazione } from '@pvp/shared';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
});

/** Responses are ISO-8859-1 (their own XML declaration says so). */
export function leggiXml(corpo: Uint8Array): unknown {
  return parser.parse(new TextDecoder('latin1').decode(corpo));
}

type Nodo = Record<string, unknown>;

const isNodo = (v: unknown): v is Nodo => typeof v === 'object' && v !== null && !Array.isArray(v);
const chiave = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Every object node of the tree, depth first. */
function* nodi(v: unknown): Generator<Nodo> {
  if (Array.isArray(v)) {
    for (const x of v) yield* nodi(x);
  } else if (isNodo(v)) {
    yield v;
    for (const x of Object.values(v)) yield* nodi(x);
  }
}

function testo(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim();
  if (typeof v === 'number') return String(v);
  if (isNodo(v) && typeof v['#text'] === 'string') return testo(v['#text']);
  return null;
}

/** The first scalar value, anywhere in the tree, whose field name normalises
 *  to `nome` (e.g. `FileOutput`, `IdRichiesta`). */
export function primoValore(radice: unknown, nome: string): string | null {
  const cercata = chiave(nome);
  for (const n of nodi(radice)) {
    for (const [k, v] of Object.entries(n)) {
      if (chiave(k) === cercata) {
        const t = testo(v);
        if (t !== null) return t;
      }
    }
  }
  return null;
}

export interface MessaggioAiws {
  gravita: string | null;
  codice: string | null;
  descrizione: string | null;
}

/** The `Testata/Messaggio` block, when present (errors and notices). */
export function messaggio(radice: unknown): MessaggioAiws | null {
  for (const n of nodi(radice)) {
    const m = Object.entries(n).find(([k]) => chiave(k) === 'messaggio')?.[1];
    if (isNodo(m)) {
      return {
        gravita: primoValore(m, 'GravitaErrore'),
        codice: primoValore(m, 'CodiceErrore'),
        descrizione: primoValore(m, 'DescrizioneErrore'),
      };
    }
  }
  return null;
}

/** "Nothing found" in AIWS words, whatever the exact code. */
export function diceNessunRisultato(m: MessaggioAiws | null): boolean {
  const d = `${m?.descrizione ?? ''}`.toLowerCase();
  return /nessun|non trovat|non present|non esist|assenz|nessuna posizione/.test(d);
}

// ---- dates ----

/** ISO date from the formats AIWS uses: `aaaa-mm-gg` (with or without a time),
 *  `aaaammgg`, `gg/mm/aaaa`. Null for anything else or an impossible date. */
export function dataIso(v: string | null): string | null {
  if (!v) return null;
  let y: string, m: string, d: string;
  let r = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (r) [, y, m, d] = r as unknown as [string, string, string, string];
  else if ((r = /^(\d{4})(\d{2})(\d{2})$/.exec(v)))
    [, y, m, d] = r as unknown as [string, string, string, string];
  else if ((r = /^(\d{2})[/.-](\d{2})[/.-](\d{4})$/.exec(v)))
    [, d, m, y] = r as unknown as [string, string, string, string];
  else return null;
  const iso = `${y}-${m}-${d}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}

// ---- acts ----

const CHIAVI_DOCUMENTO = ['kdocfisico', 'kdoc', 'chiavedocumento', 'chiavedoc'];

/** A node's own scalar fields plus those of its direct child objects (an act
 *  may keep its dates in a sub-element), by normalised name. */
function campi(n: Nodo): Map<string, string> {
  const out = new Map<string, string>();
  const aggiungi = (k: string, v: unknown) => {
    const t = testo(v);
    if (t !== null && !out.has(chiave(k))) out.set(chiave(k), t);
  };
  for (const [k, v] of Object.entries(n)) {
    if (isNodo(v)) {
      aggiungi(k, v);
      for (const [k2, v2] of Object.entries(v)) if (!isNodo(v2)) aggiungi(k2, v2);
    } else if (!Array.isArray(v)) {
      aggiungi(k, v);
    }
  }
  return out;
}

function primaData(c: Map<string, string>, preferenze: readonly RegExp[]): string | null {
  for (const re of preferenze) {
    for (const [k, v] of c) {
      if (re.test(k)) {
        const iso = dataIso(v);
        if (iso) return iso;
      }
    }
  }
  return null;
}

function attoDa(n: Nodo): AttoRelazione | null {
  // The key must be the node's OWN field: its parent would otherwise pass for
  // the act too, without the dates the act keeps in its sub-elements.
  const propria = Object.entries(n).find(
    ([k, v]) => CHIAVI_DOCUMENTO.includes(chiave(k)) && testo(v) !== null,
  );
  if (!propria) return null;
  const kdoc = testo(propria[1])!;
  const c = campi(n);
  const nonData = (re: RegExp) =>
    [...c].find(([k, v]) => re.test(k) && dataIso(v) === null)?.[1] ?? null;
  return {
    kdoc,
    codice: nonData(/^(codatto|codiceatto|catto|codtipoatto|tipoatto|codtipodocumento)$/),
    descrizione: nonData(/desc/),
    // Filing first: what the operator asked to see is when the act was published.
    data_deposito: primaData(c, [
      /deposito/,
      /protocollo|^dtprot|^dataprot/,
      /pratica/,
      /presentazione/,
      /evasione/,
    ]),
    data_atto: primaData(c, [/^(dtatto|dataatto)$/, /atto/, /documento/, /^(dt|data)doc/]),
    protocollo: nonData(/^(nprotocollo|numeroprotocollo|numprotocollo|protocollo|nprot|numprot)$/),
  };
}

/** Every act in a lookup response, newest first (by filing date, then by the
 *  act's own date, then by document key). Duplicates by key are dropped. */
export function estraiAtti(radice: unknown): AttoRelazione[] {
  const visti = new Map<string, AttoRelazione>();
  for (const n of nodi(radice)) {
    const a = attoDa(n);
    if (a && !visti.has(a.kdoc)) visti.set(a.kdoc, a);
  }
  const quando = (a: AttoRelazione) => a.data_deposito ?? a.data_atto ?? '';
  return [...visti.values()].sort(
    (a, b) =>
      quando(b).localeCompare(quando(a)) || b.kdoc.localeCompare(a.kdoc, 'it', { numeric: true }),
  );
}

// ---- shareholders (assetti proprietari) ----

/** Field names AIWS may give a holder's key ("chiave titolare", the
 *  parameter the shareholdings services take), normalised. */
const CHIAVI_TITOLARE = ['chiavetitolare', 'ktitolare', 'ktit', 'chiavetit', 'kaltntitolare'];

/** How many distinct positions a shareholders lookup lists, by their holder
 *  key — the node's own field, as for acts. Null when the answer has data but
 *  no recognisable key (the caller still knows something was found). */
export function contaPosizioniSoci(radice: unknown): number | null {
  const chiavi = new Set<string>();
  for (const n of nodi(radice)) {
    for (const [k, v] of Object.entries(n)) {
      if (CHIAVI_TITOLARE.includes(chiave(k))) {
        const t = testo(v);
        if (t !== null) chiavi.add(t);
      }
    }
  }
  return chiavi.size > 0 ? chiavi.size : haDati(radice) ? null : 0;
}

/** Whether the response carries any data part at all (beyond the header). */
export function haDati(radice: unknown): boolean {
  for (const n of nodi(radice)) {
    for (const [k, v] of Object.entries(n)) {
      if (chiave(k) === 'dati' && v !== '' && v !== null && v !== undefined) return true;
    }
  }
  return false;
}

/** The tree's outline with every value replaced by its kind and length — safe
 *  to log: no tax code, name or date ever leaves this function. */
export function strutturaAnonima(v: unknown, profondita = 0): unknown {
  if (profondita > 8) return '…';
  if (Array.isArray(v)) return [`${v.length}×`, strutturaAnonima(v[0], profondita + 1)];
  if (isNodo(v)) {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, strutturaAnonima(x, profondita + 1)]),
    );
  }
  if (typeof v === 'string') return dataIso(v) ? 'data' : `testo(${v.length})`;
  return typeof v;
}

// ---- deferred documents ----

const PDF = [0x25, 0x50, 0x44, 0x46]; // "%PDF"
const ZIP = [0x50, 0x4b]; // "PK"
const inizia = (b: Uint8Array, firma: number[]) => firma.every((x, i) => b[i] === x);

/** The PDF inside a downloaded batch: the ZIP's PDF (the largest, if several),
 *  looking one level into a nested ZIP; a bare PDF is returned as is. Null
 *  when there is none. */
export function pdfDalLotto(corpo: Uint8Array, profondita = 0): Uint8Array | null {
  if (inizia(corpo, PDF)) return corpo;
  if (!inizia(corpo, ZIP) || profondita > 1) return null;
  const voci = unzipSync(corpo);
  let migliore: Uint8Array | null = null;
  for (const [nome, dati] of Object.entries(voci)) {
    const pdf =
      nome.toLowerCase().endsWith('.pdf') || inizia(dati, PDF)
        ? dati
        : nome.toLowerCase().endsWith('.zip')
          ? pdfDalLotto(dati, profondita + 1)
          : null;
    if (pdf && inizia(pdf, PDF) && (!migliore || pdf.length > migliore.length)) migliore = pdf;
  }
  return migliore;
}

/** The `_risposta.xml` inside a batch, when the batch is an error notice
 *  rather than a document. */
export function rispostaDelLotto(corpo: Uint8Array): unknown {
  if (!inizia(corpo, ZIP)) return null;
  const voci = unzipSync(corpo);
  const nome = Object.keys(voci).find((n) => n.toLowerCase().endsWith('.xml'));
  return nome ? leggiXml(voci[nome]!) : null;
}
