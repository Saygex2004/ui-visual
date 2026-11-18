// Integration — a person's shareholdings from InfoCamere (API_CONTRACT.md
// §13.2), over the Firestore emulator with a fake AIWS client that counts the
// paid calls. What matters: nothing is asked by itself; "nothing found" is an
// answer; the data are asked for only after a lookup that found something, a
// quick second click never pays twice, and they go with the person.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Partecipazione } from '@pvp/shared';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';
import {
  AiwsError,
  type AiwsClient,
  type RisultatoLotto,
  type RisultatoPartecipazioni,
} from '../../integrations/aiws/client.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
} satisfies NodeJS.ProcessEnv;

const CF = 'RSSMRA80A01H501U';

const ALFA: Partecipazione = {
  impresa: 'ALFA SRL',
  codice_fiscale: '01234567890',
  quota: '50%',
  diritto: "PROPRIETA'",
  campi: [
    { etichetta: 'Denominazione', valore: 'ALFA SRL' },
    { etichetta: 'Percentuale', valore: '50' },
  ],
};

class FakeAiws implements AiwsClient {
  soci: string[] = [];
  dati: string[] = [];
  posizioni: number | null = 1;
  risposta: RisultatoPartecipazioni = { esito: 'trovato', partecipazioni: [ALFA] };
  errore: AiwsError | null = null;
  attesa = 0;

  async cercaAtti() {
    return { atti: [], idRichiesta: null };
  }
  async richiediDocumento() {
    return { lotto: 'X' };
  }
  async scaricaLotto(): Promise<RisultatoLotto> {
    return { stato: 'non_pronto' };
  }
  async cercaSoci(cf: string) {
    this.soci.push(cf);
    if (this.attesa) await new Promise((r) => setTimeout(r, this.attesa));
    if (this.errore) throw this.errore;
    return { posizioni: this.posizioni, idRichiesta: 'AW0002' };
  }
  async datiPartecipazioni(cf: string) {
    this.dati.push(cf);
    if (this.attesa) await new Promise((r) => setTimeout(r, this.attesa));
    return this.risposta;
  }
}

