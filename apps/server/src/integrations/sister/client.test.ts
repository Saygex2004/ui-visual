// The SISTER client against a fake fetch: a search is queued then polled, the
// identity token is fetched once and sent, the fork's errors become typed
// errors, a missing answer times out, and the tax code never reaches the log.
import { describe, it, expect, vi } from 'vitest';
import { SisterError, createSisterClient } from './client.js';

const CF = 'RSSMRA80A01H501U';

type Risposta = [number, unknown];

function cliente(risposte: Risposta[], opts: { idToken?: boolean; timeoutMs?: number } = {}) {
  const chiamate: { url: string; init?: RequestInit }[] = [];
  const righe: unknown[] = [];
  let orologio = 0;
  const fetchImpl = vi.fn(async (url: URL | string, init?: RequestInit) => {
    chiamate.push({ url: String(url), init });
    const [status, corpo] = risposte.shift() ?? [500, null];
    return new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status });
  });
  const log = { info: (o: object) => righe.push(o), warn: (o: object) => righe.push(o) };
  const client = createSisterClient({
    baseUrl: 'https://pvp-sister.example.run.app',
    idToken: opts.idToken ?? false,
    timeoutMs: opts.timeoutMs ?? 60_000,
    pollMs: 2_000,
    log,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    sleep: async (ms) => {
      orologio += ms;
    },
    now: () => orologio,
  });
  return { client, chiamate, righe };
}

const accodata: Risposta = [200, { request_id: 'req-1', status: 'queued' }];
const inCorso: Risposta = [200, { request_id: 'req-1', status: 'processing' }];

describe('SISTER client', () => {
  it('queues the nationwide search, polls, and reads the provinces', async () => {
    const { client, chiamate, righe } = cliente([
      accodata,
      inCorso,
      [
        200,
        {
          status: 'completed',
          data: {
            soggetti: [
              {
                cognome: 'ROSSI',
                nome: 'MARIO',
                data_nascita: '01/01/1980',
                luogo_nascita: 'ROMA',
              },
            ],
            province: [
              { provincia: 'RM', denominazione: 'ROMA', fabbricati: 2, terreni: '1' },
              { provincia: 'RM', denominazione: 'ROMA', fabbricati: 1, terreni: 0 },
              { provincia: 'LT', denominazione: 'LATINA', fabbricati: 0, terreni: 0 },
            ],
          },
        },
      ],
    ]);
    const r = await client.ricercaNazionale(CF);

    expect(r.nominativo?.cognome).toBe('ROSSI');
    // Same province twice is added up; a province with nothing is dropped.
    expect(r.province).toEqual([
      { provincia: 'RM', denominazione: 'ROMA', fabbricati: 3, terreni: 1 },
    ]);
    expect(chiamate[0]!.url).toBe('https://pvp-sister.example.run.app/soggetto/nazionale');
    expect(JSON.parse(String(chiamate[0]!.init!.body))).toEqual({
      codice_fiscale: CF,
      tipo_catasto: 'TF',
    });
    expect(chiamate[1]!.url).toBe('https://pvp-sister.example.run.app/visura/req-1');
    expect(JSON.stringify(righe)).not.toContain(CF);
  });

  it('reads the properties of one province, with share and rent', async () => {
    const { client, chiamate } = cliente([
      accodata,
      [
        200,
        {
          status: 'completed',
          data: {
            immobili: [
              {
                comune: 'ROMA',
                foglio: '120',
                particella: 45,
                subalterno: '7',
                categoria: 'A/2',
                rendita: 'Euro 1.234,56',
                titolarita: "Proprieta' per 1/2",
              },
            ],
          },
        },
      ],
    ]);
    const immobili = await client.immobiliProvincia(CF, 'RM', 'F');

    expect(immobili).toHaveLength(1);
    expect(immobili[0]).toMatchObject({
      tipo_catasto: 'F',
      comune: 'ROMA',
      particella: '45',
      subalterno: '7',
      rendita_euro: 1234.56,
      quota: '1/2',
      indirizzo: null,
    });
    expect(JSON.parse(String(chiamate[0]!.init!.body))).toEqual({
      codice_fiscale: CF,
      provincia: 'RM',
      tipo_catasto: 'F',
    });
  });

  it('asks the metadata server for an identity token once and sends it', async () => {
    const { client, chiamate } = cliente(
      [
        [200, 'token-abc'],
        accodata,
        [200, { status: 'completed', data: { immobili: [] } }],
        accodata,
        [200, { status: 'completed', data: { immobili: [] } }],
      ],
      { idToken: true },
    );
    await client.immobiliProvincia(CF, 'RM', 'T');
    await client.immobiliProvincia(CF, 'RM', 'F');

    expect(chiamate[0]!.url).toContain('metadata.google.internal');
    expect(chiamate[0]!.url).toContain(encodeURIComponent('https://pvp-sister.example.run.app'));
    expect((chiamate[0]!.init!.headers as Record<string, string>)['Metadata-Flavor']).toBe(
      'Google',
    );
    expect(chiamate.filter((c) => c.url.includes('metadata'))).toHaveLength(1);
    expect((chiamate[1]!.init!.headers as Record<string, string>).authorization).toBe(
      'Bearer token-abc',
    );
  });

  it('maps the service errors', async () => {
    const casi: [Risposta[], string][] = [
      [[[429, { detail: 'coda piena' }]], 'coda_piena'],
      [[[503, { detail: 'non pronto' }]], 'non_raggiungibile'],
      [[accodata, [200, { status: 'error', error_code: 'login' }]], 'login'],
      [
        [accodata, [200, { status: 'error', error_code: 'sessione_occupata' }]],
        'sessione_occupata',
      ],
      [[accodata, [200, { status: 'error', error_code: 'pagina_inattesa' }]], 'risposta_inattesa'],
      [[accodata, [200, { status: 'completed', data: { immobili: 'x' } }]], 'risposta_inattesa'],
    ];
    for (const [risposte, codice] of casi) {
      const { client } = cliente(risposte);
      await expect(client.immobiliProvincia(CF, 'RM', 'F')).rejects.toMatchObject({ codice });
    }
  });

  it('gives up when the answer does not come in time', async () => {
    const { client } = cliente([accodata, inCorso, inCorso, inCorso, inCorso], {
      timeoutMs: 6_000,
    });
    const err = await client.ricercaNazionale(CF).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SisterError);
    expect((err as SisterError).codice).toBe('timeout');
  });

  it('an unreachable service is a typed error', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const client = createSisterClient({
      baseUrl: 'http://127.0.0.1:1',
      idToken: false,
      timeoutMs: 1000,
      log: { info: () => {}, warn: () => {} },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.ricercaNazionale(CF)).rejects.toMatchObject({
      codice: 'non_raggiungibile',
    });
  });
});
