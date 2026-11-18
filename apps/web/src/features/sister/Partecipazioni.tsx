// "Partecipazioni in imprese" in a person's scheda (DOMAIN_RULES.md §16): the
// person's shares in companies, from the Registro Imprese through InfoCamere.
// A possibility, never automatic: two paid steps, each confirmed — the lookup
// (does the code hold shares anywhere? "nothing found" is an answer too),
// then the PDF, which InfoCamere prepares and the scheda keeps.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, FileText, Search } from 'lucide-react';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { formatTimestamp } from '../dashboard/DataTable/formatting.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { urlPdfPartecipazioni } from './api.js';
import { useCercaPartecipazioni, usePartecipazioni, useRichiediPartecipazioni } from './hooks.js';

type Conferma = 'ricerca' | 'documento' | null;

export function Partecipazioni({ personaId }: { personaId: string }) {
  const { t } = useTranslation('sister');
  const query = usePartecipazioni(personaId);
  const cerca = useCercaPartecipazioni(personaId);
  const richiedi = useRichiediPartecipazioni(personaId);
  const [conferma, setConferma] = useState<Conferma>(null);
  const [errore, setErrore] = useState<string | null>(null);

  const p = query.data?.partecipazioni;
  if (!p || !p.abilitata) return null;

  const occupato = cerca.isPending || richiedi.isPending || p.in_corso;
  const { ricerca, documento } = p;
  const pdfDaChiedere =
    ricerca?.esito === 'trovato' && (!documento || documento.stato === 'errore');

  function esegui() {
    const c = conferma;
    setConferma(null);
    setErrore(null);
    const onError = (err: unknown) =>
      setErrore(translateApiError(t, err, t('partecipazioni.erroreGenerico')));
    if (c === 'ricerca') cerca.mutate(undefined, { onError });
    else if (c === 'documento') richiedi.mutate(undefined, { onError });
  }

  return (
    <section className="sister-box" aria-labelledby="sister-partecipazioni-title">
      <h3 id="sister-partecipazioni-title" className="sister-section-title">
        {t('partecipazioni.title')}
      </h3>
      <p className="sister-meta">{t('partecipazioni.intro')}</p>

      {ricerca ? (
        <p className="sister-partecipazioni-esito" role="status">
          <strong>
            {ricerca.esito === 'nessun_risultato'
              ? t('partecipazioni.nessunRisultato')
              : ricerca.posizioni
                ? t('partecipazioni.trovate', { n: ricerca.posizioni })
                : t('partecipazioni.trovateSenzaNumero')}
          </strong>
          <span className="sister-meta">
            {t('partecipazioni.cercataIl', {
              quando: formatTimestamp(ricerca.at),
              chi: ricerca.by_nome ?? '—',
            })}
          </span>
        </p>
      ) : null}

      {documento?.stato === 'in_preparazione' ? (
        <p className="sister-avanzamento" role="status">
          {t('partecipazioni.inPreparazione', {
            quando: formatTimestamp(documento.richiesto_at),
            chi: documento.richiesto_by_nome ?? '—',
          })}
        </p>
      ) : null}

      {documento?.stato === 'pronto' ? (
        <div className="sister-partecipazioni-pdf">
          <span className="sister-partecipazioni-pdf-testo">
            <FileText aria-hidden="true" size={14} />
            {t('partecipazioni.pronta', {
              quando: documento.pronto_at ? formatTimestamp(documento.pronto_at) : '—',
            })}
          </span>
          <span className="sister-azioni">
            <a
              className="ui-button ui-button-tinted ui-button-small"
              href={urlPdfPartecipazioni(personaId)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('partecipazioni.apri')}
            </a>
            <a
              className="ui-button ui-button-secondary ui-button-small"
              href={urlPdfPartecipazioni(personaId, true)}
            >
              <Download aria-hidden="true" size={14} />
              {t('partecipazioni.scarica')}
            </a>
          </span>
        </div>
      ) : null}

      {documento?.stato === 'errore' ? (
        <StatusDisplay
          variant="error"
          message={
            documento.errore === 'nessun_risultato'
              ? t('partecipazioni.pdfNessunRisultato')
              : t('partecipazioni.pdfErrore')
          }
        />
      ) : null}

      {errore ? <StatusDisplay variant="error" message={errore} /> : null}

      <div className="sister-azioni">
        {pdfDaChiedere ? (
          <Button disabled={occupato} onClick={() => setConferma('documento')}>
            <FileText aria-hidden="true" size={15} />
            {t('partecipazioni.chiediPdf')}
          </Button>
        ) : null}
        <Button
          severity={ricerca ? 'secondary' : 'primary'}
          disabled={occupato}
          onClick={() => setConferma('ricerca')}
        >
          <Search aria-hidden="true" size={15} />
          {ricerca ? t('partecipazioni.cercaDiNuovo') : t('partecipazioni.cerca')}
        </Button>
      </div>
      {occupato ? (
        <p className="sister-meta" role="status">
          {t('partecipazioni.inCorso')}
        </p>
      ) : null}

      <ConfirmDialog
        open={conferma !== null}
        title={t(`partecipazioni.conferma.${conferma ?? 'ricerca'}.title`)}
        description={t(`partecipazioni.conferma.${conferma ?? 'ricerca'}.description`)}
        confirmLabel={t(`partecipazioni.conferma.${conferma ?? 'ricerca'}.confirm`)}
        cancelLabel={t('actions.cancel')}
        onConfirm={esegui}
        onOpenChange={(open) => {
          if (!open) setConferma(null);
        }}
      />
    </section>
  );
}
