// The people file for the bulk insertion (DOMAIN_RULES.md §16): one person per
// row — codice fiscale, portfolio of credits, and «S»/«N» for the
// shareholdings from InfoCamere. Read here, in the page, so the operator sees
// every wrong row before anything is sent; the server checks again.
//
// Made for what Excel writes: «;» in Italian locales, «,» elsewhere (also a
// tab), a BOM, quoted cells. The header row is optional; with it the columns
// may come in any order.
import {
  MAX_RIGHE_IMPORT_SISTER,
  codiceFiscalePersonaValido,
  normalizzaCodiceFiscale,
} from '@pvp/shared';

export interface RigaPersona {
  /** 1-based, as the spreadsheet numbers it. */
  riga: number;
  codice_fiscale: string;
  portafoglio: string;
  partecipazioni: boolean;
}

export type MotivoErrore =
  'codiceFiscale' | 'portafoglioMancante' | 'partecipazioniNonValide' | 'doppione' | 'troppeRighe';

export interface ErroreRiga {
  riga: number;
  motivo: MotivoErrore;
  /** The row the code first appeared on, for `doppione`. */
  primaRiga?: number;
}

export interface FilePersone {
  righe: RigaPersona[];
  errori: ErroreRiga[];
}

/** The columns, recognised by their header whatever the wording. */
type Colonna = 'codice_fiscale' | 'portafoglio' | 'partecipazioni';
const INTESTAZIONI: [Colonna, RegExp][] = [
  ['codice_fiscale', /^(codice ?fiscale|cod ?fisc|cf)$/],
  ['portafoglio', /^(portafoglio|portafoglio crediti|portfolio)$/],
  ['partecipazioni', /^(partecipazioni|infocamere|partecipazioni infocamere|s\/n)$/],
];

/** One line into cells: quotes may hold the separator and doubled quotes. */
function celle(linea: string, sep: string): string[] {
  const out: string[] = [];
  let cella = '';
  let virgolette = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i]!;
    if (virgolette) {
      if (c === '"' && linea[i + 1] === '"') {
        cella += '"';
        i++;
      } else if (c === '"') {
        virgolette = false;
      } else {
        cella += c;
      }
    } else if (c === '"') {
      virgolette = true;
    } else if (c === sep) {
      out.push(cella);
      cella = '';
    } else {
      cella += c;
    }
  }
  out.push(cella);
  return out.map((x) => x.trim());
}

/** The separator the first line uses most: «;», «,» or a tab. */
function separatore(prima: string): string {
  const conta = (s: string) => prima.split(s).length - 1;
  return [';', '\t', ','].reduce((a, b) => (conta(b) > conta(a) ? b : a), ';');
}

const SI = /^(s|si|sì|y|yes|x|1|true|vero)$/i;
const NO = /^(n|no|0|false|falso)?$/i;

export function leggiFilePersone(testo: string): FilePersone {
  const linee = testo
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\n|\r/)
    .map((l, i) => ({ l, riga: i + 1 }))
    .filter(({ l }) => l.trim() !== '' && !/^[;,\t\s]+$/.test(l));
  if (linee.length === 0) return { righe: [], errori: [] };

  const sep = separatore(linee[0]!.l);
  const prima = celle(linee[0]!.l, sep).map((c) =>
    c
      .toLowerCase()
      .replace(/[_.-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  const conIntestazione =
    !codiceFiscalePersonaValido(normalizzaCodiceFiscale(prima[0] ?? '')) &&
    prima.some((c) => INTESTAZIONI.some(([, re]) => re.test(c)));
  // Without a header: code, portfolio, S/N, in this order.
  const posizione: Record<Colonna, number> = conIntestazione
    ? {
        codice_fiscale: prima.findIndex((c) => INTESTAZIONI[0]![1].test(c)),
        portafoglio: prima.findIndex((c) => INTESTAZIONI[1]![1].test(c)),
        partecipazioni: prima.findIndex((c) => INTESTAZIONI[2]![1].test(c)),
      }
    : { codice_fiscale: 0, portafoglio: 1, partecipazioni: 2 };

  const righe: RigaPersona[] = [];
  const errori: ErroreRiga[] = [];
  const visti = new Map<string, number>();
  for (const { l, riga } of conIntestazione ? linee.slice(1) : linee) {
    const c = celle(l, sep);
    const valore = (col: Colonna) => (posizione[col] >= 0 ? (c[posizione[col]] ?? '') : '');
    const cf = normalizzaCodiceFiscale(valore('codice_fiscale'));
    const portafoglio = valore('portafoglio').trim();
    const sn = valore('partecipazioni').trim();

    if (!codiceFiscalePersonaValido(cf)) {
      errori.push({ riga, motivo: 'codiceFiscale' });
      continue;
    }
    if (!portafoglio) {
      errori.push({ riga, motivo: 'portafoglioMancante' });
      continue;
    }
    if (!SI.test(sn) && !NO.test(sn)) {
      errori.push({ riga, motivo: 'partecipazioniNonValide' });
      continue;
    }
    const gia = visti.get(cf);
    if (gia !== undefined) {
      errori.push({ riga, motivo: 'doppione', primaRiga: gia });
      continue;
    }
    if (righe.length >= MAX_RIGHE_IMPORT_SISTER) {
      errori.push({ riga, motivo: 'troppeRighe' });
      continue;
    }
    visti.set(cf, riga);
    righe.push({
      riga,
      codice_fiscale: cf,
      portafoglio: portafoglio.slice(0, 80),
      partecipazioni: SI.test(sn),
    });
  }
  return { righe, errori };
}

/** The template offered for download: Italian Excel opens «;» with a BOM. */
export function modelloCsv(): string {
  return '\uFEFFcodice_fiscale;portafoglio;partecipazioni\r\nRSSMRA80A01H501U;Augusto;S\r\nBNCLRA75M41F205A;Diocleziano;N\r\n';
}
