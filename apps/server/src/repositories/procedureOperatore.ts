// Repository — `procedure_operatore` (Part B, DATA_MODEL.md §19). Procedures
// an operator entered by hand. Generated document ids: the same procedure
// number can legitimately exist in two courts, so it is not an identity.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  ProceduraOperatoreSchema,
  type ProceduraOperatore,
  type ProceduraOperatoreInput,
  type ProceduraOperatorePatch,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'procedure_operatore';

function parse(id: string, data: unknown): ProceduraOperatore {
  return ProceduraOperatoreSchema.parse({ ...(firestoreToPlain(data) as object), id });
}

export async function listAll(db: Firestore): Promise<ProceduraOperatore[]> {
  const snap = await db.collection(COLLECTION).get();
  return snap.docs.map((d) => parse(d.id, d.data()));
}

export async function getById(db: Firestore, id: string): Promise<ProceduraOperatore | null> {
  const snap = await db.collection(COLLECTION).doc(id).get();
  return snap.exists ? parse(id, snap.data()) : null;
}

export async function create(
  db: Firestore,
  input: ProceduraOperatoreInput,
  createdBy: string,
): Promise<ProceduraOperatore> {
  const ref = db.collection(COLLECTION).doc();
  await ref.set({
    ...input,
    created_at: FieldValue.serverTimestamp(),
    created_by: createdBy,
    updated_at: null,
    updated_by: null,
  });
  return parse(ref.id, (await ref.get()).data());
}

/** Null when the id is unknown. `update()`, not `set()`: patching a record
 *  someone just deleted must fail rather than bring it back half-filled. */
export async function patch(
  db: Firestore,
  id: string,
  changes: ProceduraOperatorePatch,
  updatedBy: string,
): Promise<ProceduraOperatore | null> {
  const ref = db.collection(COLLECTION).doc(id);
  if (!(await ref.get()).exists) return null;
  const defined = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
  await ref.update({
    ...defined,
    updated_at: FieldValue.serverTimestamp(),
    updated_by: updatedBy,
  });
  return parse(id, (await ref.get()).data());
}

export async function remove(db: Firestore, id: string): Promise<boolean> {
  const ref = db.collection(COLLECTION).doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.delete();
  return true;
}
