// The weekly Slack digest's choice and text (DOMAIN_RULES.md §18). Pure: no
// network, no clock, no config — what the channel receives is assertable in
// a unit test, and the administrator's preview is built by the very same
// functions, so what they approve is what goes out.
//
// Two messages a week, built from the lots first seen that week:
//   - Immobili: no zones (owner's call, 2026-12-02) — two groups, each the
//     LOTTI_PER_GRUPPO most valuable lots of every kind of procedure, from
//     both real-estate areas: «Grandi città» (from SOGLIA_CITTA_EUR in the
//     listed places) and «Occupati» (from SOGLIA_OCCUPATI_EUR, anywhere,
//     occupied according to PVP and never without title);
//   - Crediti: the LOTTI_PER_GRUPPO most valuable of each cluster.
// A section with nothing new is left out; one with more says how many more.
// Each lot: what and where, value, sale date, occupancy, which procedure
// sells it, and two links — its scheda in the app and the PVP announcement;
// a blank line between lots (owner's call, 2026-11-18: shorter, airier).
import {
  CREDITS_CLUSTERS,
  NOMI_LUOGHI_TOP,
  SELEZIONATE_CLUSTERS,
  SOGLIA_CITTA_EUR,
  SOGLIA_OCCUPATI_EUR,
  areaSlugForScope,
  classifyListing,
  famigliaLottoEstesa,
  nelleGrandiCitta,
  numeroEsperimento,
  ribassoDallaPrima,
  type ClusterKey,
  type Listing,
  type SelezionateClusterKey,
  type Settimana,
  type TipoSettimanale,
} from '@pvp/shared';

export const LOTTI_PER_GRUPPO = 10;

/** Slack keeps a message readable up to about 4000 characters; a digest
 *  longer than this goes out as several messages, never splitting a lot. */
export const MAX_CARATTERI_MESSAGGIO = 3500;

const EMOJI_ZONA: Partial<Record<ClusterKey, string>> = {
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

/**
 * Which group of the Immobili message a real-estate lot belongs to, whatever
 * its procedure. An «asta selezionata» was kept by one of the two rules
 * already (DOMAIN_RULES.md §2.1); an Immobili lot is measured by the same
 * ones — «Occupato» as the dashboard stores it, so a lot only partly
 * occupied does not count. A lot in both groups is a Grandi città lot.
 */
export function gruppoSlack(l: Listing): SelezionateClusterKey | null {
  if (l.scope === 'corporate') return null;
  if (nelleGrandiCitta(l)) return 'grandi_citta';
  if (l.scope === 'selezionate') return 'occupati';
  return (l.valore_richiesto ?? 0) >= SOGLIA_OCCUPATI_EUR && l.disponibilita === 'Occupato'
    ? 'occupati'
    : null;
}

/** One section of a message: a group of the Immobili message, or a credits
 *  cluster. */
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
  (b.valore_richiesto ?? -1) - (a.valore_richiesto ?? -1) ||
  a.id.localeCompare(b.id, 'en', { numeric: true });

interface Definizione {
  chiave: ClusterKey;
  titolo: string;
  prende: (l: Listing) => boolean;
}

/** The sections of a message and their order. */
function definizioni(tipo: TipoSettimanale): Definizione[] {
  if (tipo === 'crediti') {
    return CREDITS_CLUSTERS.map((c) => ({
      chiave: c.key,
      titolo: c.name,
      prende: (l) => l.scope === 'corporate' && classifyListing(l).clusterKey === c.key,
    }));
  }
  // The PVP's lots only: entimorali.it's group (DOMAIN_RULES.md §2.3) stays
  // out of the message, like the notaries' notices.
  return SELEZIONATE_CLUSTERS.filter((c) => c.key !== 'enti_morali').map((c) => ({
    chiave: c.key,
    titolo: c.name,
    prende: (l) => gruppoSlack(l) === c.key,
  }));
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
  const visibili = lotti.filter((l) => !esclusi.has(String(l.id)));
  return definizioni(tipo).map((d) => {
    const ordinati = visibili.filter(d.prende).sort(perValore);
    const scelti = ordinati.slice(0, LOTTI_PER_GRUPPO);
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
  if (l.scope === 'corporate') return EMOJI_ZONA[zona] ?? '💼';
  return EMOJI_BENE.find(([re]) => re.test(l.tipo_bene ?? ''))?.[1] ?? '🏠';
}

/** «3ª » when the lot already went to auction unsold (DOMAIN_RULES.md §14). */
function quale(l: Listing): string {
  const n = numeroEsperimento(l.aste_precedenti);
  return n >= 2 ? `${n}ª ` : '';
}

/** « (−27% dalla prima)» when the price came down since the first auction. */
function ribasso(l: Listing): string {
  const r = ribassoDallaPrima(l.valore_richiesto, l.aste_precedenti);
  return r != null && r > 0 ? ` (−${Math.round(r * 100)}% dalla prima)` : '';
}

function bloccoLotto(l: Listing, n: number, zona: ClusterKey, baseUrl: string): string {
  const area = areaSlugForScope(l.scope);
  const testa = [
    `${n}. ${emojiLotto(l, zona)} *${esc(l.tipo_bene ?? 'Lotto')}*`,
    esc(dove(l)),
    `💶 ${l.valore_richiesto != null ? euro(l.valore_richiesto) : 'valore non indicato'}`,
    ...(dataIt(l.data_vendita)
      ? [`📅 ${quale(l)}asta ${dataIt(l.data_vendita)}${ribasso(l)}`]
      : []),
    // Real estate: the occupancy, one of the groups' own criteria.
    ...(l.scope !== 'corporate' && l.disponibilita && l.disponibilita !== 'Non specificato'
      ? [`🔑 ${esc(l.disponibilita)}`]
      : []),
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
  const intestazione = immobili
    ? `${testata}\n${totale} ${totale === 1 ? 'asta nuova' : 'aste nuove'} in settimana nei criteri, di ogni tipo di procedura · le ${LOTTI_PER_GRUPPO} più care da ${euro(SOGLIA_CITTA_EUR)} in su a ${NOMI_LUOGHI_TOP}, e le ${LOTTI_PER_GRUPPO} più care occupate da ${euro(SOGLIA_OCCUPATI_EUR)} in su in tutta Italia 👇`
    : `${testata}\n${totale} ${totale === 1 ? 'nuovo lotto' : 'nuovi lotti'} in settimana · i ${LOTTI_PER_GRUPPO} più cari per cluster 👇`;

  return impacchetta(
    intestazione,
    piene.map((s) => ({
      testa: `${EMOJI_ZONA[s.chiave] ?? '•'} *${esc(s.titolo)}*`,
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
