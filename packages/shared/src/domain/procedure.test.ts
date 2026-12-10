import { describe, it, expect } from 'vitest';
import {
  propostaDaLotto,
  bucketProcedura,
  chiaveLotto,
  costruisciVistaProcedure,
  famigliaLottoEstesa,
  idProceduraFallco,
  idProceduraOperatore,
  parseIdProcedura,
  proceduraDaSoggetto,
  senzaRimosse,
  soggettoProcedura,
  tipoDaCodiceFallco,
  type LottoSorgente,
} from './procedure.js';
import { proceduraDocKey, type ProceduraConcorsualeDoc } from './procedureConcorsuali.js';

function doc(overrides: Partial<ProceduraConcorsualeDoc> = {}): ProceduraConcorsualeDoc {
  return {
    id: 'abc123',
    nome: 'TEST PROCEDURA SRL',
    rg: { completo: '76/2021', numero: '76', numero_base: '76', anno: 2021 },
    data_dichiarazione: '2021-07-08',
    tipo_code: 'F',
    tipo_procedura: 'Fallimento',
    tribunale: { nome: 'Milano', chiave: 'MILANO' },
    professionista: null,
    giudice_delegato: null,
    debitore: {
      codice_fiscale: '03184060360',
      partita_iva: null,
      ragione_sociale: null,
      citta: null,
      indirizzo: null,
    },
    link: 'https://www.portalecreditori.it/procedura?id=abc123',
    estratto_il: '2026-08-04T10:33:31.000Z',
    scheda_letta_il: '2026-08-04T10:47:00.000Z',
    ...overrides,
  };
}

function lotto(overrides: Partial<LottoSorgente> = {}): LottoSorgente {
  return {
    id: '1001',
    area: 'immobili',
    archiviato: false,
    cluster: 1,
    bucket: 'fallimenti',
    tribunale: 'Tribunale di MILANO',
    numero: '76',
    anno: '2021',
    tipo_procedura: 'Fallimentare (nuovo Rito)',
    tipo_bene: 'Appartamento',
    comune: 'Milano',
    provincia: 'Milano',
    valore_richiesto: 100000,
    data_vendita: '2026-11-20',
    ...overrides,
  };
}

describe('procedure ids', () => {
  it('round-trips both sources and keeps them apart', () => {
    expect(parseIdProcedura(idProceduraFallco('q5KwNjWqMx'))).toEqual({
      fonte: 'fallco',
      docId: 'q5KwNjWqMx',
    });
    expect(parseIdProcedura(idProceduraOperatore('X1'))).toEqual({
      fonte: 'operatore',
      docId: 'X1',
    });
    expect(parseIdProcedura('4602754')).toBeNull();
    expect(parseIdProcedura('fc-')).toBeNull();
  });

  it('gives each procedure a chat/history subject that no listing id can take', () => {
    const s = soggettoProcedura('fc-abc');
    expect(s).toBe('proc-fc-abc');
    expect(proceduraDaSoggetto(s)).toBe('fc-abc');
    expect(proceduraDaSoggetto('4602754')).toBeNull();
  });
});

describe('kind and bucket', () => {
  it('maps the two Fallco registers and nothing else', () => {
    expect(tipoDaCodiceFallco('F')).toBe('fallimento');
    expect(tipoDaCodiceFallco('LG')).toBe('liquidazione_giudiziale');
    expect(tipoDaCodiceFallco('CP')).toBeNull();
    expect(tipoDaCodiceFallco(null)).toBeNull();
  });

  it('splits like the auction clusters: fallimenti apart, the rest principali', () => {
    expect(bucketProcedura('fallimento')).toBe('fallimenti');
    expect(bucketProcedura('liquidazione_giudiziale')).toBe('principali');
    expect(bucketProcedura('concordato')).toBe('principali');
  });
});

