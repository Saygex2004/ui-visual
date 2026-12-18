// Integration — entimorali.it's properties (DOMAIN_RULES.md §2.3), over the
// emulator: the selezionate area's Enti morali group, its half of the
// archive, the scheda of a property, the lot functions on a string id
// (rating, chat), the rebuild on a new run, and the scraper's runs of the
// new scope in the admin log.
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
  data_pubblicazione: string | null;
  ente_morale: { stato: string; indirizzo: string | null; superficie_mq: number | null } | null;
}
interface ClusterLike {
  key: string;
  number: number;
  buckets: Record<'principali' | 'fallimenti' | 'notarili' | 'entimorali', RowLike[]>;
}

const textBody = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const metaEnti = (when: string) => ({
  last_success_at: Timestamp.fromDate(new Date(when)),
  total_active: 30,
  total_stored: 30,
  detail_errors: 0,
});

describe('enti morali (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let admin: string;

  async function immobile(id: string, enteMorale: Record<string, unknown>, over = {}) {
    const base = (await testDb().collection('listings').doc('1030').get()).data()!;
    await testDb()
      .collection('listings')
      .doc(id)
      .set({
        ...base,
        id,
        scope: 'entimorali',
        tipo_bene: 'Villa',
        tipo_procedura: 'Gara di offerte',
        cod_tipo_rito: null,
        numero: null,
        anno: null,
        tribunale: null,
        regione: 'Lombardia',
        provincia: 'Varese',
        comune: 'Varese',
        valore_richiesto: 240_000,
        data_pubblicazione: null,
        data_vendita: '2027-01-30',
        aste_precedenti: [],
        archived_at: null,
        first_seen_at: Timestamp.fromDate(new Date('2026-12-18T06:40:00Z')),
        content_hash: `h-${id}`,
        link: `https://www.entimorali.it/scheda.asp?idd=${id.slice(3)}`,
        ente_morale: { id_immobile: id.slice(3), dotazioni: [], ...enteMorale },
        ...over,
      });
  }

  beforeAll(async () => {
    await reseed();
    await immobile('em-658', {
      modalita: 'gara di offerte',
      stato: 'gara',
      scadenza_gara: '2027-01-30',
      indirizzo: 'VIA ROMA, 1',
      superficie_mq: 210,
      locali: 6,
      bagni: 2,
      dotazioni: ['Giardino'],
      stato_occupazione: 'libero',
      dati_catastali: 'Fg. 1, part. 2',
      classe_energetica: 'G',
    });
    await immobile(
      'em-545',
      { modalita: 'compralo subito', stato: 'compralo_subito', indirizzo: 'VIA MANNONE' },
      { regione: 'Sicilia', provincia: 'Trapani', comune: 'Castelvetrano', data_vendita: null },
    );
    await immobile(
      'em-656',
      { stato: 'venduto' },
      {
        archived_at: Timestamp.fromDate(new Date('2026-12-10T06:40:00Z')),
        cod_esito: 'AGGIU',
      },
    );
    await testDb().collection('meta').doc('entimorali').set(metaEnti('2026-12-18T06:41:00Z'));
    await testDb()
      .collection('runs')
      .doc('entimorali-20261218T064000Z')
      .set({
        scope: 'entimorali',
        status: 'success',
        started_at: Timestamp.fromDate(new Date('2026-12-18T06:40:00Z')),
        finished_at: Timestamp.fromDate(new Date('2026-12-18T06:41:00Z')),
        total_enumerated: 30,
        written: 30,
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

  it('the selezionate snapshot: one Enti morali list, the archive, the run', async () => {
    const res = await get('/areas/selezionate/snapshot');
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      clusters: ClusterLike[];
      archive: (RowLike & { cluster_key: string })[];
      meta: { entimorali: { total_active: number } | null };
    };
    const enti = body.clusters.find((c) => c.key === 'enti_morali')!;
    expect(enti.number).toBe(3);
    // Lombardia and Sicilia alike: no geography in this group.
    expect(enti.buckets.entimorali.map((r) => r.id).sort()).toEqual(['em-545', 'em-658']);
    const varese = enti.buckets.entimorali.find((r) => r.id === 'em-658')!;
    expect(varese.ente_morale).toEqual({
      stato: 'gara',
      indirizzo: 'VIA ROMA, 1',
      superficie_mq: 210,
    });
    expect(varese.data_pubblicazione).toBe('2026-12-18');
    for (const c of body.clusters.filter((x) => x.key !== 'enti_morali')) {
      expect(c.buckets.entimorali).toEqual([]);
    }
    expect(body.archive).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'em-656',
          cluster_key: 'enti_morali',
          ente_morale: expect.objectContaining({ stato: 'venduto' }),
        }),
      ]),
    );
    expect(body.meta.entimorali).toMatchObject({ total_active: 30 });
  });

  it('no other area shows them', async () => {
    const immobili = (await get('/areas/immobili/snapshot')).json() as {
      clusters: ClusterLike[];
      archive: RowLike[];
      meta: { entimorali: unknown };
    };
    expect(immobili.clusters.every((c) => c.buckets.entimorali.length === 0)).toBe(true);
    expect(immobili.archive.some((r) => r.id.startsWith('em-'))).toBe(false);
    expect(immobili.meta.entimorali).toBeNull();
  });

  it("a property's scheda: area selezionate, its own bucket, the site's facts", async () => {
    const res = await get('/listings/em-658');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: 'em-658',
      scope: 'entimorali',
      classification: {
        area: 'selezionate',
        cluster_key: 'enti_morali',
        bucket: 'entimorali',
        excluded: false,
      },
      blocco: null,
      procedura_concorsuale: null,
      notarile: null,
      first_seen_at: '2026-12-18T06:40:00.000Z',
      ente_morale: {
        modalita: 'gara di offerte',
        stato: 'gara',
        scadenza_gara: '2027-01-30',
        locali: 6,
        dotazioni: ['Giardino'],
        classe_energetica: 'G',
      },
    });
    // A PVP lot carries no such block.
    expect((await get('/listings/1030')).json().ente_morale).toBeNull();
  });

  it('rating and chat work on a property', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: '/api/ratings/em-658',
      headers: { cookie: admin },
      payload: { value: 'ottimo_affare' },
    });
    expect(put.statusCode, put.body).toBe(200);
    expect((await get('/chats/em-658')).statusCode).toBe(200);
    const msg = await app.inject({
      method: 'POST',
      url: '/api/chats/em-658/messages',
      headers: { cookie: admin },
      payload: { body: textBody('Chiedere la planimetria') },
    });
    expect(msg.statusCode, msg.body).toBe(200);
  });

  it('a new run of entimorali.it rebuilds the selezionate snapshot, and only it', async () => {
    await immobile('em-664', { stato: 'gara', indirizzo: 'VIA NUOVA' });
    await testDb().collection('meta').doc('entimorali').set(metaEnti('2026-12-19T06:41:00Z'));
    const rebuilt = await cache!.poll();
    expect(rebuilt).toEqual(['selezionate']);
    const body = (await get('/areas/selezionate/snapshot')).json() as { clusters: ClusterLike[] };
    const enti = body.clusters.find((c) => c.key === 'enti_morali')!;
    expect(enti.buckets.entimorali.map((r) => r.id)).toContain('em-664');
  });

  it("the scraper's runs of the new scope show in the admin log", async () => {
    const res = await get('/admin/runs');
    expect(res.statusCode).toBe(200);
    expect(res.json().runs).toEqual(
      expect.arrayContaining([expect.objectContaining({ scope: 'entimorali', written: 30 })]),
    );
  });
});
