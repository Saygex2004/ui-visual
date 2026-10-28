// The procedure verdict: a five-option control for the scheda and a read-only
// glyph for the table. Same look as the listing rating (ratings.css) — the
// emoji voice the owner chose there — on its own scale, because a procedure is
// followed over time rather than bought once.
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { VALUTAZIONI_PROCEDURA, type ValutazioneProcedura } from '@pvp/shared';
import '../ratings/ratings.css';

export const EMOJI_VALUTAZIONE: Record<ValutazioneProcedura, string> = {
  ottimo_affare: '🚀',
  da_monitorare: '👀',
  in_chiusura: '⏳',
  da_evitare: '💩',
  impossibile: '🚫',
};

/** Display order: from "go" to "no", the way the eye scans a verdict. */
export const ORDINE_VALUTAZIONI: readonly ValutazioneProcedura[] = [
  'ottimo_affare',
  'da_monitorare',
  'in_chiusura',
  'da_evitare',
  'impossibile',
];

// Kept in step with the shared vocabulary: a value added there and not here
// would be unreachable from the control.
if (ORDINE_VALUTAZIONI.length !== VALUTAZIONI_PROCEDURA.length) {
  throw new Error('ORDINE_VALUTAZIONI is out of step with VALUTAZIONI_PROCEDURA');
}

export function ValutazioneDot({ value }: { value: ValutazioneProcedura | null }) {
  const { t } = useTranslation('procedure');
  const label = value == null ? t('valutazione.nessuna') : t(`valutazione.value.${value}`);
  return (
    <span className="rating-indicator" role="img" title={label} aria-label={label}>
      {value ? EMOJI_VALUTAZIONE[value] : null}
    </span>
  );
}

export function ValutazioneControl({
  value,
  pending,
  onChange,
}: {
  value: ValutazioneProcedura | null;
  pending: boolean;
  onChange: (next: ValutazioneProcedura | null) => void;
}) {
  const { t } = useTranslation('procedure');
  return (
    <div className="rating-control-field">
      <div
        className="rating-control procedure-valutazione"
        role="group"
        aria-label={t('valutazione.label')}
      >
        {ORDINE_VALUTAZIONI.map((option) => {
          const label = t(`valutazione.value.${option}`);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={value === option}
              className={`rating-option procedure-valutazione-option procedure-valutazione-${option}`}
              disabled={pending}
              // Clicking the active verdict clears it, as on a listing.
              onClick={() => onChange(value === option ? null : option)}
            >
              <span className="rating-dot" aria-hidden="true">
                {EMOJI_VALUTAZIONE[option]}
              </span>
              {label}
            </button>
          );
        })}
      </div>
      {value != null ? (
        <button
          type="button"
          className="rating-clear"
          disabled={pending}
          onClick={() => onChange(null)}
        >
          <X aria-hidden="true" size={14} />
          {t('valutazione.clear')}
        </button>
      ) : null}
    </div>
  );
}
