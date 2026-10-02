// Announcements and changelog.
//
// Reads are open to every signed-in account: both talk about the application
// as a whole, so no view gates them. Writes are admin-only and logged like the
// other administrative writes — an announcement speaks for the company to
// everyone who opens the dashboard.
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  BachecaResponseSchema,
  BachecaVoceResponseSchema,
  SetBachecaVoceRequestSchema,
  TipoBachecaSchema,
  extractPlainText,
  sanitizeRichText,
  type BachecaInput,
  type BachecaVoce,
  type TipoBacheca,
} from '@pvp/shared';
import { adminEventsRepo, bachecaRepo, usersRepo } from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';

/** Generous for a changelog, and still far below Firestore's 1 MB document. */
const TESTO_MAX_CHARS = 20_000;

export interface BachecaModuleDeps {
  db: Firestore;
}

function parseTipo(raw: string): TipoBacheca {
  const tipo = TipoBachecaSchema.safeParse(raw);
  if (!tipo.success) throw new ApiError(404, 'errors.common.notFound');
  return tipo.data;
}

function parseBody(raw: unknown): BachecaInput {
  const body = SetBachecaVoceRequestSchema.safeParse(raw);
  if (!body.success) throw new ApiError(400, 'errors.common.validation');
  const testo = sanitizeRichText(body.data.testo);
  if (extractPlainText(testo).length > TESTO_MAX_CHARS) {
    throw new ApiError(400, 'errors.common.validation');
  }
  return { titolo: body.data.titolo, testo, versione: body.data.versione };
}

async function usernames(db: Firestore): Promise<Map<string, string>> {
  const users = await usersRepo.listAll(db);
  return new Map(users.map((u) => [u.id, u.username]));
}

function toView(voce: BachecaVoce, names: Map<string, string>) {
  return { ...voce, autore: names.get(voce.created_by) ?? null };
}

export function registerBachecaModule(app: FastifyInstance, deps: BachecaModuleDeps): void {
  const { db } = deps;
  const adminOnly = { config: { auth: { role: 'admin' as const } } };

  app.get<{ Params: { tipo: string } }>('/bacheca/:tipo', async (req) => {
    const tipo = parseTipo(req.params.tipo);
    const [voci, names] = await Promise.all([bachecaRepo.listByTipo(db, tipo), usernames(db)]);
    return BachecaResponseSchema.parse({ voci: voci.map((v) => toView(v, names)) });
  });

  app.post<{ Params: { tipo: string } }>('/bacheca/:tipo', adminOnly, async (req, reply) => {
    const tipo = parseTipo(req.params.tipo);
    const input = parseBody(req.body);
    const voce = await bachecaRepo.create(db, tipo, input, req.user!.id);
    await adminEventsRepo.append(db, {
      type: 'bacheca_changed',
      actor_id: req.user!.id,
      subject: `bacheca/${voce.id}`,
      details: { tipo, azione: 'creata' },
    });
    reply.code(201);
    return BachecaVoceResponseSchema.parse({ voce: toView(voce, await usernames(db)) });
  });

  app.put<{ Params: { tipo: string; id: string } }>(
    '/bacheca/:tipo/:id',
    adminOnly,
    async (req) => {
      const tipo = parseTipo(req.params.tipo);
      const input = parseBody(req.body);
      const voce = await bachecaRepo.update(db, tipo, req.params.id, input, req.user!.id);
      if (!voce) throw new ApiError(404, 'errors.common.notFound');
      await adminEventsRepo.append(db, {
        type: 'bacheca_changed',
        actor_id: req.user!.id,
        subject: `bacheca/${voce.id}`,
        details: { tipo, azione: 'modificata' },
      });
      return BachecaVoceResponseSchema.parse({ voce: toView(voce, await usernames(db)) });
    },
  );

  app.delete<{ Params: { tipo: string; id: string } }>(
    '/bacheca/:tipo/:id',
    adminOnly,
    async (req, reply) => {
      const tipo = parseTipo(req.params.tipo);
      const removed = await bachecaRepo.remove(db, tipo, req.params.id);
      if (!removed) throw new ApiError(404, 'errors.common.notFound');
      await adminEventsRepo.append(db, {
        type: 'bacheca_changed',
        actor_id: req.user!.id,
        subject: `bacheca/${req.params.id}`,
        details: { tipo, azione: 'eliminata' },
      });
      return reply.code(204).send();
    },
  );
}
