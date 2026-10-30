// Repeated-auction marker under the price (DOMAIN_RULES.md §14): "3ª asta ·
// −44%" once a lot has been to auction before, the cut measured from its
// first auction. On an archived row it shows the auction's own published
// outcome instead. A first auction shows nothing — most lots are, and a
// marker on every row would stop meaning anything.
import { useTranslation } from 'react-i18next';
import { etichettaEsito } from '@pvp/shared';

export interface AstaIndicatorProps {
  esperimento: number;
  ribasso: number | null;
  codEsito: string | null;
  archived: boolean;
}

/** Whole percent of a cut, or null when there is none worth showing. */
export function percentualeRibasso(ribasso: number | null): number | null {
  if (ribasso == null) return null;
  const pct = Math.round(ribasso * 100);
  return pct > 0 ? pct : null;
}

export function AstaIndicator({ esperimento, ribasso, codEsito, archived }: AstaIndicatorProps) {
  const { t } = useTranslation('dashboard');

  if (archived && codEsito) {
    return (
      <span className={`asta-esito asta-esito--${codEsito.toLowerCase()}`}>
        {t(`esito.${codEsito}`, { defaultValue: etichettaEsito(codEsito) ?? codEsito })}
      </span>
    );
  }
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
