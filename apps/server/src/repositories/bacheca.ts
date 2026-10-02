// Repository — `bacheca` (Part B). Announcements and changelog entries,
// newest first. Sorted in memory rather than by the query: filtering on `tipo`
// and ordering on `created_at` would need a composite index, and this
// collection stays in the tens of documents.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  BachecaVoceSchema,
  type BachecaInput,
  type BachecaVoce,
  type TipoBacheca,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'bacheca';

function parse(id: string, data: unknown): BachecaVoce {
  return BachecaVoceSchema.parse({ ...(firestoreToPlain(data) as object), id });
}

export async function listByTipo(db: Firestore, tipo: TipoBacheca): Promise<BachecaVoce[]> {
  const snap = await db.collection(COLLECTION).where('tipo', '==', tipo).get();
  return snap.docs
    .map((d) => parse(d.id, d.data()))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function create(
  db: Firestore,
  tipo: TipoBacheca,
  input: BachecaInput,
  createdBy: string,
): Promise<BachecaVoce> {
  const ref = db.collection(COLLECTION).doc();
  await ref.set({
    ...input,
    tipo,
    created_at: FieldValue.serverTimestamp(),
    created_by: createdBy,
    updated_at: null,
    updated_by: null,
  });
  const fresh = await ref.get();
  return parse(ref.id, fresh.data());
}

/** Null when the id is unknown or belongs to the other list, so a changelog
 *  entry cannot be edited through the announcements URL. */
export async function update(
  db: Firestore,
  tipo: TipoBacheca,
  id: string,
  input: BachecaInput,
  updatedBy: string,
): Promise<BachecaVoce | null> {
  const ref = db.collection(COLLECTION).doc(id);
  const before = await ref.get();
  if (!before.exists || before.get('tipo') !== tipo) return null;
  await ref.update({
    ...input,
    updated_at: FieldValue.serverTimestamp(),
    updated_by: updatedBy,
  });
  const fresh = await ref.get();
  return parse(id, fresh.data());
}

export async function remove(db: Firestore, tipo: TipoBacheca, id: string): Promise<boolean> {
  const ref = db.collection(COLLECTION).doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.get('tipo') !== tipo) return false;
  await ref.delete();
  return true;
}
