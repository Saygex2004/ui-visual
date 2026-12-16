// Integration — the notaries' notices (DOMAIN_RULES.md §2.2), over the
// emulator: the immobili area's third tab, its half of the archive, the
// scheda of a notice and of a court sale with its PVP twin, the lot
// functions on a string id (rating, chat, calendar), and the scraper's runs
// of the new scope in the admin log.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Timestamp } from 'firebase-admin/firestore';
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

interface RowLike {
  id: string;
  blocco_key: string | null;
  notarile: {
    origine: string;
    ente: string | null;
    pvp_id: number | null;
    gemello: boolean;
  } | null;
}
interface ClusterLike {
  key: string;
  buckets: { principali: RowLike[]; fallimenti: RowLike[]; notarili: RowLike[] };
}

const textBody = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

describe('avvisi notarili (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let admin: string;
  let twin: Record<string, unknown>;

  async function avviso(id: string, over: Record<string, unknown>) {
    const base = (await testDb().collection('listings').doc('1030').get()).data()!;
    await testDb()
      .collection('listings')
      .doc(id)
      .set({
        ...base,
        id,
        scope: 'notarili',
        cod_tipo_rito: null,
        aste_precedenti: [],
        archived_at: null,
        content_hash: `h-${id}`,
        link: `https://www.avvisinotarili.notariato.it/dettaglio-avviso/${id}`,
        ...over,
      });
  }

  beforeAll(async () => {
    await reseed();
    twin = (await testDb().collection('listings').doc('1030').get()).data()!;
    await avviso('an-gav-64894', {
      tipo_procedura: 'Dismissioni',
      numero: null,
      anno: null,
      tribunale: null,
      regione: 'Lazio',
      provincia: 'Roma',
      comune: 'Roma',
      valore_richiesto: 120_000,
      notarile: {
        origine: 'GAV',
        id_avviso: '64894',
        tipo: 'Dismissioni',
        ente: 'INVIMIT',
        tipologia_ente: 'Pubblico',
        notaio_banditore: 'Notaio Esempio',
        fine_offerte: '2027-01-10T12:00',
        cauzione: 12_000,
        numero_beni: 1,
        pvp_id: null,
      },
    });
    // The same sale as the PVP lot 1030, published by Notartel.
    await avviso('an-gast-1030', {
      notarile: { origine: 'GAST', id_avviso: '1030', numero_beni: 1, pvp_id: 1030 },
    });
    await avviso('an-gav-1', {
      archived_at: Timestamp.fromDate(new Date('2026-11-30T06:00:00Z')),
      notarile: { origine: 'GAV', id_avviso: '1', numero_beni: 1, pvp_id: null },
    });
    await testDb()
      .collection('meta')
      .doc('notarili')
      .set({
        last_success_at: Timestamp.fromDate(new Date('2026-12-16T06:31:00Z')),
        total_active: 199,
        total_stored: 199,
        detail_errors: 0,
      });
    await testDb()
      .collection('runs')
      .doc('notarili-20261216T063000Z')
      .set({
        scope: 'notarili',
        status: 'success',
        started_at: Timestamp.fromDate(new Date('2026-12-16T06:30:00Z')),
        finished_at: Timestamp.fromDate(new Date('2026-12-16T06:31:00Z')),
        total_enumerated: 199,
        written: 199,
        archived: 0,
        errors: 0,
        selection_codes: null,
        excluded_by_selection: 0,
        error_samples: [],
      });
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    admin = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterAll(async () => {
    cache?.stopPolling();
    await app.close();
  });

  const get = (url: string) =>
    app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: admin } });

  it('the immobili snapshot: a third tab per zone, the archive, the run', async () => {
    const res = await get('/areas/immobili/snapshot');
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      clusters: ClusterLike[];
      archive: (RowLike & { cluster_key: string })[];
      blocco_index: Record<string, { listing_ids: string[] }>;
      meta: { notarili: { total_active: number } | null };
    };
    const notarili = body.clusters.flatMap((c) => c.buckets.notarili);
    expect(notarili.map((r) => r.id).sort()).toEqual(['an-gast-1030', 'an-gav-64894']);
    const zona = (id: string) =>
      body.clusters.find((c) =>
        [...c.buckets.principali, ...c.buckets.fallimenti, ...c.buckets.notarili].some(
          (r) => r.id === id,
        ),
      )?.key;
    expect(zona('an-gast-1030')).toBe(zona('1030')); // same region, same zone

    const gast = notarili.find((r) => r.id === 'an-gast-1030')!;
    expect(gast.notarile).toMatchObject({ origine: 'GAST', pvp_id: 1030, gemello: true });
    expect(gast.blocco_key).toBeNull();
    for (const entry of Object.values(body.blocco_index)) {
      expect(entry.listing_ids).not.toContain('an-gast-1030');
    }
    expect(notarili.find((r) => r.id === 'an-gav-64894')!.notarile).toMatchObject({
      ente: 'INVIMIT',
      gemello: false,
    });

    expect(body.archive).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'an-gav-1',
          notarile: expect.objectContaining({ origine: 'GAV' }),
        }),
      ]),
    );
    expect(body.meta.notarili).toMatchObject({ total_active: 199 });
  });

  it('no other area shows them', async () => {
    const crediti = (await get('/areas/crediti/snapshot')).json() as {
      clusters: ClusterLike[];
      meta: { notarili: unknown };
    };
    expect(crediti.clusters.every((c) => c.buckets.notarili.length === 0)).toBe(true);
    expect(crediti.meta.notarili).toBeNull();
  });

  it("a notice's scheda: area immobili, its own bucket, the notarial facts", async () => {
    const res = await get('/listings/an-gav-64894');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: 'an-gav-64894',
      scope: 'notarili',
      classification: { area: 'immobili', bucket: 'notarili', excluded: false },
      blocco: null,
      notarile: {
        origine: 'GAV',
        ente: 'INVIMIT',
        notaio_banditore: 'Notaio Esempio',
        cauzione: 12_000,
        gemello_id: null,
      },
    });
  });

  it('a court sale names its PVP twin; the twin carries no notarial block', async () => {
    expect((await get('/listings/an-gast-1030')).json().notarile).toMatchObject({
      pvp_id: 1030,
      gemello_id: '1030',
    });
    const pvp = (await get('/listings/1030')).json();
    expect(pvp.notarile).toBeNull();
    expect(pvp.scope).toBe(twin.scope);
  });

  it('rating and chat work on a notice', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: '/api/ratings/an-gav-64894',
      headers: { cookie: admin },
      payload: { value: 'da_verificare' },
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().rating).toMatchObject({ value: 'da_verificare' });

    // Opening the thread creates it; then a message goes in.
    expect((await get('/chats/an-gav-64894')).statusCode).toBe(200);
    const msg = await app.inject({
      method: 'POST',
      url: '/api/chats/an-gav-64894/messages',
      headers: { cookie: admin },
      payload: { body: textBody('Sopralluogo da fissare') },
    });
    expect(msg.statusCode, msg.body).toBe(200);
  });

  it('the admin finds a notice and assigns it by id', async () => {
    const found = (await get('/admin/listings/search?q=an-gav-64894')).json();
    expect(found.results).toEqual([
      expect.objectContaining({ id: 'an-gav-64894', area: 'immobili' }),
    ]);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/calendar/by-id',
      headers: { cookie: admin },
      payload: { user_id: 'user-1', date: '2026-12-17', listing_ids: ['an-gast-1030'] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ assigned: ['an-gast-1030'], skipped: [] });
  });

  it("the scraper's runs of the new scope show in the admin log", async () => {
    const res = await get('/admin/runs');
    expect(res.statusCode).toBe(200);
    expect(res.json().runs).toEqual(
      expect.arrayContaining([expect.objectContaining({ scope: 'notarili', written: 199 })]),
    );
  });
});
