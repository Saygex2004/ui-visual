// The people as CSV (DOMAIN_RULES.md §17): from the table, one row per person
// with the summary of what they own (a group, or the rows ticked); from a
// person's scheda, one row per property, with its province.
import type { TFunction } from 'i18next';
import {
  descrizioneCategoria,
  importoEuro,
  type PersonaSisterRow,
  type PersonaSisterView,
} from '@pvp/shared';
import { codice, dataCsv, testoCsv, type Cella } from '../../lib/csv.js';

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

/** The scheda's file, in this order: the person, where the property is, the
 *  property as SISTER lists it, when it was fetched. */
const COLONNE_SCHEDA = [
  'codiceFiscale',
  'cognome',
  'nome',
  'dataNascita',
  'luogoNascita',
  'portafoglio',
  'provincia',
  'sigla',
  'comune',
  'codiceComune',
  'tipo',
  'titolarita',
  'quota',
  'sezione',
  'foglio',
  'particella',
  'subalterno',
  'categoria',
  'descrizione',
  'classe',
  'consistenza',
  'superficie',
  'rendita',
  'redditoDominicale',
  'redditoAgrario',
  'indirizzo',
  'partita',
  'datiDel',
  'note',
] as const;

type RigaScheda = Partial<Record<(typeof COLONNE_SCHEDA)[number], Cella>>;
type ProvinciaScheda = PersonaSisterView['province'][number];

/** "ROSSI MARIO", or empty before SISTER has named the code. */
export function nominativoPersona(persona: PersonaSisterView): string {
  const n = persona.nominativo;
  return [n?.cognome, n?.nome].filter(Boolean).join(' ');
}

/** A person's scheda: one row per property, with the person and the province
 *  on every row so that the file sorts and filters in Excel. Provinces by code,
 *  buildings before land, municipalities in alphabetical order. A province not
 *  fetched yet, or a person with nothing found, gets a row that says so in
 *  «Note»: the file never looks complete when it is not. */
export function csvSchedaPersona(persona: PersonaSisterView, t: TFunction): string {
  const n = persona.nominativo;
  const chi: RigaScheda = {
    codiceFiscale: persona.codice_fiscale,
    cognome: n?.cognome,
    nome: n?.nome,
    dataNascita: n?.data_nascita,
    luogoNascita: n?.luogo_nascita,
    portafoglio: persona.portafoglio,
  };
  const dove = (p: ProvinciaScheda): RigaScheda => ({
    ...chi,
    provincia: p.denominazione,
    sigla: p.provincia,
    tipo: t(`sister:immobili.tipoValore.${p.tipo_catasto}`),
    datiDel: dataCsv(p.at),
  });

  const righe: RigaScheda[] = [];
  const nazionale = persona.ricerca_nazionale;
  if (!nazionale) righe.push({ ...chi, note: t('sister:csvScheda.note.maiCercata') });
  else if (nazionale.esito === 'nessun_immobile') {
    righe.push({ ...chi, note: t('sister:csvScheda.note.nessunImmobile') });
  }

  const province = [...persona.province].sort(
    (a, b) =>
      a.provincia.localeCompare(b.provincia) || a.tipo_catasto.localeCompare(b.tipo_catasto),
  );
  for (const p of province) {
    const immobili = [...p.immobili].sort((a, b) =>
      (a.comune ?? '').localeCompare(b.comune ?? '', 'it'),
    );
    for (const i of immobili) {
      righe.push({
        ...dove(p),
        comune: i.comune,
        codiceComune: i.codice_comune,
        titolarita: i.titolarita,
        quota: codice(i.quota),
        sezione: codice(i.sezione),
        foglio: codice(i.foglio),
        particella: codice(i.particella),
        subalterno: codice(i.subalterno),
        categoria: i.categoria,
        descrizione: descrizioneCategoria(i.categoria),
        classe: i.classe,
        consistenza: i.consistenza,
        superficie: i.superficie,
        rendita: i.tipo_catasto === 'F' ? (i.rendita_euro ?? importoEuro(i.rendita)) : null,
        redditoDominicale: importoEuro(i.reddito_dominicale),
        redditoAgrario: importoEuro(i.reddito_agrario),
        indirizzo: i.indirizzo,
        partita: codice(i.partita),
      });
    }
    if (p.stato !== 'pronta') {
      righe.push({ ...dove(p), note: t(`sister:csvScheda.note.${p.stato}`, { n: p.attesi }) });
    } else if (immobili.length === 0) {
      righe.push({ ...dove(p), note: t('sister:csvScheda.note.vuota', { n: p.attesi }) });
    }
  }

  return testoCsv(
    COLONNE_SCHEDA.map((c) => t(`sister:csvScheda.colonne.${c}`)),
    righe.map((r) => COLONNE_SCHEDA.map((c) => r[c])),
  );
}
