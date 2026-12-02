// The weekly Slack digest (API_CONTRACT.md §15, DOMAIN_RULES.md §18).
//
// - `POST /slack/digest {settimanale: true}`: every Monday at 09:00 the
//   scraper's machine asks here to post the closed week's messages that an
//   administrator approved. Only the scraper's token gets in (a Google
//   identity token of a service account of this project); each message goes
//   out once however often asked.
// - `/admin/slack/settimana…`: the administrator's preview of the closed
//   week's two messages (Immobili, Crediti), from Friday on — take a lot out
//   (the next moves up), approve, withdraw the approval, post by hand when
//   the Monday call did not. With `?quale=corrente`, the same on the week
//   still running, to send it early by hand.
//
// Every step is awaited before answering — Cloud Run cuts work left after
// the response (DEPLOYMENT.md).
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  SlackSettimanaResponseSchema,
  TIPI_SETTIMANALE,
  TipoSettimanaleSchema,
  invioPrevisto,
  settimanaChiusa,
  settimanaInCorso,
  type Settimana,
  type TipoSettimanale,
} from '@pvp/shared';
import { adminEventsRepo, slackSettimanaleRepo, usersRepo } from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import {
  congelaMessaggio,
  inviaMessaggio,
  statoMessaggio,
  type EsitoInvio,
  type InviaSlack,
  type SettimanaDeps,
} from './settimana.js';
import type { VerificaToken } from './token.js';

export type { InviaSlack } from './settimana.js';

export interface DigestDeps {
  db: Firestore;
  /** Null = no webhook configured: the scraper's route is 404 and nothing
   *  can be posted, but the preview still works. */
  invia: InviaSlack | null;
  verifica: VerificaToken | null;
  baseUrl: string;
  /** The clock (tests stand on a chosen day). */
  ora?: () => Date;
}

const RichiestaSchema = z.object({ settimanale: z.literal(true) });
const ParamsSchema = z.object({ tipo: TipoSettimanaleSchema });
const ParamsLottoSchema = z.object({ tipo: TipoSettimanaleSchema, id: z.string().min(1) });
/** Which week the administrator works on: the closed one (the default, the
 *  Monday message) or the one still running, to send early by hand. */
const QualeSchema = z.object({ quale: z.enum(['chiusa', 'corrente']).default('chiusa') });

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

function rifiutato(r: slackSettimanaleRepo.Rifiuto | null): void {
  if (r === 'gia_inviato') throw new ApiError(409, 'errors.slackSettimanale.giaInviato');
  if (r === 'non_approvato') throw new ApiError(409, 'errors.slackSettimanale.nonApprovato');
}

