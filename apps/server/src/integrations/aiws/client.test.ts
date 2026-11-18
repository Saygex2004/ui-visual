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

const SOCI = `<?xml version="1.0" encoding="ISO-8859-1"?><Risposta><Testata><Riepilogo>
  <IdRichiesta>AW01N287YL215D011D31</IdRichiesta></Riepilogo></Testata><dati><ListaPosizioni>
  <Posizione><ChiaveTitolare>123456</ChiaveTitolare><Nominativo>ROSSI MARIO</Nominativo></Posizione>
  <Posizione><ChiaveTitolare>654321</ChiaveTitolare><Nominativo>ROSSI MARIO</Nominativo></Posizione>
  </ListaPosizioni></dati></Risposta>`;
const NESSUN_RISULTATO = `<?xml version="1.0" encoding="ISO-8859-1"?><Risposta><Testata>
  <Messaggio><GravitaErrore>I</GravitaErrore><CodiceErrore>AICAB001</CodiceErrore>
  <DescrizioneErrore>NESSUN RISULTATO PER I PARAMETRI IMPOSTATI</DescrizioneErrore></Messaggio>
  </Testata></Risposta>`;
// A PAR answer in a plausible shape: the real layout is not published, the
// reader must find the records whatever their names.
const PAR = `<?xml version="1.0" encoding="ISO-8859-1"?><Risposta><Testata><Riepilogo>
  <IdRichiesta>AW01N287YL215D011D32</IdRichiesta></Riepilogo></Testata><dati><BloccoPAR>
  <Partecipazione><Impresa><Denominazione>ALFA SRL</Denominazione><CodiceFiscale>01234567890</CodiceFiscale>
    <Cciaa>RM</Cciaa><NRea>123456</NRea></Impresa><Diritto><Codice>P</Codice><Descrizione>PROPRIETA'</Descrizione></Diritto>
    <Quota><ValoreNominale>5000,00</ValoreNominale><Percentuale>50</Percentuale></Quota>
    <Contitolari><Contitolare><Nominativo>BIANCHI LAURA</Nominativo></Contitolare>
    <Contitolare><Nominativo>VERDI LUCA</Nominativo></Contitolare><Contitolare><Nominativo>NERI ANNA</Nominativo></Contitolare></Contitolari>
  </Partecipazione>
  <Partecipazione><Impresa><Denominazione>BETA SPA</Denominazione><CodiceFiscale>09876543210</CodiceFiscale></Impresa>
    <Diritto><Descrizione>USUFRUTTO</Descrizione></Diritto><Quota><ValoreNominale>1000,00</ValoreNominale></Quota>
  </Partecipazione>
  </BloccoPAR></dati></Risposta>`;

