import { describe, it, expect } from 'vitest';
import { codice, dataCsv, euroCsv, nomeFileCsv, testoCsv } from './csv.js';

describe('csv', () => {
  it('writes for Italian Excel: BOM, «;», CRLF, decimal comma, Sì/No', () => {
    const t = testoCsv(['A', 'B', 'C', 'D'], [['x', 1234.5, true, null]]);
    expect(t).toBe('\uFEFFA;B;C;D\r\nx;1234,5;Sì;\r\n');
  });

  it('quotes a cell holding «;», quotes or line breaks', () => {
    const t = testoCsv(['A'], [['ALFA; BETA'], ['detto "il"'], ['due\nrighe']]);
    expect(t.split('\r\n').slice(1, 4)).toEqual(['"ALFA; BETA"', '"detto ""il"""', '"due\nrighe"']);
  });

  it('never lets Excel run a cell as a formula', () => {
    const t = testoCsv(['A'], [['=HYPERLINK("x")'], ['+39'], ['-1'], ['@SUM(A1)'], [-1]]);
    expect(t.split('\r\n').slice(1, 6)).toEqual([
      `"'=HYPERLINK(""x"")"`,
      "'+39",
      "'-1",
      "'@SUM(A1)",
      // A real number stays a number.
      '-1',
    ]);
  });

  it('keeps codes as written: leading zeros, numbers Excel would read as dates', () => {
    const t = testoCsv(
      ['A'],
      [[codice('01234567890')], [codice('29-1')], [codice('RSSMRA80A01H501U')], [codice(null)]],
    );
    expect(t.split('\r\n').slice(1, 5)).toEqual([
      '"=""01234567890"""',
      '"=""29-1"""',
      'RSSMRA80A01H501U',
      '',
    ]);
  });

  it('file names, dates and amounts', () => {
    expect(nomeFileCsv('persona', 'NICOLÒ D/AMICO', new Date(2026, 10, 18))).toBe(
      'persona_NICOLO_D_AMICO_2026-11-18.csv',
    );
    expect(nomeFileCsv('gruppo', '', new Date(2026, 0, 5))).toBe(
      'gruppo_senza-nome_2026-01-05.csv',
    );
    expect(dataCsv('2026-03-12')).toBe('12/03/2026');
    expect(dataCsv(null)).toBe('');
    expect(euroCsv(123450)).toBe(1234.5);
    expect(euroCsv(null)).toBeNull();
  });
});
