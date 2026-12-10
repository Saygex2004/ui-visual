// Reconciling a hand entry with the same procedure on Fallco (DOMAIN_RULES.md
// §13): what the operators wrote on the two sides becomes one record, kept by
// the Fallco procedure. Pure: the server reads both sides and writes the
// result.
import type { RelazioneCuratore } from '../schemas/partB/relazioneCuratore.js';
import type { SchedaProcedura } from '../schemas/partB/procedure.js';

/** Answered on one side only → taken; answered differently on both → the hand
 *  entry's answer, and the field is named as a conflict. */
const CAMPI_SEMPLICI = [
  'valutazione',
  'relazione',
  'crediti_partecipazioni_interessanti',
  'giudizi_in_corso',
  'asset_interessanti',
  'credito_privilegiato_cent',
  'credito_ipotecario_cent',
  'credito_prededuzione_cent',
  'credito_chirografario_cent',
  'cassa_cent',
  'attivita_svolta',
] as const satisfies readonly (keyof SchedaProcedura)[];

const LIMITE_VALUTATORI = 20;

/** The later of two instants; null is earlier than any. */
function piuRecente(a: string | null, b: string | null): 'a' | 'b' {
  if (a === null) return 'b';
  if (b === null) return 'a';
  return b > a ? 'b' : 'a';
}

export interface SchedaUnita {
  scheda: SchedaProcedura;
  /** Fields both sides answered differently; the hand entry's answer won. */
  conflitti: string[];
}

export function unisciSchede(
  fallco: SchedaProcedura,
  mano: SchedaProcedura,
  idFallco: string,
): SchedaUnita {
  const conflitti: string[] = [];
  const scheda: SchedaProcedura = { ...fallco, procedura_id: idFallco };

  for (const campo of CAMPI_SEMPLICI) {
    const f = fallco[campo];
    const m = mano[campo];
    if (m === null) continue;
    if (f !== null && f !== m) conflitti.push(campo);
    (scheda as Record<string, unknown>)[campo] = m;
  }

  // The range is one answer: taking min from one side and max from the other
  // could leave min above max.
  const rangoMano = mano.attivo_min_cent !== null || mano.attivo_max_cent !== null;
  const rangoFallco = fallco.attivo_min_cent !== null || fallco.attivo_max_cent !== null;
  if (rangoMano) {
    if (
      rangoFallco &&
      (fallco.attivo_min_cent !== mano.attivo_min_cent ||
        fallco.attivo_max_cent !== mano.attivo_max_cent)
    ) {
      conflitti.push('attivo_min_cent', 'attivo_max_cent');
    }
    scheda.attivo_min_cent = mano.attivo_min_cent;
    scheda.attivo_max_cent = mano.attivo_max_cent;
  }

  // A registry reading is dated: the latest check is the truth, not a conflict.
  const registro =
    piuRecente(fallco.stato_registro_verificato_at, mano.stato_registro_verificato_at) === 'b'
      ? mano
      : fallco;
  scheda.stato_registro = registro.stato_registro;
  scheda.stato_registro_data_chiusura = registro.stato_registro_data_chiusura;
  scheda.stato_registro_verificato_at = registro.stato_registro_verificato_at;
  scheda.stato_registro_verificato_by = registro.stato_registro_verificato_by;

  // Whoever evaluated either side evaluated the procedure — as long as the
  // merged answer still says work was done (the server's own rule).
  scheda.valutato_da =
    scheda.attivita_svolta === true
      ? [...new Set([...mano.valutato_da, ...fallco.valutato_da])].slice(0, LIMITE_VALUTATORI)
      : [];

  const ultimo = piuRecente(fallco.updated_at, mano.updated_at) === 'b' ? mano : fallco;
  scheda.updated_at = ultimo.updated_at;
  scheda.updated_by = ultimo.updated_by;

  return { scheda, conflitti };
}

/** Both sides' reports in one list. A document bought on both sides is the
 *  same act (keyed by InfoCamere's document key), so either copy will do; the
 *  newest lookup is kept. Files stay where they are: each entry carries its
 *  own Storage path. */
export function unisciRelazioni(
  fallco: RelazioneCuratore,
  mano: RelazioneCuratore,
  idFallco: string,
): RelazioneCuratore {
  const ricerca =
    piuRecente(fallco.ricerca?.at ?? null, mano.ricerca?.at ?? null) === 'b'
      ? mano.ricerca
      : fallco.ricerca;
  return {
    procedura_id: idFallco,
    ricerca,
    documenti: { ...mano.documenti, ...fallco.documenti },
    caricate: { ...mano.caricate, ...fallco.caricate },
    in_corso: null,
  };
}

/** A lookup or a purchase still under way on this record: moving it now
 *  would leave InfoCamere's answer with nowhere to land. A reservation older
 *  than `durataPrenotazioneMs` belongs to a call that crashed and holds
 *  nothing back. */
export function relazioneInCorso(
  r: RelazioneCuratore,
  adesso: Date,
  durataPrenotazioneMs: number,
): boolean {
  const prenotata =
    r.in_corso !== null && adesso.getTime() - Date.parse(r.in_corso.at) < durataPrenotazioneMs;
  return prenotata || Object.values(r.documenti).some((d) => d.stato === 'in_preparazione');
}
