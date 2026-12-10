// For administrators: the hand entries that are also on Fallco — listed twice
// until someone reconciles them from the entry's scheda (DOMAIN_RULES.md §13).
// A Fallco twin an administrator removed counts too: reconciling brings it
// back.
import { useTranslation } from 'react-i18next';
import type { ProceduraRow } from '@pvp/shared';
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
import { formatNumeroAnno } from '../dashboard/DataTable/formatting.js';

export interface DaRiconciliare {
  mano: ProceduraRow;
  /** The Fallco twin was removed by an administrator. */
  rimossa: boolean;
}

/** The hand entries with a twin on Fallco: listed ones from the rows, removed
 *  ones from the removed list. */
export function daRiconciliare(
  righe: readonly ProceduraRow[],
  rimosse: readonly { gemella: string | null }[],
): DaRiconciliare[] {
  const perId = new Map(righe.map((r) => [r.id, r]));
  const elenco: DaRiconciliare[] = righe
    .filter((r) => r.fonte === 'operatore' && r.gemella !== null)
    .map((mano) => ({ mano, rimossa: false }));
  for (const r of rimosse) {
    const mano = r.gemella ? perId.get(r.gemella) : undefined;
    if (mano && !elenco.some((e) => e.mano.id === mano.id)) elenco.push({ mano, rimossa: true });
  }
  return elenco;
}

export interface ProcedureDaRiconciliareProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  elenco: readonly DaRiconciliare[];
  onApri: (id: string) => void;
}

export function ProcedureDaRiconciliare({
  open,
  onOpenChange,
  elenco,
  onApri,
}: ProcedureDaRiconciliareProps) {
  const { t } = useTranslation('procedure');
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="procedure-window-backdrop" />
        <DialogContent className="procedure-window">
          <div className="procedure-window-header">
            <DialogTitle className="procedure-window-title">
              {t('daRiconciliare.title')}
            </DialogTitle>
          </div>
          <div className="procedure-window-content">
            <p className="procedure-rimosse-testo">{t('daRiconciliare.testo')}</p>
            {elenco.length === 0 ? (
              <StatusDisplay variant="empty" message={t('daRiconciliare.vuoto')} />
            ) : (
              <ul className="procedure-rimosse-lista">
                {elenco.map(({ mano, rimossa }) => (
                  <li key={mano.id} className="procedure-rimosse-voce">
                    <div className="procedure-rimosse-dati">
                      <span className="procedure-rimosse-nome">{mano.nome}</span>
                      <span className="procedure-rimosse-meta">
                        {[
                          t(`tipo.${mano.tipo}`),
                          formatNumeroAnno(mano.numero, mano.anno),
                          mano.tribunale,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {rimossa ? (
                        <span className="procedure-rimosse-meta">
                          {t('daRiconciliare.rimossa')}
                        </span>
                      ) : null}
                    </div>
                    <Button
                      severity="secondary"
                      size="small"
                      aria-label={t('daRiconciliare.apriNome', { nome: mano.nome })}
                      onClick={() => {
                        onOpenChange(false);
                        onApri(mano.id);
                      }}
                    >
                      {t('daRiconciliare.apriVoce')}
                    </Button>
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