describe('famigliaLottoEstesa', () => {
  it('recognises concordati by prefix', () => {
    expect(famigliaLottoEstesa('Nuovo Concordato Preventivo')).toBe('C');
    expect(famigliaLottoEstesa('Concordato Preventivo Omologato (cci)')).toBe('C');
    expect(famigliaLottoEstesa('Concordato Semplificato (cci)')).toBe('C');
  });

  it('keeps F/LG and refuses the look-alikes', () => {
    expect(famigliaLottoEstesa('Liquidazione Giudiziale (cci)')).toBe('LG');
    expect(famigliaLottoEstesa('Fallimentare')).toBe('F');
    // A petition, not a procedure.
    expect(famigliaLottoEstesa('Ricorso Concordato Minore')).toBeNull();
    // A voluntary liquidation that merely contains the word.
    expect(famigliaLottoEstesa('Liquidazione Volontaria - Giudiziale')).toBeNull();
    expect(famigliaLottoEstesa('Esecuzioni Mobiliari Con Vendita Post Legge 80')).toBeNull();
  });

  it('never builds a partial key', () => {
    expect(chiaveLotto(lotto({ numero: null }))).toBeNull();
    expect(chiaveLotto(lotto({ tipo_procedura: 'Contenzioso Civile' }))).toBeNull();
    expect(chiaveLotto(lotto())).toBe('MILANO 76 2021 F');
  });
});

describe('propostaDaLotto', () => {
  const lotto = (tipo_procedura: string | null, numero: string | null = '12', anno = '2024') => ({
    tribunale: ' Tribunale di Torino ',
    numero,
    anno,
    tipo_procedura,
  });

  it('reads kind, court, number and year from the lot', () => {
    expect(propostaDaLotto(lotto('Fallimentare'))).toEqual({
      tipo: 'fallimento',
      tribunale: 'Tribunale di Torino',
      numero: '12',
      anno: '2024',
    });
    expect(propostaDaLotto(lotto('Liquidazione Giudiziale'))?.tipo).toBe('liquidazione_giudiziale');
    expect(propostaDaLotto(lotto('Concordato preventivo'))?.tipo).toBe('concordato');
  });

  it('proposes nothing for a lot that cannot link to a procedure', () => {
    expect(propostaDaLotto(lotto('Esecuzione immobiliare'))).toBeNull();
    expect(propostaDaLotto(lotto('Ricorso concordato minore'))).toBeNull();
    expect(propostaDaLotto(lotto('Fallimentare', null))).toBeNull();
    expect(propostaDaLotto(lotto('Fallimentare', '12', '24'))).toBeNull();
  });
});

describe('senzaRimosse', () => {
  const a = doc({ id: 'a' });
  const altra = doc({
    id: 'b',
    rg: { completo: '9/2020', numero: '9', numero_base: '9', anno: 2020 },
  });

  it('takes out a removed procedure by its id, whatever its key', () => {
    expect(senzaRimosse([a, altra], [{ id: 'fc-a', chiave: null }])).toEqual([altra]);
  });

  it('keeps out the same procedure published again under another id', () => {
    const ripubblicata = doc({ id: 'nuovo' });
    const rimossa = { id: 'fc-a', chiave: proceduraDocKey(a) };
    expect(senzaRimosse([ripubblicata, altra], [rimossa])).toEqual([altra]);
  });

  it('a record with no key is only ever matched by id', () => {
    const senzaNumero = doc({ id: 'c', rg: null });
    expect(proceduraDocKey(senzaNumero)).toBeNull();
    expect(senzaRimosse([senzaNumero], [{ id: 'fc-a', chiave: null }])).toEqual([senzaNumero]);
    expect(senzaRimosse([senzaNumero], [])).toEqual([senzaNumero]);
  });
});

