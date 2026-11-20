// Integration — the daily Slack digest route (API_CONTRACT.md §15), over the
// Firestore emulator, with a fake poster and a fake token check. What
// matters: only the scraper's token gets in; only a finished, recent update
// is digested; its own new lots, not older ones; once per update, however
// often asked; a Slack failure is recorded and can be retried.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Timestamp } from 'firebase-admin/firestore';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
  PVPDASH_PUBLIC_BASE_URL: 'https://pvp-aste.web.app',
} satisfies NodeJS.ProcessEnv;

const SCRAPER = 'scraper@demo-pvp-dashboard.iam.gserviceaccount.com';

describe('slack digest (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let inviati: string[];
  let slackGiu: boolean;
  const inizio = new Date(Date.now() - 60 * 60 * 1000);

  async function nuovoLotto(id: number, over: Record<string, unknown>) {
    const base = (await testDb().collection('listings').doc('1030').get()).data()!;
    await testDb()
      .collection('listings')
      .doc(String(id))
      .set({
        ...base,
        id,
        first_seen_at: Timestamp.fromMillis(inizio.getTime() + 5 * 60 * 1000),
        last_seen_at: Timestamp.fromMillis(inizio.getTime() + 5 * 60 * 1000),
        content_hash: `hash-${id}`,
        link: `https://pvp.giustizia.it/lotto/${id}`,
        ...over,
      });
  }

  async function concluso(quando: Date) {
    await testDb()
      .collection('meta')
      .doc('immobili')
      .set({ last_success_at: Timestamp.fromDate(quando) }, { merge: true });
  }

  beforeEach(async () => {
    await reseed();
    inviati = [];
    slackGiu = false;
    await nuovoLotto(7001, {
      regione: 'Lazio',
      provincia: 'Roma',
      comune: 'Roma',
      valore_richiesto: 900_000,
      tipo_bene: 'Villa',
    });
    await nuovoLotto(7002, { regione: 'Puglia', provincia: 'Bari', comune: 'Bari' });
    await concluso(new Date(inizio.getTime() + 30 * 60 * 1000));
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb(), {
      aiws: null,
      sister: null,
      digest: {
        invia: async (testo) => {
          if (slackGiu) throw new Error('Slack ha risposto 500');
          inviati.push(testo);
        },
        verifica: async (token) => (token === 'buono' ? SCRAPER : null),
      },
    }));
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  const chiedi = (body: object, token: string | null = 'buono') =>
    app.inject({
      method: 'POST',
      url: '/api/slack/digest',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload: body,
    });
  const richiesta = { scope: 'immobili', started_at: inizio.toISOString() };

  it('lets in only the scraper', async () => {
    expect((await chiedi(richiesta, null)).statusCode).toBe(401);
    expect((await chiedi(richiesta, 'falso')).statusCode).toBe(401);
    expect(inviati).toEqual([]);
  });

  it("posts the update's own new lots, once", async () => {
    const res = await chiedi(richiesta);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ esito: 'inviato', lotti: 2 });
    const testo = inviati.join('\n');
    // Roma from 200.000 €: a top lot, in its zone; Bari, not top, fills the Red Zone.
    expect(testo).toContain('🔵 *Blue Chip Zone');
    expect(testo).toContain('/aste/immobili/lotto/7001');
    expect(testo).toContain('/aste/immobili/lotto/7002');
    // The seeded lots were first seen months ago: not this update's news.
    expect(testo).not.toContain('/lotto/1030');

    const doc = (await testDb().collection('slack_digest').get()).docs[0]!.data();
    expect(doc).toMatchObject({ scope: 'immobili', stato: 'inviato', lotti: 2 });

    const ancora = await chiedi(richiesta);
    expect(ancora.json()).toMatchObject({ esito: 'gia_inviato' });
    expect(inviati.join('\n')).toBe(testo);
  });

  it('takes every lot first seen since the last posted digest, not only since this update', async () => {
    // Yesterday's digest went out 5 hours ago; an update 2 hours ago failed
    // at its very end, after storing its new lot; then this update ran.
    await testDb()
      .collection('slack_digest')
      .doc('immobili-ieri')
      .set({
        scope: 'immobili',
        stato: 'inviato',
        at: Timestamp.fromMillis(inizio.getTime() - 4 * 60 * 60 * 1000),
      });
    await nuovoLotto(7003, {
      first_seen_at: Timestamp.fromMillis(inizio.getTime() - 60 * 60 * 1000),
    });
    // First seen before yesterday's digest: already told.
    await nuovoLotto(7004, {
      first_seen_at: Timestamp.fromMillis(inizio.getTime() - 6 * 60 * 60 * 1000),
    });
    const res = await chiedi(richiesta);
    expect(res.json()).toMatchObject({ esito: 'inviato', lotti: 3 });
    const testo = inviati.join('\n');
    expect(testo).toContain('/aste/immobili/lotto/7003');
    expect(testo).not.toContain('/aste/immobili/lotto/7004');
  });

  it('refuses an update still running, or too old', async () => {
    await concluso(new Date(inizio.getTime() - 24 * 60 * 60 * 1000));
    const inCorso = await chiedi(richiesta);
    expect(inCorso.statusCode).toBe(409);
    expect(inCorso.json().error.key).toBe('errors.digest.nonConcluso');

    const vecchio = await chiedi({
      scope: 'immobili',
      started_at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(vecchio.statusCode).toBe(400);
    expect(vecchio.json().error.key).toBe('errors.digest.aggiornamentoScaduto');
    expect(inviati).toEqual([]);
  });

  it('records a Slack failure, and a retry posts', async () => {
    slackGiu = true;
    const giu = await chiedi(richiesta);
    expect(giu.statusCode).toBe(502);
    const doc = (await testDb().collection('slack_digest').get()).docs[0]!.data();
    expect(doc).toMatchObject({ stato: 'errore', messaggi: 0 });

    slackGiu = false;
    expect((await chiedi(richiesta)).json()).toMatchObject({ esito: 'inviato' });
    expect(inviati.length).toBeGreaterThan(0);
  });
});
