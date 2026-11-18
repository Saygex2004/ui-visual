import { describe, it, expect } from 'vitest';
import type { PersonaSisterRow } from '@pvp/shared';
import { daCompletare, filtraPersone, ordinaPersone, portafogliPresenti } from './sisterData.js';

const riga = (over: Partial<PersonaSisterRow>): PersonaSisterRow => ({
  id: 'a',
  codice_fiscale: 'RSSMRA80A01H501U',
  nominativo: 'ROSSI MARIO',
  portafoglio: 'Augusto',
  stato: 'completa',
  fabbricati: 1,
  terreni: 0,
  ultima_ricerca_at: '2026-11-10T10:00:00.000Z',
  ultima_ricerca_by_nome: 'admin',
  creata_at: '2026-11-01T10:00:00.000Z',
  partecipazioni: { auto: false, esito: null, n: null },
  ...over,
});

const righe = [
  riga({ id: 'a' }),
  riga({
    id: 'b',
    codice_fiscale: 'BNCLRA75M41F205A',
    nominativo: null,
    portafoglio: 'Diocleziano',
    stato: 'mai_cercata',
    fabbricati: 0,
    ultima_ricerca_at: null,
    creata_at: '2026-11-12T10:00:00.000Z',
  }),
  riga({
    id: 'c',
    codice_fiscale: 'VRDGPP90E15L219K',
    nominativo: 'VERDI GIUSEPPE',
    stato: 'errore',
    fabbricati: 5,
  }),
];

describe('sisterData', () => {
  it('filters by code (spaces and case ignored), name, portfolio and status', () => {
    expect(filtraPersone(righe, { q: 'bncl ra75' }).map((r) => r.id)).toEqual(['b']);
    expect(filtraPersone(righe, { q: 'verdi' }).map((r) => r.id)).toEqual(['c']);
    expect(filtraPersone(righe, { portafoglio: 'Augusto' }).map((r) => r.id)).toEqual(['a', 'c']);
    expect(filtraPersone(righe, { stato: 'errore' }).map((r) => r.id)).toEqual(['c']);
  });

  it('newest activity first by default; explicit sorts both ways', () => {
    expect(ordinaPersone(righe, undefined, 'asc').map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(ordinaPersone(righe, 'fabbricati', 'desc').map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(ordinaPersone(righe, 'stato', 'asc').map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  it('lists the portfolios in use, sorted', () => {
    expect(portafogliPresenti(righe)).toEqual(['Augusto', 'Diocleziano']);
  });

  it('«Completa le ricerche» takes searches not complete and shareholdings asked for', () => {
    const tutte = [
      riga({ id: 'fatta' }),
      riga({ id: 'mai', stato: 'mai_cercata' }),
      riga({ id: 'errore', stato: 'errore' }),
      riga({ id: 'part-da-cercare', partecipazioni: { auto: true, esito: null, n: null } }),
      riga({ id: 'part-da-leggere', partecipazioni: { auto: true, esito: 'trovato', n: null } }),
      riga({ id: 'part-fatte', partecipazioni: { auto: true, esito: 'trovato', n: 2 } }),
      riga({
        id: 'part-nessuna',
        partecipazioni: { auto: true, esito: 'nessun_risultato', n: null },
      }),
      riga({ id: 'part-non-chieste', partecipazioni: { auto: false, esito: null, n: null } }),
    ];
    expect(daCompletare(tutte)).toEqual(['mai', 'errore', 'part-da-cercare', 'part-da-leggere']);
  });
});
