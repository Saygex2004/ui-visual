// Administration — the weekly Slack digest (UI §8.6, DOMAIN_RULES.md §18).
// The closed week's two messages, Immobili and Crediti, exactly as they would
// go out on Monday at 09:00: the lots section by section, each with «Togli»
// (the next one moves up), the lots taken out with «Rimetti», the Slack text
// itself, and the approval without which the message does not go out.
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { SlackLotto, SlackMessaggio, TipoSettimanale } from '@pvp/shared';
import type { QualeSettimana } from './api.js';
import { Badge, type BadgeVariant } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { TabsList, TabsPanel, TabsRoot, TabsTab } from '../../components/Tabs.js';
import { translateApiError, translateLoadError } from '../../lib/translateApiError.js';
import { formatCurrency, formatDate, formatTimestamp } from '../dashboard/DataTable/formatting.js';
import {
  useAnnullaSlack,
  useApprovaSlack,
  useEscludiLottoSlack,
  useInviaSlack,
  useSlackSettimana,
} from './hooks.js';
import './admin.css';

const EMOJI_SEZIONE: Record<string, string> = {
  grandi_citta: '🏙️',
  occupati: '🔑',
  crediti: '💳',
  partecipazioni: '📊',
  marchi_brevetti: '💡',
};

const VARIANTE_STATO: Record<SlackMessaggio['stato'], BadgeVariant> = {
  da_approvare: 'warning',
  approvato: 'accent',
  in_invio: 'accent',
  inviato: 'success',
  errore: 'danger',
};

function RigaLotto({
  lotto,
  n,
  azione,
}: {
  lotto: SlackLotto;
  n: number | null;
  azione: ReactNode;
}) {
  const { t } = useTranslation('admin');
  // As Slack writes it: «Roma», not «Roma (Roma)».
  const dove =
    lotto.comune && lotto.provincia && lotto.comune.toLowerCase() !== lotto.provincia.toLowerCase()
      ? `${lotto.comune} (${lotto.provincia})`
      : (lotto.comune ?? lotto.provincia);
  return (
    <li className={`admin-slack-lotto${lotto.archiviato ? ' admin-slack-lotto-ritirato' : ''}`}>
      {/* Always there, empty for a lot taken out: the columns line up. */}
      <span className="admin-slack-n">{n !== null ? `${n}.` : ''}</span>
      <div className="admin-slack-lotto-corpo">
        <p className="admin-slack-lotto-titolo">
          <strong>{lotto.tipo_bene ?? t('slack.lotto')}</strong>
          {dove ? ` · ${dove}` : null}
        </p>
        <p className="admin-slack-lotto-fatti">
          <span>{formatCurrency(lotto.valore_richiesto)}</span>
          {lotto.data_vendita ? (
            <span>
              {lotto.esperimento >= 2
                ? t('slack.astaN', { n: lotto.esperimento, data: formatDate(lotto.data_vendita) })
                : t('slack.asta', { data: formatDate(lotto.data_vendita) })}
              {lotto.ribasso != null && lotto.ribasso > 0
                ? t('slack.ribasso', { pct: Math.round(lotto.ribasso * 100) })
                : null}
            </span>
          ) : null}
          {lotto.disponibilita ? <span>{lotto.disponibilita}</span> : null}
          {lotto.tipo_procedura ? <span>{lotto.tipo_procedura}</span> : null}
          {lotto.tribunale ? <span>{lotto.tribunale}</span> : null}
          {lotto.archiviato ? <Badge variant="neutral">{t('slack.ritirato')}</Badge> : null}
        </p>
        <p className="admin-slack-lotto-link">
          <a href={`/aste/${lotto.area}/lotto/${lotto.id}`} target="_blank" rel="noreferrer">
            {t('slack.scheda')}
          </a>
          <a href={lotto.link} target="_blank" rel="noopener noreferrer">
            {t('slack.pvp')}
          </a>
        </p>
      </div>
      <div className="admin-slack-lotto-azione">{azione}</div>
    </li>
  );
}