describe('ricerche Sister — partecipazioni da InfoCamere (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let cookie: string;
  let aiws: FakeAiws;

  async function avvia(client: AiwsClient | null) {
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb(), {
      aiws: client,
      sister: null,
    }));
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

  const send = (method: 'GET' | 'POST' | 'DELETE', url: string, c: string | null = cookie) =>
    app.inject({ method, url: `/api${url}`, headers: c ? { cookie: c } : {} });

  async function persona(): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/sister/persone',
      headers: { cookie },
      payload: { codice_fiscale: CF, portafoglio: 'Augusto' },
    });
    expect(res.statusCode).toBe(201);
    return res.json().persona.id;
  }

  it('nothing is asked by itself: a new person has no lookup and no paid call', async () => {
    const id = await persona();
    const r = await send('GET', `/sister/persone/${id}/partecipazioni`);
    expect(r.statusCode).toBe(200);
    expect(r.json().partecipazioni).toEqual({
      abilitata: true,
      ricerca: null,
      dati: null,
      in_corso: false,
    });
    expect(aiws.soci).toEqual([]);
    expect(aiws.dati).toEqual([]);
  });

  it('"nothing found" is an answer, and then no data can be asked for', async () => {
    aiws.posizioni = 0;
    const id = await persona();
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    expect(r.statusCode).toBe(200);
    expect(r.json().partecipazioni.ricerca).toMatchObject({
      esito: 'nessun_risultato',
      posizioni: 0,
      by_nome: 'admin',
    });
    expect(aiws.soci).toEqual([CF]);

    const dati = await send('POST', `/sister/persone/${id}/partecipazioni/dati`);
    expect(dati.statusCode).toBe(409);
    expect(dati.json().error.key).toBe('errors.sister.infocamere.ricercaDaRifare');
    expect(aiws.dati).toEqual([]);
  });

  it('lookup, then the shareholdings as data, kept in the scheda', async () => {
    const id = await persona();
    await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/dati`);
    expect(r.statusCode).toBe(200);
    expect(r.json().partecipazioni.dati).toMatchObject({
      esito: 'trovato',
      by_nome: 'admin',
      partecipazioni: [{ impresa: 'ALFA SRL', quota: '50%', diritto: "PROPRIETA'" }],
    });
    // Read again: what was paid for stays, nothing is asked again.
    const di_nuovo = await send('GET', `/sister/persone/${id}/partecipazioni`);
    expect(di_nuovo.json().partecipazioni.dati.partecipazioni).toHaveLength(1);
    expect(aiws.dati).toEqual([CF]);

    const storico = (await send('GET', `/sister/persone/${id}/activity`)).json().events;
    expect(storico.map((e: { type: string }) => e.type)).toEqual(
      expect.arrayContaining(['partecipazioni_cercate', 'partecipazioni_richieste']),
    );
    expect(JSON.stringify(storico)).not.toContain(CF);
    expect(JSON.stringify(storico)).not.toContain('ALFA SRL');
  });

  it('InfoCamere with nothing to report for the data: an empty answer, shown as such', async () => {
    aiws.risposta = { esito: 'nessun_risultato' };
    const id = await persona();
    await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/dati`);
    expect(r.json().partecipazioni.dati).toMatchObject({
      esito: 'nessun_risultato',
      partecipazioni: [],
    });
  });

  it('a quick second click does not pay twice, at either step', async () => {
    const id = await persona();
    aiws.attesa = 200;
    const [a, b] = await Promise.all([
      send('POST', `/sister/persone/${id}/partecipazioni/ricerca`),
      send('POST', `/sister/persone/${id}/partecipazioni/ricerca`),
    ]);
    for (const r of [a, b]) expect([200, 409]).toContain(r.statusCode);
    expect(aiws.soci).toHaveLength(1);

    const [c, d] = await Promise.all([
      send('POST', `/sister/persone/${id}/partecipazioni/dati`),
      send('POST', `/sister/persone/${id}/partecipazioni/dati`),
    ]);
    for (const r of [c, d]) expect([200, 409]).toContain(r.statusCode);
    expect(aiws.dati).toHaveLength(1);
  });

  it('InfoCamere errors map to a status and a message key', async () => {
    const id = await persona();
    aiws.errore = new AiwsError('credito', 'no credit', 402);
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    expect(r.statusCode).toBe(402);
    expect(r.json().error.key).toBe('errors.sister.infocamere.credito');
    const stato = (await send('GET', `/sister/persone/${id}/partecipazioni`)).json();
    expect(stato.partecipazioni).toMatchObject({ ricerca: null, in_corso: false });
  });

  it('deleting the person deletes what InfoCamere sent', async () => {
    const id = await persona();
    await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    await send('POST', `/sister/persone/${id}/partecipazioni/dati`);
    expect((await testDb().collection('sister_partecipazioni').doc(id).get()).exists).toBe(true);
    expect((await send('DELETE', `/sister/persone/${id}`)).statusCode).toBe(204);
    expect((await testDb().collection('sister_partecipazioni').doc(id).get()).exists).toBe(false);
    expect((await send('GET', `/sister/persone/${id}/partecipazioni`)).statusCode).toBe(404);
  });

  it('switched off without InfoCamere credentials', async () => {
    cache?.stopPolling();
    await app.close();
    await avvia(null);
    const id = await persona();
    const stato = (await send('GET', `/sister/persone/${id}/partecipazioni`)).json();
    expect(stato.partecipazioni.abilitata).toBe(false);
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    expect(r.statusCode).toBe(503);
    expect(r.json().error.key).toBe('errors.sister.infocamere.nonConfigurata');
  });
});
