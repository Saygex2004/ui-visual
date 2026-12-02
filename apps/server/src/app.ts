// Application factory: builds a configured Fastify instance without listening,
// so tests can inject requests against it. When `db` is supplied, the data
// layer (snapshot cache + auth + admin + listings routes) is wired in and
// readiness becomes cache-driven; without it (pure offline unit tests) the app
// stays a health-and-error-envelope skeleton, matching the Phase 0 stub
// behaviour. Bootstrap (SPECIFICATIONS.md §7) runs here too, ahead of route
// registration, so it is fatal (throws) before the server ever listens.
import Fastify, { type FastifyInstance } from 'fastify';
import type { Firestore } from 'firebase-admin/firestore';
import type { Config } from './config.js';
import { registerErrorEnvelope } from './plugins/errorEnvelope.js';
import { registerHealthModule } from './modules/health/index.js';
import { registerListingsModule } from './modules/listings/index.js';
import { registerAuthPlugin } from './plugins/auth.js';
import { VisteStatiCache } from './plugins/visteStatiCache.js';
import { registerAuthModule } from './modules/auth/index.js';
import { registerAdminModule } from './modules/admin/index.js';
import { registerSettingsModule } from './modules/settings/index.js';
import { registerPraticheModule } from './modules/pratiche/index.js';
import { registerCartaModule } from './modules/carta/index.js';
import { registerBachecaModule } from './modules/bacheca/index.js';
import { registerProcedureModule } from './modules/procedure/index.js';
import { ProcedureService } from './modules/procedure/service.js';
import { registerRelazioneRoutes } from './modules/procedure/relazione.js';
import { createAiwsClient, type AiwsClient } from './integrations/aiws/client.js';
import { createSisterClient, type SisterClient } from './integrations/sister/client.js';
import { registerSisterModule } from './modules/sister/index.js';
import { inviaConWebhook, registerDigestModule, type InviaSlack } from './modules/digest/index.js';
import { verificaTokenGoogle, type VerificaToken } from './modules/digest/token.js';
import { registerRatingsModule } from './modules/ratings/index.js';
import { registerActivityModule } from './modules/activity/index.js';
import { registerChatModule } from './modules/chat/index.js';
import { registerAttachmentsModule, sweepOrphanAttachments } from './modules/attachments/index.js';
import { registerCalendarModule } from './modules/calendar/index.js';
import { registerAdminCalendarModule } from './modules/admin/calendar.js';
import { SnapshotCache } from './cache/index.js';
import { bootstrapAdmin } from './bootstrap.js';
import { getBucket } from './storage.js';

function buildLoggerOptions(config: Config) {
  // pino is Fastify's native logger. Pretty console in development,
  // structured JSON (Cloud Run) in production. request-id on every line.
  if (config.isProduction) {
    return { level: config.PVPDASH_LOG_LEVEL };
  }
  return {
    level: config.PVPDASH_LOG_LEVEL,
    transport: {
      target: 'pino-pretty',
      options: { translateTime: 'HH:MM:ss Z', ignore: 'pid,hostname' },
    },
  };
}

export interface BuiltApp {
  app: FastifyInstance;
  /** Present only when built with a Firestore instance. Tests use it to
   *  trigger manual rebuilds/polls and to stop the poll timer on teardown. */
  cache: SnapshotCache | null;
}

export interface BuildAppDeps {
  /** InfoCamere client override — tests pass a fake (or null to switch the
   *  feature off); absent = built from the config. */
  aiws?: AiwsClient | null;
  /** SISTER client override, same rule. */
  sister?: SisterClient | null;
  /** Weekly digest override: tests pass a fake poster, token check and clock. */
  digest?: { invia: InviaSlack | null; verifica: VerificaToken | null; ora?: () => Date };
}

