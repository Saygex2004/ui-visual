// Repository — `sister_partecipazioni` (Part B, DATA_MODEL.md §22). A
// person's shareholdings from InfoCamere, one document per person of the
// "Ricerche Sister" view, keyed by the person id. Absent = nobody asked.
import type { Firestore } from 'firebase-admin/firestore';
import {
  PartecipazioniSisterSchema,
  type DocumentoPartecipazioni,
  type PartecipazioniSister,
  type RicercaPartecipazioni,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'sister_partecipazioni';

/** How long a reservation holds: longer than one AIWS call can take. */
export const PRENOTAZIONE_MS = 2 * 60_000;

function vuota(personaId: string): PartecipazioniSister {
  return { persona_id: personaId, ricerca: null, documento: null, in_corso: null };
}

function parse(id: string, data: unknown): PartecipazioniSister {
  return PartecipazioniSisterSchema.parse({
    ...(firestoreToPlain(data) as object),
    persona_id: id,
  });
}

export async function get(db: Firestore, personaId: string): Promise<PartecipazioniSister> {
  const snap = await db.collection(COLLECTION).doc(personaId).get();
  return snap.exists ? parse(personaId, snap.data()) : vuota(personaId);
}

/** Reserves the person for one paid call. False when another call holds a
 *  live reservation — the caller must not spend. */
export async function prenota(
  db: Firestore,
  personaId: string,
  by: string,
  adesso: Date = new Date(),
): Promise<boolean> {
  const ref = db.collection(COLLECTION).doc(personaId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const attuale = snap.exists ? parse(personaId, snap.data()).in_corso : null;
    if (attuale && adesso.getTime() - Date.parse(attuale.at) < PRENOTAZIONE_MS) return false;
    tx.set(ref, { in_corso: { at: adesso, by } }, { merge: true });
    return true;
  });
}

export async function rilascia(db: Firestore, personaId: string): Promise<void> {
  await db.collection(COLLECTION).doc(personaId).set({ in_corso: null }, { merge: true });
}

type Istanti<T, K extends keyof T> = Omit<T, K> & { [P in K]: Date | string | null };

/** The lookup, whole. A new lookup also drops a PDF that failed, so the
 *  scheda offers to ask again. Releases the reservation. */
export async function salvaRicerca(
  db: Firestore,
  personaId: string,
  ricerca: Istanti<RicercaPartecipazioni, 'at'>,
): Promise<void> {
  const attuale = await get(db, personaId);
  await db
    .collection(COLLECTION)
    .doc(personaId)
    .set(
      {
        ricerca,
        in_corso: null,
        ...(attuale.documento?.stato === 'errore' ? { documento: null } : {}),
      },
      { merge: true },
    );
}

/** The PDF entry, whole (set+merge would keep stale keys inside it).
 *  Releases the reservation when asked. */
export async function salvaDocumento(
  db: Firestore,
  personaId: string,
  documento: Istanti<DocumentoPartecipazioni, 'richiesto_at' | 'controllato_at' | 'pronto_at'>,
  opts: { rilascia?: boolean } = {},
): Promise<void> {
  const ref = db.collection(COLLECTION).doc(personaId);
  if (!(await ref.get()).exists) await ref.set({ documento: null }, { merge: true });
  await ref.update({ documento, ...(opts.rilascia ? { in_corso: null } : {}) });
}

/** Removes the record; the stored PDF's path, if any, so the caller can
 *  delete the file too. */
export async function elimina(db: Firestore, personaId: string): Promise<string | null> {
  const ref = db.collection(COLLECTION).doc(personaId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const percorso = parse(personaId, snap.data()).documento?.storage_path ?? null;
  await ref.delete();
  return percorso;
}
