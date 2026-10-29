// Integration — new data reaches a running server through its own requests
// (SnapshotCache.pollIfDue). The poll timer is stopped on purpose: on Cloud
// Run it gets almost no CPU between requests, and with it running these tests
// would pass on the timer alone — which is how the bug went unnoticed. Found
// 2026-10-29: a procedure imported at 15:51 was still missing at 16:00.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Timestamp } from 'firebase-admin/firestore';
import { loadConfig } from '../config.js';
import { buildApp } from '../app.js';
import { SnapshotCache } from './cache.js';
import { reseed, testDb } from '../testSupport/emulator.js';
import { loginAs } from '../testSupport/auth.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '1',
  PVPDASH_SESSION_TTL_DAYS: '30',
} satisfies NodeJS.ProcessEnv;

/** A Fallco procedure that the import adds while the server is running. */
const NUOVA = {
  id: 'seedBologna1Cc',
  nome: 'SVILUPPO PROVA S.R.L. IN LIQUIDAZIONE',
  rg: { completo: '1/2022', numero: '1', numero_base: '1', anno: 2022 },
  data_dichiarazione: '2022-01-05',
  tipo_code: 'F',
  tipo_procedura: 'Fallimento',
  tribunale: { nome: 'Bologna', chiave: 'BOLOGNA' },
  professionista: null,
  giudice_delegato: null,
  debitore: null,
  link: 'https://www.portalecreditori.it/procedura?id=seedBologna1Cc',
};

/** What `pvp-scraper portalecreditori aggiorna` does: the documents, then
 *  the signal the dashboard watches. */
async function importa(): Promise<void> {
  const db = testDb();
  await db
    .collection('procedure_concorsuali')
    .doc(NUOVA.id)
    .set({ ...NUOVA, estratto_il: Timestamp.now(), scheda_letta_il: Timestamp.now() });
  await db
    .collection('meta')
    .doc('procedure_concorsuali')
    .set({ last_import_at: Timestamp.now(), total: 4 });
}

/** Just over one poll interval. */
const unIntervallo = () => new Promise((r) => setTimeout(r, 1_100));

beforeEach(async () => {
  await reseed();
}, 30_000);

describe('an import made while the server runs (HTTP)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let cookie: string;

  beforeEach(async () => {
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    cache!.stopPolling();
    cookie = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  async function ids(): Promise<string[]> {
    const res = await app.inject({ method: 'GET', url: '/api/procedure', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    return (res.json().procedure as { id: string }[]).map((r) => r.id);
  }

  it('is served by the first request after the poll interval, with no timer running', async () => {
    expect(await ids()).not.toContain(`fc-${NUOVA.id}`);
    await importa();
    await unIntervallo();
    // The same request that notices the change waits for the rebuild: had
    // the check been left running in the background, this response would
    // still be the old list.
    expect(await ids()).toContain(`fc-${NUOVA.id}`);
  });

  it('is not looked for again within the same interval', async () => {
    await unIntervallo();
    await ids(); // checks, finds nothing new
    await importa();
    // Firestore is asked at most once per interval, however busy the
    // dashboard is: this request is served from the cache as it stands.
    expect(await ids()).not.toContain(`fc-${NUOVA.id}`);
  });
});

describe('SnapshotCache.pollIfDue', () => {
  function makeCache(): SnapshotCache {
    return new SnapshotCache(testDb(), { metaPollSeconds: 1, snapshotMaxAgeHours: 24 });
  }

  it('checks once per interval, however many requests arrive together', async () => {
    const cache = makeCache();
    await cache.init();
    const poll = vi.spyOn(cache, 'poll');

    await cache.pollIfDue();
    expect(poll).not.toHaveBeenCalled(); // just primed: nothing to look for yet

    await unIntervallo();
    await Promise.all([cache.pollIfDue(), cache.pollIfDue(), cache.pollIfDue()]);
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it('keeps serving the current cache when the check fails', async () => {
    const cache = makeCache();
    await cache.init();
    vi.spyOn(cache, 'poll').mockRejectedValueOnce(new Error('Firestore unavailable'));

    await unIntervallo();
    // A failed check must not become a failed request.
    await expect(cache.pollIfDue()).resolves.toBeUndefined();
    expect(cache.isReady()).toBe(true);
  });
});
