import { describe, expect, it } from 'vitest';
import type { CartaTemplate } from '@pvp/shared';
import { testiAggiornati, testiDiFabbrica, testiEffettivi } from './testiEffettivi.js';

const override = (tipo: 'proposta' | 'accettazione'): CartaTemplate =>
  ({
    tipo,
    apertura: `apertura ${tipo} admin`,
    corpo: `corpo ${tipo} admin`,
    chiusura: `chiusura ${tipo} admin`,
  }) as CartaTemplate;

describe('testiEffettivi', () => {
  it('preferisce la versione dell’amministratore', () => {
    expect(testiEffettivi('proposta', [override('proposta')])).toEqual({
      apertura: 'apertura proposta admin',
      corpo: 'corpo proposta admin',
      chiusura: 'chiusura proposta admin',
    });
  });

  it('ricade su quella di fabbrica quando l’amministratore non l’ha toccata', () => {
    expect(testiEffettivi('proposta', [override('accettazione')])).toEqual(
      testiDiFabbrica('proposta'),
    );
  });
});

describe('testiAggiornati', () => {
  const fabbrica = { apertura: 'A', corpo: 'B', chiusura: 'C' };
  const admin = { apertura: 'A-admin', corpo: 'B-admin', chiusura: 'C-admin' };

  it('riscrive i campi che l’utente non ha toccato', () => {
    // È il caso vero del difetto: il modulo nasce col testo di fabbrica
    // perché gli override non sono ancora arrivati, e quando arrivano devono
    // prendere il posto di quello.
    expect(testiAggiornati(fabbrica, fabbrica, admin)).toEqual(admin);
  });

  it('NON tocca un campo che l’utente ha scritto', () => {
    const scritto = { ...fabbrica, corpo: 'la mia lettera a metà' };
    expect(testiAggiornati(scritto, fabbrica, admin)).toEqual({
      apertura: 'A-admin',
      corpo: 'la mia lettera a metà',
      chiusura: 'C-admin',
    });
  });

  it('confronta col seme, non con la fabbrica', () => {
    // Dopo un primo aggiornamento il modulo contiene il testo dell'admin: da
    // lì in poi è QUELLO il "non toccato". Confrontando con la fabbrica si
    // riscriverebbe per sempre, anche sopra le modifiche dell'utente.
    const nuovoAdmin = { apertura: 'A2', corpo: 'B2', chiusura: 'C2' };
    expect(testiAggiornati(admin, admin, nuovoAdmin)).toEqual(nuovoAdmin);
    const toccato = { ...admin, corpo: 'scritto a mano' };
    expect(testiAggiornati(toccato, admin, nuovoAdmin).corpo).toBe('scritto a mano');
  });

  it('non cambia niente quando il testo effettivo è lo stesso', () => {
    const toccato = { apertura: 'A', corpo: 'mio', chiusura: 'C' };
    expect(testiAggiornati(toccato, fabbrica, fabbrica)).toEqual(toccato);
  });
});
