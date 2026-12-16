// In a lot's scheda (cluster immobili, cluster crediti): ONE panel,
// «Procedura concorsuale collegata» (DOMAIN_RULES.md §13). It holds the
// Fallco facts when the lot has them, and the same procedure in «Procedure
// concorsuali»: «Apri la scheda della procedura nell'app» — the first choice,
// a primary button — beside «Vai in procedura su Fallco», outlined. A
// procedure not listed in the app, but named by the lot (kind, court, number,
// year), is offered as «Crea in Procedure concorsuali»: the entry form,
// filled in from the lot, then its scheda. An account without the view sees
// the Fallco part only; an esecuzione, or a lot missing a part, nothing.
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Plus } from 'lucide-react';
import { hasVista, type PvpBucket as Bucket, type ProceduraOperatoreInput } from '@pvp/shared';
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
import {
  ProceduraConcorsualeFacts,
  type ProceduraConcorsualeFactsData,
} from '../dashboard/ProceduraConcorsualeFacts.js';
import { useCreateProcedura, useProceduraDelLotto } from './hooks.js';
import { ProceduraForm } from './ProceduraForm.js';
import './procedure.css';

export interface ProceduraCollegataProps {
  listingId: string;
  /** The Fallco facts the lot matched, if any. */
  fallco: ProceduraConcorsualeFactsData | null;
}

export function ProceduraCollegata({ listingId, fallco }: ProceduraCollegataProps) {
  const { t } = useTranslation('procedure');
  const navigate = useNavigate();
  const me = useMe().data;
  const abilitata = me ? hasVista(me.user, 'procedure', me.viste_stati) : false;
  const { data } = useProceduraDelLotto(listingId, abilitata);
  const crea = useCreateProcedura();
  const [creando, setCreando] = useState(false);
  const [errore, setErrore] = useState<{ message: string; esistente?: string } | null>(null);

  const procedura = abilitata ? (data?.procedura ?? null) : null;
  const proposta = abilitata && !procedura ? (data?.proposta ?? null) : null;
  if (!fallco && !procedura && !proposta) return null;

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

  // The app's action, ahead of Fallco's: the preferred one.
  const azioneApp = procedura ? (
    <Button size="small" onClick={() => apri(procedura.id, procedura.bucket)}>
      {t('collegamento.apri')}
      <ArrowRight aria-hidden="true" size={14} />
    </Button>
  ) : proposta ? (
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
  ) : null;

  return (
    <div className="procedura-panel procedura-collegata" role="status">
      <h3 className="procedura-panel-title">{t('dashboard:proceduraConcorsuale.title')}</h3>
      {fallco ? (
        <ProceduraConcorsualeFacts data={fallco} azioni={azioneApp} />
      ) : (
        <>
          {procedura ? (
            <>
              <p className="procedura-panel-nome">{procedura.nome}</p>
              <p className="procedura-panel-facts">
                {[
                  t(`tipo.${procedura.tipo}`),
                  formatNumeroAnno(procedura.numero, procedura.anno),
                  procedura.tribunale,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </>
          ) : (
            <p className="procedura-panel-facts">{t('collegamento.assente')}</p>
          )}
          <div className="procedura-panel-azioni">{azioneApp}</div>
        </>
      )}

      {proposta ? (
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
                <p className="procedura-panel-facts">{t('collegamento.creaTesto')}</p>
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
                    ...proposta,
                    nome: fallco?.nome ?? '',
                    codice_fiscale:
                      fallco?.debitore?.codice_fiscale ?? fallco?.debitore?.partita_iva ?? null,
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
    </div>
  );
}