function Messaggio({
  m,
  quale,
  invioPrevisto,
}: {
  m: SlackMessaggio;
  quale: QualeSettimana;
  invioPrevisto: string;
}) {
  const { t } = useTranslation('admin');
  const escludi = useEscludiLottoSlack();
  const approva = useApprovaSlack();
  const annulla = useAnnullaSlack();
  const invia = useInviaSlack();
  const [errore, setErrore] = useState<string | null>(null);
  const occupato = escludi.isPending || approva.isPending || annulla.isPending || invia.isPending;
  const chiuso = m.stato === 'in_invio' || m.stato === 'inviato';
  // The closed week after its Monday 09:00: approving sends it at once.
  const tardi = quale === 'chiusa' && Date.now() >= Date.parse(invioPrevisto);

  const quando = <T,>(p: Promise<T>) => {
    setErrore(null);
    p.catch((err: unknown) => setErrore(translateApiError(t, err, t('slack.azioneErrore'))));
  };
  const togli = (id: string, fuori: boolean) =>
    quando(escludi.mutateAsync({ quale, tipo: m.tipo, id, fuori }));

  const stato = (() => {
    switch (m.stato) {
      case 'approvato':
        return t('slack.approvatoDa', {
          nome: m.approvato_by_nome ?? '',
          quando: formatTimestamp(m.approvato_at),
        });
      case 'inviato':
        return t('slack.inviatoIl', { quando: formatTimestamp(m.inviato_at) });
      case 'errore':
        return t('slack.erroreSlack', { errore: m.errore ?? '' });
      case 'in_invio':
        return t('slack.inInvioNota');
      default:
        return tardi ? t('slack.tardiNota') : t('slack.daApprovareNota');
    }
  })();

  return (
    <div className="admin-slack-messaggio">
      <div className="admin-slack-stato" role="status">
        <Badge variant={VARIANTE_STATO[m.stato]}>{t(`slack.stato.${m.stato}`)}</Badge>
        <p className="admin-note admin-note-emphasis">{stato}</p>
        <div className="admin-row-actions">
          {m.stato === 'da_approvare' ? (
            <Button
              severity="brand"
              disabled={occupato}
              onClick={() => quando(approva.mutateAsync({ quale, tipo: m.tipo }))}
            >
              {tardi ? t('slack.approvaEInvia') : t('slack.approva')}
            </Button>
          ) : null}
          {m.puo_inviare ? (
            <Button
              severity="brand"
              disabled={occupato}
              onClick={() => quando(invia.mutateAsync({ quale, tipo: m.tipo }))}
            >
              {t('slack.inviaOra')}
            </Button>
          ) : null}
          {m.stato === 'approvato' || m.stato === 'errore' ? (
            <Button
              severity="secondary"
              disabled={occupato}
              onClick={() => quando(annulla.mutateAsync({ quale, tipo: m.tipo }))}
            >
              {t('slack.annulla')}
            </Button>
          ) : null}
        </div>
      </div>
      {errore ? <StatusDisplay variant="error" message={errore} /> : null}
      {!chiuso ? <p className="admin-note">{t('slack.toltaNota')}</p> : null}

      {m.sezioni.length === 0 ? <p className="admin-note">{t('slack.vuoto')}</p> : null}
      {m.sezioni.map((s) => (
        <section key={s.chiave} className="admin-slack-sezione" aria-label={s.titolo}>
          <h2 className="admin-sub-title">
            <span aria-hidden="true">{EMOJI_SEZIONE[s.chiave] ?? '•'} </span>
            {s.titolo}
          </h2>
          <ol className="admin-slack-lotti">
            {s.lotti.map((l, i) => (
              <RigaLotto
                key={l.id}
                lotto={l}
                n={i + 1}
                azione={
                  chiuso ? null : (
                    <Button
                      severity="ghost"
                      size="small"
                      disabled={occupato}
                      aria-label={t('slack.togliNamed', { nome: l.tipo_bene ?? l.id })}
                      onClick={() => togli(l.id, true)}
                    >
                      {t('slack.togli')}
                    </Button>
                  )
                }
              />
            ))}
          </ol>
          {s.altri > 0 ? (
            <p className="admin-note">{t('slack.altri', { count: s.altri })}</p>
          ) : null}
        </section>
      ))}

      {m.esclusi.length > 0 ? (
        <section className="admin-slack-sezione" aria-label={t('slack.esclusiTitolo')}>
          <h2 className="admin-sub-title">{t('slack.esclusiTitolo')}</h2>
          <ul className="admin-slack-lotti">
            {m.esclusi.map((l) => (
              <RigaLotto
                key={l.id}
                lotto={l}
                n={null}
                azione={
                  chiuso ? null : (
                    <Button
                      severity="tinted"
                      size="small"
                      disabled={occupato}
                      aria-label={t('slack.rimettiNamed', { nome: l.tipo_bene ?? l.id })}
                      onClick={() => togli(l.id, false)}
                    >
                      {t('slack.rimetti')}
                    </Button>
                  )
                }
              />
            ))}
          </ul>
        </section>
      ) : null}

      <details className="admin-slack-testo">
        <summary>{t('slack.testoSlack', { count: m.testo.length })}</summary>
        {m.testo.map((testo, i) => (
          <pre key={i}>{testo}</pre>
        ))}
      </details>
    </div>
  );
}