describe('AIWS client — assetti proprietari', () => {
  const CF = 'RSSMRA80A01H501U';

  it('counts the positions holding shares, by holder key', async () => {
    const { client, chiamate, righe } = cliente([[200, SOCI]]);
    const r = await client.cercaSoci(CF);
    expect(r).toEqual({ posizioni: 2, idRichiesta: 'AW01N287YL215D011D31' });
    expect(chiamate[0]!.url.pathname).toBe(
      '/aiws/rest/registroimprese/assettiproprietari/soci/ricerca/codicefiscale',
    );
    expect(chiamate[0]!.url.searchParams.get('codiceFiscale')).toBe(CF);
    expect(JSON.stringify(righe)).not.toContain(CF);
  });

  it('"nothing found" is an answer, as 404 or as a notice', async () => {
    for (const status of [200, 404]) {
      const { client } = cliente([[status, NESSUN_RISULTATO]]);
      expect((await client.cercaSoci(CF)).posizioni).toBe(0);
    }
  });

  it('data without holder keys: found, not counted', async () => {
    const { client, righe } = cliente([[200, '<Risposta><dati><X><Y>1</Y></X></dati></Risposta>']]);
    expect((await client.cercaSoci(CF)).posizioni).toBeNull();
    // Logged as its value-free outline, to adapt the reading to the real format.
    expect(righe).toContainEqual(expect.objectContaining({ struttura: expect.anything() }));
  });

  it('reads the shareholdings as data, whatever the element names', async () => {
    const { client, chiamate, righe } = cliente([[200, PAR]]);
    const r = await client.datiPartecipazioni(CF);
    expect(chiamate[0]!.url.pathname).toBe(
      '/aiws/rest/registroimprese/assettiproprietari/partecipazioni/codicefiscale/xml',
    );
    if (r.esito !== 'trovato') throw new Error('expected data');
    // The outer list, not the co-holders inside the first one.
    expect(r.partecipazioni).toHaveLength(2);
    expect(r.partecipazioni[0]).toMatchObject({
      impresa: 'ALFA SRL',
      codice_fiscale: '01234567890',
      quota: '50%',
      diritto: "PROPRIETA'",
    });
    expect(r.partecipazioni[1]).toMatchObject({
      impresa: 'BETA SPA',
      quota: '1000,00',
      diritto: 'USUFRUTTO',
    });
    const etichette = r.partecipazioni[0]!.campi.map((c) => c.etichetta);
    expect(etichette).toEqual(
      expect.arrayContaining([
        'Denominazione',
        'N. REA',
        'Valore nominale',
        'Contitolare 1 · nominativo',
        'Diritto · descrizione',
      ]),
    );
    // The outline is logged, never a value.
    expect(JSON.stringify(righe)).not.toContain('ALFA SRL');
    expect(JSON.stringify(righe)).not.toContain(CF);
  });

  it('a single shareholding is read too', async () => {
    const uno = `<Risposta><dati><Partecipazioni><Partecipazione><Denominazione>GAMMA SRL</Denominazione>
      <Percentuale>100</Percentuale></Partecipazione></Partecipazioni></dati></Risposta>`;
    const { client } = cliente([[200, uno]]);
    expect(await client.datiPartecipazioni(CF)).toMatchObject({
      esito: 'trovato',
      partecipazioni: [{ impresa: 'GAMMA SRL', quota: '100%' }],
    });
  });

  it('"nothing found" is an answer here too', async () => {
    const { client } = cliente([[404, NESSUN_RISULTATO]]);
    expect(await client.datiPartecipazioni(CF)).toEqual({ esito: 'nessun_risultato' });
  });

  it('maps the HTTP statuses as for the other calls', async () => {
    const { client } = cliente([[402, '']]);
    await expect(client.cercaSoci(CF)).rejects.toMatchObject({ codice: 'credito' });
  });
});

// Every AIWS service lives under /aiws/rest/{main area}/{sub-area} (manual §5):
// registroimprese/… for the register, storage/… for batches. A path missing its
// main area answers AICAW404 "path not found" — observed 2026-11-18 on the
// shareholdings, which had been written without «registroimprese/».
describe('AIWS client — paths', () => {
  it('every call goes under registroimprese/ or storage/', async () => {
    const CF = 'RSSMRA80A01H501U';
    const vuoto =
      '<Risposta><Testata><Riepilogo><FileOutput>L1</FileOutput></Riepilogo></Testata></Risposta>';
    const { client, chiamate } = cliente([
      [200, vuoto],
      [202, vuoto],
      [404, ''],
      [200, vuoto],
      [200, vuoto],
    ]);
    await client.cercaAtti({ tipo: 'codice_fiscale', valore: '05412330728' }).catch(() => null);
    await client.richiediDocumento('222', null).catch(() => null);
    await client.scaricaLotto('L1').catch(() => null);
    await client.cercaSoci(CF).catch(() => null);
    await client.datiPartecipazioni(CF).catch(() => null);
    expect(chiamate).toHaveLength(5);
    for (const c of chiamate) {
      expect(c.url.pathname).toMatch(/^\/aiws\/rest\/(registroimprese|storage)\//);
    }
  });
});
