// A stand-in for our visura-api fork (the SISTER search service), for the
// end-to-end tests only: the API server started by Playwright points
// PVPDASH_SISTER_BASE_URL here, so the "Ricerche Sister" flow runs without
// SISTER. It answers what the client calls — the queued nationwide and
// province searches and their polling — with fictional data, and like the
// real service it answers "processing" once before the result.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = Number(process.env.FAKE_SISTER_PORT ?? 8098);

const NAZIONALE = {
  soggetti: [
    { cognome: 'ROSSI', nome: 'MARIO', data_nascita: '01/01/1980', luogo_nascita: 'ROMA' },
  ],
  province: [
    { provincia: 'RM', denominazione: 'ROMA', fabbricati: 2, terreni: 1 },
    { provincia: 'LT', denominazione: 'LATINA', fabbricati: 1, terreni: 0 },
  ],
};

const fabbricato = (comune: string, foglio: string, particella: string, sub: string) => ({
  comune,
  foglio,
  particella,
  subalterno: sub,
  categoria: 'A/2',
  classe: '3',
  consistenza: '5,5 vani',
  rendita: 'Euro 1.234,56',
  indirizzo: `VIA DELLE PROVE ${particella} piano: 2`,
  titolarita: "Proprieta' per 1/2",
});

const IMMOBILI: Record<string, object[]> = {
  'RM-F': [fabbricato('ROMA', '120', '45', '7'), fabbricato('ROMA', '120', '45', '8')],
  'RM-T': [
    {
      comune: 'FIUMICINO',
      foglio: '12',
      particella: '300',
      categoria: 'SEMINATIVO',
      classe: '2',
      superficie: '1.250 mq',
      reddito_dominicale: 'Euro 8,40',
      reddito_agrario: 'Euro 5,10',
      titolarita: "Proprieta' per 1000/1000",
    },
  ],
  'LT-F': [fabbricato('LATINA', '33', '210', '1')],
};

const coda = new Map<string, { data: unknown; letto: boolean }>();

function json(res: import('node:http').ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/healthz') return res.end('ok');

  if (req.method === 'GET' && url.pathname.startsWith('/visura/')) {
    const id = decodeURIComponent(url.pathname.slice('/visura/'.length));
    const voce = coda.get(id);
    if (!voce || !voce.letto) {
      if (voce) voce.letto = true;
      return json(res, 200, { request_id: id, status: 'processing' });
    }
    coda.delete(id);
    return json(res, 200, { request_id: id, status: 'completed', data: voce.data, error: null });
  }

  if (req.method === 'POST') {
    let corpo = '';
    req.on('data', (c) => (corpo += c));
    req.on('end', () => {
      const body = JSON.parse(corpo || '{}') as { provincia?: string; tipo_catasto?: string };
      let data: unknown;
      if (url.pathname === '/soggetto/nazionale') data = NAZIONALE;
      else if (url.pathname === '/soggetto/immobili')
        data = { immobili: IMMOBILI[`${body.provincia}-${body.tipo_catasto}`] ?? [] };
      else return json(res, 404, { detail: 'not found' });
      const id = randomUUID();
      coda.set(id, { data, letto: false });
      json(res, 200, { request_id: id, status: 'queued' });
    });
    return;
  }
  json(res, 404, { detail: 'not found' });
}).listen(PORT, '127.0.0.1');
