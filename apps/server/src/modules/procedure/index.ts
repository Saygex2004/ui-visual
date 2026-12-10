// Procedure module (API_CONTRACT.md §12): the "Procedure concorsuali" view.
// Every route belongs to the `procedure` view, and every account holding it
// may read and write all of it — the questionnaire, the verdict and the
// operator entries alike (decided 2026-10-28: no separate editor role). One
// exception: only an administrator removes a Fallco procedure, or puts it back
// (2026-12-01).
//
// Fallco procedures are read-only facts (Part A); an operator entry is the
// only kind of procedure this module creates, edits or deletes. Removing a
// Fallco one hides it (`procedure_rimosse`) and touches nothing else: the
// imports rewrite Part A, and what was said about it must survive a change of
// mind. The questionnaire exists for both. Of a Fallco procedure, only the
// codice fiscale can be corrected (`procedure_correzioni`, 2026-12-10); a hand
// entry that turns out to be on Fallco is reconciled into it (riconcilia.ts,
// administrators only).
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  ActivityListResponseSchema,
  CorrezioneProceduraRequestSchema,
  CreateProceduraOperatoreRequestSchema,
  PatchSchedaProceduraRequestSchema,
  ProceduraDetailResponseSchema,
  ProcedureListResponseSchema,
  ProcedureRimosseResponseSchema,
  UpdateProceduraOperatoreRequestSchema,
  chiaveLotto,
  chiaveProceduraOperatore,
  idProceduraFallco,
  idProceduraOperatore,
  parseIdProcedura,
  proceduraConcorsualeSelection,
  proceduraDocKey,
  soggettoProcedura,
  type GemellaProcedura,
  type ProceduraDetail,
  type ProceduraOperatore,
  type SchedaProcedura,
  type SchedaProceduraPatch,
  type TipoProcedura,
  type UtenteProcedura,
  EsportaProcedureRequestSchema,
  EsportaProcedureResponseSchema,
  ProceduraDelLottoResponseSchema,
  propostaDaLotto,
  schedaVuota,
} from '@pvp/shared';
import type { SnapshotCache } from '../../cache/index.js';
import {
  activityRepo,
  adminEventsRepo,
  procedureCorrezioniRepo,
  procedureOperatoreRepo,
  procedureRiconciliateRepo,
  procedureRimosseRepo,
  gruppiRepo,
  procedureSchedeRepo,
  usersRepo,
} from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import { timelineWithActors } from '../activity/index.js';
import { registerGruppiRoutes } from '../gruppi/index.js';
import { gemellaFallco, riconcilia } from './riconcilia.js';
import type { ProcedureService, VistaIndicizzata } from './service.js';

export interface ProcedureModuleDeps {
  db: Firestore;
  cache: SnapshotCache;
  service: ProcedureService;
}

const vistaProcedure = { config: { auth: { vista: 'procedure' as const } } };
const soloAdmin = { config: { auth: { vista: 'procedure' as const, role: 'admin' as const } } };

/** The questionnaire fields, for comparing before and after. */
const CAMPI_SCHEDA = [
  'valutazione',
  'relazione',
  'crediti_partecipazioni_interessanti',
  'giudizi_in_corso',
  'asset_interessanti',
  'credito_privilegiato_cent',
  'credito_ipotecario_cent',
  'credito_prededuzione_cent',
  'credito_chirografario_cent',
  'cassa_cent',
  'attivo_min_cent',
  'attivo_max_cent',
  'attivita_svolta',
  'valutato_da',
  'stato_registro',
  'stato_registro_data_chiusura',
  // A re-check that confirms the same status still goes in the history.
  'stato_registro_verificato_at',
] as const satisfies readonly (keyof SchedaProcedura)[];

const CAMPI_OPERATORE = ['tipo', 'tribunale', 'numero', 'anno', 'nome', 'codice_fiscale'] as const;

