// AIWS response reading. The act-list shape is not published (the XSDs sit
// behind the console login), so these cases cover the naming styles AIWS uses
// elsewhere in the manual: element-style CamelCase and attribute-style
// kebab-case, ISO, compact and Italian dates.
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import {
  dataIso,
  diceNessunRisultato,
  estraiAtti,
  haDati,
  leggiXml,
  messaggio,
  pdfDalLotto,
  primoValore,
  strutturaAnonima,
} from './parse.js';

const xml = (s: string) => leggiXml(strToU8(s));

const TESTATA = `<Testata><Riepilogo><IdRichiesta>AW0543465272300000081</IdRichiesta>
  <FileOutput>OP16B9B8</FileOutput></Riepilogo></Testata>`;

describe('dataIso', () => {
  it.each([
    ['2026-05-12', '2026-05-12'],
    ['2026-05-12T10:00:00', '2026-05-12'],
    ['20260512', '2026-05-12'],
    ['12/05/2026', '2026-05-12'],
    ['31/02/2026', null],
    ['05412330728', null],
    [null, null],
  ])('%s → %s', (v, atteso) => expect(dataIso(v)).toBe(atteso));
});

describe('header fields', () => {
  it('reads the request id and the batch name wherever they sit', () => {
    const r = xml(`<Risposta>${TESTATA}</Risposta>`);
    expect(primoValore(r, 'IdRichiesta')).toBe('AW0543465272300000081');
    expect(primoValore(r, 'FileOutput')).toBe('OP16B9B8');
  });

  it('reads the notice and recognises "nothing found"', () => {
    const r = xml(`<Risposta><Testata><Messaggio><GravitaErrore>W</GravitaErrore>
      <CodiceErrore>AICAW010</CodiceErrore>
      <DescrizioneErrore>NESSUNA POSIZIONE TROVATA</DescrizioneErrore></Messaggio></Testata></Risposta>`);
    const m = messaggio(r);
    expect(m).toEqual({
      gravita: 'W',
      codice: 'AICAW010',
      descrizione: 'NESSUNA POSIZIONE TROVATA',
    });
    expect(diceNessunRisultato(m)).toBe(true);
    expect(haDati(r)).toBe(false);
  });
});

describe('estraiAtti', () => {
  it('element style: newest filing first, dates kept apart', () => {
    const r = xml(`<Risposta>${TESTATA}<dati><ListaAtti>
      <Atto><KDocFisico>111</KDocFisico><CodAtto>A15</CodAtto>
        <DescAtto>ALTRO DOCUMENTO</DescAtto><DtAtto>2025-11-30</DtAtto>
        <DtDeposito>2025-12-04</DtDeposito><NumeroProtocollo>123456</NumeroProtocollo></Atto>
      <Atto><KDocFisico>222</KDocFisico><CodAtto>A15</CodAtto>
        <DescAtto>ALTRO DOCUMENTO</DescAtto><DtAtto>2026-04-28</DtAtto>
        <DtDeposito>2026-05-12</DtDeposito><NumeroProtocollo>654321</NumeroProtocollo></Atto>
    </ListaAtti></dati></Risposta>`);
    const atti = estraiAtti(r);
    expect(atti.map((a) => a.kdoc)).toEqual(['222', '111']);
    expect(atti[0]).toEqual({
      kdoc: '222',
      codice: 'A15',
      descrizione: 'ALTRO DOCUMENTO',
      data_deposito: '2026-05-12',
      data_atto: '2026-04-28',
      protocollo: '654321',
    });
  });

  it('attribute style, kebab-case names and compact dates', () => {
    const r = xml(`<Risposta><dati><atti>
      <atto k-doc-fisico="901" c-atto="A15" desc-atto="ALTRO DOCUMENTO"
            dt-protocollo="20260301" dt-atto="20260225"/>
    </atti></dati></Risposta>`);
    expect(estraiAtti(r)).toEqual([
      {
        kdoc: '901',
        codice: 'A15',
        descrizione: 'ALTRO DOCUMENTO',
        data_deposito: '2026-03-01',
        data_atto: '2026-02-25',
        protocollo: null,
      },
    ]);
  });

  it('a single act, dates in a child element, Italian format', () => {
    const r = xml(`<Risposta><dati><Atto><KDocFisico>5</KDocFisico>
      <Date><DataPratica>04/12/2025</DataPratica><DataDocumento>01/12/2025</DataDocumento></Date>
      </Atto></dati></Risposta>`);
    const [a] = estraiAtti(r);
    expect(a!.data_deposito).toBe('2025-12-04');
    expect(a!.data_atto).toBe('2025-12-01');
  });

  it('nothing that carries a document key is not an act', () => {
    const r = xml(
      `<Risposta><dati><Impresa><Denominazione>ACME</Denominazione></Impresa></dati></Risposta>`,
    );
    expect(estraiAtti(r)).toEqual([]);
    expect(haDati(r)).toBe(true);
  });
});

describe('strutturaAnonima', () => {
  it('keeps names and kinds, never values', () => {
    const r = xml(`<Risposta><dati><Atto><KDocFisico>05412330728</KDocFisico>
      <DtDeposito>2026-05-12</DtDeposito></Atto></dati></Risposta>`);
    const s = JSON.stringify(strutturaAnonima(r));
    expect(s).not.toContain('05412330728');
    expect(s).not.toContain('2026');
    expect(s).toContain('KDocFisico');
    expect(s).toContain('"data"');
  });
});

describe('pdfDalLotto', () => {
  const pdf = strToU8('%PDF-1.4 relazione');
  it('takes the PDF out of the batch ZIP', () => {
    const zip = zipSync({ '_risposta.xml': strToU8('<Risposta/>'), 'PDF-MOSE.pdf': pdf });
    expect(pdfDalLotto(zip)).toEqual(pdf);
  });
  it('looks one level into a nested ZIP', () => {
    const interno = zipSync({ 'doc.pdf': pdf });
    expect(pdfDalLotto(zipSync({ 'a.zip': interno }))).toEqual(pdf);
  });
  it('a bare PDF is returned as is; anything else is null', () => {
    expect(pdfDalLotto(pdf)).toEqual(pdf);
    expect(pdfDalLotto(zipSync({ '_risposta.xml': strToU8('<Risposta/>') }))).toBeNull();
    expect(pdfDalLotto(strToU8('<html/>'))).toBeNull();
  });
});
