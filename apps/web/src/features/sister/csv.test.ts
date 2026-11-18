import { describe, it, expect } from 'vitest';
import { leggiFilePersone, modelloCsv } from './csv.js';

// Fictional codes with the right check character.
const CF1 = 'RSSMRA80A01H501U';
const CF2 = 'BNCLRA75M41F205A';
const CF3 = 'VRDGPP90E15L219K';

describe('people file', () => {
  it('reads the Italian Excel layout: «;», BOM, header, S/N', () => {
    const f = leggiFilePersone(
      `\uFEFFcodice_fiscale;portafoglio;partecipazioni\r\n${CF1};Augusto;S\r\n${CF2};Diocleziano;N\r\n`,
    );
    expect(f.errori).toEqual([]);
    expect(f.righe).toEqual([
      { riga: 2, codice_fiscale: CF1, portafoglio: 'Augusto', partecipazioni: true },
      { riga: 3, codice_fiscale: CF2, portafoglio: 'Diocleziano', partecipazioni: false },
    ]);
  });

  it('reads «,» with quotes, columns in any order, codes in lower case with spaces', () => {
    const f = leggiFilePersone(
      `Portafoglio,Codice fiscale,InfoCamere\n"Augusto, secondo lotto","${CF1.toLowerCase().replace('80', ' 80')}",si\n`,
    );
    expect(f.righe).toEqual([
      { riga: 2, codice_fiscale: CF1, portafoglio: 'Augusto, secondo lotto', partecipazioni: true },
    ]);
  });

  it('works without a header, and an empty S/N means no', () => {
    const f = leggiFilePersone(`${CF1};Augusto\n${CF2};Augusto;\n`);
    expect(f.righe.map((r) => [r.riga, r.partecipazioni])).toEqual([
      [1, false],
      [2, false],
    ]);
  });

  it('says what is wrong, row by row, and keeps the good rows', () => {
    const f = leggiFilePersone(
      [
        'codice_fiscale;portafoglio;partecipazioni',
        `${CF1};Augusto;S`,
        'RSSMRA80A01H501X;Augusto;S',
        `${CF2};;N`,
        `${CF3};Augusto;forse`,
        `${CF1};Traiano;N`,
        ';;',
        '',
      ].join('\n'),
    );
    expect(f.righe.map((r) => r.codice_fiscale)).toEqual([CF1]);
    expect(f.errori).toEqual([
      { riga: 3, motivo: 'codiceFiscale' },
      { riga: 4, motivo: 'portafoglioMancante' },
      { riga: 5, motivo: 'partecipazioniNonValide' },
      { riga: 6, motivo: 'doppione', primaRiga: 2 },
    ]);
  });

  it('stops at 200 people', () => {
    const codici: string[] = [];
    // Valid codes differ only in the day of birth and the check character.
    for (let g = 1; g <= 31 && codici.length < 201; g++) {
      for (const m of 'ABCDEHLMPRST') {
        if (codici.length >= 201) break;
        const base = `RSSMRA80${m}${String(g).padStart(2, '0')}H501`;
        codici.push(base);
      }
    }
    const file = codici.map((b) => `${b}${controllo(b)};Augusto;N`).join('\n');
    const f = leggiFilePersone(file);
    expect(f.righe).toHaveLength(200);
    expect(f.errori).toEqual([{ riga: 201, motivo: 'troppeRighe' }]);
  });

  it('the template reads back as two good rows', () => {
    const f = leggiFilePersone(modelloCsv());
    expect(f.errori).toEqual([]);
    expect(f.righe.map((r) => [r.portafoglio, r.partecipazioni])).toEqual([
      ['Augusto', true],
      ['Diocleziano', false],
    ]);
  });
});

// The check character, as packages/shared computes it (copied here so the
// test builds its fixtures without importing the code under test).
function controllo(primi15: string): string {
  const dispari = [
    1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23,
  ];
  let somma = 0;
  for (let i = 0; i < 15; i++) {
    const c = primi15.charCodeAt(i);
    const v = c <= 57 ? c - 48 : c - 65;
    somma += i % 2 === 0 ? dispari[v]! : v;
  }
  return String.fromCharCode(65 + (somma % 26));
}
