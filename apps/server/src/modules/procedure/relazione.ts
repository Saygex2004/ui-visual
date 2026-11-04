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
import { randomUUID } from 'node:crypto';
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
  /** Largest report an operator may upload. */
  maxBytes: number;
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

const oggi = () => new Date().toISOString().slice(0, 10);

/** `relazione_<procedure name>_<report date>.pdf`, safe on every system: no
 *  accents, no characters a file system refuses, spaces as underscores. */
export function nomeFileRelazione(nomeProcedura: string, data: string | null): string {
  const pulito = nomeProcedura
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9.&'()-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 120)
    .replace(/[._-]+$/, '');
  return `relazione_${pulito || 'procedura'}_${data ?? 'senza-data'}.pdf`;
}

const percorsoPdf = (proceduraId: string, kdoc: string) =>
  `procedure-relazioni/${proceduraId}/${kdoc.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;

export function registerRelazioneRoutes(app: FastifyInstance, deps: RelazioneDeps): void {
  const { db, cache, service, bucket, aiws, codAtto, maxBytes } = deps;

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
    const caricate = Object.values(stato.caricate)
      .sort((a, b) => b.data_relazione.localeCompare(a.data_relazione))
      .map(({ storage_path: _p, ...c }) => ({ ...c, caricata_by_nome: nome(c.caricata_by) }));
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
        caricate,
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

  /** The procedure's name, for the file name; the procedure must be listed. */
  async function nomeProcedura(id: string): Promise<string> {
    const riga = (await service.vista()).perId.get(id);
    if (!riga || !parseIdProcedura(id)) throw new ApiError(404, 'errors.common.notFound');
    return riga.nome;
  }

  app.post<{ Params: { id: string }; Querystring: { data?: string } }>(
    '/procedure/:id/relazione/caricate',
    vistaProcedure,
    async (req, reply) => {
      const { id } = req.params;
      await nomeProcedura(id);
      const identificativo = await identifica(id);
      const data = req.query.data ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data)) || data > oggi()) {
        throw new ApiError(400, 'errors.procedure.relazione.dataNonValida');
      }
      const file = await req.file({ limits: { files: 1, fileSize: maxBytes } });
      if (!file) throw new ApiError(400, 'errors.common.validation');
      let contenuto: Buffer;
      try {
        contenuto = await file.toBuffer();
      } catch (err) {
        if (err instanceof app.multipartErrors.RequestFileTooLargeError) {
          throw new ApiError(413, 'errors.procedure.relazione.troppoGrande', { maxBytes });
        }
        throw err;
      }
      if (file.file.truncated) {
        throw new ApiError(413, 'errors.procedure.relazione.troppoGrande', { maxBytes });
      }
      // A PDF by its content, not by what the browser claims.
      if (contenuto.subarray(0, 4).toString('latin1') !== '%PDF') {
        throw new ApiError(415, 'errors.procedure.relazione.soloPdf');
      }

      const cid = randomUUID();
      const storagePath = `procedure-relazioni/${id}/caricate/${cid}.pdf`;
      await bucket.file(storagePath).save(contenuto, {
        contentType: 'application/pdf',
        resumable: false,
        metadata: { cacheControl: 'private, no-store' },
      });
      await procedureRelazioniRepo.aggiungiCaricata(db, id, {
        id: cid,
        data_relazione: data,
        nome_file: (file.filename || 'relazione.pdf').slice(0, 200),
        caricata_at: new Date(),
        caricata_by: req.user!.id,
        storage_path: storagePath,
        bytes: contenuto.length,
      });
      await activityRepo.appendEvent(db, {
        listing_id: soggettoProcedura(id),
        type: 'relazione_caricata',
        actor_id: req.user!.id,
        details: { data_relazione: data },
      });
      reply.code(201);
      return vista(await procedureRelazioniRepo.get(db, id), identificativo?.tipo ?? null);
    },
  );

  app.delete<{ Params: { id: string; cid: string } }>(
    '/procedure/:id/relazione/caricate/:cid',
    vistaProcedure,
    async (req) => {
      const { id, cid } = req.params;
      await nomeProcedura(id);
      const rimossa = await procedureRelazioniRepo.rimuoviCaricata(db, id, cid);
      if (!rimossa) throw new ApiError(404, 'errors.common.notFound');
      await bucket
        .file(rimossa.storage_path)
        .delete({ ignoreNotFound: true })
        .catch((err: unknown) =>
          app.log.warn({ err, proceduraId: id }, 'relazione: stored PDF not removed'),
        );
      await activityRepo.appendEvent(db, {
        listing_id: soggettoProcedura(id),
        type: 'relazione_rimossa',
        actor_id: req.user!.id,
        details: { data_relazione: rimossa.data_relazione },
      });
      return vista(await procedureRelazioniRepo.get(db, id), (await identifica(id))?.tipo ?? null);
    },
  );

  /** A stored report: `?kdoc=` one from InfoCamere, `?caricata=` one uploaded
   *  by hand. Opened in the browser's viewer; `?scarica=1` asks the browser to
   *  save it. Either way the file is named relazione_<procedura>_<data>.pdf. */
  app.get<{
    Params: { id: string };
    Querystring: { kdoc?: string; caricata?: string; scarica?: string };
  }>('/procedure/:id/relazione/pdf', vistaProcedure, async (req, reply) => {
    const { id } = req.params;
    const nome = await nomeProcedura(id);
    const stato = await procedureRelazioniRepo.get(db, id);
    let percorso: string | null = null;
    let data: string | null = null;
    if (req.query.kdoc) {
      const doc = stato.documenti[req.query.kdoc];
      if (doc?.stato === 'pronto' && doc.storage_path) {
        percorso = doc.storage_path;
        data = doc.atto.data_atto ?? doc.atto.data_deposito;
      }
    } else if (req.query.caricata) {
      const caricata = stato.caricate[req.query.caricata];
      if (caricata) {
        percorso = caricata.storage_path;
        data = caricata.data_relazione;
      }
    }
    if (!percorso) throw new ApiError(404, 'errors.common.notFound');

    const [contenuto] = await bucket.file(percorso).download();
    app.log.info({ proceduraId: id, userId: req.user!.id }, 'relazione: PDF opened');
    const nomeFile = nomeFileRelazione(nome, data);
    const modo = req.query.scarica === '1' ? 'attachment' : 'inline';
    return reply
      .header('Content-Type', 'application/pdf')
      .header(
        'Content-Disposition',
        `${modo}; filename="${nomeFile}"; filename*=UTF-8''${encodeURIComponent(nomeFile)}`,
      )
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(contenuto);
  });
}
