// Repository — `procedure_relazioni` (Part B, DATA_MODEL.md §20). The curator's
// report fetched from InfoCamere, one document per procedure, keyed by the
// procedure id. Absent = nobody has looked it up.
import type { Firestore } from 'firebase-admin/firestore';
import {
  RelazioneCuratoreSchema,
  type DocumentoRelazione,
  type RelazioneCuratore,
  type RicercaRelazione,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'procedure_relazioni';

/** How long a reservation holds: longer than one AIWS call can take (its
 *  timeout), short enough that a crashed request does not block for long. */
export const PRENOTAZIONE_MS = 2 * 60_000;

function vuota(proceduraId: string): RelazioneCuratore {
  return { procedura_id: proceduraId, ricerca: null, documenti: {}, in_corso: null };
}

function parse(id: string, data: unknown): RelazioneCuratore {
  return RelazioneCuratoreSchema.parse({ ...(firestoreToPlain(data) as object), procedura_id: id });
}

export async function get(db: Firestore, proceduraId: string): Promise<RelazioneCuratore> {
  const snap = await db.collection(COLLECTION).doc(proceduraId).get();
  return snap.exists ? parse(proceduraId, snap.data()) : vuota(proceduraId);
}

/** Reserves the procedure for one paid call. False when another call holds a
 *  live reservation — the caller must not spend. */
export async function prenota(
  db: Firestore,
  proceduraId: string,
  by: string,
  adesso: Date = new Date(),
): Promise<boolean> {
  const ref = db.collection(COLLECTION).doc(proceduraId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const attuale = snap.exists ? parse(proceduraId, snap.data()).in_corso : null;
    if (attuale && adesso.getTime() - Date.parse(attuale.at) < PRENOTAZIONE_MS) return false;
    tx.set(ref, { in_corso: { at: adesso, by } }, { merge: true });
    return true;
  });
}

export async function rilascia(db: Firestore, proceduraId: string): Promise<void> {
  await db.collection(COLLECTION).doc(proceduraId).set({ in_corso: null }, { merge: true });
}

export async function salvaRicerca(
  db: Firestore,
  proceduraId: string,
  ricerca: Omit<RicercaRelazione, 'at'> & { at: Date },
): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(proceduraId)
    .set({ ricerca, in_corso: null }, { merge: true });
}

type DocumentoDaScrivere = Omit<
  DocumentoRelazione,
  'richiesto_at' | 'controllato_at' | 'pronto_at'
> & {
  richiesto_at: Date | string;
  controllato_at: Date | string | null;
  pronto_at: Date | string | null;
};

/** Writes one document entry whole; releases the reservation when asked. */
export async function salvaDocumento(
  db: Firestore,
  proceduraId: string,
  documento: DocumentoDaScrivere,
  opts: { rilascia?: boolean } = {},
): Promise<void> {
  const ref = db.collection(COLLECTION).doc(proceduraId);
  // update() with a field path replaces just this entry of the map; set+merge
  // would merge INTO the entry and keep stale keys from an earlier attempt.
  const snap = await ref.get();
  if (!snap.exists) await ref.set({ documenti: {} }, { merge: true });
  await ref.update({
    [`documenti.${documento.kdoc}`]: documento,
    ...(opts.rilascia ? { in_corso: null } : {}),
  });
}
