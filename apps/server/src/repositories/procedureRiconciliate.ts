// Repository — `procedure_riconciliate` (Part B, DATA_MODEL.md §19). One
// document per hand entry reconciled into a Fallco procedure, keyed by the
// entry's id: what its id became, and whose history the Fallco procedure's
// timeline also reads.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ProceduraRiconciliataSchema, type ProceduraRiconciliata } from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'procedure_riconciliate';

function parse(id: string, data: unknown): ProceduraRiconciliata {
  return ProceduraRiconciliataSchema.parse({ ...(firestoreToPlain(data) as object), id });
}

export async function getById(db: Firestore, id: string): Promise<ProceduraRiconciliata | null> {
  const snap = await db.collection(COLLECTION).doc(id).get();
  return snap.exists ? parse(id, snap.data()) : null;
}

/** The hand entries reconciled into one Fallco procedure. */
export async function perProcedura(
  db: Firestore,
  proceduraId: string,
): Promise<ProceduraRiconciliata[]> {
  const snap = await db.collection(COLLECTION).where('procedura_id', '==', proceduraId).get();
  return snap.docs.map((d) => parse(d.id, d.data()));
}

export async function registra(
  db: Firestore,
  { id, ...dati }: Omit<ProceduraRiconciliata, 'riconciliata_at'>,
): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(id)
    .set({ ...dati, riconciliata_at: FieldValue.serverTimestamp() });
}
