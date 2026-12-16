// The lot's earlier auctions (DATA_MODEL.md §3.6, DOMAIN_RULES.md §14): which
// attempt this is, how far the base price has come down since the first one,
// and each earlier auction with its published outcome. Each links to that
// auction's own notice on the portal — its perizia and avviso are often the
// ones this listing still relies on.
//
// Rendered only when there is history; a first auction shows nothing, like
// the documents and OMI panels.
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { numeroEsperimento, ribassoDallaPrima, statoEsito, type AstaPrecedente } from '@pvp/shared';
import { formatCurrency, formatDate } from '../dashboard/DataTable/formatting.js';
import { EsitoLabel, percentualeRibasso } from '../dashboard/DataTable/AstaIndicator.js';

/** The portal's public page of a sale — the same address the scraper
 *  stores as `link` for listings (PVP_API.md §7). */
export function linkPvp(id: number): string {
  return `https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=${id}`;
}

const AVVISO_NOTARILE = /^an-gav-(\d+)$/;

/** Where an earlier auction's notice is: the PVP for a sale (a number), the
 *  notaries' portal for a notarial notice ("an-gav-58328", DATA_MODEL.md
 *  §3.8) — the same address the scraper stores as a notice's `link`. */
export function linkAsta(
  id: number | string,
): { href: string; portale: 'pvp' | 'notarile' } | null {
  if (typeof id === 'number') return { href: linkPvp(id), portale: 'pvp' };
  const gav = AVVISO_NOTARILE.exec(id);
  if (gav) {
    return {
      href: `https://www.avvisinotarili.notariato.it/beni-immobili/dettaglio-avviso/GAV/${gav[1]}`,
      portale: 'notarile',
    };
  }
  return null;
}

export function AstePrecedentiPanel({
  precedenti,
  valoreRichiesto,
  dataVendita,
}: {
  precedenti: readonly AstaPrecedente[];
  valoreRichiesto: number | null;
  dataVendita: string | null;
}) {
  const { t } = useTranslation('workspace');
  if (precedenti.length === 0) return null;

  const esperimento = numeroEsperimento(precedenti);
  const pct = percentualeRibasso(ribassoDallaPrima(valoreRichiesto, precedenti));
  const primaBase = precedenti[0]?.valore_richiesto ?? null;

  return (
    <section className="aste-panel" aria-labelledby="aste-panel-title">
      <h3 id="aste-panel-title" className="aste-panel-title">
        {t('aste.title')}
      </h3>
      <p className="aste-panel-summary">
        <strong>{t('aste.esperimento', { n: esperimento })}</strong>
        {pct != null ? (
          <>
            {' · '}
            {t('aste.ribasso', {
              pct,
              da: formatCurrency(primaBase),
              a: formatCurrency(valoreRichiesto),
            })}
          </>
        ) : null}
      </p>
      <ol className="aste-list">
        {precedenti.map((asta) => {
          const link = linkAsta(asta.id);
          return (
            <li key={asta.id} className="aste-item">
              {link ? (
                <a
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="aste-item-date"
                  title={t(link.portale === 'pvp' ? 'aste.apriPvp' : 'aste.apriNotarile')}
                >
                  {formatDate(asta.data_vendita)}
                  <ExternalLink aria-hidden="true" size={12} />
                </a>
              ) : (
                <span className="aste-item-date">{formatDate(asta.data_vendita)}</span>
              )}
              <span className="aste-item-price">{formatCurrency(asta.valore_richiesto)}</span>
              <span className="aste-item-minima">
                {asta.offerta_minima != null && asta.offerta_minima > 0
                  ? t('aste.minima', { valore: formatCurrency(asta.offerta_minima) })
                  : null}
              </span>
              {/* An earlier auction was by definition followed by this one:
                an award there is "aggiudicata, poi riproposta", never sold. */}
              {asta.cod_esito ? (
                <EsitoLabel stato={statoEsito(asta.cod_esito, true)!} codEsito={asta.cod_esito} />
              ) : (
                <span className="asta-esito">{t('aste.esitoNonPubblicato')}</span>
              )}
            </li>
          );
        })}
        <li className="aste-item aste-item--questa">
          <span className="aste-item-date">{formatDate(dataVendita)}</span>
          <span className="aste-item-price">{formatCurrency(valoreRichiesto)}</span>
          <span className="aste-item-minima" />
          <span className="aste-item-questa">{t('aste.questa')}</span>
        </li>
      </ol>
    </section>
  );
}
