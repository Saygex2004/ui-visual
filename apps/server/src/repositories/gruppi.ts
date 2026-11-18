// Repository — `gruppi` (Part B, DATA_MODEL.md §23). Named groups of the items
// of a view, shared by everyone holding the view. Generated ids; the name is
// unique within a view (case and spacing ignored), checked inside the
// writing transaction.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  GruppoSchema,
  MAX_MEMBRI_GRUPPO,
  chiaveNomeGruppo,
  type Gruppo,
  type VistaGruppi,
} from '@pvp/shared';
import { firestoreToPlain } from './convert.js';

const COLLECTION = 'gruppi';

function parse(id: string, data: unknown): Gruppo {
  return GruppoSchema.parse({ ...(firestoreToPlain(data) as object), id });
}

export async function list(db: Firestore, vista: VistaGruppi): Promise<Gruppo[]> {
  const snap = await db.collection(COLLECTION).where('vista', '==', vista).get();
  return snap.docs
    .map((d) => parse(d.id, d.data()))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
}

export async function get(db: Firestore, vista: VistaGruppi, id: string): Promise<Gruppo | null> {
  const snap = await db.collection(COLLECTION).doc(id).get();
  if (!snap.exists) return null;
  const g = parse(id, snap.data());
  return g.vista === vista ? g : null;
}

/** Creates the group, or names the one that already has this name. */
export async function crea(
  db: Firestore,
  vista: VistaGruppi,
  nome: string,
  membri: string[],
  by: string,
): Promise<{ creato: Gruppo } | { esistente: string }> {
  const col = db.collection(COLLECTION);
  const ref = col.doc();
  const chiave = chiaveNomeGruppo(nome);
  const esito = await db.runTransaction(async (tx) => {
    const stesso = await tx.get(
      col.where('vista', '==', vista).where('nome_chiave', '==', chiave).limit(1),
    );
    if (!stesso.empty) return { esistente: stesso.docs[0]!.id };
    tx.set(ref, {
      vista,
      nome: nome.trim().replace(/\s+/g, ' '),
      nome_chiave: chiave,
      membri: [...new Set(membri)],
      creato_at: FieldValue.serverTimestamp(),
      creato_by: by,
      modificato_at: null,
      modificato_by: null,
    });
    return null;
  });
  if (esito) return esito;
  return { creato: parse(ref.id, (await ref.get()).data()) };
}

/** Renames; 'duplicato' when another group of the view has the name. */
export async function rinomina(
  db: Firestore,
  vista: VistaGruppi,
  id: string,
  nome: string,
  by: string,
): Promise<'ok' | 'assente' | 'duplicato'> {
  const col = db.collection(COLLECTION);
  const ref = col.doc(id);
  const chiave = chiaveNomeGruppo(nome);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || parse(id, snap.data()).vista !== vista) return 'assente';
    const stesso = await tx.get(
      col.where('vista', '==', vista).where('nome_chiave', '==', chiave).limit(1),
    );
    if (!stesso.empty && stesso.docs[0]!.id !== id) return 'duplicato';
    tx.update(ref, {
      nome: nome.trim().replace(/\s+/g, ' '),
      nome_chiave: chiave,
      modificato_at: FieldValue.serverTimestamp(),
      modificato_by: by,
    });
    return 'ok';
  });
}

/** Adds and removes members without rewriting the list (two operators may
 *  edit the same group at once). False when the group is gone. */
export async function modificaMembri(
  db: Firestore,
  vista: VistaGruppi,
  id: string,
  aggiungi: string[],
  togli: string[],
  by: string,
): Promise<'ok' | 'assente' | 'troppi'> {
  const ref = db.collection(COLLECTION).doc(id);
  // In a transaction: two operators adding at once must not push the group
  // past the cap, beyond which it could no longer be read.
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 'assente';
    const g = parse(id, snap.data());
    if (g.vista !== vista) return 'assente';
    const via = new Set(togli);
    const membri = [...new Set([...g.membri, ...aggiungi])].filter((m) => !via.has(m));
    if (membri.length > MAX_MEMBRI_GRUPPO) return 'troppi';
    tx.update(ref, { membri, modificato_at: FieldValue.serverTimestamp(), modificato_by: by });
    return 'ok';
  });
}

export async function elimina(db: Firestore, vista: VistaGruppi, id: string): Promise<boolean> {
  const ref = db.collection(COLLECTION).doc(id);
  const snap = await ref.get();
  if (!snap.exists || parse(id, snap.data()).vista !== vista) return false;
  await ref.delete();
  return true;
}

/** Takes an item out of every group of its view (the item was deleted). */
export async function togliOvunque(
  db: Firestore,
  vista: VistaGruppi,
  membro: string,
): Promise<void> {
  for (const g of await list(db, vista)) {
    if (g.membri.includes(membro)) {
      await db
        .collection(COLLECTION)
        .doc(g.id)
        .update({ membri: FieldValue.arrayRemove(membro) });
    }
  }
}
