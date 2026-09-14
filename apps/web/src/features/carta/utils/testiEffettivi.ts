// The wording actually used: an admin's override where one exists, the text
// shipped in code otherwise.
//
// One function, used by both the letterhead view and the admin editor, so
// "what the document will say" and "what you are editing" cannot disagree.
import type { CartaTemplate, TipoTemplate } from '@pvp/shared';
import { TESTI_DEFAULT } from '../data/aziende.js';

export interface TestiLettera {
  apertura: string;
  corpo: string;
  chiusura: string;
}

/** The shipped text for a type — the baseline an override replaces. */
export function testiDiFabbrica(tipo: TipoTemplate): TestiLettera {
  const d = TESTI_DEFAULT[tipo] as Partial<TestiLettera> | undefined;
  return { apertura: d?.apertura ?? '', corpo: d?.corpo ?? '', chiusura: d?.chiusura ?? '' };
}

export function testiEffettivi(tipo: TipoTemplate, overrides: CartaTemplate[]): TestiLettera {
  const o = overrides.find((t) => t.tipo === tipo);
  return o ? { apertura: o.apertura, corpo: o.corpo, chiusura: o.chiusura } : testiDiFabbrica(tipo);
}

/**
 * Come si aggiorna la formula già scritta nel modulo quando il testo
 * effettivo cambia sotto — perché l'amministratore l'ha appena modificata, o
 * perché la richiesta degli override è tornata dopo il primo disegno della
 * pagina.
 *
 * Riscrive un campo SOLO se contiene ancora esattamente quello che ci avevamo
 * messo noi l'ultima volta. Se l'utente ci ha scritto dentro, quello che ha
 * scritto vince: l'arrivo di un testo nuovo non deve poter cancellare una
 * lettera lasciata a metà.
 *
 * `seme` è la formula messa nel modulo l'ultima volta, non quella di
 * fabbrica: sono cose diverse appena l'amministratore tocca qualcosa, e
 * confrontare con quella sbagliata riscriverebbe campi che l'utente ha
 * cambiato, o lascerebbe fermi quelli che non ha toccato.
 */
export function testiAggiornati(
  correnti: TestiLettera,
  seme: TestiLettera,
  nuovi: TestiLettera,
): TestiLettera {
  return {
    apertura: correnti.apertura === seme.apertura ? nuovi.apertura : correnti.apertura,
    corpo: correnti.corpo === seme.corpo ? nuovi.corpo : correnti.corpo,
    chiusura: correnti.chiusura === seme.chiusura ? nuovi.chiusura : correnti.chiusura,
  };
}
