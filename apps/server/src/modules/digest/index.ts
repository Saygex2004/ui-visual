// The daily Slack digest (API_CONTRACT.md §15, DOMAIN_RULES.md §18): every day
// at 09:00 the scraper's machine asks here for each scope's latest update; the
// lots that update saw first are sorted into zones like the clusters and
// posted to the digest channel. Every step is awaited before answering — Cloud Run cuts work left
// after the response (DEPLOYMENT.md).
//
// Guarded three ways: a Google identity token of a service account of this
// project (the scraper's), an update that is over (the scope's meta says so)
// and recent, and one posting per update (`slack_digest`).
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ListingSchema, type Listing } from '@pvp/shared';
import { metaRepo, slackDigestRepo } from '../../repositories/index.js';
import { firestoreToPlain } from '../../repositories/convert.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import { componiDigest } from './compose.js';
import type { VerificaToken } from './token.js';

/** Posts one message to the digest channel. */
export type InviaSlack = (testo: string) => Promise<void>;

export interface DigestDeps {
  db: Firestore;
  /** Null = the feature is off (no webhook configured): the route is 404. */
  invia: InviaSlack | null;
  verifica: VerificaToken | null;
  baseUrl: string;
}

const RichiestaSchema = z.object({
  scope: z.enum(['immobili', 'corporate']),
  /** When the update started: the lots first seen since then are its own. */
  started_at: z.string().datetime({ offset: true }),
});

/** An older update is not digested: a late or replayed call must not post
 *  stale news. */
const MAX_ETA_MS = 36 * 60 * 60 * 1000;
/** However long since the last digest, never more than a week of news. */
const FINESTRA_MAX_MS = 7 * 24 * 60 * 60 * 1000;

export function inviaConWebhook(url: string, timeoutMs = 15_000): InviaSlack {
  return async (testo) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Dozens of links: no previews, or the channel fills with cards.
      body: JSON.stringify({ text: testo, unfurl_links: false, unfurl_media: false }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Slack ha risposto ${res.status}`);
  };
}

/** `immobili-20261119T060012Z`: the update's own name. */
function idAggiornamento(scope: string, inizio: Date): string {
  return `${scope}-${inizio
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')}`;
}

export function registerDigestModule(app: FastifyInstance, deps: DigestDeps): void {
  const { db, invia, verifica, baseUrl } = deps;

  app.post('/slack/digest', { config: { auth: { public: true } } }, async (req) => {
    if (!invia || !verifica) throw new ApiError(404, 'errors.common.notFound');

    const auth = req.headers.authorization;
    const token =
      typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const chi = token ? await verifica(token).catch(() => null) : null;
    if (!chi) throw new ApiError(401, 'errors.auth.unauthenticated');

    const body = RichiestaSchema.safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'errors.common.validation');
    const { scope } = body.data;
    const inizio = new Date(body.data.started_at);
    const eta = Date.now() - inizio.getTime();
    if (eta < -5 * 60 * 1000 || eta > MAX_ETA_MS) {
      throw new ApiError(400, 'errors.digest.aggiornamentoScaduto');
    }
    // Over, not running: the scope's last success is at or after its start.
    const meta = await metaRepo.getScopeMeta(db, scope);
    if (!meta || new Date(meta.last_success_at).getTime() < inizio.getTime()) {
      throw new ApiError(409, 'errors.digest.nonConcluso');
    }

    const id = idAggiornamento(scope, inizio);
    const prenotazione = await slackDigestRepo.prenota(db, id, scope, inizio);
    if (prenotazione !== 'prenotato') return { esito: prenotazione, lotti: 0, messaggi: 0 };

    const lotti: Listing[] = [];
    let inviati = 0;
    try {
      // The window opens where the scope's last posted digest left off, not at
      // this update's start: lots first seen by an update that failed at its
      // very end are not lost (20/11/2026). Never later than this update's
      // start, never more than a week back.
      const ultimo = await slackDigestRepo.ultimoInviato(db, scope, id);
      const dal = new Date(
        Math.max(
          Date.now() - FINESTRA_MAX_MS,
          Math.min(inizio.getTime(), ultimo?.getTime() ?? inizio.getTime()),
        ),
      );
      // Single-field range: the automatic index serves it.
      const snap = await db
        .collection('listings')
        .where('first_seen_at', '>=', Timestamp.fromDate(dal))
        .get();
      for (const doc of snap.docs) {
        const l = ListingSchema.safeParse(firestoreToPlain(doc.data()));
        if (!l.success) {
          req.log.warn({ id: doc.id }, 'slack digest: listing skipped, unexpected shape');
          continue;
        }
        if (l.data.scope === scope && l.data.archived_at === null) lotti.push(l.data);
      }
      const messaggi = componiDigest({ scope, quando: inizio, lotti, baseUrl });
      // In order, one after the other: Slack shows them as sent.
      for (const testo of messaggi) {
        await invia(testo);
        inviati += 1;
      }
    } catch (err) {
      req.log.error({ err, id }, 'slack digest failed');
      await slackDigestRepo.concludi(db, id, {
        stato: 'errore',
        lotti: lotti.length,
        messaggi: inviati,
        errore: (err instanceof Error ? err.message : String(err)).slice(0, 200),
      });
      throw new ApiError(502, 'errors.digest.invioFallito');
    }
    await slackDigestRepo.concludi(db, id, {
      stato: 'inviato',
      lotti: lotti.length,
      messaggi: inviati,
    });
    req.log.info({ id, lotti: lotti.length, messaggi: inviati, chi }, 'slack digest sent');
    return { esito: 'inviato', lotti: lotti.length, messaggi: inviati };
  });
}
