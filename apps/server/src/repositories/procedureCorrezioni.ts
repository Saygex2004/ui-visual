// Repository — `procedure_correzioni` (Part B, DATA_MODEL.md §19). A Fallco
// procedure's codice fiscale corrected by hand, one document each, keyed by
// the procedure id. It lives beside the Part A document, which every import
// rewrites whole; deleting it goes back to Fallco's code.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ProceduraCorrezioneSchema, type ProceduraCorrezione } from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'procedure_correzioni';

function parse(id: string, data: unknown): ProceduraCorrezione {
  return ProceduraCorrezioneSchema.parse({ ...(firestoreToPlain(data) as object), id });
}

/** Procedure id → corrected code. A few documents at most. */
export async function listAll(db: Firestore): Promise<Map<string, string>> {
  const snap = await db.collection(COLLECTION).get();
  return new Map(snap.docs.map((d) => [d.id, parse(d.id, d.data()).codice_fiscale]));
}

export async function get(db: Firestore, id: string): Promise<ProceduraCorrezione | null> {
  const snap = await db.collection(COLLECTION).doc(id).get();
  return snap.exists ? parse(id, snap.data()) : null;
}

export async function imposta(
  db: Firestore,
  id: string,
  codiceFiscale: string,
  by: string,
): Promise<void> {
  await db.collection(COLLECTION).doc(id).set({
    codice_fiscale: codiceFiscale,
    updated_at: FieldValue.serverTimestamp(),
    updated_by: by,
  });
}

export async function togli(db: Firestore, id: string): Promise<void> {
  await db.collection(COLLECTION).doc(id).delete();
}
