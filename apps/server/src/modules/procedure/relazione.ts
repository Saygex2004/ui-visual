// The curator's report of a procedure, from the Registro Imprese through
// InfoCamere AIWS (API_CONTRACT.md §12.3, DATA_MODEL.md §20, DOMAIN_RULES.md
// §15). Two paid steps, so the operator decides with the date in front of
// them:
//   1. POST …/relazione/ricerca — the newest act with the configured code
//      (A15, "Altro documento") and its filing date;
//   2. POST …/relazione/documento — that act's PDF, which InfoCamere prepares
//      asynchronously; GET …/relazione checks the batch and stores the PDF.
// A PDF already paid for is never asked for again. The PDF is kept in the
// private bucket and served only by GET …/relazione/pdf, behind the session:
// no public or signed link exists.
//
// Every call to InfoCamere is awaited inside its request: Cloud Run truncates
// work left running after the response.
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  RichiediDocumentoRelazioneRequestSchema,
  parseIdProcedura,
  soggettoProcedura,
  type AttoRelazione,
  type DocumentoRelazione,
  type IdentificativoRelazione,
  type RelazioneCuratore,
  type RelazioneCuratoreResponse,
} from '@pvp/shared';
import type { SnapshotCache } from '../../cache/index.js';
import { activityRepo, procedureRelazioniRepo, usersRepo } from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import type { Bucket } from '../../storage.js';
import { AiwsError, type AiwsClient } from '../../integrations/aiws/client.js';
import type { ProcedureService } from './service.js';

export interface RelazioneDeps {
  db: Firestore;
  cache: SnapshotCache;
  service: ProcedureService;
  bucket: Bucket;
  /** Null when the credentials are not configured: the feature is off. */
  aiws: AiwsClient | null;
  codAtto: string;
}

const vistaProcedure = { config: { auth: { vista: 'procedure' as const } } };

/** How often one open scheda may ask InfoCamere whether the PDF is ready. */
const CONTROLLO_OGNI_MS = 20_000;
/** InfoCamere keeps a batch about two weeks; past that it will never come. */
const LOTTO_SCADE_DOPO_MS = 15 * 24 * 3600_000;
/** A document asked for within this window after the lookup gets the lookup
 *  discounted, when it carries the lookup's id (manual §5). */
const SCONTO_ENTRO_MS = 150_000;
/** A second lookup this soon after the last one answers with the last one: a
 *  quick second click must not pay again. */
const RICERCA_RECENTE_MS = 60_000;

/** HTTP status and i18n key for each InfoCamere failure. */
function erroreApi(err: AiwsError): ApiError {
  const status =
    err.codice === 'credito'
      ? 402
      : err.codice === 'limite'
        ? 429
        : err.codice === 'timeout' || err.codice === 'indisponibile'
          ? 503
          : 502;
  return new ApiError(status, `errors.procedure.relazione.${err.codice}`);
}

