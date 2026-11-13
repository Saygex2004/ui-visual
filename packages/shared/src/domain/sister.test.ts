import { describe, it, expect } from 'vitest';
import {
  carattereDiControllo,
  codiceFiscalePersonaValido,
  mascheraCodiceFiscale,
  normalizzaCodiceFiscale,
} from './codiceFiscale.js';
import {
  contaImmobiliSister,
  importoEuro,
  nominativoTesto,
  ordinaProvince,
  personaDaSoggetto,
  quotaDaTitolarita,
  soggettoPersona,
  statoPersonaSister,
  descrizioneCategoria,
  gruppoImmobile,
  riepilogoImmobili,
} from './sister.js';
import { PersonaSisterInputSchema, type RicercaProvincia } from '../schemas/partB/sister.js';

// Fictional codes, built with the check-character rule.
const CF = 'RSSMRA80A01H501U';

describe('codice fiscale', () => {
  it('accepts a well-formed code with the right check character', () => {
    expect(codiceFiscalePersonaValido(CF)).toBe(true);
    expect(carattereDiControllo('BNCLRA75M41F205')).toBe('A');
  });

  it('refuses a wrong check character, a company number and a bad shape', () => {
    expect(codiceFiscalePersonaValido('RSSMRA80A01H501X')).toBe(false);
    expect(codiceFiscalePersonaValido('01234567890')).toBe(false);
    expect(codiceFiscalePersonaValido('RSSMRA80Z01H501U')).toBe(false);
  });

  it('accepts omocodia letters where digits stand', () => {
    // 8 → U, 0 → L in the year: still the same person, recoded.
    const base = 'RSSMRAULA01H501';
    expect(codiceFiscalePersonaValido(base + carattereDiControllo(base))).toBe(true);
  });

  it('normalizes a paste and masks for logs', () => {
    expect(normalizzaCodiceFiscale(' rssmra 80a01 h501u ')).toBe(CF);
    expect(mascheraCodiceFiscale(CF)).toBe('RSS…U');
  });

  it('the input schema normalizes and validates', () => {
    expect(
      PersonaSisterInputSchema.parse({
        codice_fiscale: 'rssmra80a01h501u',
        portafoglio: ' Augusto ',
      }),
    ).toEqual({ codice_fiscale: CF, portafoglio: 'Augusto' });
    expect(
      PersonaSisterInputSchema.safeParse({ codice_fiscale: CF, portafoglio: ' ' }).success,
    ).toBe(false);
    expect(
      PersonaSisterInputSchema.safeParse({ codice_fiscale: 'RSSMRA80A01H501X', portafoglio: 'A' })
        .success,
    ).toBe(false);
  });
});

const provincia = (over: Partial<RicercaProvincia>): RicercaProvincia => ({
  provincia: 'RM',
  denominazione: 'ROMA',
  tipo_catasto: 'F',
  stato: 'pronta',
  attesi: 1,
  at: null,
  by: null,
  immobili: [],
  errore: null,
  ...over,
});

const nazionale = {
  at: '2026-11-13T10:00:00.000Z',
  by: 'u1',
  esito: 'trovato' as const,
  nominativo: { cognome: 'ROSSI', nome: 'MARIO', data_nascita: null, luogo_nascita: null },
  province: [],
};

describe('ricerche Sister', () => {
  it('a person subject round-trips and never matches another prefix', () => {
    expect(personaDaSoggetto(soggettoPersona('abc'))).toBe('abc');
    expect(personaDaSoggetto('proc-fc-1')).toBeNull();
    expect(personaDaSoggetto('per-')).toBeNull();
  });

  it('the status follows the searches', () => {
    expect(statoPersonaSister({ ricerca_nazionale: null, province: {} })).toBe('mai_cercata');
    expect(statoPersonaSister({ ricerca_nazionale: nazionale, province: {} })).toBe(
      'nessun_immobile',
    );
    expect(
      statoPersonaSister({
        ricerca_nazionale: nazionale,
        province: {
          'RM-F': provincia({}),
          'RM-T': provincia({ tipo_catasto: 'T', stato: 'da_cercare' }),
        },
      }),
    ).toBe('da_completare');
    expect(
      statoPersonaSister({
        ricerca_nazionale: nazionale,
        province: {
          'RM-F': provincia({ stato: 'errore' }),
          'LT-F': provincia({ provincia: 'LT', stato: 'da_cercare' }),
        },
      }),
    ).toBe('errore');
    expect(
      statoPersonaSister({ ricerca_nazionale: nazionale, province: { 'RM-F': provincia({}) } }),
    ).toBe('completa');
  });

  it('orders by province, buildings before land, and counts per register', () => {
    const ordinate = ordinaProvince([
      provincia({ provincia: 'RM', tipo_catasto: 'T' }),
      provincia({ provincia: 'LT', tipo_catasto: 'F' }),
      provincia({ provincia: 'RM', tipo_catasto: 'F' }),
    ]);
    expect(ordinate.map((r) => `${r.provincia}-${r.tipo_catasto}`)).toEqual([
      'LT-F',
      'RM-F',
      'RM-T',
    ]);

    const immobile = { tipo_catasto: 'F' as const } as RicercaProvincia['immobili'][number];
    expect(
      contaImmobiliSister({
        province: {
          'RM-F': provincia({ immobili: [immobile, immobile] }),
          'RM-T': provincia({ tipo_catasto: 'T', immobili: [{ ...immobile, tipo_catasto: 'T' }] }),
        },
      }),
    ).toEqual({ fabbricati: 2, terreni: 1 });
  });

  it('names the person, reads the share and the amount', () => {
    expect(nominativoTesto({ ricerca_nazionale: nazionale })).toBe('ROSSI MARIO');
    expect(nominativoTesto({ ricerca_nazionale: null })).toBeNull();
    expect(quotaDaTitolarita("Proprieta' per 1/2")).toBe('1/2');
    expect(quotaDaTitolarita('Usufrutto per 1000 / 1000')).toBe('1000/1000');
    expect(quotaDaTitolarita('Proprieta')).toBeNull();
    expect(importoEuro('Euro 1.234,56')).toBe(1234.56);
    expect(importoEuro('Euro 516')).toBe(516);
    expect(importoEuro('')).toBeNull();
  });
});

describe('what the debtor owns', () => {
  it('says what a category is', () => {
    expect(descrizioneCategoria('A/2')).toBe('Abitazione civile');
    expect(descrizioneCategoria(' c/6 ')).toBe('Box, garage, posto auto');
    expect(descrizioneCategoria('F/3')).toBe('In corso di costruzione');
    expect(descrizioneCategoria('VIGNETO')).toBeNull();
    expect(descrizioneCategoria(null)).toBeNull();
  });

  it('groups and counts, in display order, leaving out empty groups', () => {
    const f = (categoria: string) => ({ tipo_catasto: 'F' as const, categoria });
    expect(gruppoImmobile(f('A/10'))).toBe('uffici');
    expect(gruppoImmobile({ tipo_catasto: 'T', categoria: 'VIGNETO' })).toBe('terreni');
    expect(
      riepilogoImmobili([
        { tipo_catasto: 'T', categoria: 'VIGNETO' },
        f('C/6'),
        f('A/2'),
        f('C/6'),
        f('F/3'),
        f('X/9'),
      ]),
    ).toEqual([
      { gruppo: 'abitazioni', n: 1 },
      { gruppo: 'box', n: 2 },
      { gruppo: 'in_costruzione', n: 1 },
      { gruppo: 'altri_fabbricati', n: 1 },
      { gruppo: 'terreni', n: 1 },
    ]);
  });
});