export function SlackSettimanaleScreen() {
  const { t } = useTranslation('admin');
  const [quale, setQuale] = useState<QualeSettimana>('chiusa');
  const { data, isLoading, isError, error } = useSlackSettimana(quale);
  // Both weeks' dates for the chooser, from either answer.
  const chiusa = useSlackSettimana('chiusa').data;
  const corrente = useSlackSettimana('corrente').data;
  const [tab, setTab] = useState<TipoSettimanale>('immobili');

  return (
    <div className="admin-screen">
      <h1>{t('slack.title')}</h1>
      <div className="admin-slack-quale" role="group" aria-label={t('slack.quale.label')}>
        {(['chiusa', 'corrente'] as const).map((q) => {
          const w = q === 'chiusa' ? chiusa : corrente;
          return (
            <button
              key={q}
              type="button"
              className="admin-slack-quale-opzione"
              aria-pressed={quale === q}
              onClick={() => setQuale(q)}
            >
              {w
                ? t(`slack.quale.${q}`, { dal: formatDate(w.dal), al: formatDate(w.al) })
                : t(`slack.quale.${q}`, { dal: '…', al: '…' })}
            </button>
          );
        })}
      </div>
      {isLoading ? <StatusDisplay variant="loading" message={t('slack.loading')} /> : null}
      {isError ? (
        <StatusDisplay variant="error" message={translateLoadError(t, error, 'slack.loadError')} />
      ) : null}
      {data ? (
        <>
          <div className="admin-slack-intro">
            <p className="admin-note admin-note-emphasis">
              {t('slack.settimana', { dal: formatDate(data.dal), al: formatDate(data.al) })}
            </p>
            <p className="admin-note">
              {data.in_corso
                ? t('slack.invioInCorso')
                : t('slack.invio', { quando: formatTimestamp(data.invio_previsto) })}
            </p>
          </div>
          <TabsRoot value={tab} onValueChange={(v) => setTab(v as TipoSettimanale)}>
            <TabsList className="ui-tabs-list admin-calendar-tabs">
              {data.messaggi.map((m) => (
                <TabsTab key={m.tipo} value={m.tipo} className="ui-tab">
                  {t(`slack.tab.${m.tipo}`)}{' '}
                  <Badge variant={VARIANTE_STATO[m.stato]}>{t(`slack.stato.${m.stato}`)}</Badge>
                </TabsTab>
              ))}
            </TabsList>
            {data.messaggi.map((m) => (
              <TabsPanel key={m.tipo} value={m.tipo}>
                <Messaggio m={m} quale={quale} invioPrevisto={data.invio_previsto} />
              </TabsPanel>
            ))}
          </TabsRoot>
        </>
      ) : null}
    </div>
  );
}
