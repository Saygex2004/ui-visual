// The "Procedure concorsuali" view (DOMAIN_RULES.md §13): which procedures it
// lists, how a row is built, and how a procedure finds its auction lots.
// Pure: the server feeds it what it already holds in memory.
import type { AreaSlug } from '../constants/areas.js';
import type { PvpBucket as Bucket } from '../constants/buckets.js';
import type { TipoProcedura } from '../constants/procedure.js';
import {
  famigliaProceduraListing,
  proceduraDocKey,
  numeroKey,
  tribunaleKey,
  type ProceduraConcorsualeDoc,
} from './procedureConcorsuali.js';

// ---- ids ----

/** One id space for both sources, so a row, its questionnaire, its chat and
 *  its history all hang off the same string. */
export const PREFISSO_FALLCO = 'fc-';
export const PREFISSO_OPERATORE = 'op-';

export function idProceduraFallco(docId: string): string {
  return `${PREFISSO_FALLCO}${docId}`;
}

export function idProceduraOperatore(docId: string): string {
  return `${PREFISSO_OPERATORE}${docId}`;
}

export function parseIdProcedura(
  id: string,
): { fonte: 'fallco' | 'operatore'; docId: string } | null {
  if (id.startsWith(PREFISSO_FALLCO) && id.length > PREFISSO_FALLCO.length) {
    return { fonte: 'fallco', docId: id.slice(PREFISSO_FALLCO.length) };
  }
  if (id.startsWith(PREFISSO_OPERATORE) && id.length > PREFISSO_OPERATORE.length) {
    return { fonte: 'operatore', docId: id.slice(PREFISSO_OPERATORE.length) };
  }
  return null;
}

/** The chat thread / activity subject of a procedure. Listing ids are numeric,
 *  so this prefix can never collide with a listing's own thread or history. */
export const PREFISSO_SOGGETTO_PROCEDURA = 'proc-';

export function soggettoProcedura(proceduraId: string): string {
  return `${PREFISSO_SOGGETTO_PROCEDURA}${proceduraId}`;
}

export function proceduraDaSoggetto(soggetto: string): string | null {
  return soggetto.startsWith(PREFISSO_SOGGETTO_PROCEDURA)
    ? soggetto.slice(PREFISSO_SOGGETTO_PROCEDURA.length)
    : null;
}

// ---- kind and bucket ----

/** Fallco's register code to our kind. Anything else is not listed: a
 *  procedure whose register is unknown cannot be placed in either tab. */
export function tipoDaCodiceFallco(tipoCode: string | null | undefined): TipoProcedura | null {
  if (tipoCode === 'F') return 'fallimento';
  if (tipoCode === 'LG') return 'liquidazione_giudiziale';
  return null;
}

/** Same split as the auction clusters: old-law bankruptcies apart, everything
 *  else (liquidazioni giudiziali, concordati) in the main tab. */
export function bucketProcedura(tipo: TipoProcedura): Bucket {
  return tipo === 'fallimento' ? 'fallimenti' : 'principali';
}

// ---- linking a procedure to its lots ----

type Famiglia = 'F' | 'LG' | 'C';

function famigliaDiTipo(tipo: TipoProcedura): Famiglia {
  if (tipo === 'fallimento') return 'F';
  if (tipo === 'liquidazione_giudiziale') return 'LG';
  return 'C';
}

/**
 * A lot's kind, extended with concordati. The Fallco join stays F/LG only
 * (procedureConcorsuali.ts — the portal publishes no concordati); the C family
 * exists for procedures an operator enters by hand. Prefix match, like the
 * F/LG rule: "Ricorso concordato minore" is a petition, not a concordato.
 */
export function famigliaLottoEstesa(tipoProcedura: string | null | undefined): Famiglia | null {
  const fl = famigliaProceduraListing(tipoProcedura);
  if (fl !== null) return fl;
  if (!tipoProcedura) return null;
  return /^(nuovo\s+)?concordato\b/.test(tipoProcedura.trim().toLowerCase()) ? 'C' : null;
}

/** The lot side of the link, or null when any part is missing — never a
 *  partial key, the same discipline as the Fallco join. */
export function chiaveLotto(lotto: {
  tribunale: string | null;
  numero: string | null;
  anno: string | null;
  tipo_procedura: string | null;
}): string | null {
  if (!lotto.tribunale || !lotto.numero || !lotto.anno) return null;
  const famiglia = famigliaLottoEstesa(lotto.tipo_procedura);
  if (famiglia === null) return null;
  return [tribunaleKey(lotto.tribunale), numeroKey(lotto.numero), lotto.anno, famiglia].join(' ');
}

const TIPO_DI_FAMIGLIA: Readonly<Record<Famiglia, TipoProcedura>> = {
  F: 'fallimento',
  LG: 'liquidazione_giudiziale',
  C: 'concordato',
};