function uguali(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function senzaUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Accounts that can be named as evaluators: the active ones, plus any
 *  already named here even if since disabled — a name on record must still
 *  resolve. Sorted for the picker. */
async function utentiNominabili(db: Firestore, giaNominati: readonly string[] = []) {
  const nominati = new Set(giaNominati);
  const tutti = await usersRepo.listAll(db);
  const utenti: UtenteProcedura[] = tutti
    .filter((u) => !u.disabled || nominati.has(u.id))
    .map((u) => ({ id: u.id, username: u.username }))
    .sort((a, b) => a.username.localeCompare(b.username, 'it'));
  return { utenti, attivi: new Set(tutti.filter((u) => !u.disabled).map((u) => u.id)) };
}

export function registerProcedureModule(app: FastifyInstance, deps: ProcedureModuleDeps): void {
  const { db, cache, service } = deps;

  // Named groups of procedures (API_CONTRACT.md §14).
  registerGruppiRoutes(app, {
    db,
    vista: 'procedure',
    prefisso: '/procedure',
    esistenti: async () => new Set((await service.vista()).perId.keys()),
  });

  // From a lot's scheda in a cluster (API_CONTRACT.md §12.5): the procedure
  // listing the lot, else what to enter so that one does.
  app.get<{ Params: { lid: string } }>('/procedure/lotto/:lid', vistaProcedure, async (req) => {
    const vista = await service.vista();
    const id = vista.perLotto.get(req.params.lid);
    const procedura = id ? (vista.perId.get(id) ?? null) : null;
    const lotto = vista.lottiPerId.get(req.params.lid);
    // A procedure an administrator removed is not offered again.
    const chiave = lotto ? chiaveLotto(lotto) : null;
    const rimossa = chiave !== null && vista.chiaviRimosse.has(chiave);
    return ProceduraDelLottoResponseSchema.parse({
      procedura,
      proposta: procedura || !lotto || rimossa ? null : propostaDaLotto(lotto),
    });
  });

  // CSV export (API_CONTRACT.md §12.4): one row per procedure, the table's
  // facts and the questionnaire; the page writes the file.
  app.post('/procedure/export', vistaProcedure, async (req) => {
    const parsed = EsportaProcedureRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
    const [vista, schede, utenti] = await Promise.all([
      service.vista(),
      procedureSchedeRepo.listAll(db),
      usersRepo.listAll(db),
    ]);
    const nome = new Map(utenti.map((u) => [u.id, u.username]));
    const righe = [...new Set(parsed.data.ids)].flatMap((id) => {
      const procedura = vista.perId.get(id);
      if (!procedura) return [];
      const scheda = schede.get(id) ?? schedaVuota(id);
      const verificatore = scheda.stato_registro_verificato_by;
      return [
        {
          procedura,
          scheda,
          valutato_da_nomi: scheda.valutato_da.map((u) => nome.get(u) ?? u),
          stato_registro_verificato_by_nome: verificatore ? (nome.get(verificatore) ?? null) : null,
        },
      ];
    });
    return EsportaProcedureResponseSchema.parse({ righe });
  });

  /** Another listed procedure with the same court, number, year and kind —
   *  entering it twice would split its questionnaire and its chat in two. */
  function doppione(vista: VistaIndicizzata, chiave: string, escludi?: string): string | null {
    for (const doc of cache.proceduraDocs()) {
      const id = idProceduraFallco(doc.id);
      if (id !== escludi && vista.perId.has(id) && proceduraDocKey(doc) === chiave) return id;
    }
    for (const riga of vista.righe) {
      if (riga.fonte !== 'operatore' || riga.id === escludi) continue;
      const k = chiaveProceduraOperatore({
        tribunale: riga.tribunale ?? '',
        numero: riga.numero ?? '',
        anno: riga.anno ?? '',
        tipo: riga.tipo,
      });
      if (k === chiave) return riga.id;
    }
    return null;
  }

  /** The same procedure from the other source, as the scheda shows it. */
  function gemellaDi(vista: VistaIndicizzata, id: string, admin: boolean): GemellaProcedura | null {
    const riga = vista.perId.get(id);
    if (!riga) return null;
    if (riga.fonte === 'fallco') {
      const mano = riga.gemella ? vista.perId.get(riga.gemella) : undefined;
      return mano ? { id: mano.id, nome: mano.nome, rimossa: false, fallco: null } : null;
    }
    const gemella = gemellaFallco(vista, id, admin);
    const doc = gemella ? vista.fallcoPerId.get(gemella.id) : undefined;
    if (!gemella || !doc) return null;
    return {
      id: gemella.id,
      nome: doc.nome,
      rimossa: gemella.rimossa !== null,
      fallco: proceduraConcorsualeSelection(doc),
    };
  }

  async function dettaglio(id: string, admin: boolean): Promise<ProceduraDetail> {
    const vista = await service.vista();
    const riga = vista.perId.get(id);
    const parsed = parseIdProcedura(id);
    if (!riga || !parsed) {
      // A hand entry reconciled since: say where it went.
      const riconciliata =
        parsed?.fonte === 'operatore' ? await procedureRiconciliateRepo.getById(db, id) : null;
      if (riconciliata && vista.perId.has(riconciliata.procedura_id)) {
        throw new ApiError(404, 'errors.procedure.riconciliata', {
          id: riconciliata.procedura_id,
        });
      }
      throw new ApiError(404, 'errors.common.notFound');
    }

    const [scheda, operatore] = await Promise.all([
      procedureSchedeRepo.get(db, id),
      parsed.fonte === 'operatore'
        ? procedureOperatoreRepo.getById(db, parsed.docId)
        : Promise.resolve(null),
    ]);
    const doc = parsed.fonte === 'fallco' ? vista.fallcoPerId.get(id) : undefined;
    const lotti = vista.lotti.get(id) ?? { attivi: [], passati: [] };
    const { utenti } = await utentiNominabili(db, scheda.valutato_da);

    return {
      // The questionnaire is read fresh; the row's copy of its two table
      // columns could only lag behind it.
      procedura: { ...riga, valutazione: scheda.valutazione, relazione: scheda.relazione },
      codice_fiscale_fallco: doc?.debitore?.codice_fiscale ?? null,
      gemella: gemellaDi(vista, id, admin),
      scheda,
      fallco: doc ? proceduraConcorsualeSelection(doc) : null,
      operatore,
      lotti_attivi: lotti.attivi,
      lotti_passati: lotti.passati,
      utenti,
    };
  }

  function soloOperatore(id: string): string {
    const parsed = parseIdProcedura(id);
    if (!parsed) throw new ApiError(404, 'errors.common.notFound');
    if (parsed.fonte !== 'operatore') throw new ApiError(400, 'errors.procedure.soloOperatore');
    return parsed.docId;
  }

  app.get('/procedure', vistaProcedure, async () => {
    const [vista, { utenti }] = await Promise.all([service.vista(), utentiNominabili(db)]);
    return ProcedureListResponseSchema.parse({ procedure: vista.righe, utenti });
  });

  // The Fallco procedures an administrator removed, latest first.
  app.get('/procedure/rimosse', soloAdmin, async () => {
    const [rimosse, utenti] = await Promise.all([
      procedureRimosseRepo.listAll(db),
      usersRepo.listAll(db),
    ]);
    const nome = new Map(utenti.map((u) => [u.id, u.username]));
    const { operatorePerChiave } = await service.vista();
    return ProcedureRimosseResponseSchema.parse({
      procedure: rimosse
        .sort((a, b) => b.rimossa_at.localeCompare(a.rimossa_at))
        .map((r) => ({
          ...r,
          rimossa_by_nome: nome.get(r.rimossa_by) ?? r.rimossa_by,
          gemella: r.chiave === null ? null : (operatorePerChiave.get(r.chiave) ?? null),
        })),
    });
  });

  /** Both in the procedure's own history and in the administrators' log. */
  async function registraRimozione(
    azione: 'rimossa' | 'ripristinata',
    id: string,
    nome: string,
    by: string,
  ): Promise<void> {
    await activityRepo.appendEvent(db, {
      listing_id: soggettoProcedura(id),
      type: azione === 'rimossa' ? 'procedura_rimossa' : 'procedura_ripristinata',
      actor_id: by,
      details: { nome },
    });
    await adminEventsRepo.append(db, {
      type: 'procedure_changed',
      actor_id: by,
      subject: `procedure/${id}`,
      details: { azione, nome },
    });
  }

  async function rimuoviFallco(id: string, by: string): Promise<void> {
    const riga = (await service.vista()).perId.get(id);
    if (!riga) throw new ApiError(404, 'errors.common.notFound');
    const doc = cache.proceduraDocs().find((d) => idProceduraFallco(d.id) === id);
    await procedureRimosseRepo.aggiungi(db, {
      id,
      chiave: doc ? proceduraDocKey(doc) : null,
      tipo: riga.tipo,
      tribunale: riga.tribunale,
      numero: riga.numero,
      anno: riga.anno,
      nome: riga.nome,
      rimossa_by: by,
    });
    service.invalida();
    await gruppiRepo.togliOvunque(db, 'procedure', id);
    await registraRimozione('rimossa', id, riga.nome, by);
  }

  app.post<{ Params: { id: string } }>(
    '/procedure/:id/ripristina',
    soloAdmin,
    async (req, reply) => {
      const { id } = req.params;
      const rimossa = await procedureRimosseRepo.getById(db, id);
      if (!rimossa) throw new ApiError(404, 'errors.common.notFound');
      // Entered by hand in the meantime: putting it back would list it twice,
      // with two questionnaires and two chats.
      if (rimossa.chiave !== null) {
        const esistente = doppione(await service.vista(), rimossa.chiave);
        if (esistente) {
          throw new ApiError(409, 'errors.procedure.ripristinoDuplicata', { id: esistente });
        }
      }
      await procedureRimosseRepo.togli(db, id);
      service.invalida();
      await registraRimozione('ripristinata', id, rimossa.nome, req.user!.id);
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { id: string } }>('/procedure/:id', vistaProcedure, async (req) => {
    return ProceduraDetailResponseSchema.parse({
      dettaglio: await dettaglio(req.params.id, req.user!.role === 'admin'),
    });
  });

  app.post('/procedure', vistaProcedure, async (req, reply) => {
    const parsed = CreateProceduraOperatoreRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');

    const esistente = doppione(await service.vista(), chiaveProceduraOperatore(parsed.data));
    if (esistente) throw new ApiError(409, 'errors.procedure.duplicata', { id: esistente });

    const creata = await procedureOperatoreRepo.create(db, parsed.data, req.user!.id);
    service.invalida();
    const id = idProceduraOperatore(creata.id);
    await activityRepo.appendEvent(db, {
      listing_id: soggettoProcedura(id),
      type: 'procedura_creata',
      actor_id: req.user!.id,
      details: { nome: creata.nome },
    });
    reply.code(201);
    return ProceduraDetailResponseSchema.parse({
      dettaglio: await dettaglio(id, req.user!.role === 'admin'),
    });
  });

  /** A Fallco procedure's code, corrected by hand — or back to Fallco's. */
  async function correggi(id: string, body: unknown, by: string): Promise<void> {
    const vista = await service.vista();
    if (!vista.perId.has(id)) throw new ApiError(404, 'errors.common.notFound');
    // Anything but the code is Fallco's to say, as before.
    if (body && typeof body === 'object' && Object.keys(body).some((k) => k !== 'codice_fiscale')) {
      throw new ApiError(400, 'errors.procedure.soloOperatore');
    }
    const parsed = CorrezioneProceduraRequestSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, 'errors.procedure.codiceFiscaleNonValido');

    const fallco = (vista.fallcoPerId.get(id)?.debitore?.codice_fiscale ?? '')
      .replace(/\s+/g, '')
      .toUpperCase();
    const voluto = parsed.data.codice_fiscale;
    // Fallco's own code needs no correction: storing it would only hide a
    // later fix on the portal.
    const correzione = voluto === null || voluto === fallco ? null : voluto;
    const prima = (await procedureCorrezioniRepo.get(db, id))?.codice_fiscale ?? null;
    if (correzione === prima) return;

    if (correzione === null) await procedureCorrezioniRepo.togli(db, id);
    else await procedureCorrezioniRepo.imposta(db, id, correzione, by);
    service.invalida();
    // The field's name only: the code is personal data.
    await activityRepo.appendEvent(db, {
      listing_id: soggettoProcedura(id),
      type: 'procedura_modificata',
      actor_id: by,
      details: { campi: ['codice_fiscale'] },
    });
  }

  app.patch<{ Params: { id: string } }>('/procedure/:id', vistaProcedure, async (req) => {
    const { id } = req.params;
    if (parseIdProcedura(id)?.fonte === 'fallco') {
      await correggi(id, req.body, req.user!.id);
      return ProceduraDetailResponseSchema.parse({
        dettaglio: await dettaglio(id, req.user!.role === 'admin'),
      });
    }
    const docId = soloOperatore(id);
    const parsed = UpdateProceduraOperatoreRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
    const changes = senzaUndefined(parsed.data);

    const attuale = await procedureOperatoreRepo.getById(db, docId);
    if (!attuale) throw new ApiError(404, 'errors.common.notFound');
    const prossima: ProceduraOperatore = { ...attuale, ...changes };
    const esistente = doppione(
      await service.vista(),
      chiaveProceduraOperatore({
        tribunale: prossima.tribunale,
        numero: prossima.numero,
        anno: prossima.anno,
        tipo: prossima.tipo as TipoProcedura,
      }),
      id,
    );
    if (esistente) throw new ApiError(409, 'errors.procedure.duplicata', { id: esistente });

    const aggiornata = await procedureOperatoreRepo.patch(db, docId, changes, req.user!.id);
    if (!aggiornata) throw new ApiError(404, 'errors.common.notFound');
    service.invalida();

    const campi = CAMPI_OPERATORE.filter((k) => !uguali(attuale[k], aggiornata[k]));
    if (campi.length > 0) {
      await activityRepo.appendEvent(db, {
        listing_id: soggettoProcedura(id),
        type: 'procedura_modificata',
        actor_id: req.user!.id,
        details: { campi },
      });
    }
    return ProceduraDetailResponseSchema.parse({
      dettaglio: await dettaglio(id, req.user!.role === 'admin'),
    });
  });

  app.delete<{ Params: { id: string } }>('/procedure/:id', vistaProcedure, async (req, reply) => {
    const { id } = req.params;
    if (parseIdProcedura(id)?.fonte === 'fallco') {
      if (req.user!.role !== 'admin') throw new ApiError(403, 'errors.auth.forbidden');
      await rimuoviFallco(id, req.user!.id);
      return reply.code(204).send();
    }
    const docId = soloOperatore(id);
    const removed = await procedureOperatoreRepo.remove(db, docId);
    if (!removed) throw new ApiError(404, 'errors.common.notFound');
    // The questionnaire belongs to the procedure; left behind it would
    // silently reattach to nothing. History and chat stay: they are a record
    // of what was said, not part of the procedure.
    await procedureSchedeRepo.remove(db, id);
    await gruppiRepo.togliOvunque(db, 'procedure', id);
    service.invalida();
    return reply.code(204).send();
  });

  app.patch<{ Params: { id: string } }>('/procedure/:id/scheda', vistaProcedure, async (req) => {
    const { id } = req.params;
    const vista = await service.vista();
    if (!vista.perId.has(id)) throw new ApiError(404, 'errors.common.notFound');
    const parsed = PatchSchedaProceduraRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
    const { attivi } = await utentiNominabili(db);

    const { prima, dopo } = await procedureSchedeRepo.applyPatch(
      db,
      id,
      (attuale): SchedaProceduraPatch => {
        const patch: SchedaProceduraPatch = senzaUndefined(parsed.data);
        if (patch.valutato_da !== undefined) {
          patch.valutato_da = [...new Set(patch.valutato_da)];
          // Only accounts that exist and are active can be named now; one
          // already on record and since disabled may stay.
          const giaPresenti = new Set(attuale.valutato_da);
          if (patch.valutato_da.some((u) => !attivi.has(u) && !giaPresenti.has(u))) {
            throw new ApiError(400, 'errors.common.validation');
          }
        }
        // "Who evaluated" is only asked when work was done: answering "no"
        // (or clearing the answer) clears the names with it.
        const svolta =
          patch.attivita_svolta !== undefined ? patch.attivita_svolta : attuale.attivita_svolta;
        if (svolta !== true && (attuale.valutato_da.length > 0 || patch.valutato_da?.length)) {
          patch.valutato_da = [];
        }
        const min =
          patch.attivo_min_cent !== undefined ? patch.attivo_min_cent : attuale.attivo_min_cent;
        const max =
          patch.attivo_max_cent !== undefined ? patch.attivo_max_cent : attuale.attivo_max_cent;
        if (min !== null && max !== null && min > max) {
          throw new ApiError(400, 'errors.procedure.attivoMinMax');
        }
        // Status on the public registry, read by hand (DOMAIN_RULES.md §13):
        // every save of it is a new check, stamped here; the closing date goes
        // only with "chiusa" and cannot be in the future.
        if (
          patch.stato_registro !== undefined ||
          patch.stato_registro_data_chiusura !== undefined
        ) {
          const stato =
            patch.stato_registro !== undefined ? patch.stato_registro : attuale.stato_registro;
          if (stato !== 'chiusa') patch.stato_registro_data_chiusura = null;
          const chiusura =
            patch.stato_registro_data_chiusura !== undefined
              ? patch.stato_registro_data_chiusura
              : attuale.stato_registro_data_chiusura;
          if (chiusura !== null && chiusura > new Date().toISOString().slice(0, 10)) {
            throw new ApiError(400, 'errors.procedure.chiusuraFutura');
          }
          patch.stato_registro_verificato_at = stato === null ? null : new Date().toISOString();
          patch.stato_registro_verificato_by = stato === null ? null : req.user!.id;
        }
        return patch;
      },
      req.user!.id,
    );
    service.invalida();

    const soggetto = soggettoProcedura(id);
    if (prima.valutazione !== dopo.valutazione) {
      await activityRepo.appendEvent(db, {
        listing_id: soggetto,
        type: 'procedura_valutata',
        actor_id: req.user!.id,
        details: { da: prima.valutazione, a: dopo.valutazione },
      });
    }
    const campi = CAMPI_SCHEDA.filter((k) => k !== 'valutazione' && !uguali(prima[k], dopo[k]));
    if (campi.length > 0) {
      await activityRepo.appendEvent(db, {
        listing_id: soggetto,
        type: 'procedura_scheda_aggiornata',
        actor_id: req.user!.id,
        details: { campi },
      });
    }
    return ProceduraDetailResponseSchema.parse({
      dettaglio: await dettaglio(id, req.user!.role === 'admin'),
    });
  });

  // Reconciliation (DOMAIN_RULES.md §13): the hand entry becomes its Fallco
  // twin. Administrators only — it cannot be undone.
  app.post<{ Params: { id: string } }>('/procedure/:id/riconcilia', soloAdmin, async (req) => {
    const idFallco = await riconcilia({ db, service }, req.params.id, req.user!.id);
    return ProceduraDetailResponseSchema.parse({ dettaglio: await dettaglio(idFallco, true) });
  });

  // A procedure's history, plus that of every hand entry reconciled into it:
  // events are never rewritten, so theirs stay under the entry's own subject.
  app.get<{ Params: { id: string } }>('/procedure/:id/activity', vistaProcedure, async (req) => {
    const { id } = req.params;
    const parsed = parseIdProcedura(id);
    if (!parsed) throw new ApiError(404, 'errors.common.notFound');
    const riconciliate =
      parsed.fonte === 'fallco' ? await procedureRiconciliateRepo.perProcedura(db, id) : [];
    const linee = await Promise.all(
      [id, ...riconciliate.map((r) => r.id)].map((s) =>
        timelineWithActors(db, soggettoProcedura(s)),
      ),
    );
    return ActivityListResponseSchema.parse({
      events: linee.flat().sort((a, b) => b.at.localeCompare(a.at)),
    });
  });
}
