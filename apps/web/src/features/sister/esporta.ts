// The people as CSV (DOMAIN_RULES.md §17): one row per person, the summary of
// what they own — a person's scheda, a group, or the rows ticked.
import type { TFunction } from 'i18next';
import type { PersonaSisterRow } from '@pvp/shared';
import { dataCsv, testoCsv } from '../../lib/csv.js';

function partecipazioni(t: TFunction, p: PersonaSisterRow['partecipazioni']): string {
  if (p.n !== null) return t('sister:flag.societa', { count: p.n });
  if (p.esito === 'trovato') return t('sister:flag.trovate');
  if (p.esito === 'nessun_risultato') return t('sister:flag.nessuna');
  if (p.auto) return t('sister:flag.daCercare');
  return '';
}

export function csvPersone(
  righe: readonly PersonaSisterRow[],
  gruppiDi: (id: string) => string[],
  t: TFunction,
): string {
  return testoCsv(
    [
      t('sister:csv.codiceFiscale'),
      t('sister:csv.nominativo'),
      t('sister:csv.portafoglio'),
      t('sister:csv.gruppi'),
      t('sister:csv.fabbricati'),
      t('sister:csv.terreni'),
      t('sister:csv.partecipazioni'),
      t('sister:csv.stato'),
      t('sister:csv.ultimaRicerca'),
      t('sister:csv.ricercataDa'),
      t('sister:csv.inseritaIl'),
    ],
    righe.map((r) => [
      r.codice_fiscale,
      r.nominativo,
      r.portafoglio,
      gruppiDi(r.id).join(', '),
      r.fabbricati,
      r.terreni,
      partecipazioni(t, r.partecipazioni),
      t(`sister:stato.${r.stato}`),
      dataCsv(r.ultima_ricerca_at),
      r.ultima_ricerca_by_nome,
      dataCsv(r.creata_at),
    ]),
  );
}
