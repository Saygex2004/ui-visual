// Repository — `slack_settimanale` (Part B, DATA_MODEL.md §24): one document
// per weekly Slack message and week. Every change is a transaction, so an
// administrator's edit and the Monday posting never cross: a message being
// posted or already posted can no longer change, and a change after the
// approval withdraws it.
import { FieldValue, Timestamp, type DocumentData, type Firestore } from 'firebase-admin/firestore';
import {
  SlackSettimanaleDocSchema,
  type Settimana,
  type SlackSettimanaleDoc,
  type TipoSettimanale,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'slack_settimanale';
/** A posting that never finished (the process died) may be retaken after this. */
const IN_INVIO_MAX_MS = 10 * 60 * 1000;

export function idDoc(tipo: TipoSettimanale, s: Settimana): string {
  return `${tipo}-${s.dal}`;
}

function vuoto(tipo: TipoSettimanale, s: Settimana): SlackSettimanaleDoc {
  return SlackSettimanaleDocSchema.parse({
    tipo,
    dal: s.dal,
    al: s.al,
    stato: 'da_approvare',
  });
}

function leggi(
  tipo: TipoSettimanale,
  s: Settimana,
  data: DocumentData | undefined,
): SlackSettimanaleDoc {
  return data ? SlackSettimanaleDocSchema.parse(firestoreToPlain(data)) : vuoto(tipo, s);
}

export async function get(
  db: Firestore,
  tipo: TipoSettimanale,
  s: Settimana,
): Promise<SlackSettimanaleDoc> {
  const snap = await db.collection(COLLECTION).doc(idDoc(tipo, s)).get();
  return leggi(tipo, s, snap.data());
}

/** Why a change was refused. */
export type Rifiuto = 'gia_inviato' | 'non_approvato';

const bloccato = (d: SlackSettimanaleDoc) => d.stato === 'in_invio' || d.stato === 'inviato';

/** Takes a lot out of the message, or puts it back. Withdraws the approval. */
export async function escludi(
  db: Firestore,
  tipo: TipoSettimanale,
  s: Settimana,
  listingId: string,
  fuori: boolean,
): Promise<Rifiuto | null> {
  const ref = db.collection(COLLECTION).doc(idDoc(tipo, s));
  return db.runTransaction(async (tx) => {
    const d = leggi(tipo, s, (await tx.get(ref)).data());
    if (bloccato(d)) return 'gia_inviato';
    const esclusi = d.esclusi.filter((id) => id !== listingId);
    if (fuori) esclusi.push(listingId);
    tx.set(
      ref,
      { tipo, dal: s.dal, al: s.al, stato: 'da_approvare', esclusi, approvato: null, errore: null },
      { merge: true },
    );
    return null;
  });
}

/** Freezes the message as shown: section key → its lots and how many more. */
export async function approva(
  db: Firestore,
  tipo: TipoSettimanale,
  s: Settimana,
  by: string,
  sezioni: Record<string, { ids: string[]; altri: number }>,
  /** The service's clock: what the message covers is counted from it. */
  at: Date,
): Promise<Rifiuto | null> {
  const ref = db.collection(COLLECTION).doc(idDoc(tipo, s));
  return db.runTransaction(async (tx) => {
    const d = leggi(tipo, s, (await tx.get(ref)).data());
    if (bloccato(d)) return 'gia_inviato';
    tx.set(
      ref,
      {
        tipo,
        dal: s.dal,
        al: s.al,
        stato: 'approvato',
        esclusi: d.esclusi,
        approvato: { by, at: Timestamp.fromDate(at), sezioni },
        errore: null,
      },
      { merge: true },
    );
    return null;
  });
}

export async function annulla(
  db: Firestore,
  tipo: TipoSettimanale,
  s: Settimana,
): Promise<Rifiuto | null> {
  const ref = db.collection(COLLECTION).doc(idDoc(tipo, s));
  return db.runTransaction(async (tx) => {
    const d = leggi(tipo, s, (await tx.get(ref)).data());
    if (bloccato(d)) return 'gia_inviato';
    if (d.stato !== 'approvato' && d.stato !== 'errore') return 'non_approvato';
    tx.set(ref, { stato: 'da_approvare', approvato: null, errore: null }, { merge: true });
    return null;
  });
}

export type Prenotazione =
  | { esito: 'prenotato'; doc: SlackSettimanaleDoc }
  | { esito: 'gia_inviato' | 'in_corso' | 'non_approvato' };

/** Reserves an approved message for posting, once: an approved message, or
 *  one whose posting failed (Slack refused), or one whose posting never
 *  finished long ago. */
export async function prenotaInvio(
  db: Firestore,
  tipo: TipoSettimanale,
  s: Settimana,
): Promise<Prenotazione> {
  const ref = db.collection(COLLECTION).doc(idDoc(tipo, s));
  return db.runTransaction(async (tx) => {
    const d = leggi(tipo, s, (await tx.get(ref)).data());
    if (d.stato === 'inviato') return { esito: 'gia_inviato' };
    if (d.stato === 'in_invio') {
      const at = d.at ? Date.parse(d.at) : 0;
      if (Date.now() - at < IN_INVIO_MAX_MS) return { esito: 'in_corso' };
    }
    if (!d.approvato) return { esito: 'non_approvato' };
    tx.set(ref, { stato: 'in_invio', at: FieldValue.serverTimestamp() }, { merge: true });
    return { esito: 'prenotato', doc: d };
  });
}

export async function concludiInvio(
  db: Firestore,
  tipo: TipoSettimanale,
  s: Settimana,
  esito: { stato: 'inviato' | 'errore'; messaggi: number; errore?: string },
): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(idDoc(tipo, s))
    .set(
      {
        stato: esito.stato,
        messaggi: esito.messaggi,
        errore: esito.errore ?? null,
        at: FieldValue.serverTimestamp(),
        ...(esito.stato === 'inviato' ? { inviato_at: FieldValue.serverTimestamp() } : {}),
      },
      { merge: true },
    );
}
