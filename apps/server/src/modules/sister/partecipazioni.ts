// A person's shareholdings in companies, from the Registro Imprese through
// InfoCamere AIWS — "Assetti proprietari", block PAR (API_CONTRACT.md §13.2,
// DATA_MODEL.md §22, DOMAIN_RULES.md §16). Asked for by hand, never by
// itself: both steps are paid on the Telemaco account, so the operator
// decides, step by step:
//   1. POST …/partecipazioni/ricerca — does the code hold shares anywhere?
//      "Nothing found" (or the code not on the register) is an answer;
//   2. POST …/partecipazioni/documento — the PDF of the shareholdings, which
//      InfoCamere prepares asynchronously; GET …/partecipazioni checks the
//      batch and stores the PDF once it is there.
// The PDF lives in the private bucket and is served only by
// GET …/partecipazioni/pdf, behind the session. Every AIWS call is awaited
// inside its request: Cloud Run truncates work left after the response.
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  PartecipazioniSisterResponseSchema,
  nominativoTesto,
  soggettoPersona,
  type DocumentoPartecipazioni,
  type PartecipazioniSister,
  type PartecipazioniSisterResponse,
} from '@pvp/shared';
import {
  activityRepo,
  sisterPartecipazioniRepo,
  sisterPersoneRepo,
  usersRepo,
} from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import type { Bucket } from '../../storage.js';
import { AiwsError, type AiwsClient } from '../../integrations/aiws/client.js';

export interface PartecipazioniDeps {
  db: Firestore;
  bucket: Bucket;
  /** Null when the InfoCamere credentials are not configured. */
  aiws: AiwsClient | null;
}

const vistaSister = { config: { auth: { vista: 'sister' as const } } };

/** How often one open scheda may ask InfoCamere whether the PDF is ready. */
const CONTROLLO_OGNI_MS = 20_000;
/** InfoCamere keeps a batch about two weeks; past that it will never come. */
const LOTTO_SCADE_DOPO_MS = 15 * 24 * 3600_000;
/** A second lookup this soon answers with the last one: a quick second click
 *  must not pay again. */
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
  return new ApiError(status, `errors.sister.infocamere.${err.codice}`);
}

/** `partecipazioni_<name>_<date>.pdf`, safe on every system. */
export function nomeFilePartecipazioni(nome: string, data: string | null): string {
  const pulito = nome
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9.&'()-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 120)
    .replace(/[._-]+$/, '');
  return `partecipazioni_${pulito || 'persona'}_${data ?? 'senza-data'}.pdf`;
}

const percorsoPdf = (personaId: string) => `sister-partecipazioni/${personaId}/partecipazioni.pdf`;

