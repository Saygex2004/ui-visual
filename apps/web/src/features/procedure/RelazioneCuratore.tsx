// "Relazione del curatore" in a procedure's scheda (DOMAIN_RULES.md §15). The
// procedure's reports, from two sources, in one list:
//   - fetched from the Registro Imprese through InfoCamere (two paid steps,
//     each confirmed: the lookup shows the filing date, then the PDF) — only
//     while the InfoCamere credentials are configured;
//   - uploaded by hand by an operator (a PDF with its date).
// Every report opens in the browser's viewer or is saved, named
// relazione_<procedura>_<data>.pdf, and only ever through the API behind the
// session.
import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Download, FileText, Search, Trash2, Upload } from 'lucide-react';
import type { RelazioneCuratoreView } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { Field } from '../../components/Field.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { TextInput } from '../../components/TextInput.js';
import { formatDate, formatTimestamp } from '../dashboard/DataTable/formatting.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { todayIso } from '../dashboard/sessionArchive.js';
import { urlPdfRelazione, type RifRelazione } from './api.js';
import {
  useCaricaRelazione,
  useCercaRelazione,
  useRelazione,
  useRichiediRelazione,
  useRimuoviRelazione,
} from './hooks.js';

type Conferma =
  | { tipo: 'ricerca' }
  | { tipo: 'documento'; kdoc: string }
  | { tipo: 'rimuovi'; id: string; data: string }
  | null;

/** One report of the list, whatever its source. */
interface Voce {
  chiave: string;
  rif: RifRelazione;
  /** The report's own date, which also names the saved file. */
  data: string | null;
  dettaglio: string;
  rimovibile: { id: string } | null;
}

function voci(r: RelazioneCuratoreView, t: TFunction): Voce[] {
  const daInfocamere: Voce[] = r.documenti
    .filter((d) => d.stato === 'pronto')
    .map((d) => ({
      chiave: `k-${d.kdoc}`,
      rif: { kdoc: d.kdoc },
      data: d.atto.data_atto ?? d.atto.data_deposito,
      dettaglio: t('relazioneCuratore.elenco.daInfocamere', {
        deposito: formatDate(d.atto.data_deposito),
      }),
      rimovibile: null,
    }));
  const caricate: Voce[] = r.caricate.map((c) => ({
    chiave: `c-${c.id}`,
    rif: { caricata: c.id },
    data: c.data_relazione,
    dettaglio: t('relazioneCuratore.elenco.caricata', {
      nome: c.caricata_by_nome ?? '—',
      quando: formatTimestamp(c.caricata_at),
    }),
    rimovibile: { id: c.id },
  }));
  return [...daInfocamere, ...caricate].sort((a, b) => (b.data ?? '').localeCompare(a.data ?? ''));
}

