// Repeated-auction marker under the price (DOMAIN_RULES.md §14): "3ª asta ·
// −44%" once a lot has been to auction before, the cut measured from its
// first auction. On an archived lot it shows how that auction ended instead:
// Venduto, Deserta, Sospesa — or "Aggiudicata, poi riproposta" when the lot
// came back to auction after the award. A first auction shows nothing: most
// lots are, and a marker on every row would stop meaning anything.
//
// Used by the area tables and by the procedure view's lot lists.
import { useTranslation } from 'react-i18next';
import { statoEsito, type StatoEsito } from '@pvp/shared';
import './dataTable.css';

export interface AstaIndicatorProps {
  esperimento: number;
  ribasso: number | null;
  codEsito: string | null;
  riproposto: boolean;
  archived: boolean;
}

/** Whole percent of a cut, or null when there is none worth showing. */
export function percentualeRibasso(ribasso: number | null): number | null {
  if (ribasso == null) return null;
  const pct = Math.round(ribasso * 100);
  return pct > 0 ? pct : null;
}

/** An outcome as the dashboard words it; `altro` keeps the raw code. */
export function EsitoLabel({ stato, codEsito }: { stato: StatoEsito; codEsito: string }) {
  const { t } = useTranslation('dashboard');
  return (
    <span className={`asta-esito asta-esito--${stato}`}>
      {stato === 'altro' ? codEsito : t(`esito.${stato}`)}
    </span>
  );
}

export function AstaIndicator({
  esperimento,
  ribasso,
  codEsito,
  riproposto,
  archived,
}: AstaIndicatorProps) {
  const { t } = useTranslation('dashboard');

  const stato = archived ? statoEsito(codEsito, riproposto) : null;
  if (stato && codEsito) return <EsitoLabel stato={stato} codEsito={codEsito} />;
  if (esperimento < 2) return null;

  const pct = percentualeRibasso(ribasso);
  return (
    <span
      className="asta-indicator"
      title={
        pct != null
          ? t('table.asta.titleRibasso', { n: esperimento, pct })
          : t('table.asta.title', { n: esperimento })
      }
    >
      {pct != null
        ? t('table.asta.labelRibasso', { n: esperimento, pct })
        : t('table.asta.label', { n: esperimento })}
    </span>
  );
}
