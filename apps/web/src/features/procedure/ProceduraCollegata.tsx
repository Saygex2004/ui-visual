// In a lot's scheda (cluster immobili, cluster crediti): the lot's procedure
// in «Procedure concorsuali» (DOMAIN_RULES.md §13). Listed → a button to its
// scheda. Not listed but the lot names one (kind, court, number, year) → the
// form to enter it, filled in from the lot, then its scheda. An esecuzione,
// or a lot missing a part, shows nothing; so does an account without the
// view.
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Plus } from 'lucide-react';
import { hasVista, type Bucket, type ProceduraOperatoreInput } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from '../../components/Dialog.js';
import { ApiError } from '../../lib/apiClient.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { useMe } from '../auth/hooks.js';
import { formatNumeroAnno } from '../dashboard/DataTable/formatting.js';
import { useCreateProcedura, useProceduraDelLotto } from './hooks.js';
import { ProceduraForm } from './ProceduraForm.js';
import { ValutazioneDot } from './Valutazione.js';
import './procedure.css';

export interface ProceduraCollegataProps {
  listingId: string;
  /** From the Fallco facts, when the lot has them: the form's suggestions. */
  nomeSuggerito?: string | null;
  codiceFiscaleSuggerito?: string | null;
}

export function ProceduraCollegata({
  listingId,
  nomeSuggerito,
  codiceFiscaleSuggerito,
}: ProceduraCollegataProps) {
  const { t } = useTranslation('procedure');
  const navigate = useNavigate();
  const me = useMe().data;
  const abilitata = me ? hasVista(me.user, 'procedure', me.viste_stati) : false;
  const { data } = useProceduraDelLotto(listingId, abilitata);
  const crea = useCreateProcedura();
  const [creando, setCreando] = useState(false);
  const [errore, setErrore] = useState<{ message: string; esistente?: string } | null>(null);

  if (!abilitata || !data || (!data.procedura && !data.proposta)) return null;

  function apri(id: string, tab?: Bucket) {
    void navigate({
      to: '/procedure',
      search: { ...(tab ? { tab } : {}), procedura: id, pannello: 'dettagli' },
    });
  }

  function inserisci(dati: ProceduraOperatoreInput) {
    setErrore(null);
    crea.mutate(dati, {
      onSuccess: (res) => {
        setCreando(false);
        const nuova = res.dettaglio.procedura;
        apri(nuova.id, nuova.bucket);
      },
      onError: (err) => {
        const esistente =
          err instanceof ApiError && typeof err.details.id === 'string'
            ? err.details.id
            : undefined;
        setErrore({ message: translateApiError(t, err, t('drawer.saveError')), esistente });
      },
    });
  }

  const p = data.procedura;
  return (
    <section className="procedura-panel procedura-collegata" aria-labelledby="procedura-collegata">
      <h3 id="procedura-collegata" className="procedura-panel-title">
        {t('collegamento.title')}
      </h3>
      {p ? (
        <>
          <p className="procedura-collegata-nome">
            <ValutazioneDot value={p.valutazione} />
            <strong>{p.nome}</strong>
          </p>
          <p className="procedura-collegata-dati">
            {[t(`tipo.${p.tipo}`), formatNumeroAnno(p.numero, p.anno), p.tribunale]
              .filter(Boolean)
              .join(' · ')}
            {p.valutazione ? ` · ${t(`valutazione.value.${p.valutazione}`)}` : ''}
          </p>
          <div className="procedura-collegata-azioni">
            <Button size="small" onClick={() => apri(p.id, p.bucket)}>
              {t('collegamento.apri')}
              <ArrowRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="procedura-collegata-dati">{t('collegamento.assente')}</p>
          <div className="procedura-collegata-azioni">
            <Button
              size="small"
              onClick={() => {
                setErrore(null);
                setCreando(true);
              }}
            >
              <Plus aria-hidden="true" size={14} />
              {t('collegamento.crea')}
            </Button>
          </div>
        </>
      )}

      {data.proposta ? (
        <DialogRoot open={creando} onOpenChange={setCreando}>
          <DialogPortal>
            <DialogOverlay className="procedure-window-backdrop" />
            <DialogContent className="procedure-window">
              <div className="procedure-window-header">
                <DialogTitle className="procedure-window-title">
                  {t('collegamento.creaTitolo')}
                </DialogTitle>
              </div>
              <div className="procedure-window-content">
                <p className="procedura-collegata-dati">{t('collegamento.creaTesto')}</p>
                {errore ? (
                  <div className="procedure-create-error">
                    <StatusDisplay variant="error" message={errore.message} />
                    {errore.esistente ? (
                      <Button
                        severity="secondary"
                        size="small"
                        onClick={() => {
                          setCreando(false);
                          apri(errore.esistente!);
                        }}
                      >
                        {t('errors.apriEsistente')}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                <ProceduraForm
                  nuova
                  iniziale={{
                    ...data.proposta,
                    nome: nomeSuggerito ?? '',
                    codice_fiscale: codiceFiscaleSuggerito ?? null,
                  }}
                  submitting={crea.isPending}
                  onSubmit={inserisci}
                  onCancel={() => setCreando(false)}
                />
              </div>
            </DialogContent>
          </DialogPortal>
        </DialogRoot>
      ) : null}
    </section>
  );
}
