// A person's scheda as CSV (DOMAIN_RULES.md §17): one row per property with
// its province, and a row saying so wherever the search is not complete.
import { beforeAll, describe, expect, it } from 'vitest';
import { createInstance, type TFunction } from 'i18next';
import type { ImmobileSister, PersonaSisterView } from '@pvp/shared';
import { NAMESPACES, resources } from '../../i18n/index.js';
import { csvSchedaPersona, nominativoPersona } from './esporta.js';

let t: TFunction;
beforeAll(async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: 'it',
    resources,
    ns: [...NAMESPACES],
    interpolation: { escapeValue: false },
  });
  t = i18n.t;
});

const AT = '2026-12-10T10:00:00.000Z';

function immobile(campi: Partial<ImmobileSister>): ImmobileSister {
  return {
    tipo_catasto: 'F',
    comune: null,
    codice_comune: null,
    sezione: null,
    foglio: null,
    particella: null,
    subalterno: null,
    categoria: null,
    classe: null,
    consistenza: null,
    superficie: null,
    rendita: null,
    rendita_euro: null,
    reddito_dominicale: null,
    reddito_agrario: null,
    indirizzo: null,
    partita: null,
    titolarita: null,
    quota: null,
    ...campi,
  };
}

type Provincia = PersonaSisterView['province'][number];
function provincia(campi: Partial<Provincia> & Pick<Provincia, 'provincia'>): Provincia {
  const tipo = campi.tipo_catasto ?? 'F';
  return {
    denominazione: null,
    tipo_catasto: tipo,
    stato: 'pronta',
    attesi: 0,
    at: AT,
    by: 'u1',
    by_nome: 'admin',
    immobili: [],
    errore: null,
    chiave: `${campi.provincia}-${tipo}`,
    ...campi,
  };
}

function persona(campi: Partial<PersonaSisterView> = {}): PersonaSisterView {
  return {
    id: 'p1',
    codice_fiscale: 'RSSMRA80A01H501U',
    portafoglio: 'Augusto',
    stato: 'completa',
    nominativo: {
      cognome: 'ROSSI',
      nome: 'MARIO',
      data_nascita: '01/01/1980',
      luogo_nascita: 'ROMA',
    },
    creata_at: AT,
    creata_by_nome: 'admin',
    modificata_at: null,
    modificata_by_nome: null,
    ricerca_nazionale: {
      at: AT,
      by: 'u1',
      by_nome: 'admin',
      esito: 'trovato',
      nominativo: null,
      province: [],
    },
    province: [],
    in_corso: false,
    partecipazioni_auto: false,
    ...campi,
  };
}

const righe = (testo: string) =>
  testo
    .replace(/^\uFEFF/, '')
    .split('\r\n')
    .filter(Boolean)
    .map((l) => l.split(';'));

