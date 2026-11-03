// Integration — the curator's report from InfoCamere (API_CONTRACT.md §12.3),
// over the Firestore and Storage emulators with a fake AIWS client that counts
// the paid calls. What matters: the operator sees the filing date before
// paying for the PDF, a PDF is never paid for twice, a double click does not
// pay twice, and the PDF only ever comes through the API behind the session.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';
import { usersRepo } from '../../repositories/index.js';
import { AiwsError, type AiwsClient, type RisultatoLotto } from '../../integrations/aiws/client.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
} satisfies NodeJS.ProcessEnv;

const BARI = 'fc-seedBari55Aa'; // debtor with an 11-digit codice fiscale
const ROMA = 'fc-seedRoma77Bb'; // no codice fiscale, no partita IVA
const PDF = new TextEncoder().encode('%PDF-1.4 relazione del curatore');

class FakeAiws implements AiwsClient {
  ricerche = 0;
  documenti: { kdoc: string; idRichiesta: string | null }[] = [];
  lotti: RisultatoLotto[] = [];
  errore: AiwsError | null = null;
  attesa = 0;

  async cercaAtti() {
    this.ricerche += 1;
    if (this.attesa) await new Promise((r) => setTimeout(r, this.attesa));
    if (this.errore) throw this.errore;
    return {
      idRichiesta: 'AW0001',
      atti: [
        {
          kdoc: '222',
          codice: 'A15',
          descrizione: 'ALTRO DOCUMENTO',
          data_deposito: '2026-05-12',
          data_atto: '2026-04-28',
          protocollo: '654321',
        },
      ],
    };
  }
  async richiediDocumento(kdoc: string, idRichiesta: string | null) {
    this.documenti.push({ kdoc, idRichiesta });
    return { lotto: 'OP16B9B8' };
  }
  async scaricaLotto(): Promise<RisultatoLotto> {
    return this.lotti.shift() ?? { stato: 'non_pronto' };
  }
}

