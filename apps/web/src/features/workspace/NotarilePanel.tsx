// «Avviso notarile» (DOMAIN_RULES.md §2.2): what a notice of the notaries'
// portal adds to a lot — the selling body, the notary, how and until when
// offers are made, deposit and minimum raise. A court sale Notartel also
// publishes on the PVP links to it there and, when that sale is one of our
// lots too, opens it here. Nothing personal is stored, so nothing is shown.
// Only the facts the notice gives are listed: a court sale on the PVP names
// no seller, notary or deposit, and a column of N/D would say nothing.
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import type { AreaSlug, NotarileDetail } from '@pvp/shared';
import type { ListingSearch } from '../dashboard/urlState.js';
import {
  formatCurrency,
  formatDataOraLocale,
  formatText,
  NOT_AVAILABLE,
} from '../dashboard/DataTable/formatting.js';

const PVP_ANNUNCIO = 'https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=';

const mq = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 });

export function NotarilePanel({
  notarile,
  area,
  search,
}: {
  notarile: NotarileDetail;
  area: AreaSlug;
  search: ListingSearch;
}) {
  const { t } = useTranslation('workspace');
  const fatti: { chiave: string; valore: string }[] = [
    { chiave: 'tipo', valore: formatText(notarile.tipo) },
    {
      chiave: 'ente',
      valore: notarile.ente
        ? notarile.tipologia_ente
          ? `${notarile.ente} (${notarile.tipologia_ente.toLowerCase()})`
          : notarile.ente
        : formatText(null),
    },
    { chiave: 'notaio', valore: formatText(notarile.notaio_banditore) },
    {
      chiave: 'metodo',
      valore:
        [notarile.metodo_asta, notarile.modalita_asta].filter(Boolean).join(' · ') ||
        formatText(null),
    },
    { chiave: 'inizioOfferte', valore: formatDataOraLocale(notarile.inizio_offerte) },
    { chiave: 'fineOfferte', valore: formatDataOraLocale(notarile.fine_offerte) },
    { chiave: 'vendita', valore: formatDataOraLocale(notarile.data_ora_vendita) },
    { chiave: 'rilancio', valore: formatCurrency(notarile.rilancio_minimo ?? null) },
    { chiave: 'cauzione', valore: formatCurrency(notarile.cauzione ?? null) },
    { chiave: 'indirizzo', valore: formatText(notarile.indirizzo) },
    {
      chiave: 'superficie',
      valore:
        notarile.superficie_mq != null
          ? `${mq.format(notarile.superficie_mq)} m²`
          : formatText(null),
    },
    { chiave: 'categoria', valore: formatText(notarile.categoria) },
    { chiave: 'lotto', valore: formatText(notarile.numero_lotto) },
  ];
  if (notarile.numero_beni > 1) {
    fatti.push({ chiave: 'beni', valore: String(notarile.numero_beni) });
  }
  const presenti = fatti.filter((f) => f.valore !== NOT_AVAILABLE);

  return (
    <section className="workspace-notarile" aria-labelledby="workspace-notarile-title">
      <h3 id="workspace-notarile-title">{t('notarile.title')}</h3>
      <dl className="workspace-facts">
        {presenti.map((f) => (
          <div key={f.chiave}>
            <dt>{t(`notarile.${f.chiave}`)}</dt>
            <dd>{f.valore}</dd>
          </div>
        ))}
      </dl>
      {notarile.pvp_id != null ? (
        <p className="workspace-notarile-pvp">
          <span>{t('notarile.anchePvp')}</span>
          <a
            href={`${PVP_ANNUNCIO}${notarile.pvp_id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="workspace-annuncio-link"
          >
            {t('notarile.vediPvp')}
            <ExternalLink aria-hidden="true" size={15} />
          </a>
          {notarile.gemello_id != null ? (
            <Link
              to="/aste/$area/lotto/$id"
              params={{ area, id: notarile.gemello_id }}
              search={{ ...search, pannello: 'dettagli' }}
              className="workspace-related-lot-link"
            >
              {t('notarile.apriGemello')}
            </Link>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}
