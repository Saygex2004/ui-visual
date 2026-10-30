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
import {
  etichettaEsito,
  numeroEsperimento,
  ribassoDallaPrima,
  type AstaPrecedente,
} from '@pvp/shared';
import { formatCurrency, formatDate } from '../dashboard/DataTable/formatting.js';
import { percentualeRibasso } from '../dashboard/DataTable/AstaIndicator.js';
// The outcome colours (.asta-esito) are shared with the table's marker.
import '../dashboard/DataTable/dataTable.css';

/** The portal's public page of a sale — the same address the scraper
 *  stores as `link` for listings (PVP_API.md §7). */
export function linkPvp(id: number): string {
  return `https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=${id}`;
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
        {precedenti.map((asta) => (
          <li key={asta.id} className="aste-item">
            <a
              href={linkPvp(asta.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="aste-item-date"
              title={t('aste.apriPvp')}
            >
              {formatDate(asta.data_vendita)}
              <ExternalLink aria-hidden="true" size={12} />
            </a>
            <span className="aste-item-price">{formatCurrency(asta.valore_richiesto)}</span>
            <span className="aste-item-minima">
              {asta.offerta_minima != null && asta.offerta_minima > 0
                ? t('aste.minima', { valore: formatCurrency(asta.offerta_minima) })
                : null}
            </span>
            <span
              className={`asta-esito${asta.cod_esito ? ` asta-esito--${asta.cod_esito.toLowerCase()}` : ''}`}
            >
              {asta.cod_esito
                ? t(`dashboard:esito.${asta.cod_esito}`, {
                    defaultValue: etichettaEsito(asta.cod_esito) ?? asta.cod_esito,
                  })
                : t('aste.esitoNonPubblicato')}
            </span>
          </li>
        ))}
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
