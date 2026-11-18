// The "Ricerche Sister" view (API_CONTRACT.md §13, DATA_MODEL.md §21,
// DOMAIN_RULES.md §16): natural persons known by their codice fiscale, and the
// properties the cadastre lists under that code, searched on SISTER through
// our visura-api fork. A full search is driven by the page, one awaited call
// at a time:
//   1. POST …/ricerca-nazionale — who the code belongs to and the provinces
//      holding their buildings (F) or land (T);
//   2. POST …/provincia — the properties of one province and register, once
//      per entry the first step found.
// Cloud Run truncates work left running after a response, so every SISTER
// call is awaited inside its request. The codice fiscale is never logged and
// never travels in a URL.
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  CercaProvinciaSisterRequestSchema,
  CreaPersonaSisterRequestSchema,
  ImportaPersoneSisterRequestSchema,
  ImportaPersoneSisterResponseSchema,
  PatchPersonaSisterRequestSchema,
  PersonaSisterResponseSchema,
  PersoneSisterListResponseSchema,
  PortafogliSisterResponseSchema,
  chiaveProvinciaSister,
  contaImmobiliSister,
  nominativoTesto,
  ordinaProvince,
  soggettoPersona,
  statoPersonaSister,
  type PersonaSister,
  type PersonaSisterResponse,
  type RicercaProvincia,
} from '@pvp/shared';
import {
  activityRepo,
  gruppiRepo,
  praticheRepo,
  sisterPartecipazioniRepo,
  sisterPersoneRepo,
  usersRepo,
} from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import { SisterError, type SisterClient } from '../../integrations/sister/client.js';
import { timelineWithActors } from '../activity/index.js';
import type { AiwsClient } from '../../integrations/aiws/client.js';
import { registerPartecipazioniRoutes } from './partecipazioni.js';
import { registerGruppiRoutes } from '../gruppi/index.js';

export interface SisterModuleDeps {
  db: Firestore;
  /** Null when the service is not configured: searches are off. */
  sister: SisterClient | null;
  /** InfoCamere, for the shareholdings; null when not configured. */
  aiws: AiwsClient | null;
}

const vistaSister = { config: { auth: { vista: 'sister' as const } } };

/** The same search this soon after the last one answers with the last one: a
 *  quick second click must not search SISTER again. */
const RICERCA_RECENTE_MS = 60_000;
const recente = (at: string | null | undefined) =>
  Boolean(at) && Date.now() - Date.parse(at!) < RICERCA_RECENTE_MS;

/** HTTP status and i18n key for each failure of the service. */
function erroreApi(err: SisterError): ApiError {
  const status = err.codice === 'login' || err.codice === 'risposta_inattesa' ? 502 : 503;
  return new ApiError(status, `errors.sister.${err.codice}`);
}

async function nomiUtenti(db: Firestore): Promise<(id: string | null) => string | null> {
  const utenti = new Map((await usersRepo.listAll(db)).map((u) => [u.id, u.username]));
  return (id) => (id ? (utenti.get(id) ?? null) : null);
}

