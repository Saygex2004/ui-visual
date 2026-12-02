// The weekly Slack digest's choice and text (DOMAIN_RULES.md §18). Pure: no
// network, no clock, no config — what the channel receives is assertable in
// a unit test, and the administrator's preview is built by the very same
// functions, so what they approve is what goes out.
//
// Two messages a week, built from the lots first seen that week:
//   - Immobili: LOTTI_PER_ZONA lots per zone (cluster) — first its TOP lots
//     (⭐: from SOGLIA_CITTA_EUR in the «grandi città»), then the most
//     valuable — and after the zones the «aste selezionate», the
//     LOTTI_PER_GRUPPO most valuable of each of their two groups;
//   - Crediti: the LOTTI_PER_GRUPPO most valuable of each cluster.
// A section with nothing new is left out; one with more says how many more.
// Each lot: what and where, value, sale date, which procedure sells it, and
// two links — its scheda in the app and the PVP announcement; a blank line
// between lots (owner's call, 2026-11-18: shorter, airier).
import {
  CREDITS_CLUSTERS,
  NOMI_LUOGHI_TOP,
  REAL_ESTATE_CLUSTERS,
  SELEZIONATE_CLUSTERS,
  SOGLIA_CITTA_EUR,
  areaSlugForScope,
  classifyListing,
  famigliaLottoEstesa,
  nelleGrandiCitta,
  type ClusterKey,
  type Listing,
  type Settimana,
  type TipoSettimanale,
} from '@pvp/shared';

export const LOTTI_PER_ZONA = 3;
export const LOTTI_PER_GRUPPO = 10;

/** Slack keeps a message readable up to about 4000 characters; a digest
 *  longer than this goes out as several messages, never splitting a lot. */
export const MAX_CARATTERI_MESSAGGIO = 3500;

const EMOJI_ZONA: Record<ClusterKey, string> = {
  red: '🔴',
  blue_chip: '🔵',
  green: '🟢',
  grey: '⚪',
  black: '⚫',
  crediti: '💳',
  partecipazioni: '📊',
  marchi_brevetti: '💡',
  grandi_citta: '🏙️',
  occupati: '🔑',
};

const EMOJI_BENE: readonly [RegExp, string][] = [
  [/villa|villino/i, '🏡'],
  [/appartament|attico|mansard/i, '🏢'],
  [/capannon|industrial|opificio|stabiliment|artigianal/i, '🏭'],
  [/negozi|commercial|bottega/i, '🏪'],
  [/uffic/i, '🏬'],
  [/box|garage|posto auto|autorimess/i, '🚗'],
  [/terren|agricol/i, '🌾'],
  [/magazzin|deposit|cantin/i, '📦'],
  [/alberg|hotel|ricettiv/i, '🏨'],
];

/** ⭐ — a top lot of the Immobili zones. */
export function nelTop(l: Listing): boolean {
  return l.scope === 'immobili' && nelleGrandiCitta(l);
}

/** One section of a message: a zone, a group of the aste selezionate, or a
 *  credits cluster. */
export interface Sezione {
  chiave: ClusterKey;
  titolo: string;
  lotti: Listing[];
  /** The week's other lots of this section, left out of the message. */
  altri: number;
}

/** Highest value first; a lot without a value last; then by id, so that the
 *  same week always gives the same message. */
const perValore = (a: Listing, b: Listing) =>
  (b.valore_richiesto ?? -1) - (a.valore_richiesto ?? -1) || a.id - b.id;

/** The sections of a message and their order. */
function definizioni(tipo: TipoSettimanale) {
  if (tipo === 'crediti') {
    return CREDITS_CLUSTERS.map((c) => ({
      chiave: c.key as ClusterKey,
      titolo: c.name,
      scope: 'corporate' as const,
      quanti: LOTTI_PER_GRUPPO,
    }));
  }
  return [
    ...REAL_ESTATE_CLUSTERS.map((c) => ({
      chiave: c.key as ClusterKey,
      titolo: c.name,
      scope: 'immobili' as const,
      quanti: LOTTI_PER_ZONA,
    })),
    ...SELEZIONATE_CLUSTERS.map((c) => ({
      chiave: c.key as ClusterKey,
      titolo: `Aste selezionate · ${c.name}`,
      scope: 'selezionate' as const,
      quanti: LOTTI_PER_GRUPPO,
    })),
  ];
}