export function registerDigestModule(app: FastifyInstance, deps: DigestDeps): void {
  const { db, invia, verifica } = deps;
  const s: SettimanaDeps = {
    db,
    invia,
    baseUrl: deps.baseUrl,
    ora: deps.ora ?? (() => new Date()),
  };

  // ---- the scraper's Monday call ----

  app.post('/slack/digest', { config: { auth: { public: true } } }, async (req) => {
    if (!invia || !verifica) throw new ApiError(404, 'errors.common.notFound');

    const auth = req.headers.authorization;
    const token =
      typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const chi = token ? await verifica(token).catch(() => null) : null;
    if (!chi) throw new ApiError(401, 'errors.auth.unauthenticated');
    // The daily `{scope, started_at}` of before 2026-12 is refused here.
    if (!RichiestaSchema.safeParse(req.body).success) {
      throw new ApiError(400, 'errors.common.validation');
    }

    const settimana = settimanaChiusa(s.ora());
    const esiti = {} as Record<TipoSettimanale, EsitoInvio>;
    for (const tipo of TIPI_SETTIMANALE) {
      esiti[tipo] = await inviaMessaggio(s, tipo, settimana, req.log);
    }
    req.log.info({ settimana: settimana.dal, esiti, chi }, 'slack settimanale');
    // A Slack failure: the scraper asks again later; what went out stays out.
    if (Object.values(esiti).includes('errore')) {
      throw new ApiError(502, 'errors.digest.invioFallito');
    }
    return { settimana: settimana.dal, esiti };
  });

  // ---- the administrator's preview ----

  const soloAdmin = { config: { auth: { role: 'admin' as const } } };

  function settimanaDi(req: { query: unknown }): { settimana: Settimana; inCorso: boolean } {
    const q = QualeSchema.safeParse(req.query ?? {});
    if (!q.success) throw new ApiError(400, 'errors.common.validation');
    const inCorso = q.data.quale === 'corrente';
    return { settimana: inCorso ? settimanaInCorso(s.ora()) : settimanaChiusa(s.ora()), inCorso };
  }

  async function nomi(): Promise<Map<string, string>> {
    return new Map((await usersRepo.listAll(db)).map((u) => [u.id, u.username]));
  }

  async function registra(
    actorId: string,
    tipo: TipoSettimanale,
    dal: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await adminEventsRepo.append(db, {
      type: 'slack_settimanale_changed',
      actor_id: actorId,
      subject: `slack/${tipo}-${dal}`,
      details,
    });
  }

  app.get('/admin/slack/settimana', soloAdmin, async (req) => {
    const { settimana, inCorso } = settimanaDi(req);
    const n = await nomi();
    const messaggi = [];
    for (const tipo of TIPI_SETTIMANALE) {
      messaggi.push((await statoMessaggio(s, tipo, settimana, n, req.log)).vista);
    }
    return SlackSettimanaResponseSchema.parse({
      dal: settimana.dal,
      al: settimana.al,
      invio_previsto: invioPrevisto(settimana).toISOString(),
      in_corso: inCorso,
      messaggi,
    });
  });

  async function escludi(
    req: { params: unknown; query: unknown; user?: { id: string } },
    fuori: boolean,
  ) {
    const p = ParamsLottoSchema.safeParse(req.params);
    if (!p.success) throw new ApiError(400, 'errors.common.validation');
    const { settimana } = settimanaDi(req);
    rifiutato(await slackSettimanaleRepo.escludi(db, p.data.tipo, settimana, p.data.id, fuori));
    await registra(req.user!.id, p.data.tipo, settimana.dal, {
      azione: fuori ? 'tolta' : 'rimessa',
      listing_id: p.data.id,
    });
  }

  app.put('/admin/slack/settimana/:tipo/esclusi/:id', soloAdmin, async (req, reply) => {
    await escludi(req, true);
    return reply.code(204).send();
  });

  app.delete('/admin/slack/settimana/:tipo/esclusi/:id', soloAdmin, async (req, reply) => {
    await escludi(req, false);
    return reply.code(204).send();
  });

  app.post('/admin/slack/settimana/:tipo/approva', soloAdmin, async (req) => {
    const p = ParamsSchema.safeParse(req.params);
    if (!p.success) throw new ApiError(400, 'errors.common.validation');
    const { tipo } = p.data;
    const { settimana, inCorso } = settimanaDi(req);
    rifiutato(await congelaMessaggio(s, tipo, settimana, req.user!.id));
    await registra(req.user!.id, tipo, settimana.dal, { azione: 'approvato' });
    // The closed week approved after its Monday 09:00: no call will come for
    // it — out now. The running week waits for «Invia ora» (or its Monday).
    const esito =
      !inCorso && s.ora() >= invioPrevisto(settimana) && invia
        ? await inviaMessaggio(s, tipo, settimana, req.log)
        : null;
    if (esito === 'errore') throw new ApiError(502, 'errors.digest.invioFallito');
    return { stato: esito === 'inviato' ? 'inviato' : 'approvato' };
  });

  app.delete('/admin/slack/settimana/:tipo/approva', soloAdmin, async (req, reply) => {
    const p = ParamsSchema.safeParse(req.params);
    if (!p.success) throw new ApiError(400, 'errors.common.validation');
    const { settimana } = settimanaDi(req);
    rifiutato(await slackSettimanaleRepo.annulla(db, p.data.tipo, settimana));
    await registra(req.user!.id, p.data.tipo, settimana.dal, { azione: 'annullato' });
    return reply.code(204).send();
  });

  // By hand, whenever the administrator chooses: when the Monday call did
  // not come (the Mac was off), or to send a week early.
  app.post('/admin/slack/settimana/:tipo/invia', soloAdmin, async (req) => {
    const p = ParamsSchema.safeParse(req.params);
    if (!p.success) throw new ApiError(400, 'errors.common.validation');
    if (!invia) throw new ApiError(404, 'errors.common.notFound');
    const { settimana } = settimanaDi(req);
    const esito = await inviaMessaggio(s, p.data.tipo, settimana, req.log, { aMano: true });
    if (esito === 'non_approvato') throw new ApiError(409, 'errors.slackSettimanale.nonApprovato');
    if (esito === 'gia_inviato' || esito === 'in_corso') {
      throw new ApiError(409, 'errors.slackSettimanale.giaInviato');
    }
    if (esito === 'errore') throw new ApiError(502, 'errors.digest.invioFallito');
    await registra(req.user!.id, p.data.tipo, settimana.dal, { azione: 'inviato' });
    return { stato: 'inviato' };
  });
}