export function registerPartecipazioniRoutes(app: FastifyInstance, deps: PartecipazioniDeps): void {
  const { db, bucket, aiws } = deps;

  async function persona(id: string) {
    const p = await sisterPersoneRepo.getById(db, id);
    if (!p) throw new ApiError(404, 'errors.common.notFound');
    return p;
  }

  async function vista(stato: PartecipazioniSister): Promise<PartecipazioniSisterResponse> {
    const utenti = new Map((await usersRepo.listAll(db)).map((u) => [u.id, u.username]));
    const nome = (uid: string) => utenti.get(uid) ?? null;
    const doc = stato.documento;
    return PartecipazioniSisterResponseSchema.parse({
      partecipazioni: {
        abilitata: aiws !== null,
        ricerca: stato.ricerca ? { ...stato.ricerca, by_nome: nome(stato.ricerca.by) } : null,
        documento: doc
          ? (({ lotto: _l, storage_path: _p, ...d }) => ({
              ...d,
              richiesto_by_nome: nome(d.richiesto_by),
            }))(doc)
          : null,
        in_corso:
          stato.in_corso !== null &&
          Date.now() - Date.parse(stato.in_corso.at) < sisterPartecipazioniRepo.PRENOTAZIONE_MS,
      },
    });
  }

  /** One look at a batch still being prepared; stores the PDF once it is there. */
  async function controlla(id: string, doc: DocumentoPartecipazioni): Promise<void> {
    if (!aiws || doc.stato !== 'in_preparazione' || !doc.lotto) return;
    const ultimo = doc.controllato_at ? Date.parse(doc.controllato_at) : 0;
    if (Date.now() - ultimo < CONTROLLO_OGNI_MS) return;
    const adesso = new Date();
    try {
      const r = await aiws.scaricaLotto(doc.lotto);
      if (r.stato === 'non_pronto') {
        const scaduto = adesso.getTime() - Date.parse(doc.richiesto_at) > LOTTO_SCADE_DOPO_MS;
        await sisterPartecipazioniRepo.salvaDocumento(db, id, {
          ...doc,
          controllato_at: adesso,
          ...(scaduto ? { stato: 'errore' as const, errore: 'scaduto' } : {}),
        });
        return;
      }
      const path = percorsoPdf(id);
      await bucket.file(path).save(Buffer.from(r.pdf), {
        contentType: 'application/pdf',
        resumable: false,
        metadata: { cacheControl: 'private, no-store' },
      });
      await sisterPartecipazioniRepo.salvaDocumento(db, id, {
        ...doc,
        stato: 'pronto',
        controllato_at: adesso,
        pronto_at: adesso,
        storage_path: path,
        bytes: r.pdf.length,
        errore: null,
      });
      await activityRepo.appendEvent(db, {
        listing_id: soggettoPersona(id),
        type: 'partecipazioni_scaricate',
        actor_id: null,
        details: {},
      });
    } catch (err) {
      if (!(err instanceof AiwsError)) throw err;
      app.log.warn({ personaId: id, aiws: err.codice }, 'partecipazioni: batch check failed');
      const definitivo = err.codice === 'scaduto' || err.codice === 'formato';
      await sisterPartecipazioniRepo.salvaDocumento(db, id, {
        ...doc,
        controllato_at: adesso,
        ...(definitivo ? { stato: 'errore' as const, errore: err.codice } : {}),
      });
    }
  }

  /** Runs one paid call under the person's reservation. */
  async function aPagamento<T>(id: string, userId: string, fn: () => Promise<T>): Promise<T> {
    if (!(await sisterPartecipazioniRepo.prenota(db, id, userId))) {
      throw new ApiError(409, 'errors.sister.infocamere.inCorso');
    }
    try {
      return await fn();
    } catch (err) {
      await sisterPartecipazioniRepo.rilascia(db, id);
      if (err instanceof AiwsError) {
        app.log.warn(
          { personaId: id, aiws: err.codice, status: err.status },
          'partecipazioni: AIWS error',
        );
        throw erroreApi(err);
      }
      throw err;
    }
  }

  function richiedeAiws(): AiwsClient {
    if (!aiws) throw new ApiError(503, 'errors.sister.infocamere.nonConfigurata');
    return aiws;
  }

  app.get<{ Params: { id: string } }>(
    '/sister/persone/:id/partecipazioni',
    vistaSister,
    async (req) => {
      const { id } = req.params;
      await persona(id);
      let stato = await sisterPartecipazioniRepo.get(db, id);
      if (stato.documento?.stato === 'in_preparazione') {
        await controlla(id, stato.documento);
        stato = await sisterPartecipazioniRepo.get(db, id);
      }
      return vista(stato);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/sister/persone/:id/partecipazioni/ricerca',
    vistaSister,
    async (req) => {
      const { id } = req.params;
      const client = richiedeAiws();
      const p = await persona(id);
      const userId = req.user!.id;

      await aPagamento(id, userId, async () => {
        // Read again under the reservation: a request that got here just
        // behind another one must find its answer, not pay for it again.
        const attuale = await sisterPartecipazioniRepo.get(db, id);
        if (attuale.ricerca && Date.now() - Date.parse(attuale.ricerca.at) < RICERCA_RECENTE_MS) {
          await sisterPartecipazioniRepo.rilascia(db, id);
          return;
        }
        const r = await client.cercaSoci(p.codice_fiscale);
        const esito = r.posizioni === 0 ? 'nessun_risultato' : 'trovato';
        await sisterPartecipazioniRepo.salvaRicerca(db, id, {
          at: new Date(),
          by: userId,
          esito,
          posizioni: r.posizioni,
          id_richiesta: r.idRichiesta,
        });
        await activityRepo.appendEvent(db, {
          listing_id: soggettoPersona(id),
          type: 'partecipazioni_cercate',
          actor_id: userId,
          details: { esito, posizioni: r.posizioni },
        });
      });
      return vista(await sisterPartecipazioniRepo.get(db, id));
    },
  );

  app.post<{ Params: { id: string } }>(
    '/sister/persone/:id/partecipazioni/documento',
    vistaSister,
    async (req) => {
      const { id } = req.params;
      const client = richiedeAiws();
      const p = await persona(id);
      const userId = req.user!.id;
      const stato = await sisterPartecipazioniRepo.get(db, id);

      // Already paid for (ready or on its way): never ask again.
      if (stato.documento && stato.documento.stato !== 'errore') return vista(stato);
      // Only after a lookup that found something.
      if (stato.ricerca?.esito !== 'trovato') {
        throw new ApiError(409, 'errors.sister.infocamere.ricercaDaRifare');
      }

      await aPagamento(id, userId, async () => {
        const r = await client.richiediPartecipazioni(p.codice_fiscale);
        const adesso = new Date();
        await sisterPartecipazioniRepo.salvaDocumento(
          db,
          id,
          r.esito === 'lotto'
            ? {
                stato: 'in_preparazione',
                lotto: r.lotto,
                richiesto_at: adesso,
                richiesto_by: userId,
                controllato_at: null,
                pronto_at: null,
                storage_path: null,
                bytes: null,
                errore: null,
              }
            : {
                stato: 'errore',
                lotto: null,
                richiesto_at: adesso,
                richiesto_by: userId,
                controllato_at: adesso,
                pronto_at: null,
                storage_path: null,
                bytes: null,
                errore: 'nessun_risultato',
              },
          { rilascia: true },
        );
        await activityRepo.appendEvent(db, {
          listing_id: soggettoPersona(id),
          type: 'partecipazioni_richieste',
          actor_id: userId,
          details: { esito: r.esito },
        });
      });
      return vista(await sisterPartecipazioniRepo.get(db, id));
    },
  );

  app.get<{ Params: { id: string }; Querystring: { scarica?: string } }>(
    '/sister/persone/:id/partecipazioni/pdf',
    vistaSister,
    async (req, reply) => {
      const { id } = req.params;
      const p = await persona(id);
      const doc = (await sisterPartecipazioniRepo.get(db, id)).documento;
      if (doc?.stato !== 'pronto' || !doc.storage_path) {
        throw new ApiError(404, 'errors.common.notFound');
      }
      const [contenuto] = await bucket.file(doc.storage_path).download();
      app.log.info({ personaId: id, userId: req.user!.id }, 'partecipazioni: PDF opened');
      const nomeFile = nomeFilePartecipazioni(
        nominativoTesto(p) ?? p.codice_fiscale,
        doc.pronto_at ? doc.pronto_at.slice(0, 10) : null,
      );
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
    },
  );
}