/** The procedure an operator would enter for a lot that has none listed
 *  (DOMAIN_RULES.md §13), read from the lot — kind, court, number, year, as
 *  the lot writes them, so the new entry links back to it. Null when the lot
 *  cannot link to any procedure (an esecuzione, a part missing). */
export function propostaDaLotto(lotto: {
  tribunale: string | null;
  numero: string | null;
  anno: string | null;
  tipo_procedura: string | null;
}): { tipo: TipoProcedura; tribunale: string; numero: string; anno: string } | null {
  if (chiaveLotto(lotto) === null) return null;
  const anno = lotto.anno!.trim();
  if (!/^\d{4}$/.test(anno)) return null;
  return {
    tipo: TIPO_DI_FAMIGLIA[famigliaLottoEstesa(lotto.tipo_procedura)!],
    tribunale: lotto.tribunale!.trim(),
    numero: lotto.numero!.trim(),
    anno,
  };
}

/** The procedure side for an operator entry: normalised the same way as a
 *  lot, since both are typed by people. */
export function chiaveProceduraOperatore(p: {
  tribunale: string;
  numero: string;
  anno: string;
  tipo: TipoProcedura;
}): string {
  return [
    tribunaleKey(p.tribunale),
    numeroKey(p.numero),
    p.anno.trim(),
    famigliaDiTipo(p.tipo),
  ].join(' ');
}

// ---- removed procedures ----

/** The Fallco procedures left once the removed ones are taken out — by id, or
 *  by key, so that one the portal publishes again under a new id stays out. */
export function senzaRimosse(
  docs: readonly ProceduraConcorsualeDoc[],
  rimosse: readonly { id: string; chiave: string | null }[],
): ProceduraConcorsualeDoc[] {
  if (rimosse.length === 0) return [...docs];
  const ids = new Set(rimosse.map((r) => r.id));
  const chiavi = new Set(rimosse.map((r) => r.chiave));
  return docs.filter((doc) => {
    const chiave = proceduraDocKey(doc);
    return !ids.has(idProceduraFallco(doc.id)) && (chiave === null || !chiavi.has(chiave));
  });
}

// ---- building the view ----

export interface LottoSorgente {
  id: string;
  area: AreaSlug;
  archiviato: boolean;
  /** Where the lot sits in its area: a cluster number with its tab, or the
   *  archive — so a link lands on the lot's own table, not cluster 1. */
  cluster: number | 'archivio';
  bucket: Bucket;
  tribunale: string | null;
  numero: string | null;
  anno: string | null;
  tipo_procedura: string | null;
  tipo_bene: string | null;
  comune: string | null;
  provincia: string | null;
  valore_richiesto: number | null;
  data_vendita: string | null;
  /** Repeated auctions and outcome (§14), from the lot's table row. */
  esperimento?: number;
  ribasso?: number | null;
  cod_esito?: string | null;
  riproposto?: boolean;
}

export interface LottoVista {
  id: string;
  area: AreaSlug;
  cluster: number | 'archivio';
  bucket: Bucket;
  tipo_bene: string | null;
  comune: string | null;
  provincia: string | null;
  valore_richiesto: number | null;
  data_vendita: string | null;
  esperimento: number;
  ribasso: number | null;
  cod_esito: string | null;
  riproposto: boolean;
}

export interface ProceduraOperatoreSorgente {
  id: string;
  tipo: TipoProcedura;
  tribunale: string;
  numero: string;
  anno: string;
  nome: string;
  codice_fiscale: string | null;
}

export interface SchedaSorgente {
  valutazione: string | null;
  relazione: string | null;
}

export interface RigaProcedura {
  id: string;
  fonte: 'fallco' | 'operatore';
  tipo: TipoProcedura;
  bucket: Bucket;
  numero: string | null;
  anno: string | null;
  tribunale: string | null;
  nome: string;
  codice_fiscale: string | null;
  /** The code is a hand correction of Fallco's. */
  codice_fiscale_corretto: boolean;
  /** The listed procedure of the other source with the same key. */
  gemella: string | null;
  valutazione: string | null;
  relazione: string | null;
  lotti_attivi: number;
  lotti_passati: number;
}

export interface VistaProcedure {
  righe: RigaProcedura[];
  lotti: Map<string, { attivi: LottoVista[]; passati: LottoVista[] }>;
}

function toLottoVista(l: LottoSorgente): LottoVista {
  return {
    id: l.id,
    area: l.area,
    cluster: l.cluster,
    bucket: l.bucket,
    tipo_bene: l.tipo_bene,
    comune: l.comune,
    provincia: l.provincia,
    valore_richiesto: l.valore_richiesto,
    data_vendita: l.data_vendita,
    esperimento: l.esperimento ?? 1,
    ribasso: l.ribasso ?? null,
    cod_esito: l.cod_esito ?? null,
    riproposto: l.riproposto ?? false,
  };
}

const perDataAsc = (a: LottoVista, b: LottoVista) =>
  (a.data_vendita ?? '9999').localeCompare(b.data_vendita ?? '9999');

