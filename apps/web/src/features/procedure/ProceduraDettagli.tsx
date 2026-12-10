// The scheda's Dettagli tab: verdict and report state (saved on change), the
// procedure's facts, what it sells and sold, and the questionnaire.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { Download, Pencil, Trash2 } from 'lucide-react';
import {
  STATI_RELAZIONE,
  hasVista,
  type LottoProcedura,
  type ProceduraDetail,
  type SchedaProceduraPatch,
  type StatoRelazione,
} from '@pvp/shared';
import { SelectField } from '../../components/SelectField.js';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { useMe } from '../auth/hooks.js';
import { ProceduraConcorsualeFacts } from '../dashboard/ProceduraConcorsualeFacts.js';
import {
  formatCurrency,
  formatDate,
  formatComuneProvincia,
  formatNumeroAnno,
  formatText,
} from '../dashboard/DataTable/formatting.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { usePatchScheda } from './hooks.js';
import { ripartisciLotti } from './procedureData.js';
import { todayIso } from '../dashboard/sessionArchive.js';
import { AstaIndicator } from '../dashboard/DataTable/AstaIndicator.js';
import { ValutazioneControl } from './Valutazione.js';
import { Questionario } from './Questionario.js';
import { RelazioneCuratore } from './RelazioneCuratore.js';
import { StatoRegistro } from './StatoRegistro.js';
import { CodiceFiscaleFallco } from './CodiceFiscaleFallco.js';
import { GemellaProcedura } from './GemellaProcedura.js';
import { csvProcedure } from './esporta.js';
import { useGruppiDi } from '../gruppi/hooks.js';
import { nomeFileCsv, scaricaCsv } from '../../lib/csv.js';

