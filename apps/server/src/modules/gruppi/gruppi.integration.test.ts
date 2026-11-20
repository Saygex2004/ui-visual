// Integration — named groups (API_CONTRACT.md §14) for both views, and the
// procedure export (§12.4), over the Firestore emulator. What matters: a name
// is unique within a view; members must be items the view knows; a deleted
// item leaves its groups; the two views' groups never mix; each view's gate
// holds.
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

const BARI = 'fc-seedBari55Aa';
const MILANO = 'fc-seedMilano99Cc';

describe('gruppi (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let cookie: string;

  beforeEach(async () => {
    await reseed();
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb(), { aiws: null, sister: null }));
    cookie = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  const send = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    body?: object,
    c = cookie,
  ) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie: c },
      ...(body ? { payload: body } : {}),
    });

  async function persona(cf: string): Promise<string> {
    const r = await send('POST', '/sister/persone', { codice_fiscale: cf, portafoglio: 'Augusto' });
    expect(r.statusCode).toBe(201);
    return r.json().persona.id;
  }

  it('people: create with members, add, remove, rename, delete', async () => {
    const a = await persona('RSSMRA80A01H501U');
    const b = await persona('BNCLRA75M41F205A');

    const creato = await send('POST', '/sister/gruppi', {
      nome: '  Portafoglio  Marzo ',
      membri: [a],
    });
    expect(creato.statusCode).toBe(201);
    const g = creato.json().gruppo;
    expect(g).toMatchObject({ nome: 'Portafoglio Marzo', membri: [a], creato_by_nome: 'admin' });

    // Same name, other case and spacing: the existing one is named.
    const doppio = await send('POST', '/sister/gruppi', { nome: 'portafoglio marzo' });
    expect(doppio.statusCode).toBe(409);
    expect(doppio.json().error).toMatchObject({
      key: 'errors.gruppi.duplicato',
      details: { id: g.id },
    });

    const aggiunto = await send('POST', `/sister/gruppi/${g.id}/membri`, { aggiungi: [b, a] });
    expect(aggiunto.json().gruppo.membri.sort()).toEqual([a, b].sort());
    const tolto = await send('POST', `/sister/gruppi/${g.id}/membri`, { togli: [a] });
    expect(tolto.json().gruppo.membri).toEqual([b]);

    // An item the view does not know is refused.
    const estraneo = await send('POST', `/sister/gruppi/${g.id}/membri`, { aggiungi: ['nessuno'] });
    expect(estraneo.statusCode).toBe(400);
    expect(estraneo.json().error.key).toBe('errors.gruppi.membroSconosciuto');

    // The same person in two groups.
    const altro = await send('POST', '/sister/gruppi', { nome: 'Da sollecitare', membri: [b] });
    expect(altro.statusCode).toBe(201);

    const rinominato = await send('PATCH', `/sister/gruppi/${g.id}`, { nome: 'Marzo 2026' });
    expect(rinominato.json().gruppo.nome).toBe('Marzo 2026');
    expect(
      (await send('PATCH', `/sister/gruppi/${g.id}`, { nome: 'da sollecitare' })).statusCode,
    ).toBe(409);

    const elenco = (await send('GET', '/sister/gruppi')).json().gruppi;
    expect(elenco.map((x: { nome: string }) => x.nome)).toEqual(['Da sollecitare', 'Marzo 2026']);

    expect((await send('DELETE', `/sister/gruppi/${g.id}`)).statusCode).toBe(204);
    expect((await send('GET', '/sister/gruppi')).json().gruppi).toHaveLength(1);
  });

  it('colours: a free one by default, a chosen one, changed later; join times kept', async () => {
    const a = await persona('RSSMRA80A01H501U');
    const b = await persona('BNCLRA75M41F205A');
    const primo = (await send('POST', '/sister/gruppi', { nome: 'Uno', membri: [a] })).json()
      .gruppo;
    expect(primo.colore).toBe('blu');
    expect(Object.keys(primo.aggiunti)).toEqual([a]);
    // The next free colour, then the one asked for.
    expect((await send('POST', '/sister/gruppi', { nome: 'Due' })).json().gruppo.colore).toBe(
      'azzurro',
    );
    const rosa = await send('POST', '/sister/gruppi', { nome: 'Tre', colore: 'rosa' });
    expect(rosa.json().gruppo.colore).toBe('rosa');
    expect((await send('POST', '/sister/gruppi', { nome: 'X', colore: 'fucsia' })).statusCode).toBe(
      400,
    );

    const verde = await send('PATCH', `/sister/gruppi/${primo.id}`, { colore: 'verde' });
    expect(verde.json().gruppo).toMatchObject({ nome: 'Uno', colore: 'verde' });
    expect((await send('PATCH', `/sister/gruppi/${primo.id}`, {})).statusCode).toBe(400);

    // Added later: a later time; taken out: no time left behind.
    const dopo = (await send('POST', `/sister/gruppi/${primo.id}/membri`, { aggiungi: [b] })).json()
      .gruppo;
    expect(Date.parse(dopo.aggiunti[b])).toBeGreaterThanOrEqual(Date.parse(dopo.aggiunti[a]));
    const tolto = (await send('POST', `/sister/gruppi/${primo.id}/membri`, { togli: [a] })).json()
      .gruppo;
    expect(Object.keys(tolto.aggiunti)).toEqual([b]);
    // A deleted person leaves no time behind either.
    expect((await send('DELETE', `/sister/persone/${b}`)).statusCode).toBe(204);
    const doc = (await testDb().collection('gruppi').doc(primo.id).get()).data()!;
    expect(doc.aggiunti).toEqual({});
  });

  it('a deleted person leaves every group', async () => {
    const a = await persona('RSSMRA80A01H501U');
    const g = (await send('POST', '/sister/gruppi', { nome: 'Uno', membri: [a] })).json().gruppo;
    expect((await send('DELETE', `/sister/persone/${a}`)).statusCode).toBe(204);
    const dopo = (await send('GET', '/sister/gruppi')).json().gruppi;
    expect(dopo.find((x: { id: string }) => x.id === g.id).membri).toEqual([]);
    const doc = (await testDb().collection('gruppi').doc(g.id).get()).data()!;
    expect(doc.membri).toEqual([]);
  });

  it('a group never grows past the cap, however it is filled', async () => {
    const a = await persona('RSSMRA80A01H501U');
    const b = await persona('BNCLRA75M41F205A');
    const g = (await send('POST', '/sister/gruppi', { nome: 'Pieno' })).json().gruppo;
    // 1999 members already (written directly: the test only needs the count).
    await testDb()
      .collection('gruppi')
      .doc(g.id)
      .update({ membri: Array.from({ length: 1999 }, (_, i) => `ps-finto-${i}`) });
    const oltre = await send('POST', `/sister/gruppi/${g.id}/membri`, { aggiungi: [a, b] });
    expect(oltre.statusCode).toBe(400);
    expect(oltre.json().error.key).toBe('errors.gruppi.troppi');
    // One more still fits.
    expect(
      (await send('POST', `/sister/gruppi/${g.id}/membri`, { aggiungi: [a] })).statusCode,
    ).toBe(200);
  });

  it('procedures: groups of their own, never mixed with people', async () => {
    const r = await send('POST', '/procedure/gruppi', { nome: 'Uno', membri: [BARI, MILANO] });
    expect(r.statusCode).toBe(201);
    // The same name is free in the other view.
    expect((await send('POST', '/sister/gruppi', { nome: 'Uno' })).statusCode).toBe(201);
    expect((await send('GET', '/procedure/gruppi')).json().gruppi).toHaveLength(1);
    // A procedure group's id is unknown to the people's routes.
    const id = r.json().gruppo.id;
    expect((await send('DELETE', `/sister/gruppi/${id}`)).statusCode).toBe(404);
    // A person id is not a procedure.
    const a = await persona('RSSMRA80A01H501U');
    expect(
      (await send('POST', `/procedure/gruppi/${id}/membri`, { aggiungi: [a] })).statusCode,
    ).toBe(400);
  });

  it('procedure export: one row per procedure with its questionnaire', async () => {
    await send('PATCH', `/procedure/${BARI}/scheda`, {
      valutazione: 'ottimo_affare',
      cassa_cent: 1234500,
      attivita_svolta: true,
      valutato_da: [(await usersRepo.getByUsername(testDb(), 'admin'))!.id],
    });
    const r = await send('POST', '/procedure/export', {
      ids: [BARI, MILANO, 'fc-sconosciuta', BARI],
    });
    expect(r.statusCode).toBe(200);
    const righe = r.json().righe;
    expect(righe.map((x: { procedura: { id: string } }) => x.procedura.id)).toEqual([BARI, MILANO]);
    expect(righe[0]).toMatchObject({
      scheda: { valutazione: 'ottimo_affare', cassa_cent: 1234500, attivita_svolta: true },
      valutato_da_nomi: ['admin'],
    });
    expect(righe[1].scheda.valutazione).toBeNull();
  });

  it('each view gates its own groups', async () => {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, ['procedure']);
    const op = await loginAs(app, 'mrossi', 'UserPass123!');
    expect((await send('GET', '/procedure/gruppi', undefined, op)).statusCode).toBe(200);
    expect((await send('GET', '/sister/gruppi', undefined, op)).statusCode).toBe(403);
    expect((await send('POST', '/procedure/export', { ids: [BARI] }, op)).statusCode).toBe(200);
  });
});