/** Which scopes' lots a message is made of. */
export function scopesDi(tipo: TipoSettimanale): readonly Listing['scope'][] {
  return tipo === 'crediti' ? ['corporate'] : ['immobili', 'selezionate'];
}

/**
 * The week's best lots, section by section. `lotti`: the week's new active
 * lots of the message's scopes; `esclusi`: ids an administrator took out —
 * the next lot moves up in their place.
 */
export function scegliSettimana(
  tipo: TipoSettimanale,
  lotti: readonly Listing[],
  esclusi: ReadonlySet<string> = new Set(),
): Sezione[] {
  const visibili = lotti
    .filter((l) => !esclusi.has(String(l.id)))
    .map((l) => ({ l, c: classifyListing(l) }))
    .filter(({ c }) => !c.excluded);
  return definizioni(tipo).map((d) => {
    const tutti = visibili
      .filter(({ l, c }) => l.scope === d.scope && c.clusterKey === d.chiave)
      .map(({ l }) => l);
    // The zones put their top lots first; everything else is by value.
    const ordinati =
      d.scope === 'immobili'
        ? [
            ...tutti.filter(nelTop).sort(perValore),
            ...tutti.filter((l) => !nelTop(l)).sort(perValore),
          ]
        : [...tutti].sort(perValore);
    const scelti = ordinati.slice(0, d.quanti);
    return {
      chiave: d.chiave,
      titolo: d.titolo,
      lotti: scelti,
      altri: ordinati.length - scelti.length,
    };
  });
}

/** Rebuilds the sections of an approved message from its frozen ids, in
 *  their order; lots withdrawn since (or gone) are dropped. */
export function sezioniCongelate(
  tipo: TipoSettimanale,
  congelate: Readonly<Record<string, { ids: readonly string[]; altri: number }>>,
  perId: ReadonlyMap<string, Listing>,
): Sezione[] {
  return definizioni(tipo).map((d) => {
    const c = congelate[d.chiave];
    return {
      chiave: d.chiave,
      titolo: d.titolo,
      lotti: (c?.ids ?? [])
        .map((id) => perId.get(id))
        .filter((l): l is Listing => l !== undefined && l.archived_at === null),
      altri: c?.altri ?? 0,
    };
  });
}

// ---- the text ----

/** Slack mrkdwn reserves exactly these three. */
function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

const euro = (v: number) =>
  `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 }).format(v)} €`;

