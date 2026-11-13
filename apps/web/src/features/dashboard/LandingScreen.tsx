// "Scegli una vista" landing screen (UI §2.2; Phase 13 layout, restyled
// 2026-10-28 in the owner's "stile Apple" — design.md § Landing voice):
// announcements, last-update badge, then the views the account may open (the
// title is for screen readers only; the cards speak for themselves). The auction areas come first as two wide primary cards; the other
// views follow as tool cards — five views fill two rows. Each card: Apple
// emoji, state pill, title, description, "Apri ›"; on hover each emoji plays
// its own small animation. Selecting a card enters the view immediately.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { hasVista, inLavorazionePer, statoVista, type AreaSlug, type Vista } from '@pvp/shared';
import { Badge } from '../../components/Badge.js';
import { useMe } from '../auth/hooks.js';
import { useAreaSnapshot } from './hooks.js';
import { formatTimestamp } from './DataTable/formatting.js';
import { AnnunciStrip } from '../bacheca/AnnunciStrip.js';
import './dashboard.css';

/** One glyph per view (owner request, 2026-10-28 — design.md § Icons).
 *  Decorative: the card's title already names the view. */
const EMOJI_VISTA: Record<Vista, string> = {
  immobili: '🏠',
  crediti: '💰',
  pratiche: '📩',
  procedure: '💼',
  carta: '📑',
  sister: '🔎',
};

const AREAS: { slug: AreaSlug; titleKey: string; descriptionKey: string }[] = [
  {
    slug: 'immobili',
    titleKey: 'landing.immobiliTitle',
    descriptionKey: 'landing.immobiliDescription',
  },
  {
    slug: 'crediti',
    titleKey: 'landing.creditiTitle',
    descriptionKey: 'landing.creditiDescription',
  },
];

/** What every card holds, whatever it links to. The link itself stays at the
 *  call site: each view has its own typed route. */
function CardBody({
  vista,
  badge,
  title,
  description,
  footer,
}: {
  vista: Vista;
  badge: ReactNode;
  title: string;
  description: string;
  footer?: ReactNode;
}) {
  return (
    <>
      <span className="landing-option-top">
        <span
          className={`landing-option-emoji landing-option-emoji-${vista}`}
          data-emoji={EMOJI_VISTA[vista]}
          aria-hidden="true"
        >
          {EMOJI_VISTA[vista]}
        </span>
        {badge}
      </span>
      <span className="landing-option-title">{title}</span>
      <span className="landing-option-description">{description}</span>
      {footer ? <span className="landing-option-footer">{footer}</span> : null}
    </>
  );
}