const percorsoPdf = (proceduraId: string, kdoc: string) =>
  `procedure-relazioni/${proceduraId}/${kdoc.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;

export function registerRelazioneRoutes(app: FastifyInstance, deps: RelazioneDeps): void {
  const { db, cache, service, bucket, aiws, codAtto } = deps;

  /** The procedure must exist in the view; its company's identifier, if any. */
  async function identifica(
    id: string,
  ): Promise<{ tipo: IdentificativoRelazione; valore: string } | null> {
    const riga = (await service.vista()).perId.get(id);
    const parsed = parseIdProcedura(id);
    if (!riga || !parsed) throw new ApiError(404, 'errors.common.notFound');
    const cf = (riga.codice_fiscale ?? '').replace(/\s+/g, '').toUpperCase();
    if (/^\d{11}$/.test(cf) || /^[A-Z0-9]{16}$/.test(cf)) {
      return { tipo: 'codice_fiscale', valore: cf };
    }
    if (parsed.fonte === 'fallco') {
      const doc = cache.proceduraDocs().find((d) => d.id === parsed.docId);
      const piva = (doc?.debitore?.partita_iva ?? '').replace(/\s+/g, '');
      if (/^\d{11}$/.test(piva)) return { tipo: 'partita_iva', valore: piva };
    }
    return null;
  }

  async function vista(
    stato: RelazioneCuratore,
    identificativo: IdentificativoRelazione | null,
  ): Promise<RelazioneCuratoreResponse> {
    const utenti = new Map((await usersRepo.listAll(db)).map((u) => [u.id, u.username]));
    const nome = (uid: string) => utenti.get(uid) ?? null;
    const quando = (d: DocumentoRelazione) => d.atto.data_deposito ?? d.richiesto_at;
    const documenti = Object.values(stato.documenti)
      .sort((a, b) => quando(b).localeCompare(quando(a)))
      .map(({ storage_path: _p, lotto: _l, ...d }) => ({
        ...d,
        richiesto_by_nome: nome(d.richiesto_by),
      }));
    const prenotato =
      stato.in_corso !== null &&
      Date.now() - Date.parse(stato.in_corso.at) < procedureRelazioniRepo.PRENOTAZIONE_MS;
    return {
      relazione: {
        abilitata: aiws !== null,
        identificativo,
        cod_atto: codAtto,
        ricerca: stato.ricerca ? { ...stato.ricerca, by_nome: nome(stato.ricerca.by) } : null,
        documenti,
        in_corso: prenotato,
      },
    };
  }

  /** One look at a batch still being prepared; stores the PDF once it is there. */
  async function controlla(id: string, doc: DocumentoRelazione): Promise<void> {
    if (!aiws || doc.stato !== 'in_preparazione' || !doc.lotto) return;
    const ultimo = doc.controllato_at ? Date.parse(doc.controllato_at) : 0;
    if (Date.now() - ultimo < CONTROLLO_OGNI_MS) return;
    const adesso = new Date();
    try {
      const r = await aiws.scaricaLotto(doc.lotto);
      if (r.stato === 'non_pronto') {
        const scaduto = adesso.getTime() - Date.parse(doc.richiesto_at) > LOTTO_SCADE_DOPO_MS;
        await procedureRelazioniRepo.salvaDocumento(db, id, {
          ...doc,
          controllato_at: adesso,
          ...(scaduto ? { stato: 'errore' as const, errore: 'scaduto' } : {}),
        });
        return;
      }
      const path = percorsoPdf(id, doc.kdoc);
      await bucket.file(path).save(Buffer.from(r.pdf), {
        contentType: 'application/pdf',
        resumable: false,
        metadata: { cacheControl: 'private, no-store' },
      });
      await procedureRelazioniRepo.salvaDocumento(db, id, {
        ...doc,
        stato: 'pronto',
        controllato_at: adesso,
        pronto_at: adesso,
        storage_path: path,
        bytes: r.pdf.length,
        errore: null,
      });
      await activityRepo.appendEvent(db, {
        listing_id: soggettoProcedura(id),
        type: 'relazione_scaricata',
        actor_id: null,
        details: { kdoc: doc.kdoc, data_deposito: doc.atto.data_deposito },
      });
    } catch (err) {
      if (!(err instanceof AiwsError)) throw err;
      app.log.warn({ proceduraId: id, aiws: err.codice }, 'relazione: batch check failed');
      const definitivo = err.codice === 'scaduto' || err.codice === 'formato';
      await procedureRelazioniRepo.salvaDocumento(db, id, {
        ...doc,
        controllato_at: adesso,
        ...(definitivo ? { stato: 'errore' as const, errore: err.codice } : {}),
      });
    }
  }

  /** Runs one paid call under the procedure's reservation. */
  async function aPagamento<T>(id: string, userId: string, fn: () => Promise<T>): Promise<T> {
    if (!(await procedureRelazioniRepo.prenota(db, id, userId))) {
      throw new ApiError(409, 'errors.procedure.relazione.inCorso');
    }
    try {
      return await fn();
    } catch (err) {
      await procedureRelazioniRepo.rilascia(db, id);
      if (err instanceof AiwsError) {
        app.log.warn(
          { proceduraId: id, aiws: err.codice, status: err.status },
          'relazione: AIWS error',
        );
        throw erroreApi(err);
      }
      throw err;
    }
  }

  function richiedeAiws(): AiwsClient {
    if (!aiws) throw new ApiError(503, 'errors.procedure.relazione.nonConfigurata');
    return aiws;
  }

  app.get<{ Params: { id: string } }>('/procedure/:id/relazione', vistaProcedure, async (req) => {
    const { id } = req.params;
    const identificativo = await identifica(id);
    let stato = await procedureRelazioniRepo.get(db, id);
    const inAttesa = Object.values(stato.documenti).filter((d) => d.stato === 'in_preparazione');
    if (inAttesa.length > 0) {
      for (const d of inAttesa) await controlla(id, d);
      stato = await procedureRelazioniRepo.get(db, id);
    }
    return vista(stato, identificativo?.tipo ?? null);
  });

  app.post<{ Params: { id: string } }>(
    '/procedure/:id/relazione/ricerca',
    vistaProcedure,
    async (req) => {
      const { id } = req.params;
      const client = richiedeAiws();
      const identificativo = await identifica(id);
      if (!identificativo)
        throw new ApiError(409, 'errors.procedure.relazione.senzaIdentificativo');
      const userId = req.user!.id;

      await aPagamento(id, userId, async () => {
        // Read again under the reservation: a request that got here just
        // behind another one must find its answer, not pay for it again.
        const attuale = await procedureRelazioniRepo.get(db, id);
        if (attuale.ricerca && Date.now() - Date.parse(attuale.ricerca.at) < RICERCA_RECENTE_MS) {
          await procedureRelazioniRepo.rilascia(db, id);
          return;
        }
        const { atti, idRichiesta } = await client.cercaAtti(identificativo);
        const atto: AttoRelazione | null = atti[0] ?? null;
        await procedureRelazioniRepo.salvaRicerca(db, id, {
          at: new Date(),
          by: userId,
          identificativo: identificativo.tipo,
          esito: atto ? 'trovato' : 'nessun_atto',
          atto,
          totale: atti.length,
          id_richiesta: idRichiesta,
        });
        await activityRepo.appendEvent(db, {
          listing_id: soggettoProcedura(id),
          type: 'relazione_cercata',
          actor_id: userId,
          details: {
            esito: atto ? 'trovato' : 'nessun_atto',
            data_deposito: atto?.data_deposito ?? null,
          },
        });
      });
      return vista(await procedureRelazioniRepo.get(db, id), identificativo.tipo);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/procedure/:id/relazione/documento',
    vistaProcedure,
    async (req) => {
      const { id } = req.params;
      const client = richiedeAiws();
      const parsed = RichiediDocumentoRelazioneRequestSchema.safeParse(req.body);
      if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
      const { kdoc } = parsed.data;
      const identificativo = await identifica(id);
      const stato = await procedureRelazioniRepo.get(db, id);

      // Already paid for (ready or on its way): never ask again.
      const esistente = stato.documenti[kdoc];
      if (esistente && esistente.stato !== 'errore') {
        return vista(stato, identificativo?.tipo ?? null);
      }
      // Only the act the last lookup showed the operator.
      const atto = stato.ricerca?.atto;
      if (!atto || atto.kdoc !== kdoc) {
        throw new ApiError(409, 'errors.procedure.relazione.ricercaDaRifare');
      }
      const userId = req.user!.id;
      const ricercaAt = Date.parse(stato.ricerca!.at);
      const idRichiesta =
        Date.now() - ricercaAt < SCONTO_ENTRO_MS ? stato.ricerca!.id_richiesta : null;

      await aPagamento(id, userId, async () => {
        const attuale = (await procedureRelazioniRepo.get(db, id)).documenti[kdoc];
        if (attuale && attuale.stato !== 'errore') {
          await procedureRelazioniRepo.rilascia(db, id);
          return;
        }
        const { lotto } = await client.richiediDocumento(kdoc, idRichiesta);
        await procedureRelazioniRepo.salvaDocumento(
          db,
          id,
          {
            kdoc,
            atto,
            stato: 'in_preparazione',
            lotto,
            richiesto_at: new Date(),
            richiesto_by: userId,
            controllato_at: null,
            pronto_at: null,
            storage_path: null,
            bytes: null,
            errore: null,
          },
          { rilascia: true },
        );
        await activityRepo.appendEvent(db, {
          listing_id: soggettoProcedura(id),
          type: 'relazione_richiesta',
          actor_id: userId,
          details: { kdoc, data_deposito: atto.data_deposito },
        });
      });
      return vista(await procedureRelazioniRepo.get(db, id), identificativo?.tipo ?? null);
    },
  );

  app.get<{ Params: { id: string }; Querystring: { kdoc?: string } }>(
    '/procedure/:id/relazione/pdf',
    vistaProcedure,
    async (req, reply) => {
      const { id } = req.params;
      if (!parseIdProcedura(id)) throw new ApiError(404, 'errors.common.notFound');
      const stato = await procedureRelazioniRepo.get(db, id);
      const doc = req.query.kdoc ? stato.documenti[req.query.kdoc] : undefined;
      if (!doc || doc.stato !== 'pronto' || !doc.storage_path) {
        throw new ApiError(404, 'errors.common.notFound');
      }
      const [contenuto] = await bucket.file(doc.storage_path).download();
      app.log.info(
        { proceduraId: id, kdoc: doc.kdoc, userId: req.user!.id },
        'relazione: PDF opened',
      );
      const nomeFile = `relazione-${doc.atto.data_deposito ?? doc.kdoc}.pdf`;
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `inline; filename="${nomeFile}"`)
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(contenuto);
    },
  );
}