/** 2026-11-27 → 27/11/2026. */
function dataIt(iso: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

/** «dal 27/11 al 03/12/2026». */
export function periodo(s: Settimana): string {
  return `dal ${dataIt(s.dal)!.slice(0, 5)} al ${dataIt(s.al)}`;
}

function dove(l: Listing): string {
  if (l.comune && l.provincia && norm(l.comune) !== norm(l.provincia)) {
    return `${l.comune} (${l.provincia})`;
  }
  return l.comune ?? l.provincia ?? l.regione ?? 'luogo non indicato';
}

/** «Vende un fallimento · Tribunale di Bari · 55/2023». */
function vende(l: Listing): string | null {
  const famiglia = famigliaLottoEstesa(l.tipo_procedura);
  const cosa =
    famiglia === 'F'
      ? 'Vende un fallimento'
      : famiglia === 'LG'
        ? 'Vende una liquidazione giudiziale'
        : famiglia === 'C'
          ? 'Vende un concordato'
          : l.tipo_procedura
            ? `Vende: ${l.tipo_procedura}`
            : null;
  const rif = [l.tribunale, l.numero && l.anno ? `${l.numero}/${l.anno}` : null]
    .filter(Boolean)
    .join(' · ');
  if (!cosa && !rif) return null;
  return `⚖️ ${esc([cosa, rif].filter(Boolean).join(' · '))}`;
}

function emojiLotto(l: Listing, zona: ClusterKey): string {
  if (l.scope === 'corporate') return EMOJI_ZONA[zona];
  return EMOJI_BENE.find(([re]) => re.test(l.tipo_bene ?? ''))?.[1] ?? '🏠';
}

function bloccoLotto(l: Listing, n: number, zona: ClusterKey, baseUrl: string): string {
  const area = areaSlugForScope(l.scope);
  const stella = nelTop(l) ? '⭐ ' : '';
  const testa = [
    `${n}. ${stella}${emojiLotto(l, zona)} *${esc(l.tipo_bene ?? 'Lotto')}*`,
    esc(dove(l)),
    `💶 ${l.valore_richiesto != null ? euro(l.valore_richiesto) : 'valore non indicato'}`,
    ...(dataIt(l.data_vendita) ? [`📅 asta ${dataIt(l.data_vendita)}`] : []),
    // The aste selezionate are chosen on it too.
    ...(l.scope === 'selezionate' && l.disponibilita ? [`🔑 ${esc(l.disponibilita)}`] : []),
  ].join(' · ');
  const righe = [testa];
  const procedura = vende(l);
  if (procedura) righe.push(`      ${procedura}`);
  righe.push(
    `      👉 <${baseUrl}/aste/${area}/lotto/${l.id}|Apri nell'app> · 🔗 <${l.link}|Annuncio PVP>`,
  );
  return righe.join('\n');
}

/** Packs sections into messages of at most MAX_CARATTERI_MESSAGGIO. */
function impacchetta(
  intestazione: string,
  sezioni: readonly { testa: string; blocchi: string[] }[],
  chiusura: string,
): string[] {
  const messaggi: string[] = [];
  let corrente = intestazione;
  const aggiungi = (pezzo: string, separatore: string) => {
    if (corrente && corrente.length + separatore.length + pezzo.length > MAX_CARATTERI_MESSAGGIO) {
      messaggi.push(corrente);
      corrente = pezzo;
    } else {
      corrente = corrente ? `${corrente}${separatore}${pezzo}` : pezzo;
    }
  };
  // A blank line between lots, two before a section: one reads at a glance.
  for (const s of sezioni) {
    aggiungi(s.testa, '\n\n\n');
    for (const b of s.blocchi) aggiungi(b, '\n\n');
  }
  aggiungi(chiusura, '\n\n\n');
  messaggi.push(corrente);
  return messaggi;
}

export interface TestoInput {
  tipo: TipoSettimanale;
  settimana: Settimana;
  sezioni: readonly Sezione[];
  /** Public origin of the dashboard, for the links. */
  baseUrl: string;
}

/** The message, as the texts to post in order. */
export function testoSettimana({ tipo, settimana, sezioni, baseUrl }: TestoInput): string[] {
  const immobili = tipo === 'immobili';
  const titolo = immobili ? '🏠 *Immobili' : '💼 *Crediti, partecipazioni, marchi e brevetti';
  const testata = `${titolo} — settimana ${periodo(settimana)}*`;
  const chiusura = immobili
    ? `📊 <${baseUrl}/aste/immobili|Apri Immobili> · <${baseUrl}/aste/selezionate|Apri Aste selezionate>`
    : `📊 <${baseUrl}/aste/crediti|Apri la dashboard>`;

  const piene = sezioni.filter((s) => s.lotti.length > 0);
  if (piene.length === 0) {
    return [`${testata}\nNessun nuovo lotto questa settimana.\n\n${chiusura}`];
  }

  const totale = sezioni.reduce((n, s) => n + s.lotti.length + s.altri, 0);
  const nuovi = `${totale} ${totale === 1 ? 'nuovo lotto' : 'nuovi lotti'} in settimana`;
  const intestazione = immobili
    ? `${testata}\n${nuovi} · i ${LOTTI_PER_ZONA} migliori per zona, prima i ⭐ top (da ${euro(SOGLIA_CITTA_EUR)} in su a ${NOMI_LUOGHI_TOP}), poi i più preziosi; e le aste selezionate, le ${LOTTI_PER_GRUPPO} più care per gruppo 👇`
    : `${testata}\n${nuovi} · i ${LOTTI_PER_GRUPPO} più cari per cluster 👇`;

  return impacchetta(
    intestazione,
    piene.map((s) => ({
      testa: `${EMOJI_ZONA[s.chiave]} *${esc(s.titolo)}*`,
      blocchi: [
        ...s.lotti.map((l, i) => bloccoLotto(l, i + 1, s.chiave, baseUrl)),
        ...(s.altri > 0
          ? [`_… e ${s.altri === 1 ? 'un altro' : `altri ${s.altri}`} nella dashboard_`]
          : []),
      ],
    })),
    chiusura,
  );
}