function Elenco({
  id,
  elenco,
  onRimuovi,
}: {
  id: string;
  elenco: Voce[];
  onRimuovi: (v: Voce) => void;
}) {
  const { t } = useTranslation('procedure');
  if (elenco.length === 0) {
    return <p className="procedure-relazione-meta">{t('relazioneCuratore.elenco.vuoto')}</p>;
  }
  return (
    <ul className="procedure-relazione-elenco">
      {elenco.map((v) => (
        <li key={v.chiave} className="procedure-relazione-voce">
          <span className="procedure-relazione-voce-testo">
            <FileText aria-hidden="true" size={14} />
            <span>
              <strong>{t('relazioneCuratore.elenco.del', { data: formatDate(v.data) })}</strong>
              <span className="procedure-relazione-meta">{v.dettaglio}</span>
            </span>
          </span>
          <span className="procedure-relazione-voce-azioni">
            <a
              className="ui-button ui-button-tinted ui-button-small"
              href={urlPdfRelazione(id, v.rif)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('relazioneCuratore.elenco.apri')}
            </a>
            <a
              className="ui-button ui-button-secondary ui-button-small"
              href={urlPdfRelazione(id, v.rif, true)}
              aria-label={t('relazioneCuratore.elenco.scaricaLabel', { data: formatDate(v.data) })}
            >
              <Download aria-hidden="true" size={14} />
              {t('relazioneCuratore.elenco.scarica')}
            </a>
            {v.rimovibile ? (
              <Button
                severity="ghost"
                size="small"
                aria-label={t('relazioneCuratore.elenco.rimuoviLabel', {
                  data: formatDate(v.data),
                })}
                onClick={() => onRimuovi(v)}
              >
                <Trash2 aria-hidden="true" size={14} />
              </Button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Carica({ id }: { id: string }) {
  const { t } = useTranslation('procedure');
  const carica = useCaricaRelazione(id);
  const [data, setData] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function invia(e: FormEvent) {
    e.preventDefault();
    if (!file || !data) return;
    setErrore(null);
    carica.mutate(
      { file, data },
      {
        onSuccess: () => {
          setFile(null);
          setData('');
          if (input.current) input.current.value = '';
        },
        onError: (err) =>
          setErrore(translateApiError(t, err, t('relazioneCuratore.carica.errore'))),
      },
    );
  }

  return (
    <form className="procedure-relazione-carica" onSubmit={invia}>
      <span className="ui-micro-label">{t('relazioneCuratore.carica.titolo')}</span>
      <div className="procedure-relazione-carica-campi">
        <Field label={t('relazioneCuratore.carica.file')} htmlFor={`relazione-file-${id}`}>
          <input
            ref={input}
            id={`relazione-file-${id}`}
            className="procedure-relazione-file"
            type="file"
            accept="application/pdf,.pdf"
            disabled={carica.isPending}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </Field>
        <Field label={t('relazioneCuratore.carica.data')} htmlFor={`relazione-data-${id}`}>
          <TextInput
            id={`relazione-data-${id}`}
            type="date"
            max={todayIso()}
            value={data}
            disabled={carica.isPending}
            onChange={(e) => setData(e.target.value)}
          />
        </Field>
        <Button type="submit" size="small" disabled={!file || !data || carica.isPending}>
          <Upload aria-hidden="true" size={14} />
          {carica.isPending
            ? t('relazioneCuratore.carica.inCorso')
            : t('relazioneCuratore.carica.invia')}
        </Button>
      </div>
      {errore ? <StatusDisplay variant="error" message={errore} /> : null}
    </form>
  );
}

function Infocamere({
  r,
  pending,
  onConferma,
}: {
  r: RelazioneCuratoreView;
  pending: boolean;
  onConferma: (c: NonNullable<Conferma>) => void;
}) {
  const { t } = useTranslation('procedure');
  const atto = r.ricerca?.atto ?? null;
  const doc = atto ? r.documenti.find((d) => d.kdoc === atto.kdoc) : undefined;
  return (
    <div className="procedure-relazione-infocamere">
      <span className="ui-micro-label">{t('relazioneCuratore.infocamere')}</span>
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

      {atto && doc?.stato === 'in_preparazione' ? (
        <p className="procedure-relazione-attesa" role="status">
          {t('relazioneCuratore.inPreparazione', {
            data: formatTimestamp(doc.richiesto_at),
            nome: doc.richiesto_by_nome ?? '—',
          })}
        </p>
      ) : atto && doc?.stato !== 'pronto' ? (
        <div className="procedure-relazione-azioni">
          {doc?.stato === 'errore' ? (
            <StatusDisplay variant="error" message={t('relazioneCuratore.erroreDocumento')} />
          ) : null}
          <Button
            severity="tinted"
            size="small"
            disabled={pending || r.in_corso}
            onClick={() => onConferma({ tipo: 'documento', kdoc: atto.kdoc })}
          >
            <FileText aria-hidden="true" size={14} />
            {t('relazioneCuratore.scarica')}
          </Button>
        </div>
      ) : null}

      {r.identificativo ? (
        <Button
          severity="secondary"
          size="small"
          className="procedure-relazione-cerca"
          disabled={pending || r.in_corso}
          onClick={() => onConferma({ tipo: 'ricerca' })}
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
    </div>
  );
}

export function RelazioneCuratore({ proceduraId }: { proceduraId: string }) {
  const { t } = useTranslation('procedure');
  const query = useRelazione(proceduraId);
  const cerca = useCercaRelazione(proceduraId);
  const richiedi = useRichiediRelazione(proceduraId);
  const rimuovi = useRimuoviRelazione(proceduraId);
  const [conferma, setConferma] = useState<Conferma>(null);
  const [errore, setErrore] = useState<string | null>(null);

  const r = query.data?.relazione;
  if (!r) return null;

  const pending = cerca.isPending || richiedi.isPending;
  const atto = r.ricerca?.atto ?? null;

  function esegui() {
    const c = conferma;
    setConferma(null);
    setErrore(null);
    if (!c) return;
    const onError = (err: unknown) =>
      setErrore(translateApiError(t, err, t('relazioneCuratore.erroreGenerico')));
    if (c.tipo === 'ricerca') cerca.mutate(undefined, { onError });
    else if (c.tipo === 'documento') richiedi.mutate(c.kdoc, { onError });
    else rimuovi.mutate(c.id, { onError });
  }

  const testoConferma =
    conferma?.tipo === 'documento'
      ? {
          title: t('relazioneCuratore.confermaDocumento.title'),
          description: t('relazioneCuratore.confermaDocumento.description', {
            data: formatDate(atto?.data_deposito ?? atto?.data_atto ?? null),
          }),
          confirm: t('relazioneCuratore.confermaDocumento.confirm'),
        }
      : conferma?.tipo === 'rimuovi'
        ? {
            title: t('relazioneCuratore.confermaRimuovi.title'),
            description: t('relazioneCuratore.confermaRimuovi.description', {
              data: formatDate(conferma.data),
            }),
            confirm: t('relazioneCuratore.confermaRimuovi.confirm'),
          }
        : {
            title: t('relazioneCuratore.confermaRicerca.title'),
            description: t('relazioneCuratore.confermaRicerca.description', {
              codice: r.cod_atto,
            }),
            confirm: t('relazioneCuratore.confermaRicerca.confirm'),
          };

  return (
    <div className="procedure-relazione">
      <h3 className="procedure-section-title">{t('relazioneCuratore.title')}</h3>

      <Elenco
        id={proceduraId}
        elenco={voci(r, t)}
        onRimuovi={(v) =>
          v.rimovibile && setConferma({ tipo: 'rimuovi', id: v.rimovibile.id, data: v.data ?? '' })
        }
      />

      <Carica id={proceduraId} />

      {r.abilitata ? <Infocamere r={r} pending={pending} onConferma={setConferma} /> : null}

      {errore ? <StatusDisplay variant="error" message={errore} /> : null}

      <ConfirmDialog
        open={conferma !== null}
        title={testoConferma.title}
        description={testoConferma.description}
        confirmLabel={testoConferma.confirm}
        cancelLabel={t('relazioneCuratore.annulla')}
        destructive={conferma?.tipo === 'rimuovi'}
        onConfirm={esegui}
        onOpenChange={(open) => {
          if (!open) setConferma(null);
        }}
      />
    </div>
  );
}
