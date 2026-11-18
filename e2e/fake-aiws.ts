// A stand-in for InfoCamere AIWS, for the end-to-end tests only: the API server
// started by Playwright points PVPDASH_AIWS_BASE_URL here, so the "Relazione
// del curatore" flow runs without a paid call. It answers the three requests
// the client makes — the act lookup, the document request, the batch
// download — and refuses any request without the auth headers, as AIWS does.
import { createServer } from 'node:http';

const PORT = Number(process.env.FAKE_AIWS_PORT ?? 8099);

const ATTI = `<?xml version="1.0" encoding="ISO-8859-1" standalone="yes"?>
<Risposta><Testata><Riepilogo><IdRichiesta>AWE2E0000000000000001</IdRichiesta></Riepilogo></Testata>
<dati><ListaAtti>
  <Atto><KDocFisico>700111</KDocFisico><CodAtto>A15</CodAtto><DescAtto>ALTRO DOCUMENTO</DescAtto>
    <DtAtto>2025-11-28</DtAtto><DtDeposito>2025-12-04</DtDeposito></Atto>
  <Atto><KDocFisico>700222</KDocFisico><CodAtto>A15</CodAtto><DescAtto>ALTRO DOCUMENTO</DescAtto>
    <DtAtto>2026-04-28</DtAtto><DtDeposito>2026-05-12</DtDeposito></Atto>
</ListaAtti></dati></Risposta>`;

const DIFFERITA = `<?xml version="1.0" encoding="ISO-8859-1"?>
<Risposta><Testata><Riepilogo><FileOutput>OPE2E001</FileOutput></Riepilogo>
<Messaggio><GravitaErrore>I</GravitaErrore><CodiceErrore>AICAB011</CodiceErrore>
<DescrizioneErrore>LA RICHIESTA VERRA EVASA IN DIFFERITA</DescrizioneErrore></Messaggio></Testata></Risposta>`;

// Assetti proprietari: one fictional code with shares (two positions), one
// without — "nothing found", as InfoCamere says it.
const SENZA_PARTECIPAZIONI = new Set(['BNCLRA75M41F205A', 'NRANNA70A41L219B']);
const SOCI = `<?xml version="1.0" encoding="ISO-8859-1" standalone="yes"?>
<Risposta><Testata><Riepilogo><IdRichiesta>AWE2E0000000000000002</IdRichiesta></Riepilogo></Testata>
<dati><ListaPosizioni>
  <Posizione><ChiaveTitolare>900001</ChiaveTitolare><Nominativo>ROSSI MARIO</Nominativo></Posizione>
  <Posizione><ChiaveTitolare>900002</ChiaveTitolare><Nominativo>ROSSI MARIO</Nominativo></Posizione>
</ListaPosizioni></dati></Risposta>`;
const NESSUN_RISULTATO = `<?xml version="1.0" encoding="ISO-8859-1"?>
<Risposta><Testata><Messaggio><GravitaErrore>I</GravitaErrore><CodiceErrore>AICAB001</CodiceErrore>
<DescrizioneErrore>NESSUN RISULTATO PER I PARAMETRI IMPOSTATI</DescrizioneErrore></Messaggio></Testata></Risposta>`;

// The PAR block as data, in a plausible shape (the real layout is not
// published): two shareholdings.
const PAR = `<?xml version="1.0" encoding="ISO-8859-1"?>
<Risposta><Testata><Riepilogo><IdRichiesta>AWE2E0000000000000003</IdRichiesta></Riepilogo></Testata>
<dati><BloccoPAR>
  <Partecipazione><Impresa><Denominazione>ALFA COSTRUZIONI SRL</Denominazione><CodiceFiscale>01234567890</CodiceFiscale>
    <Cciaa>RM</Cciaa><NRea>123456</NRea></Impresa><Diritto><Descrizione>PROPRIETA'</Descrizione></Diritto>
    <Quota><ValoreNominale>5.000,00</ValoreNominale><Percentuale>50</Percentuale></Quota></Partecipazione>
  <Partecipazione><Impresa><Denominazione>BETA IMMOBILIARE SPA</Denominazione><CodiceFiscale>09876543210</CodiceFiscale></Impresa>
    <Diritto><Descrizione>USUFRUTTO</Descrizione></Diritto><Quota><ValoreNominale>1.000,00</ValoreNominale></Quota></Partecipazione>
</BloccoPAR></dati></Risposta>`;

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/healthz') return res.end('ok');
  if (!req.headers.username || !req.headers.password) {
    res.statusCode = 401;
    return res.end('<Risposta/>');
  }
  const xml = (status: number, body: string) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/xml; charset=ISO-8859-1');
    res.end(body);
  };
  if (url.pathname.endsWith('/registroimprese/atti/ricerca/codicefiscale')) return xml(200, ATTI);
  if (url.pathname.endsWith('/registroimprese/atti/documento/chiave')) return xml(202, DIFFERITA);
  if (url.pathname === '/aiws/rest/registroimprese/assettiproprietari/soci/ricerca/codicefiscale') {
    return SENZA_PARTECIPAZIONI.has(url.searchParams.get('codiceFiscale') ?? '')
      ? xml(200, NESSUN_RISULTATO)
      : xml(200, SOCI);
  }
  if (
    url.pathname ===
    '/aiws/rest/registroimprese/assettiproprietari/partecipazioni/codicefiscale/xml'
  ) {
    return xml(200, PAR);
  }
  if (url.pathname.endsWith('/storage/download')) {
    res.setHeader('Content-Type', 'application/pdf');
    return res.end(PDF);
  }
  res.statusCode = 404;
  res.end();
}).listen(PORT, '127.0.0.1');
