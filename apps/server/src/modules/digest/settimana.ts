// The weekly Slack digest's work (DOMAIN_RULES.md §18), shared by the
// scraper's Monday call and the administrator's screen: the week's lots, the
// preview of each message, and its posting. The clock is a dependency, so a
// test can stand on any day of the week.
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  ListingSchema,
  areaSlugForScope,
  finestraSettimana,
  invioPrevisto,
  numeroEsperimento,
  periodoCoperto,
  ribassoDallaPrima,
  type Listing,
  type Settimana,
  type SlackLotto,
  type SlackMessaggio,
  type SlackSettimanaleDoc,
  type TipoSettimanale,
} from '@pvp/shared';
import { listingsRepo, slackSettimanaleRepo } from '../../repositories/index.js';
import { firestoreToPlain } from '../../repositories/convert.js';
import {
  scegliSettimana,
  scopesDi,
  sezioniCongelate,
  testoSettimana,
  type Sezione,
} from './compose.js';

/** Posts one message to the digest channel. */
export type InviaSlack = (testo: string) => Promise<void>;

export interface SettimanaDeps {
  db: Firestore;
  /** Null = no webhook configured: nothing can be posted. */
  invia: InviaSlack | null;
  baseUrl: string;
  ora: () => Date;
}

interface Logger {
  warn: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
}

/** The week's new lots of a message's scopes, still on sale. */
export async function lottiDellaSettimana(
  db: Firestore,
  tipo: TipoSettimanale,
  s: Settimana,
  log?: Logger,
): Promise<Listing[]> {
  const { da, a } = finestraSettimana(s);
  // A range on one field: the automatic index serves it.
  const snap = await db
    .collection('listings')
    .where('first_seen_at', '>=', Timestamp.fromDate(da))
    .where('first_seen_at', '<', Timestamp.fromDate(a))
    .get();
  const scopes = scopesDi(tipo);
  const out: Listing[] = [];
  for (const doc of snap.docs) {
    const l = ListingSchema.safeParse(firestoreToPlain(doc.data()));
    if (!l.success) {
      log?.warn({ id: doc.id }, 'slack settimanale: listing skipped, unexpected shape');
      continue;
    }
    if (scopes.includes(l.data.scope) && l.data.archived_at === null) out.push(l.data);
  }
  return out;
}

function lottoVista(l: Listing): SlackLotto {
  return {
    id: String(l.id),
    area: areaSlugForScope(l.scope),
    tipo_bene: l.tipo_bene,
    comune: l.comune,
    provincia: l.provincia,
    valore_richiesto: l.valore_richiesto,
    data_vendita: l.data_vendita,
    disponibilita: l.scope === 'corporate' ? null : l.disponibilita,
    tipo_procedura: l.tipo_procedura,
    tribunale: l.tribunale,
    esperimento: numeroEsperimento(l.aste_precedenti),
    ribasso: ribassoDallaPrima(l.valore_richiesto, l.aste_precedenti),
    link: l.link,
    archiviato: l.archived_at !== null,
  };
}

const congela = (sezioni: readonly Sezione[]) =>
  Object.fromEntries(
    sezioni.map((x) => [x.chiave, { ids: x.lotti.map((l) => String(l.id)), altri: x.altri }]),
  );

