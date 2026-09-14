// Ratings module (API_CONTRACT.md §4, UI §5). No `config.auth.role` — any
// authenticated, non-must-change session may rate (same default gate as
// `modules/listings`), matching "the rating is collective" (any team member).
// PUT/DELETE do three sequential Firestore operations (rating write →
// completion recording → activity append), not one spanning transaction —
// the same sequential-not-atomic shape `modules/admin`'s password-change
// route already uses (setPasswordHash → deleteAllForUser → adminEventsRepo
// append): the activity log is a supplementary audit trail, not the rating's
// source of truth, so a crash between steps is low-probability and low-
// consequence, not worth the added complexity of a cross-collection transaction.
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  bloccoKey,
  RatingsDeltaResponseSchema,
  SetRatingRequestSchema,
  SetRatingResponseSchema,
  type RatingValue,
} from '@pvp/shared';
import type { SnapshotCache } from '../../cache/index.js';
import {
  ratingsRepo,
  assignmentIndexRepo,
  activityRepo,
  listingsRepo,
} from '../../repositories/index.js';

export interface RatingsModuleDeps {
  db: Firestore;
  /** Serve a risolvere «tutti i lotti della stessa procedura»: l'indice delle
   *  procedure vive nell'istantanea in memoria. */
  cache: SnapshotCache;
}

/**
 * Gli annunci a cui applicare la valutazione: solo quello indicato, oppure
 * tutti i lotti ATTIVI della stessa procedura.
 *
 * L'elenco lo decide il SERVER, non chi chiama. «Stessa procedura» e' una
 * regola del dominio (stessa quaterna tipo/tribunale/numero/anno) e un elenco
 * di id scelto dal cliente potrebbe essere vecchio, incompleto o arbitrario —
 * e questa e' una scrittura che con un clic ne tocca decine.
 *
 * Attivi soltanto, perche' l'indice vive nell'istantanea, che contiene solo
 * cio' che e' ancora in vendita. E' anche la lettura giusta di «tutti gli
 * immobili PRESENTI di questa procedura»: un lotto gia' archiviato non lo e'.
 */
async function annunciDaValutare(
  db: Firestore,
  cache: SnapshotCache,
  listingId: string,
  tuttaProcedura: boolean,
): Promise<string[]> {
  if (!tuttaProcedura) return [listingId];
  const listing = await listingsRepo.getById(db, listingId);
  if (!listing) return [listingId];
  const blocco = cache.siblingsFor(listing.scope, bloccoKey(listing), listingId);
  // `siblingsFor` risponde null anche per un lotto solo: una procedura di un
  // lotto solo resta una procedura, e valutarla significa valutare quel lotto.
  // In produzione e' il caso PIU' COMUNE — la mediana e' 1 lotto a procedura
  // (misurata il 14/09/2026 su 3.850 immobili attivi in 1.527 procedure; la
  // piu' grande ne ha 86, nessuna supera i 100).
  return blocco ? [listingId, ...blocco.siblings.map((s) => s.id)] : [listingId];
}

export function registerRatingsModule(app: FastifyInstance, deps: RatingsModuleDeps): void {
  const { db, cache } = deps;

  /** La sequenza di tre scritture per un singolo annuncio, invariata: solo
   *  estratta, perche' ora puo' toccare piu' di un annuncio per richiesta. */
  async function valuta(listingId: string, value: RatingValue, actorId: string) {
    const { rating, previous } = await ratingsRepo.setValue(db, listingId, {
      value,
      setBy: actorId,
    });
    await assignmentIndexRepo.ensureCompleted(db, listingId);
    await activityRepo.appendEvent(db, {
      listing_id: listingId,
      type: previous === null ? 'rating_set' : 'rating_changed',
      actor_id: actorId,
      details: previous === null ? { value } : { from: previous.value, to: value },
    });
    return { listingId, rating };
  }

  async function azzera(listingId: string, actorId: string) {
    const cleared = await ratingsRepo.clear(db, listingId);
    if (cleared !== null) {
      await activityRepo.appendEvent(db, {
        listing_id: listingId,
        type: 'rating_cleared',
        actor_id: actorId,
        details: { value: cleared.value },
      });
    }
  }

  app.get<{ Querystring: { since?: string } }>('/ratings', async (req) => {
    const result = await ratingsRepo.getSince(db, req.query.since ?? null);
    return RatingsDeltaResponseSchema.parse(result);
  });

  app.put<{ Params: { listingId: string } }>('/ratings/:listingId', async (req) => {
    const { listingId } = req.params;
    const body = SetRatingRequestSchema.parse(req.body);
    const ids = await annunciDaValutare(db, cache, listingId, body.tutta_procedura);

    // In parallelo fra annunci, in sequenza dentro ciascuno. La procedura piu'
    // grande in produzione ha 86 lotti, quindi al peggio sono 86 catene da tre
    // scritture: la richiesta dura quanto una sola catena invece che ottantasei.
    const esiti = await Promise.all(ids.map((id) => valuta(id, body.value, req.user!.id)));

    // La valutazione restituita e' quella dell'annuncio richiesto, non una a
    // caso del gruppo: e' quello che il chiamante ha in mano.
    const proprio = esiti.find((e) => e.listingId === listingId) ?? esiti[0]!;
    return SetRatingResponseSchema.parse({ rating: proprio.rating, listing_ids: ids });
  });

  // Il DELETE porta la scelta nella query e non nel corpo: una DELETE con un
  // corpo e' ammessa ma mal servita da proxy e client, e qui basta un flag.
  app.delete<{ Params: { listingId: string }; Querystring: { tutta_procedura?: string } }>(
    '/ratings/:listingId',
    async (req, reply) => {
      const { listingId } = req.params;
      // Confronto esplicito con '1': `Boolean('0')` e' vero, e togliere una
      // valutazione a un'intera procedura per colpa di uno zero sarebbe
      // sgradevole da spiegare.
      const tutta = req.query.tutta_procedura === '1';
      const ids = await annunciDaValutare(db, cache, listingId, tutta);
      await Promise.all(ids.map((id) => azzera(id, req.user!.id)));
      return reply.code(204).send();
    },
  );
}
