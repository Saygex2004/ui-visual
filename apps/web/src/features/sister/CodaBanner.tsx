// Where the bulk queue is (a file, or «Completa le ricerche»): the person in
// progress, how many are done, and how it ended — with why, when the SISTER
// service stopped it or InfoCamere was skipped. The page must stay open while
// it runs; it says so.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, X } from 'lucide-react';
import type { PersonaSisterRow } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { useCoda } from './hooks.js';

export function CodaBanner({ righe }: { righe: readonly PersonaSisterRow[] }) {
  const { t } = useTranslation('sister');
  const { stato, ferma } = useCoda();
  const [chiusa, setChiusa] = useState<number | null>(null);

  if (stato.esecuzione === 0 || (!stato.attiva && chiusa === stato.esecuzione)) return null;
  const corrente = righe.find((r) => r.id === stato.correnteId);
  const nome = corrente ? (corrente.nominativo ?? corrente.codice_fiscale) : null;

  return (
    <div
      className="sister-coda"
      data-stato={stato.attiva ? 'attiva' : stato.fermata ? 'fermata' : 'finita'}
      role="status"
    >
      <div className="sister-coda-testo">
        {stato.attiva ? (
          <>
            <strong>
              <RefreshCw aria-hidden="true" size={14} className="sister-spin" />
              {t('coda.inCorso', { fatte: stato.fatte, totale: stato.totale })}
            </strong>
            <span>
              {nome ? t('coda.ora', { nome }) : null} {t('coda.paginaAperta')}
            </span>
          </>
        ) : (
          <>
            <strong>
              {stato.fermata
                ? t('coda.fermata', { fatte: stato.fatte, totale: stato.totale })
                : stato.interrotta
                  ? t('coda.interrotta', { fatte: stato.fatte, totale: stato.totale })
                  : t('coda.finita', { totale: stato.totale })}
            </strong>
            {stato.errori > 0 ? <span>{t('coda.conErrori', { n: stato.errori })}</span> : null}
            {stato.fermata ? (
              <span>{translateApiError(t, stato.fermata, t('coda.erroreServizio'))}</span>
            ) : null}
          </>
        )}
        {stato.avvisoInfocamere ? (
          <span>
            {t('coda.infocamereSaltata')}{' '}
            {translateApiError(t, stato.avvisoInfocamere, t('partecipazioni.erroreGenerico'))}
          </span>
        ) : null}
      </div>
      {stato.attiva ? (
        <Button severity="secondary" size="small" disabled={stato.arresto} onClick={ferma}>
          {stato.arresto ? t('coda.siFerma') : t('coda.interrompi')}
        </Button>
      ) : (
        <Button
          severity="ghost"
          size="icon"
          aria-label={t('coda.chiudi')}
          onClick={() => setChiusa(stato.esecuzione)}
        >
          <X aria-hidden="true" size={16} />
        </Button>
      )}
    </div>
  );
}
