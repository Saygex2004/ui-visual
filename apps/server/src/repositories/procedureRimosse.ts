// Repository — `procedure_rimosse` (Part B, DATA_MODEL.md §19). The Fallco
// procedures an administrator removed from the view, one document each, keyed
// by the procedure id. Deleting the document puts the procedure back.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ProceduraRimossaSchema, type ProceduraRimossa } from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'procedure_rimosse';

function parse(id: string, data: unknown): ProceduraRimossa {
  return ProceduraRimossaSchema.parse({ ...(firestoreToPlain(data) as object), id });
}

export async function listAll(db: Firestore): Promise<ProceduraRimossa[]> {
  const snap = await db.collection(COLLECTION).get();
  return snap.docs.map((d) => parse(d.id, d.data()));
}

export async function getById(db: Firestore, id: string): Promise<ProceduraRimossa | null> {
  const snap = await db.collection(COLLECTION).doc(id).get();
  return snap.exists ? parse(id, snap.data()) : null;
}

export async function aggiungi(
  db: Firestore,
  { id, ...dati }: Omit<ProceduraRimossa, 'rimossa_at'>,
): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(id)
    .set({ ...dati, rimossa_at: FieldValue.serverTimestamp() });
}

export async function togli(db: Firestore, id: string): Promise<void> {
  await db.collection(COLLECTION).doc(id).delete();
}