describe('csvSchedaPersona', () => {
  it('writes one row per property, with the person and the province on each', () => {
    const testo = csvSchedaPersona(
      persona({
        province: [
          provincia({
            provincia: 'RM',
            denominazione: 'ROMA',
            attesi: 2,
            immobili: [
              immobile({
                comune: 'ROMA',
                codice_comune: 'H501',
                foglio: '120',
                particella: '45',
                subalterno: '7',
                categoria: 'A/2',
                classe: '3',
                consistenza: '5,5 vani',
                rendita: 'Euro 1.234,56',
                rendita_euro: 1234.56,
                indirizzo: 'VIA DELLE PROVE 45 piano: 2',
                titolarita: "Proprieta' per 1/2",
                quota: '1/2',
              }),
            ],
          }),
          provincia({
            provincia: 'RM',
            denominazione: 'ROMA',
            tipo_catasto: 'T',
            attesi: 1,
            immobili: [
              immobile({
                tipo_catasto: 'T',
                comune: 'FIUMICINO',
                foglio: '12',
                particella: '300',
                categoria: 'SEMINATIVO',
                superficie: '1.250 mq',
                reddito_dominicale: 'Euro 8,40',
                reddito_agrario: 'Euro 5,10',
                titolarita: "Proprieta' per 1000/1000",
                quota: '1000/1000',
              }),
            ],
          }),
        ],
      }),
      t,
    );

    expect(testo.startsWith('\uFEFF')).toBe(true);
    const [intestazione, fabbricato, terreno, ...altre] = righe(testo);
    expect(intestazione).toEqual([
      'Codice fiscale',
      'Cognome',
      'Nome',
      'Data di nascita',
      'Luogo di nascita',
      'Portafoglio crediti',
      'Provincia',
      'Sigla provincia',
      'Comune',
      'Codice comune',
      'Tipo',
      'Titolarità',
      'Quota',
      'Sezione',
      'Foglio',
      'Particella',
      'Subalterno',
      'Categoria / qualità',
      'Descrizione categoria',
      'Classe',
      'Consistenza',
      'Superficie',
      'Rendita (€)',
      'Reddito dominicale (€)',
      'Reddito agrario (€)',
      'Indirizzo',
      'Partita',
      'Dati del',
      'Note',
    ]);
    expect(altre).toEqual([]);
    expect(fabbricato).toEqual([
      'RSSMRA80A01H501U',
      'ROSSI',
      'MARIO',
      '01/01/1980',
      'ROMA',
      'Augusto',
      'ROMA',
      'RM',
      'ROMA',
      'H501',
      'Fabbricato',
      "Proprieta' per 1/2",
      // Codes as written: Excel would read «1/2» as a date, drop a leading zero.
      '"=""1/2"""',
      '',
      '"=""120"""',
      '"=""45"""',
      '"=""7"""',
      'A/2',
      'Abitazione civile',
      '3',
      '5,5 vani',
      '',
      '1234,56',
      '',
      '',
      'VIA DELLE PROVE 45 piano: 2',
      '',
      '10/12/2026',
      '',
    ]);
    // Land: the two incomes as numbers, no rent.
    expect(terreno!.slice(6, 12)).toEqual([
      'ROMA',
      'RM',
      'FIUMICINO',
      '',
      'Terreno',
      "Proprieta' per 1000/1000",
    ]);
    expect(terreno!.slice(17, 25)).toEqual([
      'SEMINATIVO',
      '',
      '',
      '',
      '1.250 mq',
      '',
      '8,4',
      '5,1',
    ]);
  });

  it('orders by province, buildings before land, then municipality', () => {
    const testo = csvSchedaPersona(
      persona({
        province: [
          provincia({
            provincia: 'RM',
            tipo_catasto: 'T',
            immobili: [immobile({ tipo_catasto: 'T', comune: 'FIUMICINO' })],
          }),
          provincia({
            provincia: 'RM',
            immobili: [immobile({ comune: 'TIVOLI' }), immobile({ comune: 'ANZIO' })],
          }),
          provincia({ provincia: 'LT', immobili: [immobile({ comune: 'LATINA' })] }),
        ],
      }),
      t,
    );
    expect(
      righe(testo)
        .slice(1)
        .map((r) => [r[7], r[8], r[10]]),
    ).toEqual([
      ['LT', 'LATINA', 'Fabbricato'],
      ['RM', 'ANZIO', 'Fabbricato'],
      ['RM', 'TIVOLI', 'Fabbricato'],
      ['RM', 'FIUMICINO', 'Terreno'],
    ]);
  });

  it('says where the search is not complete', () => {
    const testo = csvSchedaPersona(
      persona({
        stato: 'da_completare',
        province: [
          provincia({
            provincia: 'LT',
            denominazione: 'LATINA',
            stato: 'da_cercare',
            attesi: 3,
            at: null,
          }),
          provincia({ provincia: 'MI', stato: 'errore', attesi: 1 }),
          provincia({ provincia: 'RM', attesi: 2 }),
        ],
      }),
      t,
    );
    const [, lt, mi, rm] = righe(testo);
    expect(lt!.slice(6, 11)).toEqual(['LATINA', 'LT', '', '', 'Fabbricato']);
    expect(lt!.slice(-2)).toEqual(['', 'Immobili non ancora scaricati (attesi: 3).']);
    expect(mi!.at(-1)).toBe("L'ultima ricerca non è riuscita (attesi: 1).");
    expect(rm!.at(-1)).toBe('SISTER non ha restituito immobili (attesi: 2).');
  });

  it('writes one row for a person never searched, or with nothing found', () => {
    const mai = righe(csvSchedaPersona(persona({ ricerca_nazionale: null, nominativo: null }), t));
    expect(mai).toHaveLength(2);
    expect(mai[1]!.slice(0, 7)).toEqual(['RSSMRA80A01H501U', '', '', '', '', 'Augusto', '']);
    expect(mai[1]!.at(-1)).toBe('Non ancora cercata su SISTER.');

    const nessuno = righe(
      csvSchedaPersona(
        persona({
          ricerca_nazionale: {
            at: AT,
            by: 'u1',
            by_nome: 'admin',
            esito: 'nessun_immobile',
            nominativo: null,
            province: [],
          },
        }),
        t,
      ),
    );
    expect(nessuno).toHaveLength(2);
    expect(nessuno[1]!.at(-1)).toBe('SISTER non trova immobili intestati a questo codice fiscale.');
  });
});

describe('nominativoPersona', () => {
  it('is surname and name, or empty before SISTER named the code', () => {
    expect(nominativoPersona(persona())).toBe('ROSSI MARIO');
    expect(nominativoPersona(persona({ nominativo: null }))).toBe('');
  });
});