describe('procedure — relazione del curatore (HTTP, over the emulators)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let cookie: string;
  let aiws: FakeAiws;

  async function avvia(client: AiwsClient | null) {
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb(), { aiws: client }));
    cookie = await loginAs(app, 'admin', 'AdminPass123!');
  }

  beforeEach(async () => {
    await reseed();
    aiws = new FakeAiws();
    await avvia(aiws);
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  const get = (url: string, c: string | null = cookie) =>
    app.inject({ method: 'GET', url: `/api${url}`, headers: c ? { cookie: c } : {} });
  const post = (url: string, body?: object) =>
    app.inject({
      method: 'POST',
      url: `/api${url}`,
      headers: { cookie },
      ...(body ? { payload: body } : {}),
    });
  /** Makes the last batch check look old, so the next GET checks again. */
  const invecchiaControllo = () =>
    testDb()
      .collection('procedure_relazioni')
      .doc(BARI)
      .update({ 'documenti.222.controllato_at': new Date(Date.now() - 60_000) });

  it('switched off without credentials: the scheda hides it and nothing is called', async () => {
    cache?.stopPolling();
    await app.close();
    await avvia(null);
    const res = await get(`/procedure/${BARI}/relazione`);
    expect(res.statusCode).toBe(200);
    expect(res.json().relazione).toMatchObject({
      abilitata: false,
      identificativo: 'codice_fiscale',
    });
    expect((await post(`/procedure/${BARI}/relazione/ricerca`)).statusCode).toBe(503);
  });

  it('a procedure without codice fiscale or partita IVA cannot be looked up', async () => {
    expect((await get(`/procedure/${ROMA}/relazione`)).json().relazione.identificativo).toBeNull();
    const res = await post(`/procedure/${ROMA}/relazione/ricerca`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.key).toBe('errors.procedure.relazione.senzaIdentificativo');
    expect(aiws.ricerche).toBe(0);
  });

  it('lookup, then the PDF: date first, paid once, served only behind the session', async () => {
    // 1. The lookup shows the filing date.
    const cercata = await post(`/procedure/${BARI}/relazione/ricerca`);
    expect(cercata.statusCode).toBe(200);
    const { relazione } = cercata.json();
    expect(relazione.ricerca).toMatchObject({
      esito: 'trovato',
      totale: 1,
      by_nome: 'admin',
      atto: { kdoc: '222', data_deposito: '2026-05-12' },
    });
    expect(relazione.documenti).toEqual([]);

    // 2. Only the act the lookup showed can be asked for.
    expect((await post(`/procedure/${BARI}/relazione/documento`, { kdoc: '999' })).statusCode).toBe(
      409,
    );

    // 3. Asking for it: once, with the lookup id (discount window).
    const chiesta = await post(`/procedure/${BARI}/relazione/documento`, { kdoc: '222' });
    expect(chiesta.statusCode).toBe(200);
    expect(chiesta.json().relazione.documenti[0]).toMatchObject({
      kdoc: '222',
      stato: 'in_preparazione',
    });
    expect(chiesta.json().relazione.documenti[0]).not.toHaveProperty('lotto');
    await post(`/procedure/${BARI}/relazione/documento`, { kdoc: '222' });
    expect(aiws.documenti).toEqual([{ kdoc: '222', idRichiesta: 'AW0001' }]);

    // 4. Not ready yet, then ready: the PDF is stored.
    aiws.lotti.push({ stato: 'non_pronto' }, { stato: 'pronto', pdf: PDF });
    expect((await get(`/procedure/${BARI}/relazione`)).json().relazione.documenti[0].stato).toBe(
      'in_preparazione',
    );
    await invecchiaControllo();
    const pronta = (await get(`/procedure/${BARI}/relazione`)).json().relazione.documenti[0];
    expect(pronta).toMatchObject({ stato: 'pronto', bytes: PDF.length });

    // 5. The PDF, through the API only.
    const pdf = await get(`/procedure/${BARI}/relazione/pdf?kdoc=222`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['cache-control']).toBe('private, no-store');
    expect(pdf.rawPayload.equals(Buffer.from(PDF))).toBe(true);
    expect((await get(`/procedure/${BARI}/relazione/pdf?kdoc=222`, null)).statusCode).toBe(401);

    // 6. Asking again after it arrived costs nothing.
    await post(`/procedure/${BARI}/relazione/documento`, { kdoc: '222' });
    expect(aiws.documenti).toHaveLength(1);

    // 7. The history tells who looked, who asked, and when it arrived.
    const storia = (await get(`/procedure/${BARI}/activity`))
      .json()
      .events.map((e: { type: string }) => e.type);
    expect(storia).toEqual(
      expect.arrayContaining(['relazione_cercata', 'relazione_richiesta', 'relazione_scaricata']),
    );
  });

  it('an account without the procedure view gets neither the state nor the PDF', async () => {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, ['immobili']);
    const altro = await loginAs(app, 'mrossi', 'UserPass123!');
    expect((await get(`/procedure/${BARI}/relazione`, altro)).statusCode).toBe(403);
    expect((await get(`/procedure/${BARI}/relazione/pdf?kdoc=222`, altro)).statusCode).toBe(403);
  });

  it('a double click pays once, whether the clicks overlap or follow each other', async () => {
    aiws.attesa = 300;
    const [a, b] = await Promise.all([
      post(`/procedure/${BARI}/relazione/ricerca`),
      post(`/procedure/${BARI}/relazione/ricerca`),
    ]);
    // Overlapping: the second is refused (409); right behind: it gets the
    // first one's answer (200). Either way InfoCamere is paid once.
    for (const r of [a, b]) expect([200, 409]).toContain(r.statusCode);
    expect(aiws.ricerche).toBe(1);
    expect((await post(`/procedure/${BARI}/relazione/ricerca`)).statusCode).toBe(200);
    expect(aiws.ricerche).toBe(1);
  });

  it('no Telemaco credit: a clear error, and the reservation is released', async () => {
    aiws.errore = new AiwsError('credito', 'HTTP 402', 402);
    const res = await post(`/procedure/${BARI}/relazione/ricerca`);
    expect(res.statusCode).toBe(402);
    expect(res.json().error.key).toBe('errors.procedure.relazione.credito');
    aiws.errore = null;
    expect((await post(`/procedure/${BARI}/relazione/ricerca`)).statusCode).toBe(200);
  });
});
