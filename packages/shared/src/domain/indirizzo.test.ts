import { describe, it, expect } from 'vitest';
import { indirizzoDaMostrare } from './indirizzo.js';

describe('indirizzoDaMostrare (DOMAIN_RULES.md §2.4)', () => {
  it("the scraper's own street comes first", () => {
    expect(
      indirizzoDaMostrare({
        indirizzo: 'Via Adua, 80',
        notarile: { origine: 'GAST', id_avviso: '1', indirizzo: 'VIA ADUA' } as never,
      }),
    ).toBe('Via Adua, 80');
  });

  it("an entimorali.it property's address, from its own block", () => {
    expect(indirizzoDaMostrare({ ente_morale: { indirizzo: 'VIA ROMA, 1' } as never })).toBe(
      'VIA ROMA, 1',
    );
  });

  it("a notice stored before the field existed: the notice's address", () => {
    expect(indirizzoDaMostrare({ notarile: { indirizzo: 'Loc. Brisi' } as never })).toBe(
      'Loc. Brisi',
    );
  });

  it('null when no street is known, or only blanks', () => {
    expect(indirizzoDaMostrare({})).toBeNull();
    expect(indirizzoDaMostrare({ indirizzo: '   ' })).toBeNull();
    expect(indirizzoDaMostrare({ indirizzo: null })).toBeNull();
  });
});
