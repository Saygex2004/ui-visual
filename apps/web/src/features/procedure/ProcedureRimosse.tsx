// For administrators: the Fallco procedures taken out of the view, latest
// first, each with who removed it and when, and the way back
// (DOMAIN_RULES.md §13). Putting one back restores all that was said about it
// — questionnaire, chat, history, reports — except its groups.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw } from 'lucide-react';
import type { ProcedureRimosseResponse } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from '../../components/Dialog.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { formatNumeroAnno, formatTimestamp } from '../dashboard/DataTable/formatting.js';
import { useRipristinaProcedura } from './hooks.js';

export interface ProcedureRimosseProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  procedure: ProcedureRimosseResponse['procedure'];
  /** Opens a procedure's scheda (the hand entry of a removed one). */
  onApri: (id: string) => void;
}

export function ProcedureRimosse({ open, onOpenChange, procedure, onApri }: ProcedureRimosseProps) {
  const { t } = useTranslation('procedure');
  const ripristina = useRipristinaProcedura();
  const [errore, setErrore] = useState<string | null>(null);

  function handleRipristina(id: string) {
    setErrore(null);
    ripristina.mutate(id, {
      onError: (err) => setErrore(translateApiError(t, err, t('rimosse.errore'))),
    });
  }

  return (
    <DialogRoot
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setErrore(null);
      }}
    >
      <DialogPortal>
        <DialogOverlay className="procedure-window-backdrop" />
        <DialogContent className="procedure-window">
          <div className="procedure-window-header">
            <DialogTitle className="procedure-window-title">{t('rimosse.title')}</DialogTitle>
          </div>
          <div className="procedure-window-content">
            <p className="procedure-rimosse-testo">{t('rimosse.testo')}</p>
            {errore ? <StatusDisplay variant="error" message={errore} /> : null}
            {procedure.length === 0 ? (
              <StatusDisplay variant="empty" message={t('rimosse.vuoto')} />
            ) : (
              <ul className="procedure-rimosse-lista">
                {procedure.map((p) => (
                  <li key={p.id} className="procedure-rimosse-voce">
                    <div className="procedure-rimosse-dati">
                      <span className="procedure-rimosse-nome">{p.nome}</span>
                      <span className="procedure-rimosse-meta">
                        {[t(`tipo.${p.tipo}`), formatNumeroAnno(p.numero, p.anno), p.tribunale]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      <span className="procedure-rimosse-meta">
                        {t('rimosse.da', {
                          nome: p.rimossa_by_nome,
                          data: formatTimestamp(p.rimossa_at),
                        })}
                      </span>
                    </div>
                    {p.gemella ? (
                      // Entered by hand meanwhile: putting it back would list
                      // it twice — reconciling the entry brings it back.
                      <div className="procedure-rimosse-gemella">
                        <span className="procedure-rimosse-meta">{t('rimosse.inseritaAMano')}</span>
                        <Button
                          severity="secondary"
                          size="small"
                          aria-label={t('rimosse.apriManoNome', { nome: p.nome })}
                          onClick={() => {
                            onOpenChange(false);
                            onApri(p.gemella!);
                          }}
                        >
                          {t('rimosse.apriMano')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        severity="secondary"
                        size="small"
                        disabled={ripristina.isPending}
                        aria-label={t('rimosse.ripristinaNome', { nome: p.nome })}
                        onClick={() => handleRipristina(p.id)}
                      >
                        <RotateCcw aria-hidden="true" size={14} />
                        {t('rimosse.ripristina')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="procedure-rimosse-chiudi">
              <DialogClose asChild>
                <Button severity="secondary">{t('rimosse.chiudi')}</Button>
              </DialogClose>
            </div>
          </div>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  );
}
