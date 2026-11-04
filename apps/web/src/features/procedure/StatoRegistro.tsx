// "Stato al registro" in a procedure's scheda (DOMAIN_RULES.md §13): the
// procedure's status as read on the Ministry's public registry consultation.
// That page asks for a CAPTCHA, so the application never queries it: it guides
// the operator there with the data to type, and records what they read —
// stamped by the server with who checked and when.
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, ExternalLink } from 'lucide-react';
import {
  PST_CONSULTAZIONE_PUBBLICA_URL,
  STATI_REGISTRO,
  type ProceduraDetail,
  type StatoRegistro as Stato,
} from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { Field } from '../../components/Field.js';
import { SelectField } from '../../components/SelectField.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { TextInput } from '../../components/TextInput.js';
import { formatDate, formatTimestamp } from '../dashboard/DataTable/formatting.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { todayIso } from '../dashboard/sessionArchive.js';
import { usePatchScheda } from './hooks.js';

/** The court as the PST lists it: "Tribunale Ordinario - Roma". */
export function ufficioPst(tribunale: string | null): string | null {
  if (!tribunale) return null;
  const citta = tribunale
    .trim()
    .replace(/^tribunale\s+(ordinario\s+)?(di|del|della|dello|dell'|d')?\s*/i, '')
    .trim();
  if (!citta) return null;
  const titolo = citta
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase());
  return `Tribunale Ordinario - ${titolo}`;
}

function Copia({ valore, etichetta }: { valore: string; etichetta: string }) {
  const { t } = useTranslation('procedure');
  const [copiato, setCopiato] = useState(false);
  return (
    <span className="procedure-registro-valore">
      <code>{valore}</code>
      <Button
        severity="ghost"
        size="small"
        aria-label={t('statoRegistro.copia', { cosa: etichetta })}
        onClick={() => {
          void navigator.clipboard?.writeText(valore).then(() => {
            setCopiato(true);
            setTimeout(() => setCopiato(false), 1500);
          });
        }}
      >
        {copiato ? <Check aria-hidden="true" size={13} /> : <Copy aria-hidden="true" size={13} />}
        {copiato ? t('statoRegistro.copiato') : t('statoRegistro.copiaBreve')}
      </Button>
    </span>
  );
}

export function StatoRegistro({ dettaglio }: { dettaglio: ProceduraDetail }) {
  const { t } = useTranslation('procedure');
  const { procedura, scheda, utenti } = dettaglio;
  const patch = usePatchScheda(procedura.id);
  const [stato, setStato] = useState<Stato | ''>(scheda.stato_registro ?? '');
  const [chiusura, setChiusura] = useState(scheda.stato_registro_data_chiusura ?? '');
  const [errore, setErrore] = useState<string | null>(null);

  // A save from elsewhere (or this one) brings the form back to what is stored.
  useEffect(() => {
    setStato(scheda.stato_registro ?? '');
    setChiusura(scheda.stato_registro_data_chiusura ?? '');
  }, [
    scheda.stato_registro,
    scheda.stato_registro_data_chiusura,
    scheda.stato_registro_verificato_at,
  ]);

  const nome = (id: string | null) =>
    id ? (utenti.find((u) => u.id === id)?.username ?? id) : '—';
  const ufficio = ufficioPst(procedura.tribunale);

  function salva(e: FormEvent) {
    e.preventDefault();
    if (!stato) return;
    setErrore(null);
    patch.mutate(
      {
        stato_registro: stato,
        stato_registro_data_chiusura: stato === 'chiusa' && chiusura ? chiusura : null,
      },
      { onError: (err) => setErrore(translateApiError(t, err, t('drawer.saveError'))) },
    );
  }

  const registrato = scheda.stato_registro;
  return (
    <div className="procedure-registro">
      <h3 className="procedure-section-title">{t('statoRegistro.title')}</h3>

      <p className="procedure-registro-stato">
        {registrato === 'chiusa'
          ? scheda.stato_registro_data_chiusura
            ? t('statoRegistro.chiusaIl', { data: formatDate(scheda.stato_registro_data_chiusura) })
            : t('statoRegistro.valore.chiusa')
          : registrato
            ? t(`statoRegistro.valore.${registrato}`)
            : t('statoRegistro.maiVerificato')}
      </p>
      {registrato && scheda.stato_registro_verificato_at ? (
        <p className="procedure-registro-meta">
          {t('statoRegistro.verificato', {
            data: formatTimestamp(scheda.stato_registro_verificato_at),
            nome: nome(scheda.stato_registro_verificato_by),
          })}
        </p>
      ) : null}

      <details className="procedure-registro-guida">
        <summary>{t('statoRegistro.guida.titolo')}</summary>
        <ol>
          <li>
            <a href={PST_CONSULTAZIONE_PUBBLICA_URL} target="_blank" rel="noopener noreferrer">
              {t('statoRegistro.guida.apri')}
              <ExternalLink aria-hidden="true" size={13} />
            </a>
          </li>
          <li>
            {t('statoRegistro.guida.ufficio', {
              ufficio: ufficio ?? t('statoRegistro.guida.ufficioIgnoto'),
            })}
          </li>
          <li>
            {procedura.numero && procedura.anno ? (
              <>
                {t('statoRegistro.guida.ruolo')}
                <span className="procedure-registro-valori">
                  <span className="procedure-registro-coppia">
                    {t('statoRegistro.guida.numero')}
                    <Copia valore={procedura.numero} etichetta={t('statoRegistro.guida.numero')} />
                  </span>
                  <span className="procedure-registro-coppia">
                    {t('statoRegistro.guida.anno')}
                    <Copia valore={procedura.anno} etichetta={t('statoRegistro.guida.anno')} />
                  </span>
                </span>
              </>
            ) : (
              t('statoRegistro.guida.senzaNumero')
            )}
          </li>
          <li>{t('statoRegistro.guida.captcha')}</li>
        </ol>
      </details>

      <form className="procedure-registro-form" onSubmit={salva}>
        <SelectField
          label={t('statoRegistro.letto')}
          id="procedura-stato-registro"
          value={stato}
          disabled={patch.isPending}
          onChange={(e) => setStato(e.target.value as Stato | '')}
        >
          <option value="">{t('statoRegistro.scegli')}</option>
          {STATI_REGISTRO.map((v) => (
            <option key={v} value={v}>
              {t(`statoRegistro.valore.${v}`)}
            </option>
          ))}
        </SelectField>
        {stato === 'chiusa' ? (
          <Field label={t('statoRegistro.dataChiusura')} htmlFor="procedura-data-chiusura">
            <TextInput
              id="procedura-data-chiusura"
              type="date"
              max={todayIso()}
              value={chiusura}
              disabled={patch.isPending}
              onChange={(e) => setChiusura(e.target.value)}
            />
          </Field>
        ) : null}
        <Button type="submit" size="small" disabled={!stato || patch.isPending}>
          {t('statoRegistro.salva')}
        </Button>
      </form>
      {errore ? <StatusDisplay variant="error" message={errore} /> : null}
    </div>
  );
}
