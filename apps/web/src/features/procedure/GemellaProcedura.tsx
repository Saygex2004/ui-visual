// One procedure listed twice — entered by hand, and found on Fallco
// (DOMAIN_RULES.md §13). On the hand entry: what Fallco has, and «Riconcilia
// con Fallco» for an administrator, after a confirmation saying what moves.
// On the Fallco procedure: a pointer to the hand entry, where it is done.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GitMerge } from 'lucide-react';
import type { ProceduraDetail } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { useMe } from '../auth/hooks.js';
import { ProceduraConcorsualeFacts } from '../dashboard/ProceduraConcorsualeFacts.js';
import { useRiconciliaProcedura } from './hooks.js';

export interface GemellaProceduraProps {
  dettaglio: ProceduraDetail;
  onApri: (id: string) => void;
}

export function GemellaProcedura({ dettaglio, onApri }: GemellaProceduraProps) {
  const { t } = useTranslation('procedure');
  const isAdmin = useMe().data?.user.role === 'admin';
  const { procedura, gemella } = dettaglio;
  const riconcilia = useRiconciliaProcedura(procedura.id);
  const [conferma, setConferma] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  if (!gemella) return null;

  if (procedura.fonte === 'fallco') {
    return (
      <div className="procedura-panel procedura-gemella" role="status">
        <h3 className="procedura-panel-title">{t('gemella.fallcoTitolo')}</h3>
        <p className="procedura-gemella-testo">
          {t('gemella.fallcoTesto', { nome: gemella.nome })}
        </p>
        <div className="procedura-panel-azioni">
          <Button severity="secondary" size="small" onClick={() => onApri(gemella.id)}>
            {t('gemella.apriMano')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="procedura-panel procedura-gemella" role="status">
      <h3 className="procedura-panel-title">
        {gemella.rimossa ? t('gemella.manoRimossaTitolo') : t('gemella.manoTitolo')}
      </h3>
      <p className="procedura-gemella-testo">
        {gemella.rimossa ? t('gemella.manoRimossaTesto') : t('gemella.manoTesto')}
      </p>
      {gemella.fallco ? (
        <ProceduraConcorsualeFacts
          data={gemella.fallco}
          azioni={
            <>
              {isAdmin ? (
                <Button
                  size="small"
                  disabled={riconcilia.isPending}
                  onClick={() => {
                    setErrore(null);
                    setConferma(true);
                  }}
                >
                  <GitMerge aria-hidden="true" size={14} />
                  {t('gemella.riconcilia')}
                </Button>
              ) : null}
              {gemella.rimossa ? null : (
                <Button severity="secondary" size="small" onClick={() => onApri(gemella.id)}>
                  {t('gemella.apriFallco')}
                </Button>
              )}
            </>
          }
        />
      ) : null}
      {isAdmin ? null : <p className="procedura-gemella-testo">{t('gemella.soloAdmin')}</p>}
      {errore ? <StatusDisplay variant="error" message={errore} /> : null}
      <ConfirmDialog
        open={conferma}
        onOpenChange={setConferma}
        title={t('gemella.confermaTitolo')}
        description={t('gemella.confermaTesto')}
        confirmLabel={t('gemella.confermaOk')}
        cancelLabel={t('actions.cancel')}
        onConfirm={() =>
          riconcilia.mutate(undefined, {
            onSuccess: (res) => onApri(res.dettaglio.procedura.id),
            onError: (err) => setErrore(translateApiError(t, err, t('gemella.errore'))),
          })
        }
      />
    </div>
  );
}