function Lotti({ titolo, lotti }: { titolo: string; lotti: readonly LottoProcedura[] }) {
  const { t } = useTranslation('procedure');
  const { data: me } = useMe();
  return (
    <div className="procedure-lotti">
      <h3 className="procedure-section-title">{titolo}</h3>
      <p className="procedure-lotti-risposta">
        {lotti.length > 0 ? t('lotti.si', { count: lotti.length }) : t('lotti.no')}
      </p>
      {lotti.length > 0 ? (
        <ul className="procedure-lotti-list">
          {lotti.map((l) => {
            const testo = (
              <>
                <span className="procedure-lotto-head">
                  <span className="procedure-lotto-tipo">{formatText(l.tipo_bene)}</span>
                  {/* Same marks as the lot's own row: "3ª asta · −44%" while
                      on sale, how it ended once archived (§14). */}
                  <AstaIndicator
                    esperimento={l.esperimento}
                    ribasso={l.ribasso}
                    codEsito={l.cod_esito}
                    riproposto={l.riproposto}
                    archived={l.cluster === 'archivio'}
                  />
                </span>
                <span className="procedure-lotto-meta">
                  {formatComuneProvincia(l.comune, l.provincia)}
                  {' · '}
                  {formatCurrency(l.valore_richiesto)}
                  {l.data_vendita
                    ? ` · ${t('lotti.dataVendita', { date: formatDate(l.data_vendita) })}`
                    : null}
                </span>
              </>
            );
            // The lot lives in its area; an account without that area would
            // just be bounced home, so it gets the facts without the link.
            const apribile = me ? hasVista(me.user, l.area, me.viste_stati) : false;
            return (
              <li key={l.id}>
                {apribile ? (
                  <Link
                    to="/aste/$area/lotto/$id"
                    params={{ area: l.area, id: l.id }}
                    search={{
                      cluster: l.cluster,
                      tab: l.bucket,
                      dir: 'asc',
                      pannello: 'dettagli',
                    }}
                    className="procedure-lotto-link"
                  >
                    {testo}
                  </Link>
                ) : (
                  <span className="procedure-lotto-link procedure-lotto-nolink">{testo}</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export interface ProceduraDettagliProps {
  dettaglio: ProceduraDetail;
  onEdit: () => void;
  onDelete: () => void;
  /** Opens another procedure's scheda (the twin, or where a reconciliation
   *  landed). */
  onApri: (id: string) => void;
}

export function ProceduraDettagli({ dettaglio, onEdit, onDelete, onApri }: ProceduraDettagliProps) {
  const { t } = useTranslation('procedure');
  const { procedura, scheda, fallco, operatore, utenti } = dettaglio;
  const [correggendo, setCorreggendo] = useState(false);
  const isAdmin = useMe().data?.user.role === 'admin';
  const patch = usePatchScheda(procedura.id);
  const [erroreRapido, setErroreRapido] = useState<string | null>(null);
  const [erroreQuestionario, setErroreQuestionario] = useState<string | null>(null);
  // Bumped when the questionnaire is saved, to restart the form from what was
  // stored. Not tied to the record's timestamp: changing the verdict must not
  // wipe half-typed answers below it.
  const [versione, setVersione] = useState(0);

  function salvaRapido(body: SchedaProceduraPatch) {
    setErroreRapido(null);
    patch.mutate(body, {
      onError: (err) => setErroreRapido(translateApiError(t, err, t('drawer.saveError'))),
    });
  }

  const lotti = ripartisciLotti(dettaglio.lotti_attivi, dettaglio.lotti_passati, todayIso());

  const nomeUtente = (id: string | null) =>
    id ? (utenti.find((u) => u.id === id)?.username ?? id) : null;
  const gruppiDi = useGruppiDi('/procedure');
  const gruppi = gruppiDi(procedura.id);

  // The scheda already holds everything the CSV row needs.
  function scarica() {
    scaricaCsv(
      nomeFileCsv('procedura', procedura.nome),
      csvProcedure(
        [
          {
            procedura,
            scheda,
            valutato_da_nomi: scheda.valutato_da.map((id) => nomeUtente(id) ?? id),
            stato_registro_verificato_by_nome: nomeUtente(scheda.stato_registro_verificato_by),
          },
        ],
        gruppiDi,
        t,
      ),
    );
  }

  return (
    <div className="workspace-dettagli procedure-dettagli">
      <GemellaProcedura dettaglio={dettaglio} onApri={onApri} />

      <div className="workspace-rating">
        <span className="ui-micro-label">{t('valutazione.label')}</span>
        <ValutazioneControl
          value={scheda.valutazione}
          pending={patch.isPending}
          onChange={(valutazione) => salvaRapido({ valutazione })}
        />
      </div>

      <SelectField
        label={t('relazione.label')}
        id="procedura-relazione"
        value={scheda.relazione ?? ''}
        disabled={patch.isPending}
        onChange={(e) =>
          salvaRapido({ relazione: (e.target.value || null) as StatoRelazione | null })
        }
      >
        <option value="">{t('relazione.nessuna')}</option>
        {STATI_RELAZIONE.map((v) => (
          <option key={v} value={v}>
            {t(`relazione.value.${v}`)}
          </option>
        ))}
      </SelectField>
      {erroreRapido ? <StatusDisplay variant="error" message={erroreRapido} /> : null}

      <RelazioneCuratore proceduraId={procedura.id} />

      <div>
        <h3 className="procedure-section-title">{t('dati.title')}</h3>
        <dl className="workspace-facts">
          <div>
            <dt>{t('dati.fonte')}</dt>
            <dd>{t(`fonte.${procedura.fonte}`)}</dd>
          </div>
          <div>
            <dt>{t('dati.tipo')}</dt>
            <dd>{t(`tipo.${procedura.tipo}`)}</dd>
          </div>
          <div>
            <dt>{t('dati.numeroAnno')}</dt>
            <dd>{formatNumeroAnno(procedura.numero, procedura.anno)}</dd>
          </div>
          <div>
            <dt>{t('dati.tribunale')}</dt>
            <dd>{formatText(procedura.tribunale)}</dd>
          </div>
          <div>
            <dt>{t('dati.codiceFiscale')}</dt>
            <dd>
              {formatText(procedura.codice_fiscale)}
              {procedura.codice_fiscale_corretto ? (
                <span className="procedure-cf-nota">
                  {dettaglio.codice_fiscale_fallco
                    ? t('dati.codiceFiscaleCorretto', { fallco: dettaglio.codice_fiscale_fallco })
                    : t('dati.codiceFiscaleCorrettoSenza')}
                </span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt>{t('dati.gruppi')}</dt>
            <dd>{gruppi.length > 0 ? gruppi.join(', ') : t('dati.nessunGruppo')}</dd>
          </div>
          {operatore ? (
            <div>
              <dt>{t('dati.inseritaDa')}</dt>
              <dd>{formatText(nomeUtente(operatore.created_by))}</dd>
            </div>
          ) : null}
        </dl>
        <div className="procedure-dati-actions">
          <Button severity="secondary" size="small" onClick={scarica}>
            <Download aria-hidden="true" size={14} />
            {t('csv.scarica')}
          </Button>
          {operatore ? (
            <>
              <Button severity="secondary" size="small" onClick={onEdit}>
                <Pencil aria-hidden="true" size={14} />
                {t('actions.edit')}
              </Button>
              <Button severity="secondary" size="small" onClick={onDelete}>
                <Trash2 aria-hidden="true" size={14} />
                {t('actions.delete')}
              </Button>
            </>
          ) : (
            <>
              {/* Of a Fallco procedure only the code is ours to correct. */}
              <Button
                severity="secondary"
                size="small"
                aria-expanded={correggendo}
                onClick={() => setCorreggendo(true)}
              >
                <Pencil aria-hidden="true" size={14} />
                {t('actions.codiceFiscale')}
              </Button>
              {isAdmin ? (
                // Hidden, not deleted, and only by an admin.
                <Button severity="secondary" size="small" onClick={onDelete}>
                  <Trash2 aria-hidden="true" size={14} />
                  {t('actions.remove')}
                </Button>
              ) : null}
            </>
          )}
        </div>
        {correggendo && !operatore ? (
          <CodiceFiscaleFallco
            proceduraId={procedura.id}
            attuale={procedura.codice_fiscale}
            corretto={procedura.codice_fiscale_corretto}
            fallco={dettaglio.codice_fiscale_fallco}
            onChiudi={() => setCorreggendo(false)}
          />
        ) : null}
      </div>

      <StatoRegistro dettaglio={dettaglio} />

      {fallco ? (
        <div className="procedura-panel" role="status">
          <h3 className="procedura-panel-title">{t('dati.fallcoTitle')}</h3>
          <ProceduraConcorsualeFacts data={fallco} />
        </div>
      ) : null}

      <Lotti titolo={t('lotti.vende')} lotti={lotti.vende} />
      <Lotti titolo={t('lotti.vendeva')} lotti={lotti.vendeva} />

      <Questionario
        key={versione}
        scheda={scheda}
        utenti={utenti}
        saving={patch.isPending}
        error={erroreQuestionario}
        onSave={(body) => {
          setErroreQuestionario(null);
          patch.mutate(body, {
            onSuccess: () => setVersione((v) => v + 1),
            onError: (err) =>
              setErroreQuestionario(translateApiError(t, err, t('drawer.saveError'))),
          });
        }}
      />
    </div>
  );
}
