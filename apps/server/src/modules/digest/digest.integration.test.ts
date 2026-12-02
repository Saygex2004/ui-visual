// Integration — the weekly Slack digest (API_CONTRACT.md §15), over the
// Firestore emulator, with a fake poster, a fake token check and a clock
// standing on a chosen day. What matters: only the scraper's token gets in;
// nothing goes out without an administrator's approval; what they approve is
// what goes out, once, never before Monday 09:00; a change withdraws the
// approval; a Slack failure is recorded and can be retried.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Timestamp } from 'firebase-admin/firestore';
import type { SlackSettimanaResponse } from '@pvp/shared';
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
  PVPDASH_SESSION_TTL_DAYS: '30',
  PVPDASH_PUBLIC_BASE_URL: 'https://pvp-aste.web.app',
} satisfies NodeJS.ProcessEnv;

const SCRAPER = 'scraper@demo-pvp-dashboard.iam.gserviceaccount.com';

// The week of Friday 27 November to Thursday 3 December 2026.
const VENERDI = new Date('2026-12-04T09:00:00Z');
const DOMENICA = new Date('2026-12-06T18:00:00Z');
const LUNEDI_9 = new Date('2026-12-07T08:00:00Z');
const MARTEDI = new Date('2026-12-08T10:00:00Z');
const IN_SETTIMANA = Timestamp.fromDate(new Date('2026-11-28T06:30:00Z'));

