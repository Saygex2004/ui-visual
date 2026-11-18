// The procedures as CSV (DOMAIN_RULES.md §17): one row per procedure — its
// data, the verdict, the report, the registry status and the questionnaire;
// no lots. For a procedure's scheda, a group, or the rows ticked.
import type { TFunction } from 'i18next';
import type { EsportaProcedureResponse } from '@pvp/shared';
import { codice, dataCsv, euroCsv, testoCsv } from '../../lib/csv.js';

export type RigaEsportata = EsportaProcedureResponse['righe'][number];

export function csvProcedure(
  righe: readonly RigaEsportata[],
  gruppiDi: (id: string) => string[],
  t: TFunction,
): string {
  const risposta = (v: string | null) => (v ? t(`procedure:questionario.risposte.${v}`) : null);
  return testoCsv(
    [
      t('procedure:csv.numero'),
      t('procedure:csv.anno'),
      t('procedure:csv.tribunale'),
      t('procedure:csv.nome'),
      t('procedure:csv.codiceFiscale'),
      t('procedure:csv.tipo'),
      t('procedure:csv.fonte'),
      t('procedure:csv.gruppi'),
      t('procedure:csv.valutazione'),
      t('procedure:csv.relazione'),
      t('procedure:csv.lottiAttivi'),
      t('procedure:csv.lottiPassati'),
      t('procedure:csv.creditiInteressanti'),
      t('procedure:csv.giudiziInCorso'),
      t('procedure:csv.assetInteressanti'),
      t('procedure:csv.creditoPrivilegiato'),
      t('procedure:csv.creditoIpotecario'),
      t('procedure:csv.creditoPrededuzione'),
      t('procedure:csv.creditoChirografario'),
      t('procedure:csv.cassa'),
      t('procedure:csv.attivoMin'),
      t('procedure:csv.attivoMax'),
      t('procedure:csv.attivitaSvolta'),
      t('procedure:csv.valutatoDa'),
      t('procedure:csv.statoRegistro'),
      t('procedure:csv.dataChiusura'),
      t('procedure:csv.verificatoIl'),
      t('procedure:csv.verificatoDa'),
    ],
    righe.map(
      ({ procedura: p, scheda: s, valutato_da_nomi, stato_registro_verificato_by_nome }) => [
        codice(p.numero),
        codice(p.anno),
        p.tribunale,
        p.nome,
        codice(p.codice_fiscale),
        t(`procedure:tipo.${p.tipo}`),
        t(`procedure:fonte.${p.fonte}`),
        gruppiDi(p.id).join(', '),
        s.valutazione ? t(`procedure:valutazione.value.${s.valutazione}`) : null,
        s.relazione ? t(`procedure:relazione.value.${s.relazione}`) : null,
        p.lotti_attivi,
        p.lotti_passati,
        risposta(s.crediti_partecipazioni_interessanti),
        risposta(s.giudizi_in_corso),
        risposta(s.asset_interessanti),
        euroCsv(s.credito_privilegiato_cent),
        euroCsv(s.credito_ipotecario_cent),
        euroCsv(s.credito_prededuzione_cent),
        euroCsv(s.credito_chirografario_cent),
        euroCsv(s.cassa_cent),
        euroCsv(s.attivo_min_cent),
        euroCsv(s.attivo_max_cent),
        s.attivita_svolta,
        valutato_da_nomi.join(', '),
        s.stato_registro ? t(`procedure:statoRegistro.valore.${s.stato_registro}`) : null,
        dataCsv(s.stato_registro_data_chiusura),
        dataCsv(s.stato_registro_verificato_at),
        stato_registro_verificato_by_nome,
      ],
    ),
  );
}