export async function buildApp(
  config: Config,
  db?: Firestore,
  deps: BuildAppDeps = {},
): Promise<BuiltApp> {
  const app = Fastify({
    logger: buildLoggerOptions(config),
    genReqId: () => crypto.randomUUID(),
  });

  registerErrorEnvelope(app);

  let cache: SnapshotCache | null = null;
  if (db) {
    await bootstrapAdmin(db, config.PVPDASH_BOOTSTRAP_ADMIN_PASSWORD, app.log);

    cache = new SnapshotCache(db, {
      metaPollSeconds: config.PVPDASH_META_POLL_SECONDS,
      snapshotMaxAgeHours: config.PVPDASH_SNAPSHOT_MAX_AGE_HOURS,
      logger: app.log,
    });
    await cache.init();
    cache.startPolling();
    // New data is looked for inside requests, before anything is served:
    // between requests Cloud Run leaves the timer above almost no CPU
    // (SnapshotCache.pollIfDue). At most once per poll interval; a request
    // that finds a change waits for the rebuild and gets the fresh data.
    const cacheDaControllare = cache;
    app.addHook('onRequest', async () => {
      await cacheDaControllare.pollIfDue();
    });

    const bucket = getBucket(config.PVPDASH_FIRESTORE_PROJECT_ID, config.PVPDASH_STORAGE_BUCKET);
    try {
      const swept = await sweepOrphanAttachments(db, bucket);
      if (swept > 0) app.log.info({ swept }, 'swept orphaned attachment uploads');
    } catch (err) {
      // Best-effort cleanup — never blocks startup (SPECIFICATIONS.md §15's
      // "fail closed and loud" is for correctness-critical paths; this isn't
      // one, the same reasoning the snapshot cache applies to a failed rebuild).
      app.log.warn({ err }, 'orphan attachment sweep failed, continuing startup');
    }

    const primedCache = cache;
    // InfoCamere AIWS: off (and hidden in the scheda) until both credentials
    // are configured. Tests inject a fake through `deps.aiws`.
    const aiws =
      deps.aiws !== undefined
        ? deps.aiws
        : config.PVPDASH_AIWS_USERNAME && config.PVPDASH_AIWS_PASSWORD
          ? createAiwsClient({
              baseUrl: config.PVPDASH_AIWS_BASE_URL,
              username: config.PVPDASH_AIWS_USERNAME,
              password: config.PVPDASH_AIWS_PASSWORD,
              codAtto: config.PVPDASH_AIWS_COD_ATTO,
              timeoutMs: config.PVPDASH_AIWS_TIMEOUT_SECONDS * 1000,
              log: app.log,
            })
          : null;
    // SISTER: off until the service's address is configured.
    const sister =
      deps.sister !== undefined
        ? deps.sister
        : config.PVPDASH_SISTER_BASE_URL
          ? createSisterClient({
              baseUrl: config.PVPDASH_SISTER_BASE_URL,
              idToken: config.PVPDASH_SISTER_ID_TOKEN,
              timeoutMs: config.PVPDASH_SISTER_TIMEOUT_SECONDS * 1000,
              log: app.log,
            })
          : null;
    // Shared between the guard that reads the switches and the route that
    // writes them, so a change is visible to this instance immediately
    // instead of waiting out the cache window.
    const visteStati = new VisteStatiCache(db);
    // One memo of the procedure view, read by its routes and by chat headers.
    const procedure = new ProcedureService(db, primedCache);
    await app.register(
      async (instance) => {
        await registerAuthPlugin(instance, {
          db,
          cookieSecret: config.PVPDASH_SESSION_SECRET,
          sessionTtlDays: config.PVPDASH_SESSION_TTL_DAYS,
          isProduction: config.isProduction,
          visteStati,
        });
        registerAuthModule(instance, {
          db,
          sessionTtlDays: config.PVPDASH_SESSION_TTL_DAYS,
          isProduction: config.isProduction,
          visteStati,
        });
        registerAdminModule(instance, { db, visteStati });
        registerAdminCalendarModule(instance, { db });
        registerCalendarModule(instance, { db });
        registerSettingsModule(instance, { db, cache: primedCache });
        registerCartaModule(instance, { db });
        registerBachecaModule(instance, { db });
        registerProcedureModule(instance, { db, cache: primedCache, service: procedure });
        registerRelazioneRoutes(instance, {
          db,
          cache: primedCache,
          service: procedure,
          bucket,
          aiws: aiws ?? null,
          codAtto: config.PVPDASH_AIWS_COD_ATTO,
          maxBytes: config.PVPDASH_RELAZIONE_MAX_MB * 1024 * 1024,
        });
        registerSisterModule(instance, { db, sister: sister ?? null, aiws: aiws ?? null });
        // Weekly digest: posting needs its webhook and a public origin (the
        // links, and the audience the scraper's token is minted for); the
        // administrator's preview works without.
        const baseUrl = config.PVPDASH_PUBLIC_BASE_URL;
        registerDigestModule(instance, {
          db,
          baseUrl: baseUrl ?? '',
          ...(deps.digest ?? {
            invia:
              config.PVPDASH_SLACK_DIGEST_WEBHOOK_URL && baseUrl
                ? inviaConWebhook(config.PVPDASH_SLACK_DIGEST_WEBHOOK_URL)
                : null,
            verifica: baseUrl
              ? verificaTokenGoogle({
                  audience: baseUrl,
                  progetto: config.PVPDASH_FIRESTORE_PROJECT_ID,
                })
              : null,
          }),
        });
        registerPraticheModule(instance, {
          db,
          slack: {
            webhookUrl: config.PVPDASH_SLACK_WEBHOOK_URL,
            mentionId: config.PVPDASH_SLACK_MENTION_ID,
            baseUrl: config.PVPDASH_PUBLIC_BASE_URL,
          },
          email: {
            to: config.PVPDASH_EMAIL_TO,
            cc: config.PVPDASH_EMAIL_CC,
            replyTo: config.PVPDASH_EMAIL_REPLY_TO,
          },
          inboundSecret: config.PVPDASH_INBOUND_SECRET,
        });
        registerRatingsModule(instance, { db, cache: primedCache });
        registerActivityModule(instance, { db });
        registerListingsModule(instance, { cache: primedCache, db });
        registerChatModule(instance, {
          db,
          messageMaxChars: config.PVPDASH_MESSAGE_MAX_CHARS,
          procedure,
          visteStati,
        });
        await registerAttachmentsModule(instance, {
          db,
          bucket,
          maxBytes: config.PVPDASH_ATTACH_MAX_MB * 1024 * 1024,
          allowedTypes: config.PVPDASH_ATTACH_TYPES,
        });
      },
      { prefix: '/api' },
    );
  }

  registerHealthModule(app, cache ? { isReady: () => cache!.isReady() } : {});

  await app.ready();
  return { app, cache };
}
