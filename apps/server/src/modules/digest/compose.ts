// The daily Slack digest's text (DOMAIN_RULES.md §18). Pure: no network, no
// clock, no config — what the channel receives is assertable in a unit test.
//
// One digest per update of a scope, built from the lots that update saw for
// the first time:
//   - immobili: LOTTI_PER_ZONA lots per zone (cluster) — first its TOP lots
//     (in the chosen places, worth at least SOGLIA_TOP_EUR; Napoli in the Red
//     Zone, Roma and Milano in the Blue Chip), marked ⭐, then its other new
//     lots, highest value first, up to three;
//   - crediti (corporate): every new lot, cluster by cluster;
//   - a zone with nothing new is left out.
// Each lot: what and where, value, sale date, which procedure sells it, and
// two links — its scheda in the app and the PVP announcement; a blank line
// between lots (owner's call, 2026-11-18: shorter, airier).
import {
  CREDITS_CLUSTERS,
  REAL_ESTATE_CLUSTERS,
  areaSlugForScope,
  classifyListing,
  famigliaLottoEstesa,
  type ClusterKey,
  type Listing,
  type Scope,
} from '@pvp/shared';

/** The top lots: the places, and the value from which a lot there counts. */
export const SOGLIA_TOP_EUR = 200_000;
export const LOTTI_PER_ZONA = 3;

/** A province matches by name as PVP writes it (South Tyrol's is
 *  «Bolzano/Bozen»); a town alone also needs its province, so that a
 *  namesake elsewhere does not slip in. */
const LUOGHI_TOP: readonly { provincia: readonly string[]; comune?: string }[] = [
  { provincia: ['roma'] },
  { provincia: ['milano'] },
  { provincia: ['venezia'] },
  { provincia: ['trento'] },
  { provincia: ['bolzano/bozen', 'bolzano'] },
  { provincia: ['aosta'] },
  { provincia: ['napoli'], comune: 'napoli' },
  { provincia: ['torino'], comune: 'torino' },
];
const NOMI_TOP =
  'Roma, Milano, Venezia, Trento, Bolzano e Aosta con le province, Napoli e Torino città';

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

export interface DigestInput {
  scope: Scope;
  /** When the update started: names the day. */
  quando: Date;
  /** The lots the update saw for the first time. */
  lotti: readonly Listing[];
  /** Public origin of the dashboard, for the links. */
  baseUrl: string;
}

/** Slack mrkdwn reserves exactly these three. */
function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

const euro = (v: number) =>
  `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 }).format(v)} €`;

function giorno(d: Date): string {
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

function dataIso(iso: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

export function nelTop(l: Listing): boolean {
  if (l.scope !== 'immobili' || (l.valore_richiesto ?? 0) < SOGLIA_TOP_EUR) return false;
  const provincia = norm(l.provincia);
  return LUOGHI_TOP.some(
    (p) => p.provincia.includes(provincia) && (!p.comune || norm(l.comune) === p.comune),
  );
}

/** Highest value first; a lot without a value last. */
const perValore = (a: Listing, b: Listing) =>
  (b.valore_richiesto ?? -1) - (a.valore_richiesto ?? -1);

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

function bloccoLotto(l: Listing, n: number, emoji: string, baseUrl: string): string {
  const area = areaSlugForScope(l.scope);
  const stella = nelTop(l) ? '⭐ ' : '';
  const testa = [
    `${n}. ${stella}${emoji} *${esc(l.tipo_bene ?? 'Lotto')}*`,
    esc(dove(l)),
    `💶 ${l.valore_richiesto != null ? euro(l.valore_richiesto) : 'valore non indicato'}`,
    ...(dataIso(l.data_vendita) ? [`📅 asta ${dataIso(l.data_vendita)}`] : []),
  ].join(' · ');
  const righe = [testa];
  const procedura = vende(l);
  if (procedura) righe.push(`      ${procedura}`);
  righe.push(
    `      👉 <${baseUrl}/aste/${area}/lotto/${l.id}|Apri nell'app> · 🔗 <${l.link}|Annuncio PVP>`,
  );
  return righe.join('\n');
}

function emojiLotto(l: Listing, zona: ClusterKey): string {
  if (l.scope !== 'immobili') return EMOJI_ZONA[zona];
  return EMOJI_BENE.find(([re]) => re.test(l.tipo_bene ?? ''))?.[1] ?? '🏠';
}

interface Sezione {
  testa: string;
  blocchi: string[];
}

/** Packs sections into messages of at most MAX_CARATTERI_MESSAGGIO. */
function impacchetta(
  intestazione: string,
  sezioni: readonly Sezione[],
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
  // A blank line between lots, two before a zone: one reads at a glance.
  for (const s of sezioni) {
    aggiungi(s.testa, '\n\n\n');
    for (const b of s.blocchi) aggiungi(b, '\n\n');
  }
  aggiungi(chiusura, '\n\n\n');
  messaggi.push(corrente);
  return messaggi;
}

/** The digest of one update, as the messages to post in order. */
export function componiDigest({ scope, quando, lotti, baseUrl }: DigestInput): string[] {
  const immobili = scope === 'immobili';
  const area = areaSlugForScope(scope);
  const visibili = lotti.map((l) => ({ l, c: classifyListing(l) })).filter(({ c }) => !c.excluded);
  const titolo = immobili ? '🏠 *Immobili' : '💼 *Crediti, partecipazioni, marchi e brevetti';
  const giornata = `${titolo} — aggiornamento del ${giorno(quando)}*`;
  const chiusura = `📊 <${baseUrl}/aste/${area}|Apri la dashboard>`;

  if (visibili.length === 0) {
    return [`${giornata}\nNessun nuovo lotto in questo aggiornamento.\n\n${chiusura}`];
  }

  const sezioni: Sezione[] = [];
  const zone = immobili ? REAL_ESTATE_CLUSTERS : CREDITS_CLUSTERS;
  for (const zona of zone) {
    const tutti = visibili.filter(({ c }) => c.clusterKey === zona.key);
    const perValoreDi = (a: (typeof tutti)[number], b: (typeof tutti)[number]) =>
      perValore(a.l, b.l);
    // Immobili: the top lots first, then the most valuable, three in all;
    // crediti: every new lot.
    const scelti = immobili
      ? [
          ...tutti.filter(({ l }) => nelTop(l)).sort(perValoreDi),
          ...tutti.filter(({ l }) => !nelTop(l)).sort(perValoreDi),
        ].slice(0, LOTTI_PER_ZONA)
      : [...tutti].sort(perValoreDi);
    if (scelti.length === 0) continue;
    sezioni.push({
      testa: `${EMOJI_ZONA[zona.key]} *${esc(zona.name)}*`,
      blocchi: scelti.map(({ l }, i) => bloccoLotto(l, i + 1, emojiLotto(l, zona.key), baseUrl)),
    });
  }

  const nuovi = `${visibili.length} ${visibili.length === 1 ? 'nuovo lotto' : 'nuovi lotti'}`;
  const intestazione = immobili
    ? `${giornata}\n${nuovi} · i ${LOTTI_PER_ZONA} migliori per zona: prima i ⭐ top (da ${euro(SOGLIA_TOP_EUR)} in su a ${NOMI_TOP}), poi i più preziosi 👇`
    : `${giornata}\n${nuovi} 👇`;
  return impacchetta(intestazione, sezioni, chiusura);
}
