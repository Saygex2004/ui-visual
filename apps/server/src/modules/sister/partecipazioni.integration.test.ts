// Integration — a person's shareholdings from InfoCamere (API_CONTRACT.md
// §13.2), over the Firestore and Storage emulators with a fake AIWS client
// that counts the paid calls. What matters: nothing is asked by itself;
// "nothing found" is an answer; the PDF is asked for only after a lookup that
// found something, and never paid for twice; it comes only through the API
// behind the session, and goes with the person.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';
import {
  AiwsError,
  type AiwsClient,
  type RichiestaPartecipazioni,
  type RisultatoLotto,
} from '../../integrations/aiws/client.js';
import { nomeFilePartecipazioni } from './partecipazioni.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
} satisfies NodeJS.ProcessEnv;

const CF = 'RSSMRA80A01H501U';
const PDF = new TextEncoder().encode('%PDF-1.4 scheda partecipazioni');

class FakeAiws implements AiwsClient {
  soci: string[] = [];
  richieste: string[] = [];
  posizioni: number | null = 2;
  richiesta: RichiestaPartecipazioni = { esito: 'lotto', lotto: 'OPPAR001' };
  lotti: RisultatoLotto[] = [];
  errore: AiwsError | null = null;
  attesa = 0;

  async cercaAtti() {
    return { atti: [], idRichiesta: null };
  }
  async richiediDocumento() {
    return { lotto: 'X' };
  }
  async scaricaLotto(): Promise<RisultatoLotto> {
    return this.lotti.shift() ?? { stato: 'non_pronto' };
  }
  async cercaSoci(cf: string) {
    this.soci.push(cf);
    if (this.attesa) await new Promise((r) => setTimeout(r, this.attesa));
    if (this.errore) throw this.errore;
    return { posizioni: this.posizioni, idRichiesta: 'AW0002' };
  }
  async richiediPartecipazioni(cf: string) {
    this.richieste.push(cf);
    return this.richiesta;
  }
}

