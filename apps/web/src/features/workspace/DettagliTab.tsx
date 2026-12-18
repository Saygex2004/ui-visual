// The workspace's "Dettagli" tab (UI §4.5): every stored fact with N/D
// fallbacks, the full untruncated descrizione, the rating control, related
// blocco lots, and price context. The rating reads from the live poll
// (features/ratings), not a one-shot `detail.rating` — falling back to it
// only for the very first paint, before the poll has resolved even once.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { type AreaSlug, type ListingDetail, HIGH_VALUE_THRESHOLD_EUR } from '@pvp/shared';
import { RatingControl } from '../ratings/RatingControl.js';
import { HighValueDialog } from '../eggs/EasterEggs.js';
import { useRatingsMap } from '../ratings/hooks.js';
import {
  formatCurrency,
  formatDate,
  formatText,
  formatComuneProvincia,
  formatNumeroAnno,
  formatTimestampDate,
  NOT_AVAILABLE,
} from '../dashboard/DataTable/formatting.js';
import { OmiFacts } from '../dashboard/OmiFacts.js';
import { ProceduraCollegata } from '../procedure/ProceduraCollegata.js';
import type { ListingSearch } from '../dashboard/urlState.js';
import { RelatedLots } from './RelatedLots.js';
import { DocumentiPanel } from './DocumentiPanel.js';
import { AstePrecedentiPanel } from './AstePrecedentiPanel.js';
import { NotarilePanel } from './NotarilePanel.js';
import { EnteMoralePanel } from './EnteMoralePanel.js';

