// Reconciling a hand entry with the same procedure on Fallco (DOMAIN_RULES.md
// §13, DATA_MODEL.md §19): one procedure listed twice becomes the Fallco one,
// carrying everything operators did on the hand entry.
//
// Every step can run again: each reads what is left on the hand entry and
// moves it, and the entry itself is deleted LAST. A request cut short leaves
// the entry listed, and pressing «Riconcilia» again finishes the job.
import type { Firestore } from 'firebase-admin/firestore';
import {
  chiaveProceduraOperatore,
  CodiceFiscaleCorrettoSchema,
  parseIdProcedura,
  relazioneInCorso,
  soggettoProcedura,
  unisciRelazioni,
  unisciSchede,
  type ProceduraRimossa,
} from '@pvp/shared';
import {
  activityRepo,
  adminEventsRepo,
  attachmentsRepo,
  chatRepo,
  gruppiRepo,
  procedureCorrezioniRepo,
  procedureOperatoreRepo,
  procedureRelazioniRepo,
  procedureRiconciliateRepo,
  procedureRimosseRepo,
  procedureSchedeRepo,
} from '../../repositories/index.js';
import { PRENOTAZIONE_MS } from '../../repositories/procedureRelazioni.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import type { ProcedureService, VistaIndicizzata } from './service.js';

export interface Gemella {
  /** The Fallco procedure id (`fc-…`). */
  id: string;
  /** Set when an administrator removed it: reconciling restores it. */
  rimossa: ProceduraRimossa | null;
}

/** The Fallco procedure a hand entry duplicates: the listed one, else (for an
 *  administrator) a removed one with the same key whose document the cache
 *  still holds. Null when there is none. */
export function gemellaFallco(
  vista: VistaIndicizzata,
  idMano: string,
  admin: boolean,
): Gemella | null {
  const riga = vista.perId.get(idMano);
  if (!riga || riga.fonte !== 'operatore') return null;
  if (riga.gemella) return { id: riga.gemella, rimossa: null };
  if (!admin) return null;
  const chiave = chiaveProceduraOperatore({
    tribunale: riga.tribunale ?? '',
    numero: riga.numero ?? '',
    anno: riga.anno ?? '',
    tipo: riga.tipo,
  });
  const rimossa = vista.rimossePerChiave.get(chiave);
  if (!rimossa) return null;
  // The portal may have published it again under another id since.
  const id = vista.fallcoPerId.has(rimossa.id) ? rimossa.id : vista.fallcoPerChiave.get(chiave);
  return id ? { id, rimossa } : null;
}

const normalizza = (cf: string | null | undefined) => (cf ?? '').replace(/\s+/g, '').toUpperCase();

export interface RiconciliaDeps {
  db: Firestore;
  service: ProcedureService;
}

/** Runs the reconciliation of hand entry `idMano`; the Fallco procedure's id. */
export async function riconcilia(
  deps: RiconciliaDeps,
  idMano: string,
  by: string,
): Promise<string> {
  const { db, service } = deps;
  const parsed = parseIdProcedura(idMano);
  if (!parsed) throw new ApiError(404, 'errors.common.notFound');
  if (parsed.fonte !== 'operatore') throw new ApiError(400, 'errors.procedure.soloOperatore');

  const vista = await service.vista();
  if (!vista.perId.has(idMano)) throw new ApiError(404, 'errors.common.notFound');
  const gemella = gemellaFallco(vista, idMano, true);
  if (!gemella) throw new ApiError(409, 'errors.procedure.nessunaGemella');
  const idFallco = gemella.id;
  const doc = vista.fallcoPerId.get(idFallco);

  const operatore = await procedureOperatoreRepo.getById(db, parsed.docId);
  if (!operatore) throw new ApiError(404, 'errors.common.notFound');

  // An InfoCamere answer on its way would land on a record that has moved.
  const [relMano, relFallco] = await Promise.all([
    procedureRelazioniRepo.get(db, idMano),
    procedureRelazioniRepo.get(db, idFallco),
  ]);
  const adesso = new Date();
  if (
    relazioneInCorso(relMano, adesso, PRENOTAZIONE_MS) ||
    relazioneInCorso(relFallco, adesso, PRENOTAZIONE_MS)
  ) {
    throw new ApiError(409, 'errors.procedure.relazioneInCorso');
  }

  // 0. A removed twin comes back: it is the procedure from now on.
  if (gemella.rimossa) {
    await procedureRimosseRepo.togli(db, gemella.rimossa.id);
    await activityRepo.appendEvent(db, {
      listing_id: soggettoProcedura(idFallco),
      type: 'procedura_ripristinata',
      actor_id: by,
      details: { nome: gemella.rimossa.nome },
    });
  }

  // 1. The questionnaire.
  let conflitti: string[] = [];
  const [schedaMano, schedaFallco] = await Promise.all([
    procedureSchedeRepo.get(db, idMano),
    procedureSchedeRepo.get(db, idFallco),
  ]);
  if (schedaMano.updated_at !== null) {
    const unita = unisciSchede(schedaFallco, schedaMano, idFallco);
    conflitti = unita.conflitti;
    await procedureSchedeRepo.sostituisci(db, unita.scheda);
    await procedureSchedeRepo.remove(db, idMano);
  }

  // 2. The curator's reports: the records, not the files.
  if (procedureRelazioniRepo.haContenuto(relMano)) {
    await procedureRelazioniRepo.sostituisci(db, unisciRelazioni(relFallco, relMano, idFallco));
  }
  await procedureRelazioniRepo.elimina(db, idMano);

  // 3. The chat, then its attachments.
  const soggettoMano = soggettoProcedura(idMano);
  const soggettoFallco = soggettoProcedura(idFallco);
  await chatRepo.spostaThread(db, soggettoMano, soggettoFallco);
  await attachmentsRepo.spostaSoggetto(db, soggettoMano, soggettoFallco);

  // 4. Groups.
  await gruppiRepo.sostituisciOvunque(db, 'procedure', idMano, idFallco);

  // 5. A code typed by hand that Fallco does not have becomes its correction
  //    — if it is one a lookup can use; a free-form one stays in the history.
  const cfMano = CodiceFiscaleCorrettoSchema.safeParse(operatore.codice_fiscale ?? '');
  if (
    cfMano.success &&
    cfMano.data !== normalizza(doc?.debitore?.codice_fiscale) &&
    !(await procedureCorrezioniRepo.get(db, idFallco))
  ) {
    await procedureCorrezioniRepo.imposta(db, idFallco, cfMano.data, by);
  }

  // 6. The record that keeps the entry's history readable, the event, and
  //    finally the entry itself.
  await procedureRiconciliateRepo.registra(db, {
    id: idMano,
    procedura_id: idFallco,
    nome: operatore.nome,
    tribunale: operatore.tribunale,
    numero: operatore.numero,
    anno: operatore.anno,
    riconciliata_by: by,
  });
  await activityRepo.appendEvent(db, {
    listing_id: soggettoFallco,
    type: 'procedura_riconciliata',
    actor_id: by,
    details: { nome: operatore.nome, conflitti },
  });
  await procedureOperatoreRepo.remove(db, parsed.docId);
  service.invalida();
  await adminEventsRepo.append(db, {
    type: 'procedure_changed',
    actor_id: by,
    subject: `procedure/${idFallco}`,
    details: { azione: 'riconciliata', nome: operatore.nome, da: idMano },
  });
  return idFallco;
}
