// Named groups of a view's items (API_CONTRACT.md §14, DATA_MODEL.md §23):
// the same routes for the "Ricerche Sister" people and the "Procedure
// concorsuali" procedures, each under its view's prefix and gate. Members
// must be items the view knows; a member deleted later is left out of the
// answers (and taken out of the groups by the view that deletes it).
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  CreaGruppoRequestSchema,
  GruppiListResponseSchema,
  GruppoResponseSchema,
  MembriGruppoRequestSchema,
  ModificaGruppoRequestSchema,
  coloreDiRiserva,
  coloreLibero,
  type Gruppo,
  type Vista,
  type VistaGruppi,
} from '@pvp/shared';
import { gruppiRepo, usersRepo } from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';

export interface GruppiDeps {
  db: Firestore;
  /** Which view's groups, and the route prefix and gate that go with it. */
  vista: VistaGruppi & Vista;
  prefisso: string;
  /** The ids of the view's items that exist now. */
  esistenti: () => Promise<Set<string>>;
}

export function registerGruppiRoutes(app: FastifyInstance, deps: GruppiDeps): void {
  const { db, vista, prefisso, esistenti } = deps;
  const gate = { config: { auth: { vista } } };

  async function vistaGruppo(g: Gruppo, presenti?: Set<string>) {
    const [utenti, ok] = await Promise.all([usersRepo.listAll(db), presenti ?? esistenti()]);
    const nome = new Map(utenti.map((u) => [u.id, u.username]));
    return {
      id: g.id,
      nome: g.nome,
      membri: g.membri.filter((m) => ok.has(m)),
      colore: g.colore ?? coloreDiRiserva(g.id),
      aggiunti: Object.fromEntries(Object.entries(g.aggiunti).filter(([m]) => ok.has(m))),
      creato_at: g.creato_at,
      creato_by_nome: nome.get(g.creato_by) ?? null,
      modificato_at: g.modificato_at,
    };
  }

  /** Every id must be an item of the view. */
  async function controllaMembri(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const ok = await esistenti();
    if (ids.some((id) => !ok.has(id))) throw new ApiError(400, 'errors.gruppi.membroSconosciuto');
  }

  async function gruppo(id: string): Promise<Gruppo> {
    const g = await gruppiRepo.get(db, vista, id);
    if (!g) throw new ApiError(404, 'errors.common.notFound');
    return g;
  }

  app.get(`${prefisso}/gruppi`, gate, async () => {
    const [gruppi, presenti] = await Promise.all([gruppiRepo.list(db, vista), esistenti()]);
    return GruppiListResponseSchema.parse({
      gruppi: await Promise.all(gruppi.map((g) => vistaGruppo(g, presenti))),
    });
  });

  app.post(`${prefisso}/gruppi`, gate, async (req, reply) => {
    const parsed = CreaGruppoRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
    await controllaMembri(parsed.data.membri);
    const colore =
      parsed.data.colore ??
      coloreLibero(
        (await gruppiRepo.list(db, vista)).map((g) => g.colore ?? coloreDiRiserva(g.id)),
      );
    const esito = await gruppiRepo.crea(
      db,
      vista,
      parsed.data.nome,
      parsed.data.membri,
      colore,
      req.user!.id,
    );
    if ('esistente' in esito) {
      throw new ApiError(409, 'errors.gruppi.duplicato', { id: esito.esistente });
    }
    reply.code(201);
    return GruppoResponseSchema.parse({ gruppo: await vistaGruppo(esito.creato) });
  });

  app.patch<{ Params: { gid: string } }>(`${prefisso}/gruppi/:gid`, gate, async (req) => {
    const parsed = ModificaGruppoRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
    const esito = await gruppiRepo.modifica(db, vista, req.params.gid, parsed.data, req.user!.id);
    if (esito === 'assente') throw new ApiError(404, 'errors.common.notFound');
    if (esito === 'duplicato') throw new ApiError(409, 'errors.gruppi.duplicato');
    return GruppoResponseSchema.parse({ gruppo: await vistaGruppo(await gruppo(req.params.gid)) });
  });

  app.post<{ Params: { gid: string } }>(`${prefisso}/gruppi/:gid/membri`, gate, async (req) => {
    const parsed = MembriGruppoRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
    await controllaMembri(parsed.data.aggiungi);
    const esito = await gruppiRepo.modificaMembri(
      db,
      vista,
      req.params.gid,
      parsed.data.aggiungi,
      parsed.data.togli,
      req.user!.id,
    );
    if (esito === 'assente') throw new ApiError(404, 'errors.common.notFound');
    if (esito === 'troppi') throw new ApiError(400, 'errors.gruppi.troppi');
    return GruppoResponseSchema.parse({ gruppo: await vistaGruppo(await gruppo(req.params.gid)) });
  });

  app.delete<{ Params: { gid: string } }>(`${prefisso}/gruppi/:gid`, gate, async (req, reply) => {
    if (!(await gruppiRepo.elimina(db, vista, req.params.gid))) {
      throw new ApiError(404, 'errors.common.notFound');
    }
    return reply.code(204).send();
  });
}
