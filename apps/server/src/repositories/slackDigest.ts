// Repository — `slack_digest` (Part B, DATA_MODEL.md §24): one document per
// update of a scope that was digested on Slack, so each update is posted once
// however many times the scraper (or someone by hand) asks.
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { Scope } from '@pvp/shared';

const COLLECTION = 'slack_digest';
/** A posting that never finished (the process died) may be retaken after this. */
const IN_CORSO_MAX_MS = 10 * 60 * 1000;

export type Prenotazione = 'prenotato' | 'gia_inviato' | 'in_corso';

export async function prenota(
  db: Firestore,
  id: string,
  scope: Scope,
  startedAt: Date,
): Promise<Prenotazione> {
  const ref = db.collection(COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.data();
    if (d?.stato === 'inviato') return 'gia_inviato';
    if (d?.stato === 'in_corso') {
      const at = d.at instanceof Timestamp ? d.at.toMillis() : 0;
      if (Date.now() - at < IN_CORSO_MAX_MS) return 'in_corso';
    }
    tx.set(ref, {
      scope,
      started_at: Timestamp.fromDate(startedAt),
      stato: 'in_corso',
      at: FieldValue.serverTimestamp(),
      lotti: 0,
      messaggi: 0,
      errore: null,
    });
    return 'prenotato';
  });
}

/** When the scope's last digest was posted — not counting `escludi` (the
 *  update being posted again) — or null if none. */
export async function ultimoInviato(
  db: Firestore,
  scope: Scope,
  escludi: string,
): Promise<Date | null> {
  // Single-field filter (automatic index); a couple of documents a day.
  const snap = await db.collection(COLLECTION).where('scope', '==', scope).get();
  let ultimo: number | null = null;
  for (const doc of snap.docs) {
    const d = doc.data();
    if (doc.id === escludi || d.stato !== 'inviato' || !(d.at instanceof Timestamp)) continue;
    ultimo = Math.max(ultimo ?? 0, d.at.toMillis());
  }
  return ultimo === null ? null : new Date(ultimo);
}

export async function concludi(
  db: Firestore,
  id: string,
  esito: { stato: 'inviato' | 'errore'; lotti: number; messaggi: number; errore?: string },
): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(id)
    .update({
      stato: esito.stato,
      lotti: esito.lotti,
      messaggi: esito.messaggi,
      errore: esito.errore ?? null,
      at: FieldValue.serverTimestamp(),
    });
}
