// Repository — `sister_persone` (Part B, DATA_MODEL.md §21). A natural
// person searched on SISTER and what the cadastre lists for them. Generated
// ids: the codice fiscale is personal data and must stay out of URLs; it is
// unique all the same, checked inside the creating transaction.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  PersonaSisterSchema,
  type PersonaSister,
  type PersonaSisterInput,
  type RicercaNazionale,
  type RicercaProvincia,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'sister_persone';

/** How long a reservation holds: longer than one SISTER call can take (its
 *  timeout, which includes starting the service and logging in), short
 *  enough that a crashed request does not block the person for long. */
export const PRENOTAZIONE_MS = 5 * 60_000;

function parse(id: string, data: unknown): PersonaSister {
  return PersonaSisterSchema.parse({ ...(firestoreToPlain(data) as object), id });
}

export async function listAll(db: Firestore): Promise<PersonaSister[]> {
  const snap = await db.collection(COLLECTION).get();
  return snap.docs.map((d) => parse(d.id, d.data()));
}

export async function getById(db: Firestore, id: string): Promise<PersonaSister | null> {
  const snap = await db.collection(COLLECTION).doc(id).get();
  return snap.exists ? parse(id, snap.data()) : null;
}

/** Creates the person, or names the one that already has this code. */
export async function create(
  db: Firestore,
  input: PersonaSisterInput,
  by: string,
): Promise<{ creata: PersonaSister } | { esistente: string }> {
  const col = db.collection(COLLECTION);
  const ref = col.doc();
  const esito = await db.runTransaction(async (tx) => {
    const stessa = await tx.get(col.where('codice_fiscale', '==', input.codice_fiscale).limit(1));
    if (!stessa.empty) return { esistente: stessa.docs[0]!.id };
    tx.set(ref, {
      codice_fiscale: input.codice_fiscale,
      portafoglio: input.portafoglio,
      creata_at: FieldValue.serverTimestamp(),
      creata_by: by,
      modificata_at: null,
      modificata_by: null,
      ricerca_nazionale: null,
      province: {},
      in_corso: null,
      partecipazioni_auto: false,
    });
    return null;
  });
  if (esito) return esito;
  return { creata: parse(ref.id, (await ref.get()).data()) };
}

/** Null when the id is unknown. */
export async function aggiornaPortafoglio(
  db: Firestore,
  id: string,
  portafoglio: string,
  by: string,
): Promise<PersonaSister | null> {
  const ref = db.collection(COLLECTION).doc(id);
  if (!(await ref.get()).exists) return null;
  await ref.update({ portafoglio, modificata_at: FieldValue.serverTimestamp(), modificata_by: by });
  return parse(id, (await ref.get()).data());
}

/** The person as they were, or null when there was none. */
export async function elimina(db: Firestore, id: string): Promise<PersonaSister | null> {
  const ref = db.collection(COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    tx.delete(ref);
    return parse(id, snap.data());
  });
}

/** Reserves the person for one SISTER call. 'occupata' when another call
 *  holds a live reservation; 'assente' when the person is gone. */
export async function prenota(
  db: Firestore,
  id: string,
  by: string,
  adesso: Date = new Date(),
): Promise<'ok' | 'occupata' | 'assente'> {
  const ref = db.collection(COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 'assente';
    const attuale = parse(id, snap.data()).in_corso;
    if (attuale && adesso.getTime() - Date.parse(attuale.at) < PRENOTAZIONE_MS) return 'occupata';
    tx.update(ref, { in_corso: { at: adesso, by } });
    return 'ok';
  });
}

/** Releases the reservation; a person deleted meanwhile is left alone. */
export async function rilascia(db: Firestore, id: string): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(id)
    .update({ in_corso: null })
    .catch(() => undefined);
}

type Istante<T, K extends keyof T> = Omit<T, K> & { [P in K]: Date | string | null };

/** The nationwide lookup and the provinces it calls for, whole: a province
 *  the new lookup no longer finds must not linger. Releases the reservation. */
export async function salvaNazionale(
  db: Firestore,
  id: string,
  ricerca: Istante<RicercaNazionale, 'at'>,
  province: Record<string, Istante<RicercaProvincia, 'at'>>,
): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(id)
    .update({ ricerca_nazionale: ricerca, province, in_corso: null });
}

/** One province and register, replaced whole (a field-path update, so a
 *  stale key from an earlier fetch cannot survive). Releases the reservation. */
export async function salvaProvincia(
  db: Firestore,
  id: string,
  chiave: string,
  provincia: Istante<RicercaProvincia, 'at'>,
): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(id)
    .update({ [`province.${chiave}`]: provincia, in_corso: null });
}

/** Asks for the shareholdings by themselves (a file row with «S»). Never
 *  clears it: a later file without «S» must not undo a choice already made. */
export async function chiediPartecipazioniAuto(db: Firestore, id: string): Promise<void> {
  await db.collection(COLLECTION).doc(id).update({ partecipazioni_auto: true });
}
