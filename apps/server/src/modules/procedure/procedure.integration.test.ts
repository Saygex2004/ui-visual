// Integration — the "Procedure concorsuali" view over the emulator. The
// boundary: everything sits behind the `procedure` view; Fallco procedures are
// read-only — an administrator may only take one out of the view, and put it
// back — while operator entries are created, edited and deleted here; the
// questionnaire works for both; a procedure's chat and history follow the
// same gate.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';
import { usersRepo } from '../../repositories/index.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
} satisfies NodeJS.ProcessEnv;

const BARI = 'fc-seedBari55Aa'; // fallimento 55/2023, lots on sale and archived
const ROMA = 'fc-seedRoma77Bb'; // liquidazione giudiziale 77/2022

interface Riga {
  id: string;
  fonte: string;
  tipo: string;
  bucket: string;
  valutazione: string | null;
  relazione: string | null;
  lotti_attivi: number;
  lotti_passati: number;
}

describe('procedure (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let adminCookie: string;
  let adminId: string;

  beforeEach(async () => {
    await reseed();
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    adminCookie = await loginAs(app, 'admin', 'AdminPass123!');
    adminId = (await usersRepo.getByUsername(testDb(), 'admin'))!.id;
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  async function operatore(viste: ('procedure' | 'immobili')[]): Promise<string> {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, viste);
    return loginAs(app, 'mrossi', 'UserPass123!');
  }

  const get = (url: string, cookie = adminCookie) =>
    app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie } });
  const send = (method: 'POST' | 'PATCH' | 'DELETE', url: string, body?: object) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie: adminCookie },
      ...(body ? { payload: body } : {}),
    });

  async function righe(): Promise<Riga[]> {
    const res = await get('/procedure');
    expect(res.statusCode).toBe(200);
    return res.json().procedure;
  }

  const concordato = {
    tipo: 'concordato',
    tribunale: 'Tribunale di Torino',
    numero: '12',
    anno: '2024',
    nome: 'ROSSI SPA',
    codice_fiscale: ' 01234567890 ',
  };

  it('lists the Fallco procedures split like the clusters, with their lots', async () => {
    const tutte = await righe();
    const bari = tutte.find((r) => r.id === BARI)!;
    expect(bari).toMatchObject({ fonte: 'fallco', tipo: 'fallimento', bucket: 'fallimenti' });
    expect(bari.lotti_attivi).toBeGreaterThan(0);
    expect(bari.lotti_passati).toBe(1);
    expect(tutte.find((r) => r.id === ROMA)).toMatchObject({
      tipo: 'liquidazione_giudiziale',
      bucket: 'principali',
    });

    const dettaglio = (await get(`/procedure/${BARI}`)).json().dettaglio;
    expect(dettaglio.fallco.nome).toMatch(/^COSTRUZIONI ADRIATICHE/);
    expect(dettaglio.operatore).toBeNull();
    expect(dettaglio.lotti_passati.map((l: { id: string }) => l.id)).toEqual(['1050']);
    expect(dettaglio.lotti_attivi.every((l: { area: string }) => l.area === 'immobili')).toBe(true);
    expect(dettaglio.scheda.valutazione).toBeNull();
  });

  it('is closed to an account without the view, open to one with it', async () => {
    expect((await get('/procedure', await operatore(['immobili']))).statusCode).toBe(403);
    expect((await get(`/procedure/${BARI}`, await operatore(['immobili']))).statusCode).toBe(403);
    expect((await get('/procedure', await operatore(['procedure']))).statusCode).toBe(200);
  });

  it('creates, edits and deletes an operator procedure, recording it', async () => {
    const creata = await send('POST', '/procedure', concordato);
    expect(creata.statusCode).toBe(201);
    const { procedura, operatore: voce } = creata.json().dettaglio;
    expect(procedura).toMatchObject({
      fonte: 'operatore',
      tipo: 'concordato',
      bucket: 'principali',
    });
    expect(procedura.id).toMatch(/^op-/);
    expect(voce.codice_fiscale).toBe('01234567890');
    expect(voce.created_by).toBe(adminId);
    expect((await righe()).some((r) => r.id === procedura.id)).toBe(true);

    const modificata = await send('PATCH', `/procedure/${procedura.id}`, { nome: 'ROSSI S.P.A.' });
    expect(modificata.statusCode).toBe(200);
    expect(modificata.json().dettaglio.procedura.nome).toBe('ROSSI S.P.A.');

    const storico = (await get(`/procedure/${procedura.id}/activity`)).json().events;
    expect(storico.map((e: { type: string }) => e.type)).toEqual([
      'procedura_modificata',
      'procedura_creata',
    ]);
    expect(storico[0].details.campi).toEqual(['nome']);
    expect(storico[0].actor_username).toBe('admin');

    expect((await send('DELETE', `/procedure/${procedura.id}`)).statusCode).toBe(204);
    expect((await get(`/procedure/${procedura.id}`)).statusCode).toBe(404);
  });

  it('refuses to enter a procedure twice, pointing at the existing one', async () => {
    const res = await send('POST', '/procedure', {
      tipo: 'fallimento',
      tribunale: 'Bari',
      numero: '55',
      anno: '2023',
      nome: 'Doppione',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({
      key: 'errors.procedure.duplicata',
      details: { id: BARI },
    });
    // Same number, different register: a different procedure.
    expect(
      (
        await send('POST', '/procedure', {
          tipo: 'liquidazione_giudiziale',
          tribunale: 'Bari',
          numero: '55',
          anno: '2023',
          nome: 'Altra',
        })
      ).statusCode,
    ).toBe(201);
  });

  it('links a cluster lot to its procedure, or proposes the one to enter', async () => {
    // A lot of a Fallco procedure: the procedure itself.
    const bari = (await get('/procedure/lotto/1020')).json();
    expect(bari).toMatchObject({ procedura: { id: BARI }, proposta: null });
    // An archived lot links too.
    expect((await get('/procedure/lotto/1050')).json().procedura.id).toBe(BARI);
    // No number: nothing to link to, nothing to propose.
    expect((await get('/procedure/lotto/1040')).json()).toEqual({
      procedura: null,
      proposta: null,
    });
    // Unknown lot: the same.
    expect((await get('/procedure/lotto/999999')).json()).toEqual({
      procedura: null,
      proposta: null,
    });
    // Closed without the view.
    expect((await get('/procedure/lotto/1020', await operatore(['immobili']))).statusCode).toBe(
      403,
    );

    // A concordato's lot with no procedure listed: what to enter, read from
    // the lot; once entered, the lot links to it.
    const base = (await testDb().collection('listings').doc('1030').get()).data()!;
    await testDb()
      .collection('listings')
      .doc('1099')
      .set({
        ...base,
        id: 1099,
        tipo_procedura: 'Concordato preventivo',
        cod_tipo_rito: null,
        tribunale: 'Tribunale di Torino',
        numero: '12',
        anno: '2024',
        content_hash: 'hash-1099',
      });
    cache?.stopPolling();
    await app.close();
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    adminCookie = await loginAs(app, 'admin', 'AdminPass123!');

    const prima = (await get('/procedure/lotto/1099')).json();
    expect(prima).toEqual({
      procedura: null,
      proposta: {
        tipo: 'concordato',
        tribunale: 'Tribunale di Torino',
        numero: '12',
        anno: '2024',
      },
    });
    const creata = await send('POST', '/procedure', { ...prima.proposta, nome: 'ROSSI SPA' });
    expect(creata.statusCode).toBe(201);
    const id = creata.json().dettaglio.procedura.id;
    expect(creata.json().dettaglio.lotti_attivi.map((l: { id: string }) => l.id)).toEqual(['1099']);
    expect((await get('/procedure/lotto/1099')).json()).toMatchObject({
      procedura: { id, nome: 'ROSSI SPA' },
      proposta: null,
    });
  });

  it('never edits a Fallco procedure', async () => {
    expect((await send('PATCH', `/procedure/${BARI}`, { nome: 'x' })).statusCode).toBe(400);
  });

  it('lets only an administrator remove a Fallco procedure, and keeps it out through imports', async () => {
    const fallcoDoc = testDb().collection('procedure_concorsuali').doc('seedBari55Aa');
    const prima = (await fallcoDoc.get()).data()!;
    await send('PATCH', `/procedure/${BARI}/scheda`, { valutazione: 'da_evitare' });
    const gruppo = (
      await send('POST', '/procedure/gruppi', { nome: 'Puglia', membri: [BARI, ROMA] })
    ).json().gruppo;
    expect((await get(`/chats/proc-${BARI}`)).statusCode).toBe(200);

    // The view is not enough: removing, listing and restoring are the admins'.
    const utente = await operatore(['procedure']);
    const comeUtente = (method: 'GET' | 'POST' | 'DELETE', url: string) =>
      app.inject({ method, url: `/api${url}`, headers: { cookie: utente } });
    expect((await comeUtente('DELETE', `/procedure/${BARI}`)).statusCode).toBe(403);
    expect((await comeUtente('GET', '/procedure/rimosse')).statusCode).toBe(403);
    expect((await righe()).some((r) => r.id === BARI)).toBe(true);

    expect((await send('DELETE', `/procedure/${BARI}`)).statusCode).toBe(204);
    expect((await comeUtente('POST', `/procedure/${BARI}/ripristina`)).statusCode).toBe(403);

    // Gone everywhere in the view, for everyone; the other one untouched.
    const assente = async () => {
      const ids = (await righe()).map((r) => r.id);
      expect(ids).toContain(ROMA);
      expect(ids).not.toContain(BARI);
      expect(ids).not.toContain('fc-zzRipubblicata');
    };
    await assente();
    expect((await get(`/procedure/${BARI}`)).statusCode).toBe(404);
    expect((await send('PATCH', `/procedure/${BARI}/scheda`, { cassa_cent: 1 })).statusCode).toBe(
      404,
    );
    expect((await send('POST', '/procedure/export', { ids: [BARI] })).json().righe).toEqual([]);
    expect((await send('DELETE', `/procedure/${BARI}`)).statusCode).toBe(404);
    // Its lots neither link to it nor offer to enter it again.
    expect((await get('/procedure/lotto/1020')).json()).toEqual({
      procedura: null,
      proposta: null,
    });
    const gruppi = (await get('/procedure/gruppi')).json().gruppi as {
      id: string;
      membri: string[];
    }[];
    expect(gruppi.find((g) => g.id === gruppo.id)!.membri).toEqual([ROMA]);
    // The imported record is never touched.
    expect((await fallcoDoc.get()).data()).toEqual(prima);

    // An import rewrites every record, and the portal may publish the same
    // procedure under a new id: it stays out either way.
    const gemella = testDb().collection('procedure_concorsuali').doc('zzRipubblicata');
    await fallcoDoc.set(prima);
    await gemella.set({ ...prima, id: 'zzRipubblicata' });
    const importa = async () => {
      await cache!.rebuild('immobili');
      await cache!.rebuild('corporate');
    };
    await importa();
    await assente();
    await gemella.delete();
    await importa();
    await assente();

    const rimosse = (await get('/procedure/rimosse')).json().procedure;
    expect(rimosse).toHaveLength(1);
    expect(rimosse[0]).toMatchObject({
      id: BARI,
      tipo: 'fallimento',
      nome: prima.nome,
      rimossa_by_nome: 'admin',
    });
    expect(rimosse[0]).not.toHaveProperty('rimossa_by');

    // Put back: as it was, with all that had been said about it.
    expect((await send('POST', `/procedure/${BARI}/ripristina`)).statusCode).toBe(204);
    expect((await righe()).find((r) => r.id === BARI)).toMatchObject({
      valutazione: 'da_evitare',
      lotti_passati: 1,
    });
    expect((await get('/procedure/lotto/1020')).json().procedura.id).toBe(BARI);
    expect((await get('/procedure/rimosse')).json().procedure).toEqual([]);
    expect((await send('POST', `/procedure/${BARI}/ripristina`)).statusCode).toBe(404);
    expect((await get(`/chats/proc-${BARI}`)).json().thread.procedura).toMatchObject({ id: BARI });

    const storico = (await get(`/procedure/${BARI}/activity`)).json().events as { type: string }[];
    expect(storico.map((e) => e.type)).toEqual(
      expect.arrayContaining(['procedura_rimossa', 'procedura_ripristinata']),
    );
    const registro = (await testDb().collection('admin_events').get()).docs
      .map((d) => d.data())
      .filter((e) => e.type === 'procedure_changed');
    expect(registro.map((e) => e.details.azione).sort()).toEqual(['rimossa', 'ripristinata']);
    expect(registro.every((e) => e.actor_id === adminId)).toBe(true);
  });

  it('does not put back a removed procedure entered by hand in the meantime', async () => {
    await send('DELETE', `/procedure/${BARI}`);
    const creata = await send('POST', '/procedure', {
      tipo: 'fallimento',
      tribunale: 'Tribunale di Bari',
      numero: '55',
      anno: '2023',
      nome: 'COSTRUZIONI ADRIATICHE',
    });
    expect(creata.statusCode).toBe(201);
    const id = creata.json().dettaglio.procedura.id;

    const doppia = await send('POST', `/procedure/${BARI}/ripristina`);
    expect(doppia.statusCode).toBe(409);
    expect(doppia.json().error).toMatchObject({
      key: 'errors.procedure.ripristinoDuplicata',
      details: { id },
    });
    expect((await righe()).some((r) => r.id === BARI)).toBe(false);

    expect((await send('DELETE', `/procedure/${id}`)).statusCode).toBe(204);
    expect((await send('POST', `/procedure/${BARI}/ripristina`)).statusCode).toBe(204);
    expect((await righe()).some((r) => r.id === BARI)).toBe(true);
  });

  it('saves the questionnaire, shows the verdict in the table, records both', async () => {
    const res = await send('PATCH', `/procedure/${BARI}/scheda`, {
      valutazione: 'da_monitorare',
      relazione: 'si_non_aggiornata',
      credito_chirografario_cent: 125_000_00,
      attivo_min_cent: 10_000_00,
      attivo_max_cent: 50_000_00,
      attivita_svolta: true,
      valutato_da: [adminId, adminId],
    });
    expect(res.statusCode).toBe(200);
    const { scheda } = res.json().dettaglio;
    expect(scheda).toMatchObject({
      valutazione: 'da_monitorare',
      credito_chirografario_cent: 125_000_00,
      valutato_da: [adminId],
      updated_by: adminId,
    });

    expect((await righe()).find((r) => r.id === BARI)).toMatchObject({
      valutazione: 'da_monitorare',
      relazione: 'si_non_aggiornata',
    });

    const storico = (await get(`/procedure/${BARI}/activity`)).json().events;
    const tipi = storico.map((e: { type: string }) => e.type);
    expect(tipi).toContain('procedura_valutata');
    expect(tipi).toContain('procedura_scheda_aggiornata');
    expect(storico.find((e: { type: string }) => e.type === 'procedura_valutata').details).toEqual({
      da: null,
      a: 'da_monitorare',
    });
  });

  it('clears who evaluated when no work was done, and checks the range', async () => {
    await send('PATCH', `/procedure/${BARI}/scheda`, {
      attivita_svolta: true,
      valutato_da: [adminId],
    });
    const no = await send('PATCH', `/procedure/${BARI}/scheda`, { attivita_svolta: false });
    expect(no.json().dettaglio.scheda.valutato_da).toEqual([]);

    expect(
      (
        await send('PATCH', `/procedure/${BARI}/scheda`, {
          attivo_min_cent: 10,
          attivo_max_cent: 5,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await send('PATCH', `/procedure/${BARI}/scheda`, {
          attivita_svolta: true,
          valutato_da: ['nessuno'],
        })
      ).statusCode,
    ).toBe(400);
    expect((await send('PATCH', `/procedure/fc-inesistente/scheda`, {})).statusCode).toBe(404);
  });

  it('records the status read on the public registry, stamped by the server', async () => {
    // A client cannot forge the stamp: unknown/foreign fields are dropped.
    const chiusa = await send('PATCH', `/procedure/${BARI}/scheda`, {
      stato_registro: 'chiusa',
      stato_registro_data_chiusura: '2026-03-12',
      stato_registro_verificato_by: 'qualcun-altro',
    });
    expect(chiusa.statusCode).toBe(200);
    const s1 = chiusa.json().dettaglio.scheda;
    expect(s1).toMatchObject({
      stato_registro: 'chiusa',
      stato_registro_data_chiusura: '2026-03-12',
      stato_registro_verificato_by: adminId,
    });
    expect(Date.now() - Date.parse(s1.stato_registro_verificato_at)).toBeLessThan(60_000);

    // The closing date goes only with "chiusa".
    const aperta = await send('PATCH', `/procedure/${BARI}/scheda`, { stato_registro: 'aperta' });
    expect(aperta.json().dettaglio.scheda).toMatchObject({
      stato_registro: 'aperta',
      stato_registro_data_chiusura: null,
    });

    // Not in the future.
    const futura = await send('PATCH', `/procedure/${BARI}/scheda`, {
      stato_registro: 'chiusa',
      stato_registro_data_chiusura: '2999-01-01',
    });
    expect(futura.statusCode).toBe(400);
    expect(futura.json().error.key).toBe('errors.procedure.chiusuraFutura');

    // Clearing it clears the stamp too; every check is in the history.
    const vuota = await send('PATCH', `/procedure/${BARI}/scheda`, { stato_registro: null });
    expect(vuota.json().dettaglio.scheda).toMatchObject({
      stato_registro: null,
      stato_registro_verificato_at: null,
      stato_registro_verificato_by: null,
    });
    const campi = (await get(`/procedure/${BARI}/activity`))
      .json()
      .events.flatMap((e: { type: string; details: { campi?: string[] } }) =>
        e.type === 'procedura_scheda_aggiornata' ? (e.details.campi ?? []) : [],
      );
    expect(campi).toContain('stato_registro');
  });

  it('keeps a procedure chat behind the same gate, named after the procedure', async () => {
    const aperta = await get(`/chats/proc-${BARI}`);
    expect(aperta.statusCode).toBe(200);
    expect(aperta.json().thread.procedura).toMatchObject({ id: BARI, tipo: 'fallimento' });
    expect(aperta.json().thread.listing.listing_available).toBe(false);

    // Opening creates the thread: never for something that is not listed.
    expect((await get('/chats/proc-fc-inesistente')).statusCode).toBe(404);

    const senza = await operatore(['immobili']);
    expect((await get(`/chats/proc-${BARI}`, senza)).statusCode).toBe(403);
    // Nor through the listing history route, which every account can call.
    expect((await get(`/listings/proc-${BARI}/activity`, senza)).statusCode).toBe(404);
  });
});
