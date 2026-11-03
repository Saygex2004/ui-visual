// The AIWS client against a fake fetch: the right URLs and auth headers, the
// manual's HTTP statuses mapped to typed errors, "nothing found" recognised,
// and neither the credentials nor the tax code ever in the log.
import { describe, it, expect, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { AiwsError, createAiwsClient } from './client.js';

const ATTI = `<?xml version="1.0" encoding="ISO-8859-1"?><Risposta><Testata><Riepilogo>
  <IdRichiesta>AW01N287YL215D011D30</IdRichiesta></Riepilogo></Testata><dati><ListaAtti>
  <Atto><KDocFisico>222</KDocFisico><CodAtto>A15</CodAtto><DtDeposito>2026-05-12</DtDeposito></Atto>
  </ListaAtti></dati></Risposta>`;

function cliente(risposte: Array<[number, string | Uint8Array]>) {
  const chiamate: { url: URL; headers: Record<string, string> }[] = [];
  const righe: unknown[] = [];
  const fetchImpl = vi.fn(async (url: URL | string, init?: RequestInit) => {
    chiamate.push({ url: new URL(url), headers: init?.headers as Record<string, string> });
    const [status, corpo] = risposte.shift()!;
    return new Response(typeof corpo === 'string' ? strToU8(corpo) : corpo, { status });
  });
  const log = { info: (o: object) => righe.push(o), warn: (o: object) => righe.push(o) };
  const client = createAiwsClient({
    baseUrl: 'https://aiws.example/aiws/rest',
    username: 'UTENTE1',
    password: 'segreta',
    codAtto: 'A15',
    timeoutMs: 1000,
    log,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { client, chiamate, righe };
}

describe('AIWS client', () => {
  it('looks acts up by tax code with the act code and the auth headers', async () => {
    const { client, chiamate, righe } = cliente([[200, ATTI]]);
    const r = await client.cercaAtti({ tipo: 'codice_fiscale', valore: '05412330728' });

    expect(r.idRichiesta).toBe('AW01N287YL215D011D30');
    expect(r.atti.map((a) => [a.kdoc, a.data_deposito])).toEqual([['222', '2026-05-12']]);
    const [c] = chiamate;
    expect(c!.url.pathname).toBe('/aiws/rest/registroimprese/atti/ricerca/codicefiscale');
    expect(c!.url.searchParams.get('codiceFiscale')).toBe('05412330728');
    expect(c!.url.searchParams.get('codAtto')).toBe('A15');
    expect(c!.headers).toEqual({ username: 'UTENTE1', password: 'segreta' });

    const log = JSON.stringify(righe);
    expect(log).not.toContain('segreta');
    expect(log).not.toContain('UTENTE1');
    expect(log).not.toContain('05412330728');
  });

  it('uses the VAT-number lookup when that is all there is', async () => {
    const { client, chiamate } = cliente([[200, ATTI]]);
    await client.cercaAtti({ tipo: 'partita_iva', valore: '05412330728' });
    expect(chiamate[0]!.url.pathname).toMatch(/atti\/ricerca\/partitaiva$/);
    expect(chiamate[0]!.url.searchParams.get('partitaIva')).toBe('05412330728');
  });

  it('"nothing found" is an empty result, not an error', async () => {
    const vuota = `<Risposta><Testata><Messaggio><GravitaErrore>E</GravitaErrore>
      <DescrizioneErrore>NESSUNA POSIZIONE TROVATA</DescrizioneErrore></Messaggio></Testata></Risposta>`;
    const { client } = cliente([[404, vuota]]);
    expect((await client.cercaAtti({ tipo: 'codice_fiscale', valore: '1' })).atti).toEqual([]);
  });

  it.each([
    [401, 'credenziali'],
    [402, 'credito'],
    [403, 'non_abilitato'],
    [408, 'timeout'],
    [410, 'scaduto'],
    [429, 'limite'],
    [500, 'indisponibile'],
    [400, 'richiesta_errata'],
  ])('HTTP %i → %s', async (status, codice) => {
    const { client } = cliente([[status, '<Risposta/>']]);
    await expect(client.cercaAtti({ tipo: 'codice_fiscale', valore: '1' })).rejects.toMatchObject({
      codice,
    });
  });

  it('an answer with data but no recognisable act is a format error, logged without values', async () => {
    const { client, righe } = cliente([
      [200, '<Risposta><dati><Impresa><Cf>05412330728</Cf></Impresa></dati></Risposta>'],
    ]);
    await expect(client.cercaAtti({ tipo: 'codice_fiscale', valore: '1' })).rejects.toBeInstanceOf(
      AiwsError,
    );
    expect(JSON.stringify(righe)).toContain('Impresa');
    expect(JSON.stringify(righe)).not.toContain('05412330728');
  });

  it('asks for the document with the lookup id and returns the batch', async () => {
    const differita = `<Risposta><Testata><Riepilogo><FileOutput>OP16B9B8</FileOutput></Riepilogo>
      <Messaggio><CodiceErrore>AICAB011</CodiceErrore></Messaggio></Testata></Risposta>`;
    const { client, chiamate } = cliente([[202, differita]]);
    expect(await client.richiediDocumento('222', 'AW01')).toEqual({ lotto: 'OP16B9B8' });
    expect(chiamate[0]!.url.pathname).toMatch(/atti\/documento\/chiave$/);
    expect(chiamate[0]!.url.searchParams.get('KDocFisico')).toBe('222');
    expect(chiamate[0]!.url.searchParams.get('idRichiesta')).toBe('AW01');
  });

  it('a batch is "not ready" on 404 and yields its PDF once there', async () => {
    const pdf = strToU8('%PDF-1.4 x');
    const zip = zipSync({ '_risposta.xml': strToU8('<Risposta/>'), 'PDF-MOSE.pdf': pdf });
    const { client, chiamate } = cliente([
      [404, ''],
      [200, zip],
    ]);
    expect(await client.scaricaLotto('OP16B9B8')).toEqual({ stato: 'non_pronto' });
    expect(await client.scaricaLotto('OP16B9B8')).toEqual({ stato: 'pronto', pdf });
    expect(chiamate[0]!.url.searchParams.get('nomeLotto')).toBe('OP16B9B8');
  });
});
