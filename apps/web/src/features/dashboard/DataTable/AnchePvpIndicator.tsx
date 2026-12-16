// «Anche sul PVP» (DOMAIN_RULES.md §2.2): a notice of the notaries' portal
// that is a court sale Notartel also publishes on the PVP. A flag, like the
// procedure indicator next door; the lot's detail links to the PVP sale and,
// when it is one of our lots too, opens it.
import { useTranslation } from 'react-i18next';
import type { NotarileRow } from '@pvp/shared';

export function AnchePvpIndicator({ notarile }: { notarile: NotarileRow | null }) {
  const { t } = useTranslation('dashboard');
  if (notarile?.pvp_id == null) return null;
  const title = notarile.gemello
    ? t('notarili.anchePvpGemello', { id: notarile.pvp_id })
    : t('notarili.anchePvp', { id: notarile.pvp_id });
  return (
    <span className="ui-badge ui-badge-accent" title={title} aria-label={title}>
      {t('notarili.badgePvp')}
    </span>
  );
}
