// A person's shareholdings in companies, from the Registro Imprese through
// InfoCamere AIWS — "Assetti proprietari", block PAR read as data
// (API_CONTRACT.md §13.2, DATA_MODEL.md §22, DOMAIN_RULES.md §16). Asked for
// by hand, never by itself: both steps are paid on the Telemaco account, so
// the operator decides, step by step:
//   1. POST …/partecipazioni/ricerca — does the code hold shares anywhere?
//      "Nothing found" (or the code not on the register) is an answer;
//   2. POST …/partecipazioni/dati — the shareholdings themselves (company,
//      share, right held and every field InfoCamere sends), online.
// Every AIWS call is awaited inside its request: Cloud Run truncates work left
// after the response.
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  PartecipazioniSisterResponseSchema,
  soggettoPersona,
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
import { AiwsError, type AiwsClient } from '../../integrations/aiws/client.js';

export interface PartecipazioniDeps {
  db: Firestore;
  /** Null when the InfoCamere credentials are not configured. */
  aiws: AiwsClient | null;
}

const vistaSister = { config: { auth: { vista: 'sister' as const } } };

/** The same call this soon after the last one answers with the last one: a
 *  quick second click must not pay again. */
const RECENTE_MS = 60_000;

const recente = (at: string | null | undefined) =>
  Boolean(at) && Date.now() - Date.parse(at!) < RECENTE_MS;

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

export function registerPartecipazioniRoutes(app: FastifyInstance, deps: PartecipazioniDeps): void {
  const { db, aiws } = deps;

  async function persona(id: string) {
    const p = await sisterPersoneRepo.getById(db, id);
    if (!p) throw new ApiError(404, 'errors.common.notFound');
    return p;
  }

  async function vista(stato: PartecipazioniSister): Promise<PartecipazioniSisterResponse> {
    const utenti = new Map((await usersRepo.listAll(db)).map((u) => [u.id, u.username]));
    const nome = (uid: string) => utenti.get(uid) ?? null;
    return PartecipazioniSisterResponseSchema.parse({
      partecipazioni: {
        abilitata: aiws !== null,
        ricerca: stato.ricerca ? { ...stato.ricerca, by_nome: nome(stato.ricerca.by) } : null,
        dati: stato.dati ? { ...stato.dati, by_nome: nome(stato.dati.by) } : null,
        in_corso:
          stato.in_corso !== null &&
          Date.now() - Date.parse(stato.in_corso.at) < sisterPartecipazioniRepo.PRENOTAZIONE_MS,
      },
    });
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
      await persona(req.params.id);
      return vista(await sisterPartecipazioniRepo.get(db, req.params.id));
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
        if (recente((await sisterPartecipazioniRepo.get(db, id)).ricerca?.at)) {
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
    '/sister/persone/:id/partecipazioni/dati',
    vistaSister,
    async (req) => {
      const { id } = req.params;
      const client = richiedeAiws();
      const p = await persona(id);
      const userId = req.user!.id;
      // Only after a lookup that found something: no paying for an empty sheet.
      if ((await sisterPartecipazioniRepo.get(db, id)).ricerca?.esito !== 'trovato') {
        throw new ApiError(409, 'errors.sister.infocamere.ricercaDaRifare');
      }

      await aPagamento(id, userId, async () => {
        if (recente((await sisterPartecipazioniRepo.get(db, id)).dati?.at)) {
          await sisterPartecipazioniRepo.rilascia(db, id);
          return;
        }
        const r = await client.datiPartecipazioni(p.codice_fiscale);
        const partecipazioni = r.esito === 'trovato' ? r.partecipazioni : [];
        await sisterPartecipazioniRepo.salvaDati(db, id, {
          at: new Date(),
          by: userId,
          esito: r.esito,
          partecipazioni,
        });
        await activityRepo.appendEvent(db, {
          listing_id: soggettoPersona(id),
          type: 'partecipazioni_richieste',
          actor_id: userId,
          details: { esito: r.esito, partecipazioni: partecipazioni.length },
        });
      });
      return vista(await sisterPartecipazioniRepo.get(db, id));
    },
  );
}
