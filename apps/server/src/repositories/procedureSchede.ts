// Repository — `procedure_schede` (Part B, DATA_MODEL.md §19). The operator's
// questionnaire and verdict, one document per procedure, keyed by the
// procedure id (`fc-…` / `op-…`). Absence means "nobody has filled it in":
// nothing is pre-created for the thousands of procedures nobody opens.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  SchedaProceduraSchema,
  schedaVuota,
  type SchedaProcedura,
  type SchedaProceduraPatch,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'procedure_schede';

function parse(id: string, data: unknown): SchedaProcedura {
  // Merged over an empty questionnaire so a document written before a field
  // existed still reads, with that field unanswered.
  return SchedaProceduraSchema.parse({
    ...schedaVuota(id),
    ...(firestoreToPlain(data) as object),
    procedura_id: id,
  });
}

export async function listAll(db: Firestore): Promise<Map<string, SchedaProcedura>> {
  const snap = await db.collection(COLLECTION).get();
  return new Map(snap.docs.map((d) => [d.id, parse(d.id, d.data())]));
}

export async function get(db: Firestore, proceduraId: string): Promise<SchedaProcedura> {
  const snap = await db.collection(COLLECTION).doc(proceduraId).get();
  return snap.exists ? parse(proceduraId, snap.data()) : schedaVuota(proceduraId);
}

/** Writes only the fields `prepara` returns, given the questionnaire as it
 *  stands inside the transaction — so a rule that depends on another answer
 *  ("who evaluated" only when work was done) is checked against the current
 *  state, not a stale read. Returns before and after, so the caller can record
 *  what actually changed. Whatever `prepara` throws aborts the write. */
export async function applyPatch(
  db: Firestore,
  proceduraId: string,
  prepara: (prima: SchedaProcedura) => SchedaProceduraPatch,
  updatedBy: string,
): Promise<{ prima: SchedaProcedura; dopo: SchedaProcedura }> {
  const ref = db.collection(COLLECTION).doc(proceduraId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const prima = snap.exists ? parse(proceduraId, snap.data()) : schedaVuota(proceduraId);
    const changes = prepara(prima);
    const defined = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
    tx.set(
      ref,
      { ...defined, updated_at: FieldValue.serverTimestamp(), updated_by: updatedBy },
      { merge: true },
    );
    const dopo = SchedaProceduraSchema.parse({
      ...prima,
      ...defined,
      updated_at: new Date().toISOString(),
      updated_by: updatedBy,
    });
    return { prima, dopo };
  });
}

export async function remove(db: Firestore, proceduraId: string): Promise<void> {
  await db.collection(COLLECTION).doc(proceduraId).delete();
}

/** Writes a whole questionnaire as given — its own last-update stamp
 *  included: reconciliation moves operators' answers, it does not answer. */
export async function sostituisci(db: Firestore, scheda: SchedaProcedura): Promise<void> {
  const { procedura_id, updated_at, ...campi } = scheda;
  await db
    .collection(COLLECTION)
    .doc(procedura_id)
    .set({ ...campi, updated_at: updated_at === null ? null : new Date(updated_at) });
}