export function LandingScreen() {
  const { t } = useTranslation('dashboard');
  const { data: me } = useMe();
  // Rendering only; the server checks every route regardless. Falling back to
  // "nothing" while `me` loads avoids flashing cards the account cannot open.
  const conto = me?.user ?? { role: 'user' as const, viste: [] };
  const stati = me?.viste_stati;
  // Views this account holds but cannot open right now because they are
  // closed for work. Shown, greyed, with a word about why: a card that simply
  // vanished would read as a permission taken away.
  const lavori = (v: Vista) => inLavorazionePer(conto, v, stati);

  // The badge says what the view's state actually IS — an admin who closed a
  // view must not read "Attiva" on it, and a colleague granted a view must not
  // read "Solo admin" on a card they can open.
  const badge = (v: Vista) => {
    switch (statoVista(v, stati)) {
      case 'solo_admin':
        return <Badge variant="accent">{t('landing.adminBadge')}</Badge>;
      case 'lavori':
        return <Badge variant="warning">{t('landing.lavoriBadge')}</Badge>;
      default:
        return <Badge variant="success">{t('landing.activeBadge')}</Badge>;
    }
  };

  const apri = (
    <span className="landing-option-cta">
      {t('landing.openCta')}
      <ChevronRight aria-hidden="true" size={16} className="landing-option-chevron" />
    </span>
  );

  // Only fetched where the account may actually open the area: an unpermitted
  // request is refused anyway, and it would still cost the auth path's reads
  // — once a minute, forever, thanks to the poll.
  const immobili = useAreaSnapshot('immobili', hasVista(conto, 'immobili', stati));
  const crediti = useAreaSnapshot('crediti', hasVista(conto, 'crediti', stati));
  const snapshots = { immobili, crediti } as const;

  const lastSuccess = [immobili.data?.meta.last_success_at, crediti.data?.meta.last_success_at]
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1);

  // The non-area views. Each keeps its own <Link> below, because each route
  // is typed on its own.
  const strumento = (vista: 'pratiche' | 'procedure' | 'sister' | 'carta') => (
    <CardBody
      vista={vista}
      badge={badge(vista)}
      title={t(`landing.titoli.${vista}`)}
      description={t(`landing.descrizioni.${vista}`)}
      footer={
        <>
          <span className="landing-option-stat" />
          {apri}
        </>
      }
    />
  );

  return (
    // A <div>, not a second <main> — Shell.tsx's `.shell-content` is already
    // the page's one <main> landmark.
    <div className="landing-screen">
      {/* First thing on the page, above the update badge: an announcement is
          news for everyone, and below the cards it would be read last. */}
      <div className="landing-annunci">
        <AnnunciStrip />
      </div>
      {/* The page's title, for assistive technology only: the owner wanted
          the cards to speak for themselves (2026-10-28), but a page without
          a heading is a page a screen reader cannot announce. */}
      <h1 className="ui-visually-hidden">{t('landing.title')}</h1>
      {lastSuccess ? (
        <Badge variant="accent" className="landing-updated-badge">
          <span className="landing-updated-dot" aria-hidden="true" />
          {t('landing.updatedBadge', { when: formatTimestamp(lastSuccess) })}
        </Badge>
      ) : null}
      <div className="landing-options">
        {AREAS.filter((area) => hasVista(conto, area.slug, stati)).map((area) => {
          const totalStored = snapshots[area.slug].data?.meta.total_stored;
          return (
            <Link
              key={area.slug}
              to="/aste/$area"
              params={{ area: area.slug }}
              search={{ cluster: 1, tab: 'principali', dir: 'asc' }}
              className="landing-option landing-option-primary"
            >
              <CardBody
                vista={area.slug}
                badge={badge(area.slug)}
                title={t(area.titleKey)}
                description={t(area.descriptionKey)}
                footer={
                  <>
                    <span className="landing-option-stat">
                      {totalStored != null
                        ? t('landing.statCount', { count: totalStored })
                        : t('landing.statLoading')}
                    </span>
                    {apri}
                  </>
                }
              />
            </Link>
          );
        })}
        {hasVista(conto, 'pratiche', stati) ? (
          <Link to="/pratiche" className="landing-option">
            {strumento('pratiche')}
          </Link>
        ) : null}
        {hasVista(conto, 'procedure', stati) ? (
          <Link to="/procedure" className="landing-option">
            {strumento('procedure')}
          </Link>
        ) : null}
        {hasVista(conto, 'sister', stati) ? (
          <Link to="/sister" className="landing-option">
            {strumento('sister')}
          </Link>
        ) : null}
        {hasVista(conto, 'carta', stati) ? (
          <Link to="/carta" className="landing-option">
            {strumento('carta')}
          </Link>
        ) : null}
        {(['immobili', 'crediti', 'pratiche', 'procedure', 'sister', 'carta'] as const)
          .filter(lavori)
          .map((v) => (
            // Not a link: there is nothing to open, so nothing to click or focus.
            <div key={v} className="landing-option landing-option-lavori" aria-disabled="true">
              <CardBody
                vista={v}
                badge={<Badge variant="warning">{t('landing.lavoriBadge')}</Badge>}
                title={t(`landing.nomeVista.${v}`)}
                description={t('landing.lavoriDescrizione')}
              />
            </div>
          ))}
      </div>
    </div>
  );
}
