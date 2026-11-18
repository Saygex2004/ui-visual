// Integration — the "Ricerche Sister" view (API_CONTRACT.md §13), over the
// Firestore emulator with a fake SISTER client. What matters: a person is
// known by a valid code and only once, the nationwide lookup lays out the
// provinces to fetch, each province is fetched and kept, a failure is kept
// on its province, two searches of one person never overlap, and the view is
// gated like the others.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ImmobileSister, TipoCatasto } from '@pvp/shared';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';
import { usersRepo } from '../../repositories/index.js';
import { SisterError, type SisterClient } from '../../integrations/sister/client.js';
import type { RisultatoNazionale } from '../../integrations/sister/parse.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
} satisfies NodeJS.ProcessEnv;

// Fictional, with the right check character.
const CF = 'RSSMRA80A01H501U';

const immobile = (tipo: TipoCatasto, particella: string): ImmobileSister => ({
  tipo_catasto: tipo,
  comune: 'ROMA',
  codice_comune: 'H501',
  sezione: null,
  foglio: '120',
  particella,
  subalterno: tipo === 'F' ? '7' : null,
  categoria: tipo === 'F' ? 'A/2' : 'SEMINATIVO',
  classe: '3',
  consistenza: tipo === 'F' ? '5,5 vani' : null,
  superficie: null,
  rendita: tipo === 'F' ? 'Euro 1.234,56' : null,
  rendita_euro: tipo === 'F' ? 1234.56 : null,
  reddito_dominicale: null,
  reddito_agrario: null,
  indirizzo: 'VIA ROMA 1',
  partita: null,
  titolarita: "Proprieta' per 1/2",
  quota: '1/2',
});

class FakeSister implements SisterClient {
  nazionali: string[] = [];
  province: string[] = [];
  errore: SisterError | null = null;
  attesa = 0;
  risultato: RisultatoNazionale = {
    nominativo: {
      cognome: 'ROSSI',
      nome: 'MARIO',
      data_nascita: '01/01/1980',
      luogo_nascita: 'ROMA',
    },
    province: [
      { provincia: 'RM', denominazione: 'ROMA', fabbricati: 2, terreni: 1 },
      { provincia: 'LT', denominazione: 'LATINA', fabbricati: 1, terreni: 0 },
    ],
  };

  async ricercaNazionale(cf: string) {
    this.nazionali.push(cf);
    if (this.attesa) await new Promise((r) => setTimeout(r, this.attesa));
    if (this.errore) throw this.errore;
    return this.risultato;
  }
  async immobiliProvincia(_cf: string, provincia: string, tipo: TipoCatasto) {
    this.province.push(`${provincia}-${tipo}`);
    if (this.errore) throw this.errore;
    return tipo === 'F' ? [immobile('F', '45'), immobile('F', '46')] : [immobile('T', '300')];
  }
}