describe('costruisciVistaProcedure', () => {
  it('lists a Fallco procedure with its lots on sale and its past ones', () => {
    const vista = costruisciVistaProcedure({
      fallco: [doc()],
      operatore: [],
      schede: new Map([
        ['fc-abc123', { valutazione: 'ottimo_affare', relazione: 'si_aggiornata' }],
      ]),
      lotti: [
        lotto({ id: 'a', data_vendita: '2026-12-01' }),
        lotto({ id: 'b', data_vendita: '2026-11-01', area: 'crediti' }),
        lotto({ id: 'old', archiviato: true }),
      ],
    });
    expect(vista.righe).toHaveLength(1);
    const riga = vista.righe[0]!;
    expect(riga).toMatchObject({
      id: 'fc-abc123',
      fonte: 'fallco',
      tipo: 'fallimento',
      bucket: 'fallimenti',
      numero: '76',
      anno: '2021',
      tribunale: 'Milano',
      codice_fiscale: '03184060360',
      valutazione: 'ottimo_affare',
      relazione: 'si_aggiornata',
      lotti_attivi: 2,
      lotti_passati: 1,
    });
    // On sale: soonest first.
    expect(vista.lotti.get('fc-abc123')!.attivi.map((l) => l.id)).toEqual(['b', 'a']);
  });

  it('never links a liquidazione to a fallimento that shares its number', () => {
    const vista = costruisciVistaProcedure({
      fallco: [doc({ id: 'lg', tipo_code: 'LG', tipo_procedura: 'Liquidazione Giudiziale' })],
      operatore: [],
      schede: new Map(),
      lotti: [lotto()], // a FALLIMENTO lot with the same tribunale/numero/anno
    });
    expect(vista.righe[0]!.lotti_attivi).toBe(0);
  });

  it('lists an operator concordato and finds its lots', () => {
    const vista = costruisciVistaProcedure({
      fallco: [],
      operatore: [
        {
          id: 'op-1',
          tipo: 'concordato',
          tribunale: 'Bergamo',
          numero: '12',
          anno: '2024',
          nome: 'ROSSI SPA',
          codice_fiscale: null,
        },
      ],
      schede: new Map(),
      lotti: [
        lotto({
          tribunale: 'Tribunale di BERGAMO',
          numero: '12',
          anno: '2024',
          tipo_procedura: 'Nuovo Concordato Preventivo',
        }),
      ],
    });
    expect(vista.righe[0]).toMatchObject({
      fonte: 'operatore',
      tipo: 'concordato',
      bucket: 'principali',
      lotti_attivi: 1,
      valutazione: null,
    });
  });

  it('skips a Fallco record of unknown register instead of guessing a tab', () => {
    const vista = costruisciVistaProcedure({
      fallco: [doc({ tipo_code: null })],
      operatore: [],
      schede: new Map(),
      lotti: [],
    });
    expect(vista.righe).toEqual([]);
  });

  const mano = (
    overrides: Partial<{
      id: string;
      tipo: 'fallimento' | 'concordato' | 'liquidazione_giudiziale';
      tribunale: string;
      numero: string;
      codice_fiscale: string | null;
    }> = {},
  ) => ({
    id: 'op-1',
    tipo: 'fallimento' as const,
    tribunale: 'Tribunale di Milano',
    numero: '076',
    anno: '2021',
    nome: 'Test Procedura',
    codice_fiscale: null,
    ...overrides,
  });

  it('pairs a hand entry with the same procedure on Fallco, both ways', () => {
    const vista = costruisciVistaProcedure({
      fallco: [doc()],
      operatore: [mano()],
      schede: new Map(),
      lotti: [],
    });
    const perId = new Map(vista.righe.map((r) => [r.id, r]));
    expect(perId.get('fc-abc123')?.gemella).toBe('op-1');
    expect(perId.get('op-1')?.gemella).toBe('fc-abc123');
  });

  it('pairs nothing across kinds: a concordato or a liquidazione is not the fallimento', () => {
    for (const tipo of ['concordato', 'liquidazione_giudiziale'] as const) {
      const vista = costruisciVistaProcedure({
        fallco: [doc()],
        operatore: [mano({ tipo })],
        schede: new Map(),
        lotti: [],
      });
      expect(vista.righe.every((r) => r.gemella === null)).toBe(true);
    }
  });

  it('shows the corrected code on a Fallco row, and says so', () => {
    const corretta = costruisciVistaProcedure({
      fallco: [doc()],
      operatore: [],
      schede: new Map(),
      lotti: [],
      correzioni: new Map([['fc-abc123', 'RSSMRA80A01H501U']]),
    });
    expect(corretta.righe[0]).toMatchObject({
      codice_fiscale: 'RSSMRA80A01H501U',
      codice_fiscale_corretto: true,
    });
    const originale = costruisciVistaProcedure({
      fallco: [doc()],
      operatore: [],
      schede: new Map(),
      lotti: [],
    });
    expect(originale.righe[0]).toMatchObject({
      codice_fiscale: '03184060360',
      codice_fiscale_corretto: false,
    });
  });
});
