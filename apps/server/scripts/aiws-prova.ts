// Prova manuale dei web service AIWS di InfoCamere (manuale "Web Services
// AIWS – Servizi disponibili" v20). Serve a vedere il formato VERO delle
// risposte prima di scrivere il client dell'app. Lo lancia l'utente, con le
// credenziali lette da Secret Manager: questo script non le stampa mai.
//
//   export PVPDASH_AIWS_USERNAME="$(gcloud secrets versions access latest --secret=PVPDASH_AIWS_USERNAME --project pvp-aste)"
//   export PVPDASH_AIWS_PASSWORD="$(gcloud secrets versions access latest --secret=PVPDASH_AIWS_PASSWORD --project pvp-aste)"
//   pnpm --filter @pvp/server exec tsx scripts/aiws-prova.ts indice
//
// Comandi (le chiamate marcate € sono addebitate su Telemaco):
//   indice                     elenco delle tabelle di decodifica (Index.csv)
//   tabella <NOME.csv>         una tabella di decodifica, es. quella dei codici atto
//   atti <codiceFiscale>   €   ricerca degli atti A15 dell'impresa
//   documento <kdoc> [idRic] € richiesta del documento (risponde con il lotto)
//   lotto <nomeLotto>          scarico del lotto (404 = non ancora pronto)
//
// Le risposte complete finiscono in apps/server/scripts/aiws-out/ (ignorata da
// git); a video vanno con codici fiscali e utenza mascherati, da incollare in
// chat senza rischi.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.PVPDASH_AIWS_BASE_URL ?? 'https://aiws.infocamere.it/aiws/rest/';
const COD_ATTO = process.env.PVPDASH_AIWS_COD_ATTO ?? 'A15';
const USER = process.env.PVPDASH_AIWS_USERNAME ?? '';
const PASS = process.env.PVPDASH_AIWS_PASSWORD ?? '';
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'aiws-out');

function maschera(testo: string): string {
  let t = testo
    .replace(/\b(\d{3})\d{6}(\d{2})\b/g, '$1******$2') // codici fiscali d'impresa / partite IVA
    .replace(/\b([A-Z]{3})[A-Z]{3}\d{2}[A-Z]\d{2}[A-Z]\d{3}([A-Z])\b/g, '$1**********$2'); // persone
  if (USER) t = t.split(USER).join('<utenza>');
  return t;
}

async function chiama(percorso: string, parametri: Record<string, string>, nomeFile: string) {
  const url = new URL(percorso, BASE);
  for (const [k, v] of Object.entries(parametri)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { username: USER, password: PASS },
    signal: AbortSignal.timeout(60_000),
  });
  const tipo = res.headers.get('content-type') ?? '';
  const corpo = Buffer.from(await res.arrayBuffer());
  mkdirSync(OUT, { recursive: true });
  const binario = /zip|pdf|octet-stream/.test(tipo);
  const file = join(
    OUT,
    `${nomeFile}${binario ? (tipo.includes('pdf') ? '.pdf' : '.zip') : '.txt'}`,
  );
  writeFileSync(file, corpo);

  console.log(`GET ${maschera(url.pathname + url.search)}`);
  console.log(`HTTP ${res.status} · ${tipo} · ${corpo.length} byte → ${file}`);
  if (!binario) {
    const testo = new TextDecoder('latin1').decode(corpo);
    const limite = 8000;
    console.log(maschera(testo.slice(0, limite)));
    if (testo.length > limite)
      console.log(`… (${testo.length - limite} caratteri in più nel file)`);
  }
}

async function main() {
  if (!USER || !PASS) {
    console.error(
      'Mancano PVPDASH_AIWS_USERNAME / PVPDASH_AIWS_PASSWORD (vedi l’intestazione dello script).',
    );
    process.exit(1);
  }
  const [comando, a, b] = process.argv.slice(2);
  switch (comando) {
    case 'indice':
      return chiama('download/tabelleDecodifica', { nomeTabella: 'Index.csv' }, 'indice');
    case 'tabella':
      if (!a) throw new Error('tabella <NOME.csv>');
      return chiama('download/tabelleDecodifica', { nomeTabella: a }, `tabella-${a}`);
    case 'atti':
      if (!a) throw new Error('atti <codiceFiscale>');
      return chiama(
        'registroimprese/atti/ricerca/codicefiscale',
        { codiceFiscale: a, codAtto: COD_ATTO },
        'atti',
      );
    case 'documento':
      if (!a) throw new Error('documento <KDocFisico> [idRichiesta]');
      return chiama(
        'registroimprese/atti/documento/chiave',
        { KDocFisico: a, ...(b ? { idRichiesta: b } : {}) },
        `documento-${a}`,
      );
    case 'lotto':
      if (!a) throw new Error('lotto <nomeLotto>');
      return chiama('storage/download', { nomeLotto: a }, `lotto-${a}`);
    default:
      console.error(
        'Comandi: indice | tabella <NOME.csv> | atti <cf> | documento <kdoc> [idRichiesta] | lotto <nome>',
      );
      process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error(maschera(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
