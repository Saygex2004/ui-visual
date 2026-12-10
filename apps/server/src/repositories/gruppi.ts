// Repository — `gruppi` (Part B, DATA_MODEL.md §23). Named groups of the items
// of a view, shared by everyone holding the view. Generated ids; the name is
// unique within a view (case and spacing ignored), checked inside the
// writing transaction.
import { FieldPath, FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  GruppoSchema,
  MAX_MEMBRI_GRUPPO,
  chiaveNomeGruppo,
  type ColoreGruppo,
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
  colore: ColoreGruppo,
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
      colore,
      aggiunti: Object.fromEntries([...new Set(membri)].map((m) => [m, Timestamp.now()])),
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

/** Renames, recolours, or both; 'duplicato' when another group of the view
 *  has the name. */
export async function modifica(
  db: Firestore,
  vista: VistaGruppi,
  id: string,
  cambi: { nome?: string; colore?: ColoreGruppo },
  by: string,
): Promise<'ok' | 'assente' | 'duplicato'> {
  const col = db.collection(COLLECTION);
  const ref = col.doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || parse(id, snap.data()).vista !== vista) return 'assente';
    const campi: Record<string, unknown> = {
      modificato_at: FieldValue.serverTimestamp(),
      modificato_by: by,
    };
    if (cambi.nome !== undefined) {
      const chiave = chiaveNomeGruppo(cambi.nome);
      const stesso = await tx.get(
        col.where('vista', '==', vista).where('nome_chiave', '==', chiave).limit(1),
      );
      if (!stesso.empty && stesso.docs[0]!.id !== id) return 'duplicato';
      campi.nome = cambi.nome.trim().replace(/\s+/g, ' ');
      campi.nome_chiave = chiave;
    }
    if (cambi.colore !== undefined) campi.colore = cambi.colore;
    tx.update(ref, campi);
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
    // When each member came in: kept for those staying, now for those added
    // (again) — the row takes the colour of the group it joined last.
    const prima = (snap.data()?.aggiunti ?? {}) as Record<string, Timestamp>;
    const adesso = Timestamp.now();
    const nuovi = new Set(aggiungi);
    const aggiunti = Object.fromEntries(
      membri.flatMap((m) =>
        nuovi.has(m) ? [[m, adesso]] : prima[m] instanceof Timestamp ? [[m, prima[m]]] : [],
      ),
    );
    tx.update(ref, {
      membri,
      aggiunti,
      modificato_at: FieldValue.serverTimestamp(),
      modificato_by: by,
    });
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
        .update(
          'membri',
          FieldValue.arrayRemove(membro),
          new FieldPath('aggiunti', membro),
          FieldValue.delete(),
        );
    }
  }
}

/** Puts `a` wherever `da` is, in every group of the view: one item became
 *  another (a hand entry reconciled into its Fallco procedure). `a` keeps its
 *  own entry time if it was already there, else takes `da`'s. */
export async function sostituisciOvunque(
  db: Firestore,
  vista: VistaGruppi,
  da: string,
  a: string,
): Promise<void> {
  for (const g of await list(db, vista)) {
    if (!g.membri.includes(da)) continue;
    const ref = db.collection(COLLECTION).doc(g.id);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const attuale = parse(g.id, snap.data());
      if (!attuale.membri.includes(da)) return;
      const membri = [...new Set(attuale.membri.map((m) => (m === da ? a : m)))];
      const aggiunti = { ...((snap.data()?.aggiunti ?? {}) as Record<string, Timestamp>) };
      if (!(a in aggiunti) && da in aggiunti) aggiunti[a] = aggiunti[da]!;
      delete aggiunti[da];
      tx.update(ref, { membri, aggiunti });
    });
  }
}