describe('ricerche Sister (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let cookie: string;
  let sister: FakeSister;

  async function avvia(client: SisterClient | null) {
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb(), { sister: client }));
    cookie = await loginAs(app, 'admin', 'AdminPass123!');
  }

  beforeEach(async () => {
    await reseed();
    sister = new FakeSister();
    await avvia(sister);
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  const send = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    body?: object,
    c = cookie,
  ) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie: c },
      ...(body ? { payload: body } : {}),
    });

  async function nuova(portafoglio = 'Augusto'): Promise<string> {
    const res = await send('POST', '/sister/persone', {
      codice_fiscale: ' rssmra80a01h501u ',
      portafoglio,
    });
    expect(res.statusCode).toBe(201);
    return res.json().persona.id;
  }

  it('creates a person from a valid code, once', async () => {
    const id = await nuova();
    const scheda = await send('GET', `/sister/persone/${id}`);
    expect(scheda.json()).toMatchObject({
      abilitata: true,
      persona: { codice_fiscale: CF, portafoglio: 'Augusto', stato: 'mai_cercata', province: [] },
    });
    // The id is not the code: the code must never reach a URL.
    expect(id).not.toContain(CF);

    const doppia = await send('POST', '/sister/persone', {
      codice_fiscale: CF,
      portafoglio: 'Diocleziano',
    });
    expect(doppia.statusCode).toBe(409);
    expect(doppia.json().error).toMatchObject({ key: 'errors.sister.duplicata', details: { id } });

    const sbagliato = await send('POST', '/sister/persone', {
      codice_fiscale: 'RSSMRA80A01H501X',
      portafoglio: 'Augusto',
    });
    expect(sbagliato.statusCode).toBe(400);
    expect(sbagliato.json().error.key).toBe('errors.sister.codiceFiscale');

    const senzaPortafoglio = await send('POST', '/sister/persone', {
      codice_fiscale: CF,
      portafoglio: ' ',
    });
    expect(senzaPortafoglio.statusCode).toBe(400);
  });

  it('nationwide lookup, then every province: the full search', async () => {
    const id = await nuova();
    const naz = await send('POST', `/sister/persone/${id}/ricerca-nazionale`);
    expect(naz.statusCode).toBe(200);
    expect(sister.nazionali).toEqual([CF]);
    const dopoNazionale = naz.json().persona;
    expect(dopoNazionale.stato).toBe('da_completare');
    expect(dopoNazionale.nominativo).toMatchObject({ cognome: 'ROSSI', nome: 'MARIO' });
    expect(dopoNazionale.province.map((p: { chiave: string }) => p.chiave)).toEqual([
      'LT-F',
      'RM-F',
      'RM-T',
    ]);
    expect(dopoNazionale.province[1]).toMatchObject({
      stato: 'da_cercare',
      attesi: 2,
      immobili: [],
    });

    for (const [provincia, tipo_catasto] of [
      ['LT', 'F'],
      ['RM', 'F'],
      ['RM', 'T'],
    ]) {
      const r = await send('POST', `/sister/persone/${id}/provincia`, { provincia, tipo_catasto });
      expect(r.statusCode).toBe(200);
    }
    const scheda = (await send('GET', `/sister/persone/${id}`)).json().persona;
    expect(scheda.stato).toBe('completa');
    expect(scheda.province.find((p: { chiave: string }) => p.chiave === 'RM-F')).toMatchObject({
      stato: 'pronta',
      by_nome: 'admin',
      immobili: [{ particella: '45', quota: '1/2' }, { particella: '46' }],
    });

    const elenco = (await send('GET', '/sister/persone')).json();
    expect(elenco.persone).toEqual([
      expect.objectContaining({
        id,
        nominativo: 'ROSSI MARIO',
        stato: 'completa',
        fabbricati: 4,
        terreni: 1,
        ultima_ricerca_by_nome: 'admin',
      }),
    ]);

    const storico = (await send('GET', `/sister/persone/${id}/activity`)).json().events;
    expect(storico.map((e: { type: string }) => e.type)).toEqual(
      expect.arrayContaining([
        'persona_creata',
        'sister_ricerca_nazionale',
        'sister_ricerca_provincia',
      ]),
    );
    expect(JSON.stringify(storico)).not.toContain(CF);
  });

  it('only provinces the nationwide lookup found', async () => {
    const id = await nuova();
    const prima = await send('POST', `/sister/persone/${id}/provincia`, {
      provincia: 'RM',
      tipo_catasto: 'F',
    });
    expect(prima.statusCode).toBe(409);
    expect(prima.json().error.key).toBe('errors.sister.ricercaDaRifare');
    expect(sister.province).toEqual([]);
  });

  it('a failure is kept on its province and the next try succeeds', async () => {
    const id = await nuova();
    await send('POST', `/sister/persone/${id}/ricerca-nazionale`);
    sister.errore = new SisterError('timeout', 'slow');
    const fallita = await send('POST', `/sister/persone/${id}/provincia`, {
      provincia: 'RM',
      tipo_catasto: 'F',
    });
    expect(fallita.statusCode).toBe(503);
    expect(fallita.json().error.key).toBe('errors.sister.timeout');
    let scheda = (await send('GET', `/sister/persone/${id}`)).json().persona;
    expect(scheda.stato).toBe('errore');
    expect(scheda.province.find((p: { chiave: string }) => p.chiave === 'RM-F')).toMatchObject({
      stato: 'errore',
      errore: 'timeout',
    });
    expect(scheda.in_corso).toBe(false);

    sister.errore = null;
    const ok = await send('POST', `/sister/persone/${id}/provincia`, {
      provincia: 'RM',
      tipo_catasto: 'F',
    });
    expect(ok.statusCode).toBe(200);
    scheda = ok.json().persona;
    expect(scheda.province.find((p: { chiave: string }) => p.chiave === 'RM-F').stato).toBe(
      'pronta',
    );
  });

  it('two searches of the same person never overlap', async () => {
    const id = await nuova();
    sister.attesa = 300;
    const [a, b] = await Promise.all([
      send('POST', `/sister/persone/${id}/ricerca-nazionale`),
      send('POST', `/sister/persone/${id}/ricerca-nazionale`),
    ]);
    // Whichever way the two land — overlapping (409) or one just behind the
    // other (the recent answer) — SISTER is searched once.
    for (const r of [a, b]) expect([200, 409]).toContain(r.statusCode);
    expect(sister.nazionali).toHaveLength(1);

    // And a person being searched cannot be deleted under the search.
    await testDb()
      .collection('sister_persone')
      .doc(id)
      .update({ in_corso: { at: new Date(), by: 'qualcuno' } });
    const cancella = await send('DELETE', `/sister/persone/${id}`);
    expect(cancella.statusCode).toBe(409);
    expect(cancella.json().error.key).toBe('errors.sister.inCorso');
  });

  it('a nationwide lookup with nothing: no provinces, nothing to fetch', async () => {
    sister.risultato = { nominativo: null, province: [] };
    const id = await nuova();
    const r = (await send('POST', `/sister/persone/${id}/ricerca-nazionale`)).json().persona;
    expect(r.stato).toBe('nessun_immobile');
    expect(r.ricerca_nazionale.esito).toBe('nessun_immobile');
    expect(r.province).toEqual([]);
  });

  it('portfolio: edited with its history, suggested from people and pratiche', async () => {
    const id = await nuova('Augusto');
    const r = await send('PATCH', `/sister/persone/${id}`, { portafoglio: 'Diocleziano' });
    expect(r.statusCode).toBe(200);
    expect(r.json().persona).toMatchObject({
      portafoglio: 'Diocleziano',
      modificata_by_nome: 'admin',
    });
    const portafogli = (await send('GET', '/sister/portafogli')).json().portafogli as string[];
    expect(portafogli).toContain('Diocleziano');
    expect([...portafogli].sort((a, b) => a.localeCompare(b, 'it'))).toEqual(portafogli);
  });

  it('deletes a person; the history route and chat refuse the subject elsewhere', async () => {
    const id = await nuova();
    expect((await send('DELETE', `/sister/persone/${id}`)).statusCode).toBe(204);
    expect((await send('GET', `/sister/persone/${id}`)).statusCode).toBe(404);
    expect((await send('GET', `/listings/per-${id}/activity`)).statusCode).toBe(404);
    expect((await send('GET', `/chats/per-${id}`)).statusCode).toBe(404);
  });

  it('switched off without the service: people stay, searches answer 503', async () => {
    const id = await nuova();
    cache?.stopPolling();
    await app.close();
    await avvia(null);
    expect((await send('GET', '/sister/persone')).json().abilitata).toBe(false);
    const r = await send('POST', `/sister/persone/${id}/ricerca-nazionale`);
    expect(r.statusCode).toBe(503);
    expect(r.json().error.key).toBe('errors.sister.nonConfigurata');
  });

  it('gated by the sister view', async () => {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, ['procedure']);
    const senza = await loginAs(app, 'mrossi', 'UserPass123!');
    expect((await send('GET', '/sister/persone', undefined, senza)).statusCode).toBe(403);

    await usersRepo.setViste(testDb(), u!.id, ['sister']);
    const con = await loginAs(app, 'mrossi', 'UserPass123!');
    expect((await send('GET', '/sister/persone', undefined, con)).statusCode).toBe(200);
  });

  describe('import from a file', () => {
    const CF2 = 'BNCLRA75M41F205A';
    const CF3 = 'VRDGPP90E15L219K';

    it('creates the new ones, keeps the existing ones, and flags the «S» rows', async () => {
      const esistente = await nuova('Augusto');
      const r = await send('POST', '/sister/persone/import', {
        persone: [
          { codice_fiscale: CF, portafoglio: 'Diocleziano', partecipazioni: false },
          { codice_fiscale: CF2.toLowerCase(), portafoglio: 'Traiano', partecipazioni: true },
          { codice_fiscale: CF3, portafoglio: 'Traiano' },
          // The same code twice in the file: one person.
          { codice_fiscale: CF2, portafoglio: 'Traiano', partecipazioni: true },
        ],
      });
      expect(r.statusCode).toBe(200);
      const risultati = r.json().risultati as {
        id: string;
        codice_fiscale: string;
        esito: string;
      }[];
      expect(risultati.map((x) => [x.codice_fiscale, x.esito])).toEqual([
        [CF, 'esistente'],
        [CF2, 'creata'],
        [CF3, 'creata'],
      ]);
      expect(risultati[0]!.id).toBe(esistente);

      const elenco = (await send('GET', '/sister/persone')).json().persone as {
        codice_fiscale: string;
        portafoglio: string;
        partecipazioni: { auto: boolean; esito: string | null; n: number | null };
      }[];
      const per = new Map(elenco.map((x) => [x.codice_fiscale, x]));
      // An existing person keeps its portfolio.
      expect(per.get(CF)!.portafoglio).toBe('Augusto');
      expect(per.get(CF2)!.partecipazioni).toEqual({ auto: true, esito: null, n: null });
      expect(per.get(CF3)!.partecipazioni).toEqual({ auto: false, esito: null, n: null });
      // Nothing was searched: the page drives the searches.
      expect(sister.nazionali).toEqual([]);
    });

    it('a later file without «S» does not undo an «S»', async () => {
      await send('POST', '/sister/persone/import', {
        persone: [{ codice_fiscale: CF2, portafoglio: 'Traiano', partecipazioni: true }],
      });
      await send('POST', '/sister/persone/import', {
        persone: [{ codice_fiscale: CF2, portafoglio: 'Traiano', partecipazioni: false }],
      });
      const elenco = (await send('GET', '/sister/persone')).json().persone;
      expect(elenco[0].partecipazioni.auto).toBe(true);
    });

    it('refuses a wrong code, an empty portfolio, an empty or oversized file', async () => {
      const sbagliato = await send('POST', '/sister/persone/import', {
        persone: [{ codice_fiscale: 'RSSMRA80A01H501X', portafoglio: 'A' }],
      });
      expect(sbagliato.statusCode).toBe(400);
      expect(sbagliato.json().error.key).toBe('errors.sister.codiceFiscale');
      expect(
        (
          await send('POST', '/sister/persone/import', {
            persone: [{ codice_fiscale: CF, portafoglio: '' }],
          })
        ).statusCode,
      ).toBe(400);
      expect((await send('POST', '/sister/persone/import', { persone: [] })).statusCode).toBe(400);
      const troppe = Array.from({ length: 201 }, () => ({ codice_fiscale: CF, portafoglio: 'A' }));
      expect((await send('POST', '/sister/persone/import', { persone: troppe })).statusCode).toBe(
        400,
      );
      expect((await send('GET', '/sister/persone')).json().persone).toEqual([]);
    });
  });
});
