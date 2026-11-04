// The name a saved report gets: relazione_<procedure name>_<report date>.pdf,
// safe on every file system.
import { describe, it, expect } from 'vitest';
import { nomeFileRelazione } from './relazione.js';

describe('nomeFileRelazione', () => {
  it.each([
    [
      'Grandi Lavori Fincosit S.p.A.',
      '2026-05-12',
      'relazione_Grandi_Lavori_Fincosit_S.p.A_2026-05-12.pdf',
    ],
    [
      'Società Città / Più: "Prova"',
      '2025-01-31',
      'relazione_Societa_Citta_Piu_Prova_2025-01-31.pdf',
    ],
    ["L'Edilizia & C. s.r.l.", '2024-12-01', "relazione_L'Edilizia_&_C._s.r.l_2024-12-01.pdf"],
    ['   ', '2026-05-12', 'relazione_procedura_2026-05-12.pdf'],
    ['ACME', null, 'relazione_ACME_senza-data.pdf'],
  ])('%s, %s → %s', (nome, data, atteso) => expect(nomeFileRelazione(nome, data)).toBe(atteso));

  it('keeps long names short', () => {
    expect(nomeFileRelazione('A'.repeat(500), '2026-05-12').length).toBeLessThanOrEqual(150);
  });
});
