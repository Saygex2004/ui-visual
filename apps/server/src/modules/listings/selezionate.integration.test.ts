// Integration — the «aste selezionate» area (DOMAIN_RULES.md §2.1), over the
// emulator: its two groups, its lots' schede, its own view permission, and
// the scraper's runs of the new scope in the admin log.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Timestamp } from 'firebase-admin/firestore';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { usersRepo } from '../../repositories/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
} satisfies NodeJS.ProcessEnv;

interface ClusterLike {
  key: string;
  number: number;
  buckets: { principali: { id: string }[]; fallimenti: { id: string }[] };
}

describe('aste selezionate (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let admin: string;

  async function lotto(id: number, over: Record<string, unknown>) {
    const base = (await testDb().collection('listings').doc('1030').get()).data()!;
    await testDb()
      .collection('listings')
      .doc(String(id))
      .set({
        ...base,
        id,
        scope: 'selezionate',
        cod_tipo_rito: 'EICA',
        tipo_procedura: 'Espropriazione Immobiliare (cartabia)',
        archived_at: null,
        content_hash: `h-${id}`,
        link: `https://pvp.giustizia.it/lotto/${id}`,
        ...over,
      });
  }

  beforeAll(async () => {
    await reseed();
    await lotto(8001, {
      regione: 'Lazio',
      provincia: 'Roma',
      comune: 'Roma',
      valore_richiesto: 250_000,
      disponibilita: 'Libero',
    });
    await lotto(8002, {
      regione: 'Piemonte',
      provincia: 'Cuneo',
      comune: 'Alba',
      valore_richiesto: 450_000,
      disponibilita: 'Occupato',
    });
    await lotto(8003, {
      regione: 'Lombardia',
      provincia: 'Milano',
      comune: 'Rho',
      valore_richiesto: 300_000,
      archived_at: Timestamp.fromDate(new Date('2026-11-30T06:00:00Z')),
    });
    await testDb()
      .collection('meta')
      .doc('selezionate')
      .set({
        last_success_at: Timestamp.fromDate(new Date('2026-12-02T09:13:00Z')),
        total_active: 17482,
        total_stored: 2,
        detail_errors: 9,
      });
    await testDb()
      .collection('runs')
      .doc('selezionate-20261202T060807Z')
      .set({
        scope: 'selezionate',
        status: 'success',
        started_at: Timestamp.fromDate(new Date('2026-12-02T06:08:07Z')),
        finished_at: Timestamp.fromDate(new Date('2026-12-02T09:13:00Z')),
        total_enumerated: 17482,
        written: 2,
        archived: 0,
        errors: 9,
        selection_codes: ['FALL'],
        excluded_by_selection: 17000,
        error_samples: [],
      });
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    admin = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterAll(async () => {
    cache?.stopPolling();
    await app.close();
  });

  const get = (url: string, cookie = admin) =>
    app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie } });

  it('two groups: Grandi città and Occupati; the archive apart', async () => {
    const res = await get('/areas/selezionate/snapshot');
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      clusters: ClusterLike[];
      archive: { id: string; cluster_key: string }[];
      meta: { total_stored: number; excluded_by_rules: number | null };
    };
    const ids = (k: string) =>
      body.clusters.find((c) => c.key === k)!.buckets.principali.map((r) => r.id);
    // The third group, Enti morali, holds entimorali.it's properties
    // (DOMAIN_RULES.md §2.3): none here.
    expect(body.clusters.map((c) => [c.key, c.number])).toEqual([
      ['grandi_citta', 1],
      ['occupati', 2],
      ['enti_morali', 3],
    ]);
    expect(ids('enti_morali')).toEqual([]);
    expect(ids('grandi_citta')).toEqual(['8001']);
    expect(ids('occupati')).toEqual(['8002']);
    expect(body.archive).toEqual([
      expect.objectContaining({ id: '8003', cluster_key: 'grandi_citta' }),
    ]);
    expect(body.meta).toMatchObject({ total_stored: 2, excluded_by_rules: null });
  });

  it("a lot's scheda, and never in the Immobili area", async () => {
    const res = await get('/listings/8002');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      scope: 'selezionate',
      disponibilita: 'Occupato',
      classification: { area: 'selezionate', cluster_key: 'occupati', excluded: false },
    });
    const immobili = JSON.stringify((await get('/areas/immobili/snapshot')).json());
    expect(immobili).not.toContain('"8001"');
  });

  it('its own view: an account without it is refused', async () => {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, ['immobili']);
    const utente = await loginAs(app, 'mrossi', 'UserPass123!');
    expect((await get('/areas/selezionate/snapshot', utente)).statusCode).toBe(403);
    await usersRepo.setViste(testDb(), u!.id, ['immobili', 'selezionate']);
    expect((await get('/areas/selezionate/snapshot', utente)).statusCode).toBe(200);
  });

  it("the scraper's runs of the new scope show in the admin log", async () => {
    const res = await get('/admin/runs');
    expect(res.statusCode).toBe(200);
    expect(res.json().runs).toEqual(
      expect.arrayContaining([expect.objectContaining({ scope: 'selezionate', written: 2 })]),
    );
  });
});
