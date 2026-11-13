// Where a person's search stands, as a badge: the table and the scheda say
// it the same way.
import { useTranslation } from 'react-i18next';
import type { StatoPersonaSister } from '@pvp/shared';
import { Badge, type BadgeVariant } from '../../components/Badge.js';

const VARIANTE: Record<StatoPersonaSister, BadgeVariant> = {
  mai_cercata: 'neutral',
  nessun_immobile: 'neutral',
  da_completare: 'warning',
  errore: 'danger',
  completa: 'success',
};

export function StatoPersona({ stato, inCorso }: { stato: StatoPersonaSister; inCorso: boolean }) {
  const { t } = useTranslation('sister');
  return inCorso ? (
    <Badge variant="accent">{t('stato.inCorso')}</Badge>
  ) : (
    <Badge variant={VARIANTE[stato]}>{t(`stato.${stato}`)}</Badge>
  );
}
