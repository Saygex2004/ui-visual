// Integration — repeated auctions (DOMAIN_RULES.md §14) through the HTTP
// layer: the scraper's `aste_precedenti` becomes the row's attempt number and
// cut in the snapshot, and arrives whole in the listing detail; an archived
// listing's published outcome reaches its archive row.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
} satisfies NodeJS.ProcessEnv;

// Shaped like Tribunale di Alessandria 240/2024: deserted twice, each time
// re-published from the previous minimum offer.
const PRECEDENTI = [
  {
    id: 4529009,
    data_vendita: '2026-06-04',
    valore_richiesto: 37294.24,
    offerta_minima: 27970.68,
    cod_esito: 'ASDES',
  },
  {
    id: 4589838,
    data_vendita: '2026-10-20',
    valore_richiesto: 27970.68,
    offerta_minima: 20978.01,
    cod_esito: 'ASDES',
  },
];
const ATTIVO = '1055';
const ARCHIVIATO = '1050';

interface RowLike {
  id: string;
  esperimento: number;
  ribasso: number | null;
  cod_esito: string | null;
}
interface SnapshotLike {
  clusters: { buckets: { principali: RowLike[]; fallimenti: RowLike[] } }[];
  archive: RowLike[];
}

function righe(snapshot: SnapshotLike): RowLike[] {
  return snapshot.clusters.flatMap((c) => [...c.buckets.principali, ...c.buckets.fallimenti]);
}

describe('repeated auctions (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let cookie: string;

  beforeAll(async () => {
    await reseed();
    const listings = testDb().collection('listings');
    await listings.doc(ATTIVO).update({
      valore_richiesto: 20978.01,
      offerta_minima: 15733.5,
      id_procedura: 999,
      codice_lotto: 'LOTTO UNICO',
      aste_precedenti: PRECEDENTI,
    });
    await listings.doc(ARCHIVIATO).update({ cod_esito: 'ASDES' });
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    cookie = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterAll(async () => {
    cache?.stopPolling();
    await app.close();
  });

  async function snapshot(): Promise<SnapshotLike> {
    const res = await app.inject({
      method: 'GET',
      url: '/api/areas/immobili/snapshot',
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return res.json() as SnapshotLike;
  }

  it('a row carries its attempt number and the cut from the first auction', async () => {
    const riga = righe(await snapshot()).find((r) => r.id === ATTIVO);
    expect(riga?.esperimento).toBe(3);
    expect(riga?.ribasso).toBeCloseTo(0.4375, 4);
    expect(riga?.cod_esito).toBeNull();
  });

  it('a listing written before the history existed is a first auction', async () => {
    const riga = righe(await snapshot()).find((r) => r.id === '1031');
    expect(riga).toMatchObject({ esperimento: 1, ribasso: null, cod_esito: null });
  });

  it('an archived row shows its published outcome', async () => {
    const riga = (await snapshot()).archive.find((r) => r.id === ARCHIVIATO);
    expect(riga?.cod_esito).toBe('ASDES');
  });

  it('the detail carries the earlier auctions whole, oldest first, and the minimum offer', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/listings/${ATTIVO}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.aste_precedenti).toEqual(PRECEDENTI);
    expect(body.offerta_minima).toBe(15733.5);
    expect(body.cod_esito).toBeNull();
  });

  it('a detail without history has an empty list, not a missing field', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/listings/1031', headers: { cookie } });
    expect(res.json()).toMatchObject({
      aste_precedenti: [],
      offerta_minima: null,
      cod_esito: null,
    });
  });
});
