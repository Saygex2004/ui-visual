// Listings read path (API_CONTRACT.md §3): the area snapshot (served entirely
// from the in-memory cache — zero further Firestore reads) and one listing in
// full (a single targeted doc read + cache-derived classification/blocco/OMI).
// No auth in this phase — routes are open; Phase 3 locks every route behind
// sessions (do not invent an interim scheme here).
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  hasVista,
  type Vista,
  classifyListing,
  bloccoKey,
  AREA_SLUG_TO_SCOPE,
  ListingDetailSchema,
  idProceduraFallco,
  indirizzoDaMostrare,
  proceduraConcorsualeSelection,
  type AreaSlug,
} from '@pvp/shared';
import type { SnapshotCache } from '../../cache/index.js';
import {
  listingsRepo,
  ratingsRepo,
  chatRepo,
  procedureCorrezioniRepo,
} from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import { firstHeaderValue } from '../../lib/http.js';

const VALID_AREA_SLUGS: ReadonlySet<string> = new Set(Object.keys(AREA_SLUG_TO_SCOPE));

export interface ListingsModuleDeps {
  cache: SnapshotCache;
  db: Firestore;
}

export function registerListingsModule(app: FastifyInstance, deps: ListingsModuleDeps): void {
  const { cache, db } = deps;

  app.get<{ Params: { area: string } }>('/areas/:area/snapshot', async (req, reply) => {
    const { area } = req.params;
    if (!VALID_AREA_SLUGS.has(area)) {
      throw new ApiError(404, 'errors.common.notFound');
    }
    // Checked here rather than in route config: the area is a path parameter,
    // so which permission applies is only known per request. An area slug is
    // also a vista code, by construction (constants/areas.ts).
    if (!hasVista(req.user!, area as Vista)) {
      throw new ApiError(403, 'errors.auth.forbidden');
    }
    const scope = AREA_SLUG_TO_SCOPE[area as AreaSlug];
    const snapshot = cache.get(scope);
    if (!snapshot) {
      // Cache not primed yet (should not happen once /readyz reports ready).
      throw new ApiError(503, 'errors.common.internal');
    }

    reply.header('ETag', snapshot.version);
    const ifNoneMatch = firstHeaderValue(req.headers['if-none-match']);
    if (ifNoneMatch === snapshot.version) {
      // Explicit empty send — returning a value here would serialize a body
      // even on a 304 (Fastify does not suppress it for us).
      return reply.code(304).send();
    }
    return snapshot;
  });

  app.get<{ Params: { id: string } }>('/listings/:id', async (req) => {
    const { id } = req.params;
    const listing = await listingsRepo.getById(db, id);
    if (!listing) {
      throw new ApiError(404, 'errors.common.notFound');
    }

    const classification = classifyListing(listing);
    const key = bloccoKey(listing);
    // Blocco siblings and OMI are derived from the CURRENT snapshot; an
    // archived listing's siblings are simply not tracked there (active-only
    // index) — a null blocco block on an archived detail is expected, not a bug.
    const blocco = cache.siblingsFor(listing.scope, key, id);
    const omi = cache.selectOmi(listing.scope, listing.provincia, listing.comune);
    const docProcedura = cache.selectProcedura(
      listing.scope,
      listing.tribunale,
      listing.numero,
      listing.anno,
      listing.tipo_procedura,
    );
    // A code corrected by hand in the procedure view shows here too: the lot
    // and its procedure must not name two different debtors.
    const correzione = docProcedura
      ? await procedureCorrezioniRepo.get(db, idProceduraFallco(docProcedura.id))
      : null;
    const procedura = docProcedura
      ? {
          ...proceduraConcorsualeSelection(docProcedura),
          codice_fiscale_corretto: correzione?.codice_fiscale ?? null,
        }
      : null;
    // A notarial court sale names its PVP twin; when that sale is one of
    // our lots too, the detail links to it (one read, notices only).
    const notarile = listing.notarile ?? null;
    const gemello =
      notarile?.pvp_id != null ? await listingsRepo.getById(db, String(notarile.pvp_id)) : null;
    const rating = await ratingsRepo.getById(db, id);
    const thread = await chatRepo.getThread(db, id);
    const unread = thread ? await chatRepo.unreadCountFor(db, id, req.user!.id) : 0;

    const detail = {
      id: String(listing.id),
      scope: listing.scope,
      tipo_bene: listing.tipo_bene,
      cod_tipo_categ_lotto: listing.cod_tipo_categ_lotto,
      tipo_procedura: listing.tipo_procedura,
      cod_tipo_rito: listing.cod_tipo_rito,
      cod_tipo_registro: listing.cod_tipo_registro,
      numero: listing.numero,
      anno: listing.anno,
      tribunale: listing.tribunale,
      valore_richiesto: listing.valore_richiesto,
      data_pubblicazione: listing.data_pubblicazione,
      data_vendita: listing.data_vendita,
      regione: listing.regione,
      provincia: listing.provincia,
      comune: listing.comune,
      indirizzo: indirizzoDaMostrare(listing),
      link: listing.link,
      disponibilita: listing.disponibilita,
      descrizione: listing.descrizione, // full, untruncated (UI §4.5)
      allegati: listing.allegati ?? [],
      offerta_minima: listing.offerta_minima ?? null,
      cod_esito: listing.cod_esito ?? null,
      aste_precedenti: listing.aste_precedenti ?? [],
      archived_at: listing.archived_at,
      notarile: notarile ? { ...notarile, gemello_id: gemello ? String(gemello.id) : null } : null,
      ente_morale: listing.ente_morale ?? null,
      first_seen_at: listing.first_seen_at,
      classification: {
        area: classification.area,
        cluster_key: classification.clusterKey,
        cluster_number: classification.clusterNumber,
        cluster_name: classification.clusterName,
        bucket: classification.bucket,
        excluded: classification.excluded,
        band: classification.band,
      },
      blocco,
      omi,
      procedura_concorsuale: procedura,
      rating,
      thread: { exists: thread !== null, closed: thread?.closed ?? false, unread },
    };

    return ListingDetailSchema.parse(detail);
  });
}