export function registerSisterModule(app: FastifyInstance, deps: SisterModuleDeps): void {
  const { db, sister, aiws } = deps;
  registerPartecipazioniRoutes(app, { db, aiws });
  // Named groups of people (API_CONTRACT.md §14).
  registerGruppiRoutes(app, {
    db,
    vista: 'sister',
    prefisso: '/sister',
    esistenti: async () => new Set((await sisterPersoneRepo.listAll(db)).map((p) => p.id)),
  });

  async function vista(p: PersonaSister): Promise<PersonaSisterResponse> {
    const nome = await nomiUtenti(db);
    const inCorso =
      p.in_corso !== null &&
      Date.now() - Date.parse(p.in_corso.at) < sisterPersoneRepo.PRENOTAZIONE_MS;
    return PersonaSisterResponseSchema.parse({
      abilitata: sister !== null,
      persona: {
        id: p.id,
        codice_fiscale: p.codice_fiscale,
        portafoglio: p.portafoglio,
        stato: statoPersonaSister(p),
        nominativo: p.ricerca_nazionale?.nominativo ?? null,
        creata_at: p.creata_at,
        creata_by_nome: nome(p.creata_by),
        modificata_at: p.modificata_at,
        modificata_by_nome: nome(p.modificata_by),
        ricerca_nazionale: p.ricerca_nazionale
          ? { ...p.ricerca_nazionale, by_nome: nome(p.ricerca_nazionale.by) }
          : null,
        province: ordinaProvince(
          Object.entries(p.province).map(([chiave, r]) => ({ ...r, chiave, by_nome: nome(r.by) })),
        ),
        in_corso: inCorso,
        partecipazioni_auto: p.partecipazioni_auto,
      },
    });
  }

  async function persona(id: string): Promise<PersonaSister> {
    const p = await sisterPersoneRepo.getById(db, id);
    if (!p) throw new ApiError(404, 'errors.common.notFound');
    return p;
  }

  function richiedeSister(): SisterClient {
    if (!sister) throw new ApiError(503, 'errors.sister.nonConfigurata');
    return sister;
  }

  /** Runs one SISTER call under the person's reservation. The save that ends
   *  `fn` releases it; a failure releases it here. */
  async function prenotata<T>(id: string, userId: string, fn: () => Promise<T>): Promise<T> {
    const esito = await sisterPersoneRepo.prenota(db, id, userId);
    if (esito === 'assente') throw new ApiError(404, 'errors.common.notFound');
    if (esito === 'occupata') throw new ApiError(409, 'errors.sister.inCorso');
    try {
      return await fn();
    } catch (err) {
      await sisterPersoneRepo.rilascia(db, id);
      if (err instanceof SisterError) {
        app.log.warn(
          { personaId: id, sister: err.codice, status: err.status },
          'sister: search failed',
        );
        throw erroreApi(err);
      }
      throw err;
    }
  }

  app.get('/sister/persone', vistaSister, async () => {
    const [persone, nome, partecipazioni] = await Promise.all([
      sisterPersoneRepo.listAll(db),
      nomiUtenti(db),
      sisterPartecipazioniRepo.listAll(db),
    ]);
    return PersoneSisterListResponseSchema.parse({
      abilitata: sister !== null,
      persone: persone.map((p) => {
        const ultime = [p.ricerca_nazionale, ...Object.values(p.province)]
          .filter((r): r is NonNullable<typeof r> => Boolean(r?.at))
          .sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!));
        return {
          id: p.id,
          codice_fiscale: p.codice_fiscale,
          nominativo: nominativoTesto(p),
          portafoglio: p.portafoglio,
          stato: statoPersonaSister(p),
          ...contaImmobiliSister(p),
          ultima_ricerca_at: ultime[0]?.at ?? null,
          ultima_ricerca_by_nome: nome(ultime[0]?.by ?? null),
          creata_at: p.creata_at,
          partecipazioni: {
            auto: p.partecipazioni_auto,
            esito: partecipazioni.get(p.id)?.ricerca?.esito ?? null,
            n: partecipazioni.get(p.id)?.dati?.partecipazioni.length ?? null,
          },
        };
      }),
    });
  });

  // Suggestions for the portfolio field: the ones already used here and on
  // the pratiche, which name the same portfolios of credits.
  app.get('/sister/portafogli', vistaSister, async () => {
    const [persone, pratiche] = await Promise.all([
      sisterPersoneRepo.listAll(db),
      praticheRepo.listAll(db),
    ]);
    const nomi = new Set<string>();
    for (const v of [...persone.map((p) => p.portafoglio), ...pratiche.map((p) => p.portafoglio)]) {
      if (v && v.trim()) nomi.add(v.trim());
    }
    return PortafogliSisterResponseSchema.parse({
      portafogli: [...nomi].sort((a, b) => a.localeCompare(b, 'it')),
    });
  });

  app.post('/sister/persone', vistaSister, async (req, reply) => {
    const parsed = CreaPersonaSisterRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const cf = parsed.error.issues.some((i) => i.path[0] === 'codice_fiscale');
      throw new ApiError(400, cf ? 'errors.sister.codiceFiscale' : 'errors.common.validation');
    }
    const esito = await sisterPersoneRepo.create(db, parsed.data, req.user!.id);
    if ('esistente' in esito)
      throw new ApiError(409, 'errors.sister.duplicata', { id: esito.esistente });
    await activityRepo.appendEvent(db, {
      listing_id: soggettoPersona(esito.creata.id),
      type: 'persona_creata',
      actor_id: req.user!.id,
      details: { portafoglio: esito.creata.portafoglio },
    });
    reply.code(201);
    return vista(esito.creata);
  });

  // Bulk insertion from a file (DOMAIN_RULES.md §16). A code already in the
  // list keeps its portfolio; «S» asks for its shareholdings too. The searches
  // themselves are driven by the page, one person after the other.
  app.post('/sister/persone/import', vistaSister, async (req) => {
    const parsed = ImportaPersoneSisterRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const cf = parsed.error.issues.some((i) => i.path.includes('codice_fiscale'));
      throw new ApiError(400, cf ? 'errors.sister.codiceFiscale' : 'errors.common.validation');
    }
    const userId = req.user!.id;
    const risultati: { id: string; codice_fiscale: string; esito: 'creata' | 'esistente' }[] = [];
    const visti = new Set<string>();
    for (const riga of parsed.data.persone) {
      if (visti.has(riga.codice_fiscale)) continue;
      visti.add(riga.codice_fiscale);
      const esito = await sisterPersoneRepo.create(db, riga, userId);
      const id = 'creata' in esito ? esito.creata.id : esito.esistente;
      if ('creata' in esito) {
        await activityRepo.appendEvent(db, {
          listing_id: soggettoPersona(id),
          type: 'persona_creata',
          actor_id: userId,
          details: { portafoglio: riga.portafoglio, import: true },
        });
      }
      if (riga.partecipazioni) await sisterPersoneRepo.chiediPartecipazioniAuto(db, id);
      risultati.push({
        id,
        codice_fiscale: riga.codice_fiscale,
        esito: 'creata' in esito ? 'creata' : 'esistente',
      });
    }
    app.log.info({ righe: risultati.length, userId }, 'sister: import');
    return ImportaPersoneSisterResponseSchema.parse({ risultati });
  });

  app.get<{ Params: { id: string } }>('/sister/persone/:id', vistaSister, async (req) =>
    vista(await persona(req.params.id)),
  );

  app.patch<{ Params: { id: string } }>('/sister/persone/:id', vistaSister, async (req) => {
    const { id } = req.params;
    const parsed = PatchPersonaSisterRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
    const prima = await persona(id);
    if (prima.portafoglio === parsed.data.portafoglio) return vista(prima);
    const dopo = await sisterPersoneRepo.aggiornaPortafoglio(
      db,
      id,
      parsed.data.portafoglio,
      req.user!.id,
    );
    if (!dopo) throw new ApiError(404, 'errors.common.notFound');
    await activityRepo.appendEvent(db, {
      listing_id: soggettoPersona(id),
      type: 'persona_modificata',
      actor_id: req.user!.id,
      details: { portafoglio_da: prima.portafoglio, portafoglio_a: dopo.portafoglio },
    });
    return vista(dopo);
  });

  app.delete<{ Params: { id: string } }>('/sister/persone/:id', vistaSister, async (req, reply) => {
    const { id } = req.params;
    const p = await persona(id);
    // A search running now would write into a person who no longer exists.
    if (p.in_corso && Date.now() - Date.parse(p.in_corso.at) < sisterPersoneRepo.PRENOTAZIONE_MS) {
      throw new ApiError(409, 'errors.sister.inCorso');
    }
    if (!(await sisterPersoneRepo.elimina(db, id)))
      throw new ApiError(404, 'errors.common.notFound');
    // What InfoCamere sent about the person goes with them.
    await sisterPartecipazioniRepo.elimina(db, id);
    await gruppiRepo.togliOvunque(db, 'sister', id);
    // Kept as a record of who removed whom; no personal data in it.
    await activityRepo.appendEvent(db, {
      listing_id: soggettoPersona(id),
      type: 'persona_eliminata',
      actor_id: req.user!.id,
      details: {},
    });
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>(
    '/sister/persone/:id/ricerca-nazionale',
    vistaSister,
    async (req) => {
      const { id } = req.params;
      const client = richiedeSister();
      const userId = req.user!.id;
      await persona(id);

      await prenotata(id, userId, async () => {
        // Read again under the reservation: a request that got here just
        // behind another one must find its answer, not search again.
        const p = await persona(id);
        if (recente(p.ricerca_nazionale?.at)) return sisterPersoneRepo.rilascia(db, id);
        const r = await client.ricercaNazionale(p.codice_fiscale);
        const adesso = new Date();
        // One entry per province and register with something in it. A
        // province already fetched keeps its properties until fetched again.
        const province: Record<string, RicercaProvincia> = {};
        for (const pr of r.province) {
          for (const [tipo, attesi] of [
            ['F', pr.fabbricati],
            ['T', pr.terreni],
          ] as const) {
            if (attesi === 0) continue;
            const chiave = chiaveProvinciaSister(pr.provincia, tipo);
            const prima = p.province[chiave];
            province[chiave] = {
              provincia: pr.provincia,
              denominazione: pr.denominazione,
              tipo_catasto: tipo,
              stato: 'da_cercare',
              attesi,
              at: prima?.at ?? null,
              by: prima?.by ?? null,
              immobili: prima?.immobili ?? [],
              errore: null,
            };
          }
        }
        await sisterPersoneRepo.salvaNazionale(
          db,
          id,
          {
            at: adesso,
            by: userId,
            esito: r.province.length > 0 ? 'trovato' : 'nessun_immobile',
            nominativo: r.nominativo,
            province: r.province,
          },
          province,
        );
        await activityRepo.appendEvent(db, {
          listing_id: soggettoPersona(id),
          type: 'sister_ricerca_nazionale',
          actor_id: userId,
          details: {
            province: r.province.map((x) => x.provincia),
            fabbricati: r.province.reduce((n, x) => n + x.fabbricati, 0),
            terreni: r.province.reduce((n, x) => n + x.terreni, 0),
          },
        });
      });
      return vista(await persona(id));
    },
  );

  app.post<{ Params: { id: string } }>(
    '/sister/persone/:id/provincia',
    vistaSister,
    async (req) => {
      const { id } = req.params;
      const client = richiedeSister();
      const parsed = CercaProvinciaSisterRequestSchema.safeParse(req.body);
      if (!parsed.success) throw new ApiError(400, 'errors.common.validation');
      const { provincia, tipo_catasto } = parsed.data;
      const userId = req.user!.id;
      const chiave = chiaveProvinciaSister(provincia, tipo_catasto);
      // Only what the last nationwide lookup found.
      if (!(await persona(id)).province[chiave])
        throw new ApiError(409, 'errors.sister.ricercaDaRifare');

      await prenotata(id, userId, async () => {
        const p = await persona(id);
        const voce = p.province[chiave];
        if (!voce) throw new ApiError(409, 'errors.sister.ricercaDaRifare');
        if (voce.stato === 'pronta' && recente(voce.at)) return sisterPersoneRepo.rilascia(db, id);
        try {
          const immobili = await client.immobiliProvincia(
            p.codice_fiscale,
            provincia,
            tipo_catasto,
          );
          await sisterPersoneRepo.salvaProvincia(db, id, chiave, {
            ...voce,
            stato: 'pronta',
            at: new Date(),
            by: userId,
            immobili,
            errore: null,
          });
          await activityRepo.appendEvent(db, {
            listing_id: soggettoPersona(id),
            type: 'sister_ricerca_provincia',
            actor_id: userId,
            details: { provincia, tipo_catasto, immobili: immobili.length },
          });
        } catch (err) {
          // Recorded on the entry, so the scheda can offer to try again; the
          // properties of an earlier fetch stay.
          if (err instanceof SisterError) {
            await sisterPersoneRepo.salvaProvincia(db, id, chiave, {
              ...voce,
              stato: 'errore',
              errore: err.codice,
            });
          }
          throw err;
        }
      });
      return vista(await persona(id));
    },
  );

  app.get<{ Params: { id: string } }>('/sister/persone/:id/activity', vistaSister, async (req) => ({
    events: await timelineWithActors(db, soggettoPersona(req.params.id)),
  }));
}
