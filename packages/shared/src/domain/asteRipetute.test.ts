import { describe, expect, it } from 'vitest';
import {
  etichettaEsito,
  idsRiproposti,
  numeroEsperimento,
  ribassoDallaPrima,
  statoEsito,
} from './asteRipetute.js';

// Tribunale di Alessandria 240/2024: deserted on 4 June and 20 October 2026,
// now at its third auction from the previous minimum offer.
const ALESSANDRIA = [
  { id: 4529009, data_vendita: '2026-06-04', valore_richiesto: 37294.24, cod_esito: 'ASDES' },
  { id: 4589838, data_vendita: '2026-10-20', valore_richiesto: 27970.68, cod_esito: 'ASDES' },
];

describe('numeroEsperimento', () => {
  it('counts the earlier auctions that were held', () => {
    expect(numeroEsperimento(ALESSANDRIA)).toBe(3);
  });

  it('is the first attempt with no history, or no history field at all', () => {
    expect(numeroEsperimento([])).toBe(1);
    expect(numeroEsperimento(undefined)).toBe(1);
  });

  it('does not count a suspended auction, but does count one without an outcome', () => {
    expect(numeroEsperimento([{ cod_esito: 'SOSPE' }, { cod_esito: null }])).toBe(2);
  });
});

describe('ribassoDallaPrima', () => {
  it('is the cut from the first auction, not from the last one', () => {
    expect(ribassoDallaPrima(20978.01, ALESSANDRIA)).toBeCloseTo(0.4375, 4);
  });

  it('is unknown without history or with a zero price', () => {
    expect(ribassoDallaPrima(20978.01, [])).toBeNull();
    expect(ribassoDallaPrima(0, ALESSANDRIA)).toBeNull();
    expect(ribassoDallaPrima(1000, [{ valore_richiesto: 0 }])).toBeNull();
    expect(ribassoDallaPrima(null, ALESSANDRIA)).toBeNull();
  });

  it('reads a postponement at the same price as no cut', () => {
    expect(ribassoDallaPrima(50000.01, [{ valore_richiesto: 50000 }])).toBe(0);
  });
});

describe('etichettaEsito', () => {
  it('names the known outcomes and passes others through', () => {
    expect(etichettaEsito('ASDES')).toBe('deserta');
    expect(etichettaEsito('AGGIU')).toBe('aggiudicata');
    expect(etichettaEsito('SOSPE')).toBe('sospesa');
    expect(etichettaEsito('REVOC')).toBe('REVOC');
    expect(etichettaEsito(null)).toBeNull();
  });
});

describe('statoEsito', () => {
  it('an award is a sale only if the lot never came back', () => {
    expect(statoEsito('AGGIU', false)).toBe('venduto');
    expect(statoEsito('AGGIU', true)).toBe('riproposta');
  });

  it('names the other outcomes, and has none without a code', () => {
    expect(statoEsito('ASDES', false)).toBe('deserta');
    expect(statoEsito('SOSPE', true)).toBe('sospesa');
    expect(statoEsito('REVOC', false)).toBe('altro');
    expect(statoEsito(null, false)).toBeNull();
  });
});

describe('idsRiproposti', () => {
  it('collects every earlier auction named by any listing', () => {
    const ids = idsRiproposti([
      { aste_precedenti: ALESSANDRIA },
      { aste_precedenti: [] },
      { aste_precedenti: undefined },
    ]);
    expect([...ids].sort()).toEqual(['4529009', '4589838']);
  });

  it('a notarial notice names its earlier notices by their stored id', () => {
    const ids = idsRiproposti([{ aste_precedenti: [{ id: 'an-gav-64156' }, { id: 4500001 }] }]);
    expect([...ids].sort()).toEqual(['4500001', 'an-gav-64156']);
  });
});
