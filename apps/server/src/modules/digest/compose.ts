// The daily Slack digest's text (DOMAIN_RULES.md §18). Pure: no network, no
// clock, no config — what the channel receives is assertable in a unit test.
//
// One digest per update of a scope, built from the lots that update saw for
// the first time:
//   - immobili: «⭐ Top» first — every new lot in the chosen places worth at
//     least SOGLIA_TOP_EUR, highest value first — then each zone (cluster)
//     with its LOTTI_PER_ZONA most valuable new lots not already in the Top;
//   - crediti (corporate): every new lot, cluster by cluster;
//   - a zone with nothing new is left out.
// Each lot: what and where, value, sale date, which procedure sells it, and
// two links — its scheda in the app and the PVP announcement.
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

/** «⭐ Top»: the places, and the value from which a lot there counts. */
export const SOGLIA_TOP_EUR = 200_000;
export const LOTTI_PER_ZONA = 5;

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
const NOMI_TOP = 'Roma, Milano, Venezia, Trento, Bolzano, Aosta, Napoli città, Torino città';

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
  [/albergh|hotel|struttura ricettiva/i, '🏨'],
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
  const testa = [
    `${n}. ${emoji} *${esc(l.tipo_bene ?? 'Lotto')}*`,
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
  coda?: string;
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
  for (const s of sezioni) {
    aggiungi(s.testa, '\n\n');
    for (const b of s.blocchi) aggiungi(b, '\n');
    if (s.coda) aggiungi(s.coda, '\n');
  }
  aggiungi(chiusura, '\n\n');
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
  const nelTopIds = new Set<number>();
  if (immobili) {
    const top = visibili.filter(({ l }) => nelTop(l)).sort((a, b) => perValore(a.l, b.l));
    for (const { l } of top) nelTopIds.add(l.id);
    if (top.length > 0) {
      sezioni.push({
        testa: `⭐ *Top — ${NOMI_TOP}* · ${top.length} da ${euro(SOGLIA_TOP_EUR)} in su`,
        blocchi: top.map(({ l, c }, i) =>
          bloccoLotto(l, i + 1, emojiLotto(l, c.clusterKey), baseUrl),
        ),
      });
    }
  }

  const zone = immobili ? REAL_ESTATE_CLUSTERS : CREDITS_CLUSTERS;
  for (const zona of zone) {
    const tutti = visibili.filter(({ c }) => c.clusterKey === zona.key);
    const resto = tutti.filter(({ l }) => !nelTopIds.has(l.id)).sort((a, b) => perValore(a.l, b.l));
    if (resto.length === 0) continue;
    const mostrati = immobili ? resto.slice(0, LOTTI_PER_ZONA) : resto;
    const altri = resto.length - mostrati.length;
    sezioni.push({
      testa: `${EMOJI_ZONA[zona.key]} *${esc(zona.name)}* · ${tutti.length} ${tutti.length === 1 ? 'nuovo' : 'nuovi'}`,
      blocchi: mostrati.map(({ l }, i) => bloccoLotto(l, i + 1, emojiLotto(l, zona.key), baseUrl)),
      coda:
        altri > 0
          ? `      …e altri ${altri}: <${baseUrl}/aste/${area}?cluster=${zona.number}|vedi la zona nell'app>`
          : undefined,
    });
  }

  const intestazione = `${giornata}\n${visibili.length} ${
    visibili.length === 1 ? 'nuovo lotto' : 'nuovi lotti'
  }${immobili ? ' · prima il Top, poi i migliori per zona' : ''} 👇`;
  return impacchetta(intestazione, sezioni, chiusura);
}
