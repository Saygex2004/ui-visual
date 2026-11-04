// The court's name as the Ministry's public consultation lists it, so the
// operator can find it in the office menu.
import { describe, it, expect } from 'vitest';
import { ufficioPst } from './StatoRegistro.js';

describe('ufficioPst', () => {
  it.each([
    ['Roma', 'Tribunale Ordinario - Roma'],
    ['Tribunale di Roma', 'Tribunale Ordinario - Roma'],
    ['TRIBUNALE DI BUSTO ARSIZIO', 'Tribunale Ordinario - Busto Arsizio'],
    ['Tribunale Ordinario di Reggio Emilia', 'Tribunale Ordinario - Reggio Emilia'],
    ["Tribunale dell'Aquila", "Tribunale Ordinario - L'Aquila"],
    ['santa maria capua vetere', 'Tribunale Ordinario - Santa Maria Capua Vetere'],
  ])('%s → %s', (input, atteso) => expect(ufficioPst(input)).toBe(atteso));

  it('nothing to show without a court', () => {
    expect(ufficioPst(null)).toBeNull();
    expect(ufficioPst('  ')).toBeNull();
  });
});