export function DettagliTab({
  detail,
  area,
  search,
}: {
  detail: ListingDetail;
  area: AreaSlug;
  search: ListingSearch;
}) {
  const { t } = useTranslation('workspace');
  const ratings = useRatingsMap();
  const rating = ratings.get(detail.id) ?? detail.rating?.value ?? null;
  const [showHighValue, setShowHighValue] = useState(false);
  // A property of entimorali.it (DOMAIN_RULES.md §2.3): a body's private
  // sale, no procedure; its price is an estimate, its date the offers'
  // deadline, and the site publishes none of its own.
  const enteMorale = detail.ente_morale;
  const senzaTribunale =
    (detail.notarile != null || enteMorale != null) &&
    detail.tribunale == null &&
    detail.numero == null &&
    detail.anno == null;
  const isHighValue =
    detail.valore_richiesto != null && detail.valore_richiesto > HIGH_VALUE_THRESHOLD_EUR;

  return (
    <div className="workspace-dettagli">
      <div className="workspace-rating">
        <span className="ui-micro-label">{t('dashboard:rating.groupLabel')}</span>
        <RatingControl
          listingId={detail.id}
          value={rating}
          // Gli altri lotti della stessa procedura, quando ce ne sono: e' qui
          // che si valuta con i fatti sotto gli occhi, quindi e' qui che ha
          // senso offrire di valutarli tutti.
          altriLottiProcedura={detail.blocco?.siblings.map((s) => s.id)}
        />
      </div>

      <dl className="workspace-facts">
        <div>
          <dt>{t('details.tipoBene')}</dt>
          <dd>{formatText(detail.tipo_bene)}</dd>
        </div>
        {enteMorale ? null : (
          <div>
            <dt>{t('details.tipoProcedura')}</dt>
            <dd>{formatText(detail.tipo_procedura)}</dd>
          </div>
        )}
        {/* A public body's notice has no court nor procedure number: its
            «Avviso notarile» panel names the seller instead. */}
        {senzaTribunale ? null : (
          <>
            <div>
              <dt>{t('details.numeroAnno')}</dt>
              <dd>{formatNumeroAnno(detail.numero, detail.anno)}</dd>
            </div>
            <div>
              <dt>{t('details.tribunale')}</dt>
              <dd>{formatText(detail.tribunale)}</dd>
            </div>
          </>
        )}
        <div>
          <dt>{t('details.comuneProvincia')}</dt>
          <dd>{formatComuneProvincia(detail.comune, detail.provincia)}</dd>
        </div>
        {/* A notice and an entimorali.it property show the street in their
            own panel, next to the other facts of the sale. */}
        {detail.indirizzo != null && detail.notarile == null && detail.ente_morale == null ? (
          <div>
            <dt>{t('details.indirizzo')}</dt>
            <dd>{detail.indirizzo}</dd>
          </div>
        ) : null}
        <div>
          <dt>{t('details.regione')}</dt>
          <dd>{formatText(detail.regione)}</dd>
        </div>
        <div>
          <dt>{enteMorale ? t('details.prezzoRiferimento') : t('details.valoreRichiesto')}</dt>
          <dd>{formatCurrency(detail.valore_richiesto)}</dd>
        </div>
        {detail.offerta_minima != null && detail.offerta_minima > 0 ? (
          <div>
            <dt>{t('details.offertaMinima')}</dt>
            <dd>{formatCurrency(detail.offerta_minima)}</dd>
          </div>
        ) : null}
        {enteMorale ? (
          <div>
            <dt>{t('details.inElencoDal')}</dt>
            <dd>{formatTimestampDate(detail.first_seen_at)}</dd>
          </div>
        ) : (
          <>
            <div>
              <dt>{t('details.dataPubblicazione')}</dt>
              <dd>{formatDate(detail.data_pubblicazione)}</dd>
            </div>
            <div>
              <dt>{t('details.dataVendita')}</dt>
              <dd>{formatDate(detail.data_vendita)}</dd>
            </div>
          </>
        )}
        {detail.scope !== 'corporate' ? (
          <div>
            <dt>{t('details.disponibilita')}</dt>
            <dd>{formatText(detail.disponibilita)}</dd>
          </div>
        ) : null}
      </dl>

      {detail.notarile ? (
        <NotarilePanel notarile={detail.notarile} area={area} search={search} />
      ) : null}

      {enteMorale ? <EnteMoralePanel enteMorale={enteMorale} /> : null}

      {/* Next to the price facts: how many times this lot has already gone
          unsold is part of reading its price. */}
      <AstePrecedentiPanel
        precedenti={detail.aste_precedenti}
        valoreRichiesto={detail.valore_richiesto}
        dataVendita={detail.data_vendita}
      />

      <div className="workspace-description">
        <h3>{t('details.descrizioneTitle')}</h3>
        <p className="workspace-description-text">
          {detail.descrizione.length > 0 ? detail.descrizione : NOT_AVAILABLE}
        </p>
      </div>

      <a
        href={detail.link}
        target="_blank"
        rel="noopener noreferrer"
        className="workspace-annuncio-link"
        onClick={(event) => {
          if (isHighValue) {
            event.preventDefault();
            setShowHighValue(true);
          }
        }}
      >
        {detail.notarile
          ? t('details.goToAvviso')
          : enteMorale
            ? t('details.goToEnteMorale')
            : t('details.goToListing')}
        <ExternalLink aria-hidden="true" size={15} />
      </a>

      {isHighValue ? (
        <HighValueDialog
          open={showHighValue}
          onOpenChange={setShowHighValue}
          title={t('common:egg.highValue.title')}
          gifSrc="/eggs/asta-5m.gif"
          gifAlt={t('common:egg.highValue.gifAlt')}
          proceedLabel={t('common:egg.highValue.proceed')}
          cancelLabel={t('common:egg.highValue.cancel')}
          onProceed={() => window.open(detail.link, '_blank', 'noopener,noreferrer')}
        />
      ) : null}

      <DocumentiPanel allegati={detail.allegati} />

      {/* Sits directly under "Vai all'annuncio", ahead of related lots and
          the OMI panel: the debtor's identity is read as part of judging the
          listing itself, not as trailing context (owner's call). */}
      {/* One panel: the Fallco facts, and the same procedure in «Procedure
          concorsuali» — open its scheda in the app, or enter it. */}
      <ProceduraCollegata listingId={detail.id} fallco={detail.procedura_concorsuale} />

      {detail.blocco ? <RelatedLots blocco={detail.blocco} area={area} search={search} /> : null}

      {detail.omi ? (
        <div className="omi-panel" role="status">
          <h3 className="omi-panel-title">{t('dashboard:omi.title')}</h3>
          <OmiFacts data={detail.omi} />
        </div>
      ) : null}
    </div>
  );
}