/** What the message is now: frozen if approved, else chosen afresh. */
export async function statoMessaggio(
  deps: SettimanaDeps,
  tipo: TipoSettimanale,
  s: Settimana,
  nomi: ReadonlyMap<string, string>,
  log?: Logger,
): Promise<{ doc: SlackSettimanaleDoc; vista: SlackMessaggio; sezioni: Sezione[] }> {
  const doc = await slackSettimanaleRepo.get(deps.db, tipo, s);
  const settimana = await lottiDellaSettimana(deps.db, tipo, s, log);
  const perId = new Map(settimana.map((l) => [String(l.id), l]));
  // Frozen or taken-out lots withdrawn since are no longer in the week's set.
  const mancanti = [
    ...doc.esclusi,
    ...Object.values(doc.approvato?.sezioni ?? {}).flatMap((x) => x.ids),
  ].filter((id) => !perId.has(id));
  for (const l of await listingsRepo.getByIds(deps.db, [...new Set(mancanti)])) {
    perId.set(String(l.id), l);
  }

  const sezioni = doc.approvato
    ? sezioniCongelate(tipo, doc.approvato.sezioni, perId)
    : scegliSettimana(tipo, settimana, new Set(doc.esclusi));
  // The preview also shows the approved lots withdrawn since, marked.
  const sezioniVista = doc.approvato
    ? sezioni.map((x) => ({
        ...x,
        lotti: (doc.approvato!.sezioni[x.chiave]?.ids ?? [])
          .map((id) => perId.get(id))
          .filter((l): l is Listing => l !== undefined),
      }))
    : sezioni;

  // By hand, an approved message may go whenever the administrator says.
  const inviabile = doc.approvato !== null && (doc.stato === 'approvato' || doc.stato === 'errore');
  // Frozen before its Thursday was over, it covers the days up to then.
  const periodo = periodoCoperto(s, doc.approvato ? new Date(doc.approvato.at) : deps.ora());
  const vista: SlackMessaggio = {
    tipo,
    stato: doc.stato,
    sezioni: sezioniVista
      .filter((x) => x.lotti.length > 0)
      .map((x) => ({
        chiave: x.chiave,
        titolo: x.titolo,
        lotti: x.lotti.map(lottoVista),
        altri: x.altri,
      })),
    esclusi: doc.esclusi
      .map((id) => perId.get(id))
      .filter((l): l is Listing => l !== undefined)
      .map(lottoVista),
    testo: testoSettimana({ tipo, settimana: periodo, sezioni, baseUrl: deps.baseUrl }),
    approvato_by_nome: doc.approvato ? (nomi.get(doc.approvato.by) ?? doc.approvato.by) : null,
    approvato_at: doc.approvato?.at ?? null,
    inviato_at: doc.inviato_at,
    errore: doc.errore,
    puo_inviare: inviabile && deps.invia !== null,
  };
  return { doc, vista, sezioni };
}

/** Freezes the message as it is now (the same choice the preview shows). */
export async function congelaMessaggio(
  deps: SettimanaDeps,
  tipo: TipoSettimanale,
  s: Settimana,
  by: string,
): Promise<slackSettimanaleRepo.Rifiuto | null> {
  const doc = await slackSettimanaleRepo.get(deps.db, tipo, s);
  const lotti = await lottiDellaSettimana(deps.db, tipo, s);
  const sezioni = scegliSettimana(tipo, lotti, new Set(doc.esclusi));
  return slackSettimanaleRepo.approva(deps.db, tipo, s, by, congela(sezioni), deps.ora());
}

export type EsitoInvio =
  | 'inviato'
  | 'gia_inviato'
  | 'in_corso'
  | 'non_approvato'
  | 'non_ancora'
  | 'non_configurato'
  | 'errore';

/** Posts an approved message, once. The Monday call never before its Monday
 *  09:00; an administrator by hand (`aMano`) whenever they choose. Every
 *  step is awaited: Cloud Run cuts work left after the response. */
export async function inviaMessaggio(
  deps: SettimanaDeps,
  tipo: TipoSettimanale,
  s: Settimana,
  log: Logger,
  { aMano = false }: { aMano?: boolean } = {},
): Promise<EsitoInvio> {
  if (!deps.invia) return 'non_configurato';
  if (!aMano && deps.ora() < invioPrevisto(s)) return 'non_ancora';
  const prenotazione = await slackSettimanaleRepo.prenotaInvio(deps.db, tipo, s);
  if (prenotazione.esito !== 'prenotato') return prenotazione.esito;
  const { approvato } = prenotazione.doc;

  let inviati = 0;
  try {
    const ids = Object.values(approvato!.sezioni).flatMap((x) => x.ids);
    const perId = new Map(
      (await listingsRepo.getByIds(deps.db, ids)).map((l) => [String(l.id), l] as const),
    );
    const sezioni = sezioniCongelate(tipo, approvato!.sezioni, perId);
    // In order, one after the other: Slack shows them as sent.
    const settimana = periodoCoperto(s, new Date(approvato!.at));
    for (const testo of testoSettimana({ tipo, settimana, sezioni, baseUrl: deps.baseUrl })) {
      await deps.invia(testo);
      inviati += 1;
    }
  } catch (err) {
    log.error({ err, tipo, dal: s.dal }, 'slack settimanale: posting failed');
    await slackSettimanaleRepo.concludiInvio(deps.db, tipo, s, {
      stato: 'errore',
      messaggi: inviati,
      errore: (err instanceof Error ? err.message : String(err)).slice(0, 200),
    });
    return 'errore';
  }
  await slackSettimanaleRepo.concludiInvio(deps.db, tipo, s, {
    stato: 'inviato',
    messaggi: inviati,
  });
  return 'inviato';
}
