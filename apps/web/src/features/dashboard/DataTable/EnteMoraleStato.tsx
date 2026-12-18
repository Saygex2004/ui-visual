// Where a property of entimorali.it stands (DOMAIN_RULES.md §2.3): «Gara
// aperta», «Offerte chiuse», «Attesa esito», «Compralo subito» while on sale;
// «Aggiudicato», «Venduto», «Ritirato dal sito» … once in the archive. A
// badge, like the other flags of a row; the detail says the same in words.
import { useTranslation } from 'react-i18next';
import { statoVenditaEnteMorale, type StatoVenditaEnteMorale } from '@pvp/shared';
import { todayIso } from '../sessionArchive.js';

const SEVERITA: Record<StatoVenditaEnteMorale, string> = {
  gara_aperta: 'success',
  offerte_chiuse: 'neutral',
  gara: 'neutral',
  attesa_esito: 'warning',
  compralo_subito: 'accent',
  aggiudicato: 'neutral',
  assegnato: 'neutral',
  venduto: 'neutral',
  ritirato: 'danger',
  altro: 'neutral',
};

export function EnteMoraleStato({
  stato,
  scadenza,
}: {
  stato: string | null | undefined;
  scadenza: string | null;
}) {
  const { t } = useTranslation('dashboard');
  if (stato == null) return null;
  const s = statoVenditaEnteMorale(stato, scadenza, todayIso());
  return (
    <span className={`ui-badge ui-badge-${SEVERITA[s]}`}>
      {s === 'altro' ? stato : t(`entiMorali.stato.${s}`)}
    </span>
  );
}