describe('weekly slack digest (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let inviati: string[];
  let slackGiu: boolean;
  let adesso: Date;
  let admin: string;

  async function nuovoLotto(id: number, over: Record<string, unknown>) {
    const base = (await testDb().collection('listings').doc('1030').get()).data()!;
    await testDb()
      .collection('listings')
      .doc(String(id))
      .set({
        ...base,
        id,
        archived_at: null,
        first_seen_at: IN_SETTIMANA,
        last_seen_at: IN_SETTIMANA,
        content_hash: `hash-${id}`,
        link: `https://pvp.giustizia.it/lotto/${id}`,
        cod_tipo_rito: null,
        ...over,
      });
  }

  beforeEach(async () => {
    await reseed();
    inviati = [];
    slackGiu = false;
    adesso = VENERDI;
    const roma = { regione: 'Lazio', provincia: 'Roma', comune: 'Roma' };
    await nuovoLotto(7001, { ...roma, valore_richiesto: 900_000, tipo_bene: 'Villa' });
    await nuovoLotto(7002, { ...roma, valore_richiesto: 800_000 });
    await nuovoLotto(7003, { ...roma, valore_richiesto: 700_000 });
    await nuovoLotto(7004, { ...roma, valore_richiesto: 600_000 });
    await nuovoLotto(7010, {
      ...roma,
      scope: 'selezionate',
      cod_tipo_rito: 'EICA',
      valore_richiesto: 300_000,
      disponibilita: 'Occupato',
    });
    await nuovoLotto(7020, {
      scope: 'corporate',
      cod_tipo_categ_lotto: 'CREDITI',
      tipo_bene: 'Credito IVA',
      valore_richiesto: 50_000,
    });
    // First seen the Friday after: next week's news.
    await nuovoLotto(7030, {
      ...roma,
      valore_richiesto: 5_000_000,
      first_seen_at: Timestamp.fromDate(new Date('2026-12-04T06:30:00Z')),
    });
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb(), {
      aiws: null,
      sister: null,
      digest: {
        invia: async (testo) => {
          if (slackGiu) throw new Error('Slack ha risposto 500');
          inviati.push(testo);
        },
        verifica: async (token) => (token === 'buono' ? SCRAPER : null),
        ora: () => adesso,
      },
    }));
    admin = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  const lunedi = (body: object = { settimanale: true }, token: string | null = 'buono') =>
    app.inject({
      method: 'POST',
      url: '/api/slack/digest',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload: body,
    });
  const adminReq = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, cookie = admin) =>
    app.inject({ method, url: `/api/admin/slack/settimana${url}`, headers: { cookie } });
  async function anteprima(): Promise<SlackSettimanaResponse> {
    const res = await adminReq('GET', '');
    expect(res.statusCode).toBe(200);
    return res.json();
  }
  const ids = (p: SlackSettimanaResponse, tipo: string) =>
    p.messaggi.find((m) => m.tipo === tipo)!.sezioni.flatMap((s) => s.lotti.map((l) => l.id));

  it('lets in only the scraper, and only with the weekly request', async () => {
    adesso = LUNEDI_9;
    expect((await lunedi(undefined, null)).statusCode).toBe(401);
    expect((await lunedi(undefined, 'falso')).statusCode).toBe(401);
    const vecchia = { scope: 'immobili', started_at: new Date().toISOString() };
    expect((await lunedi(vecchia)).statusCode).toBe(400);
    expect(inviati).toEqual([]);
  });

  it('nothing goes out without an approval', async () => {
    adesso = LUNEDI_9;
    const res = await lunedi();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      settimana: '2026-11-27',
      esiti: { immobili: 'non_approvato', crediti: 'non_approvato' },
    });
    expect(inviati).toEqual([]);
  });

  it("the preview: admins only, the week's best, a lot taken out lets the next move up", async () => {
    const p = await anteprima();
    expect(p).toMatchObject({
      dal: '2026-11-27',
      al: '2026-12-03',
      invio_previsto: '2026-12-07T08:00:00.000Z',
    });
    // No zones: every Roma lot from 200.000 €, Immobili or aste selezionate alike.
    expect(ids(p, 'immobili')).toEqual(['7001', '7002', '7003', '7004', '7010']);
    expect(ids(p, 'crediti')).toEqual(['7020']);
    const immobili = p.messaggi.find((m) => m.tipo === 'immobili')!;
    expect(immobili).toMatchObject({ stato: 'da_approvare', puo_inviare: false });
    expect(immobili.sezioni.map((s) => s.chiave)).toEqual(['grandi_citta']);
    expect(immobili.testo.join('\n')).toContain('🏙️ *Grandi città — da 200.000 €*');

    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    const utente = await loginAs(app, 'mrossi', 'UserPass123!');
    expect((await adminReq('GET', '', utente)).statusCode).toBe(403);

    expect((await adminReq('PUT', '/immobili/esclusi/7001')).statusCode).toBe(204);
    const dopo = await anteprima();
    expect(ids(dopo, 'immobili')).toEqual(['7002', '7003', '7004', '7010']);
    expect(dopo.messaggi[0]!.esclusi.map((l) => l.id)).toEqual(['7001']);

    expect((await adminReq('DELETE', '/immobili/esclusi/7001')).statusCode).toBe(204);
    expect(ids(await anteprima(), 'immobili')).toEqual(['7001', '7002', '7003', '7004', '7010']);
  });

  it('approved on Friday, posted on Monday as approved, once', async () => {
    expect((await adminReq('POST', '/immobili/approva')).json()).toEqual({ stato: 'approvato' });
    // A change withdraws the approval; approve again.
    await adminReq('PUT', '/immobili/esclusi/7002');
    expect((await anteprima()).messaggi[0]!.stato).toBe('da_approvare');
    await adminReq('POST', '/immobili/approva');
    const p = await anteprima();
    expect(p.messaggi[0]).toMatchObject({ stato: 'approvato', approvato_by_nome: 'admin' });

    // Frozen: a lot first seen in the week but stored after the approval stays out.
    await nuovoLotto(7005, {
      regione: 'Lazio',
      provincia: 'Roma',
      comune: 'Roma',
      valore_richiesto: 9_000_000,
    });
    expect(ids(await anteprima(), 'immobili')).toEqual(['7001', '7003', '7004', '7010']);

    adesso = DOMENICA;
    expect((await lunedi()).json().esiti).toEqual({
      immobili: 'non_ancora',
      crediti: 'non_ancora',
    });
    expect(inviati).toEqual([]);

    adesso = LUNEDI_9;
    const res = await lunedi();
    expect(res.json().esiti).toEqual({ immobili: 'inviato', crediti: 'non_approvato' });
    const testo = inviati.join('\n');
    expect(testo).toContain('🏠 *Immobili — settimana dal 27/11 al 03/12/2026*');
    for (const id of ['7001', '7003', '7004', '7010']) expect(testo).toContain(`/lotto/${id}|`);
    for (const id of ['7002', '7005', '7030', '1030']) expect(testo).not.toContain(`/lotto/${id}|`);

    const doc = (
      await testDb().collection('slack_settimanale').doc('immobili-2026-11-27').get()
    ).data()!;
    expect(doc).toMatchObject({ stato: 'inviato', messaggi: inviati.length, esclusi: ['7002'] });

    expect((await lunedi()).json().esiti.immobili).toBe('gia_inviato');
    expect(inviati.join('\n')).toBe(testo);
    // Sent: no more changes.
    expect((await adminReq('PUT', '/immobili/esclusi/7001')).statusCode).toBe(409);
    expect((await adminReq('DELETE', '/immobili/approva')).statusCode).toBe(409);

    const eventi = await testDb()
      .collection('admin_events')
      .where('type', '==', 'slack_settimanale_changed')
      .get();
    expect(eventi.docs.map((d) => d.data().details.azione).sort()).toEqual([
      'approvato',
      'approvato',
      'tolta',
    ]);
  });

  it('approved after Monday 09:00 goes out at once', async () => {
    adesso = MARTEDI;
    const res = await adminReq('POST', '/crediti/approva');
    expect(res.json()).toEqual({ stato: 'inviato' });
    expect(inviati.join('\n')).toContain('💳 *Credito IVA*');
  });

  it('a withdrawn approval sends nothing', async () => {
    await adminReq('POST', '/immobili/approva');
    expect((await adminReq('DELETE', '/immobili/approva')).statusCode).toBe(204);
    expect((await adminReq('DELETE', '/immobili/approva')).statusCode).toBe(409);
    adesso = LUNEDI_9;
    expect((await lunedi()).json().esiti.immobili).toBe('non_approvato');
    expect(inviati).toEqual([]);
  });

  it('a Slack failure is recorded; the scraper or the admin sends it again', async () => {
    await adminReq('POST', '/immobili/approva');
    adesso = LUNEDI_9;
    slackGiu = true;
    expect((await lunedi()).statusCode).toBe(502);
    const p = await anteprima();
    expect(p.messaggi[0]).toMatchObject({ stato: 'errore', puo_inviare: true });
    expect(p.messaggi[0]!.errore).toContain('Slack ha risposto 500');

    slackGiu = false;
    expect((await adminReq('POST', '/immobili/invia')).json()).toEqual({ stato: 'inviato' });
    expect(inviati.join('\n')).toContain('/lotto/7001|');
    expect((await adminReq('POST', '/immobili/invia')).statusCode).toBe(409);
    expect((await adminReq('POST', '/crediti/invia')).statusCode).toBe(409);
  });

  it('the week still running: previewed, approved and sent early by hand, once', async () => {
    // Wednesday 2 December 2026: the running week started Friday 27 November.
    const MERCOLEDI = new Date('2026-12-02T11:00:00Z');
    adesso = MERCOLEDI;
    await nuovoLotto(7101, {
      regione: 'Lazio',
      provincia: 'Roma',
      comune: 'Roma',
      valore_richiesto: 1_500_000,
      tipo_bene: 'Palazzina',
      first_seen_at: Timestamp.fromDate(new Date('2026-12-02T06:30:00Z')),
    });
    const res = await adminReq('GET', '?quale=corrente');
    expect(res.statusCode).toBe(200);
    const p: SlackSettimanaResponse = res.json();
    expect(p).toMatchObject({ dal: '2026-11-27', al: '2026-12-03', in_corso: true });
    // Its lots so far: those of the week's first days, and today's.
    expect(ids(p, 'immobili')).toEqual(['7101', '7001', '7002', '7003', '7004', '7010']);
    expect((await adminReq('GET', '?quale=qualsiasi')).statusCode).toBe(400);

    // Approved: nothing goes out until «Invia ora».
    expect((await adminReq('POST', '/immobili/approva?quale=corrente')).json()).toEqual({
      stato: 'approvato',
    });
    expect(inviati).toEqual([]);
    const approvato = (await adminReq('GET', '?quale=corrente')).json() as SlackSettimanaResponse;
    expect(approvato.messaggi[0]).toMatchObject({ stato: 'approvato', puo_inviare: true });

    expect((await adminReq('POST', '/immobili/invia?quale=corrente')).json()).toEqual({
      stato: 'inviato',
    });
    // It covers the days up to its approval, not the whole week.
    expect(inviati.join('\n')).toContain('🏠 *Immobili — settimana dal 27/11 al 02/12/2026*');
    expect(inviati.join('\n')).toContain('/lotto/7101|');

    // The Monday after, that week is the closed one: already sent.
    adesso = new Date('2026-12-07T08:00:00Z');
    expect((await lunedi()).json()).toMatchObject({
      settimana: '2026-11-27',
      esiti: { immobili: 'gia_inviato' },
    });
    expect(inviati.join('\n').match(/Immobili — settimana/g)).toHaveLength(1);
  });

  it('an approved closed week may also go before Monday, by hand', async () => {
    await adminReq('POST', '/crediti/approva');
    expect(inviati).toEqual([]);
    expect((await adminReq('POST', '/crediti/invia')).json()).toEqual({ stato: 'inviato' });
    expect(inviati.join('\n')).toContain('💳 *Credito IVA*');
  });
});
