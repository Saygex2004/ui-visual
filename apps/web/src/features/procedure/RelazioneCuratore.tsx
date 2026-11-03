// "Relazione del curatore" in a procedure's scheda (DOMAIN_RULES.md §15): the
// newest act with the configured code (A15, "Altro documento") the company
// filed with the Registro Imprese, read through InfoCamere. Two paid steps,
// each confirmed: the lookup shows the filing date, and only then the operator
// decides to pay for the PDF. A PDF already paid for opens for free, and only
// through the API behind the session. Hidden while the feature is off.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Search } from 'lucide-react';
import type { RelazioneCuratoreView } from '@pvp/shared';

type DocumentoVisto = RelazioneCuratoreView['documenti'][number];
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { formatDate, formatTimestamp } from '../dashboard/DataTable/formatting.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { urlPdfRelazione } from './api.js';
import { useCercaRelazione, useRelazione, useRichiediRelazione } from './hooks.js';

type Conferma = { tipo: 'ricerca' } | { tipo: 'documento'; kdoc: string } | null;

function ApriPdf({ id, doc }: { id: string; doc: DocumentoVisto }) {
  const { t } = useTranslation('procedure');
  return (
    <a
      className="ui-button ui-button-tinted ui-button-small procedure-relazione-pdf"
      href={urlPdfRelazione(id, doc.kdoc)}
      target="_blank"
      rel="noopener noreferrer"
    >
      <FileText aria-hidden="true" size={14} />
      {t('relazioneCuratore.apri', { data: formatDate(doc.atto.data_deposito) })}
    </a>
  );
}

function Stato({
  id,
  r,
  onScarica,
  pending,
}: {
  id: string;
  r: RelazioneCuratoreView;
  onScarica: (kdoc: string) => void;
  pending: boolean;
}) {
  const { t } = useTranslation('procedure');
  const atto = r.ricerca?.atto ?? null;
  if (!atto) return null;
  const doc = r.documenti.find((d) => d.kdoc === atto.kdoc);
  if (doc?.stato === 'pronto') return <ApriPdf id={id} doc={doc} />;
  if (doc?.stato === 'in_preparazione') {
    return (
      <p className="procedure-relazione-attesa" role="status">
        {t('relazioneCuratore.inPreparazione', {
          data: formatTimestamp(doc.richiesto_at),
          nome: doc.richiesto_by_nome ?? '—',
        })}
      </p>
    );
  }
  return (
    <div className="procedure-relazione-azioni">
      {doc?.stato === 'errore' ? (
        <StatusDisplay variant="error" message={t('relazioneCuratore.erroreDocumento')} />
      ) : null}
      <Button
        severity="tinted"
        size="small"
        disabled={pending || r.in_corso}
        onClick={() => onScarica(atto.kdoc)}
      >
        <FileText aria-hidden="true" size={14} />
        {t('relazioneCuratore.scarica')}
      </Button>
    </div>
  );
}

export function RelazioneCuratore({ proceduraId }: { proceduraId: string }) {
  const { t } = useTranslation('procedure');
  const query = useRelazione(proceduraId);
  const cerca = useCercaRelazione(proceduraId);
  const richiedi = useRichiediRelazione(proceduraId);
  const [conferma, setConferma] = useState<Conferma>(null);
  const [errore, setErrore] = useState<string | null>(null);

  const r = query.data?.relazione;
  if (!r?.abilitata) return null;

  const pending = cerca.isPending || richiedi.isPending;
  const atto = r.ricerca?.atto ?? null;
  const precedenti = r.documenti.filter((d) => d.stato === 'pronto' && d.kdoc !== atto?.kdoc);

  function esegui() {
    const c = conferma;
    setConferma(null);
    setErrore(null);
    if (!c) return;
    const onError = (err: unknown) =>
      setErrore(translateApiError(t, err, t('relazioneCuratore.erroreGenerico')));
    if (c.tipo === 'ricerca') cerca.mutate(undefined, { onError });
    else richiedi.mutate(c.kdoc, { onError });
  }

  return (
    <div className="procedure-relazione">
      <h3 className="procedure-section-title">{t('relazioneCuratore.title')}</h3>

      {r.ricerca ? (
        <div className="procedure-relazione-esito">
          <p className="procedure-relazione-atto">
            {atto
              ? t('relazioneCuratore.ultimoAtto', {
                  codice: r.cod_atto,
                  descrizione: atto.descrizione ?? t('relazioneCuratore.senzaDescrizione'),
                  data: formatDate(atto.data_deposito ?? atto.data_atto),
                })
              : t('relazioneCuratore.nessunAtto', { codice: r.cod_atto })}
          </p>
          {atto && r.ricerca.totale > 1 ? (
            <p className="procedure-relazione-meta">
              {t('relazioneCuratore.altriAtti', { count: r.ricerca.totale - 1 })}
            </p>
          ) : null}
          <p className="procedure-relazione-meta">
            {t('relazioneCuratore.verificato', {
              data: formatTimestamp(r.ricerca.at),
              nome: r.ricerca.by_nome ?? '—',
            })}
          </p>
        </div>
      ) : null}

      <Stato
        id={proceduraId}
        r={r}
        pending={pending}
        onScarica={(kdoc) => setConferma({ tipo: 'documento', kdoc })}
      />

      {r.identificativo ? (
        <Button
          severity="secondary"
          size="small"
          className="procedure-relazione-cerca"
          disabled={pending || r.in_corso}
          onClick={() => setConferma({ tipo: 'ricerca' })}
        >
          <Search aria-hidden="true" size={14} />
          {r.ricerca ? t('relazioneCuratore.cercaDiNuovo') : t('relazioneCuratore.cerca')}
        </Button>
      ) : (
        <p className="procedure-relazione-meta">{t('relazioneCuratore.senzaIdentificativo')}</p>
      )}

      {pending || r.in_corso ? (
        <p className="procedure-relazione-meta" role="status">
          {t('relazioneCuratore.inCorso')}
        </p>
      ) : null}
      {errore ? <StatusDisplay variant="error" message={errore} /> : null}

      {precedenti.length > 0 ? (
        <div className="procedure-relazione-precedenti">
          <span className="ui-micro-label">{t('relazioneCuratore.precedenti')}</span>
          {precedenti.map((d) => (
            <ApriPdf key={d.kdoc} id={proceduraId} doc={d} />
          ))}
        </div>
      ) : null}

      <ConfirmDialog
        open={conferma !== null}
        title={
          conferma?.tipo === 'documento'
            ? t('relazioneCuratore.confermaDocumento.title')
            : t('relazioneCuratore.confermaRicerca.title')
        }
        description={
          conferma?.tipo === 'documento'
            ? t('relazioneCuratore.confermaDocumento.description', {
                data: formatDate(atto?.data_deposito ?? atto?.data_atto ?? null),
              })
            : t('relazioneCuratore.confermaRicerca.description', { codice: r.cod_atto })
        }
        confirmLabel={
          conferma?.tipo === 'documento'
            ? t('relazioneCuratore.confermaDocumento.confirm')
            : t('relazioneCuratore.confermaRicerca.confirm')
        }
        cancelLabel={t('relazioneCuratore.annulla')}
        onConfirm={esegui}
        onOpenChange={(open) => {
          if (!open) setConferma(null);
        }}
      />
    </div>
  );
}