describe('ricerche Sister — partecipazioni da InfoCamere (HTTP, over the emulators)', () => {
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

  /** Makes the last batch check look old, so the next GET checks again. */
  const invecchiaControllo = (id: string) =>
    testDb()
      .collection('sister_partecipazioni')
      .doc(id)
      .update({ 'documento.controllato_at': new Date(Date.now() - 60_000) });

  it('nothing is asked by itself: a new person has no lookup and no paid call', async () => {
    const id = await persona();
    const r = await send('GET', `/sister/persone/${id}/partecipazioni`);
    expect(r.statusCode).toBe(200);
    expect(r.json().partecipazioni).toEqual({
      abilitata: true,
      ricerca: null,
      documento: null,
      in_corso: false,
    });
    expect(aiws.soci).toEqual([]);
  });

  it('"nothing found" is an answer, and then no PDF can be asked for', async () => {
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

    const doc = await send('POST', `/sister/persone/${id}/partecipazioni/documento`);
    expect(doc.statusCode).toBe(409);
    expect(doc.json().error.key).toBe('errors.sister.infocamere.ricercaDaRifare');
    expect(aiws.richieste).toEqual([]);
  });

  it('lookup, PDF asked once, prepared, stored and served behind the session', async () => {
    const id = await persona();
    await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    const richiesta = await send('POST', `/sister/persone/${id}/partecipazioni/documento`);
    expect(richiesta.statusCode).toBe(200);
    expect(richiesta.json().partecipazioni.documento).toMatchObject({
      stato: 'in_preparazione',
      richiesto_by_nome: 'admin',
    });
    // The batch name and the storage path stay on the server.
    expect(richiesta.json().partecipazioni.documento).not.toHaveProperty('lotto');

    // Already asked: a second request pays nothing.
    await send('POST', `/sister/persone/${id}/partecipazioni/documento`);
    expect(aiws.richieste).toEqual([CF]);

    aiws.lotti.push({ stato: 'non_pronto' }, { stato: 'pronto', pdf: PDF });
    await invecchiaControllo(id);
    let stato = (await send('GET', `/sister/persone/${id}/partecipazioni`)).json().partecipazioni;
    expect(stato.documento.stato).toBe('in_preparazione');
    await invecchiaControllo(id);
    stato = (await send('GET', `/sister/persone/${id}/partecipazioni`)).json().partecipazioni;
    expect(stato.documento).toMatchObject({ stato: 'pronto', bytes: PDF.length });

    const pdf = await send('GET', `/sister/persone/${id}/partecipazioni/pdf?scarica=1`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['cache-control']).toBe('private, no-store');
    expect(pdf.headers['content-disposition']).toContain(
      `attachment; filename="partecipazioni_${CF}_`,
    );
    expect(pdf.rawPayload.equals(Buffer.from(PDF))).toBe(true);
    expect((await send('GET', `/sister/persone/${id}/partecipazioni/pdf`, null)).statusCode).toBe(
      401,
    );

    const storico = (await send('GET', `/sister/persone/${id}/activity`)).json().events;
    expect(storico.map((e: { type: string }) => e.type)).toEqual(
      expect.arrayContaining([
        'partecipazioni_cercate',
        'partecipazioni_richieste',
        'partecipazioni_scaricate',
      ]),
    );
    expect(JSON.stringify(storico)).not.toContain(CF);
  });

  it('InfoCamere with nothing to send for the PDF: a failed entry, asked again later', async () => {
    aiws.richiesta = { esito: 'nessun_risultato' };
    const id = await persona();
    await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/documento`);
    expect(r.json().partecipazioni.documento).toMatchObject({
      stato: 'errore',
      errore: 'nessun_risultato',
    });
    // A failed entry does not block a new request.
    aiws.richiesta = { esito: 'lotto', lotto: 'OPPAR002' };
    const di_nuovo = await send('POST', `/sister/persone/${id}/partecipazioni/documento`);
    expect(di_nuovo.json().partecipazioni.documento.stato).toBe('in_preparazione');
    expect(aiws.richieste).toHaveLength(2);
  });

  it('a quick second click does not pay twice', async () => {
    const id = await persona();
    aiws.attesa = 200;
    const [a, b] = await Promise.all([
      send('POST', `/sister/persone/${id}/partecipazioni/ricerca`),
      send('POST', `/sister/persone/${id}/partecipazioni/ricerca`),
    ]);
    for (const r of [a, b]) expect([200, 409]).toContain(r.statusCode);
    expect(aiws.soci).toHaveLength(1);
  });

  it('InfoCamere errors map to a status and a message key', async () => {
    const id = await persona();
    aiws.errore = new AiwsError('credito', 'no credit', 402);
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    expect(r.statusCode).toBe(402);
    expect(r.json().error.key).toBe('errors.sister.infocamere.credito');
    expect(
      (await send('GET', `/sister/persone/${id}/partecipazioni`)).json().partecipazioni,
    ).toMatchObject({ ricerca: null, in_corso: false });
  });

  it('deleting the person deletes what InfoCamere sent', async () => {
    const id = await persona();
    await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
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
    expect(
      (await send('GET', `/sister/persone/${id}/partecipazioni`)).json().partecipazioni.abilitata,
    ).toBe(false);
    const r = await send('POST', `/sister/persone/${id}/partecipazioni/ricerca`);
    expect(r.statusCode).toBe(503);
    expect(r.json().error.key).toBe('errors.sister.infocamere.nonConfigurata');
  });

  it('file name: no accents nor forbidden characters, date last', () => {
    expect(nomeFilePartecipazioni('ROSSI MARIO', '2026-11-18')).toBe(
      'partecipazioni_ROSSI_MARIO_2026-11-18.pdf',
    );
    expect(nomeFilePartecipazioni('NICOLÒ D/AMICO', null)).toBe(
      'partecipazioni_NICOLO_D_AMICO_senza-data.pdf',
    );
  });
});