/**
 * Every listed procedure with its lots. Fallco procedures come from the
 * matched set the scraper uploads (each has sold or is selling something, or
 * was also entered by hand); operator ones are listed whatever they link to.
 * `schede` supplies the verdict and the report state shown in the table;
 * `correzioni` the codes corrected by hand, by procedure id.
 *
 * A hand entry and a Fallco procedure with the same key are the same
 * procedure listed twice: each row names the other as `gemella` until an
 * administrator reconciles them (DOMAIN_RULES.md §13).
 */
export function costruisciVistaProcedure(input: {
  fallco: readonly ProceduraConcorsualeDoc[];
  operatore: readonly ProceduraOperatoreSorgente[];
  schede: ReadonlyMap<string, SchedaSorgente>;
  lotti: readonly LottoSorgente[];
  correzioni?: ReadonlyMap<string, string>;
}): VistaProcedure {
  const perChiave = new Map<string, { attivi: LottoVista[]; passati: LottoVista[] }>();
  for (const lotto of input.lotti) {
    const chiave = chiaveLotto(lotto);
    if (chiave === null) continue;
    let gruppo = perChiave.get(chiave);
    if (!gruppo) {
      gruppo = { attivi: [], passati: [] };
      perChiave.set(chiave, gruppo);
    }
    (lotto.archiviato ? gruppo.passati : gruppo.attivi).push(toLottoVista(lotto));
  }
  for (const gruppo of perChiave.values()) {
    gruppo.attivi.sort(perDataAsc);
    gruppo.passati.sort((a, b) => perDataAsc(b, a));
  }

  const righe: RigaProcedura[] = [];
  const lotti = new Map<string, { attivi: LottoVista[]; passati: LottoVista[] }>();
  const nessuno = { attivi: [], passati: [] };
  // key → row, per source, to pair the twins once both are built.
  const fallcoPerChiave = new Map<string, RigaProcedura>();
  const operatorePerChiave = new Map<string, RigaProcedura>();

  for (const doc of input.fallco) {
    const tipo = tipoDaCodiceFallco(doc.tipo_code);
    if (tipo === null) continue;
    const id = idProceduraFallco(doc.id);
    const chiave = proceduraDocKey(doc);
    const gruppo = (chiave !== null && perChiave.get(chiave)) || nessuno;
    const scheda = input.schede.get(id);
    const corretto = input.correzioni?.get(id) ?? null;
    lotti.set(id, gruppo);
    const riga: RigaProcedura = {
      id,
      fonte: 'fallco',
      tipo,
      bucket: bucketProcedura(tipo),
      numero: doc.rg?.numero ?? null,
      anno: doc.rg ? String(doc.rg.anno) : null,
      tribunale: doc.tribunale.nome,
      nome: doc.nome,
      codice_fiscale: corretto ?? doc.debitore?.codice_fiscale ?? null,
      codice_fiscale_corretto: corretto !== null,
      gemella: null,
      valutazione: scheda?.valutazione ?? null,
      relazione: scheda?.relazione ?? null,
      lotti_attivi: gruppo.attivi.length,
      lotti_passati: gruppo.passati.length,
    };
    righe.push(riga);
    if (chiave !== null && !fallcoPerChiave.has(chiave)) fallcoPerChiave.set(chiave, riga);
  }

  for (const p of input.operatore) {
    const chiave = chiaveProceduraOperatore(p);
    const gruppo = perChiave.get(chiave) ?? nessuno;
    const scheda = input.schede.get(p.id);
    lotti.set(p.id, gruppo);
    const riga: RigaProcedura = {
      id: p.id,
      fonte: 'operatore',
      tipo: p.tipo,
      bucket: bucketProcedura(p.tipo),
      numero: p.numero,
      anno: p.anno,
      tribunale: p.tribunale,
      nome: p.nome,
      codice_fiscale: p.codice_fiscale,
      codice_fiscale_corretto: false,
      gemella: null,
      valutazione: scheda?.valutazione ?? null,
      relazione: scheda?.relazione ?? null,
      lotti_attivi: gruppo.attivi.length,
      lotti_passati: gruppo.passati.length,
    };
    righe.push(riga);
    if (!operatorePerChiave.has(chiave)) operatorePerChiave.set(chiave, riga);
  }

  // A concordato's key ends in C, which no Fallco key does: never a twin.
  for (const [chiave, mano] of operatorePerChiave) {
    const fallco = fallcoPerChiave.get(chiave);
    if (!fallco) continue;
    mano.gemella = fallco.id;
    fallco.gemella = mano.id;
  }

  // Newest first by year, then by number — the order an operator reads a
  // register in. The client re-sorts on demand.
  righe.sort(
    (a, b) =>
      (b.anno ?? '').localeCompare(a.anno ?? '') ||
      (b.numero ?? '').localeCompare(a.numero ?? '', 'it', { numeric: true }),
  );
  return { righe, lotti };
}
