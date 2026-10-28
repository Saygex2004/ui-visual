// The procedure questionnaire. Edited as a whole and saved with one button —
// unlike the verdict, which saves on click — because the amounts are typed
// and a half-typed figure must never reach the record. Only the answers that
// changed are sent.
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RISPOSTE_ASSET_INTERESSANTI,
  RISPOSTE_CREDITI_INTERESSANTI,
  RISPOSTE_SI_NO,
  type SchedaProcedura,
  type SchedaProceduraPatch,
  type UtenteProcedura,
} from '@pvp/shared';
import { SelectField } from '../../components/SelectField.js';
import { Field } from '../../components/Field.js';
import { TextInput } from '../../components/TextInput.js';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { formatImporto, parseImporto } from './procedureData.js';

const CREDITI = [
  ['credito_privilegiato_cent', 'creditoPrivilegiato'],
  ['credito_ipotecario_cent', 'creditoIpotecario'],
  ['credito_prededuzione_cent', 'creditoPrededuzione'],
  ['credito_chirografario_cent', 'creditoChirografario'],
  ['cassa_cent', 'cassa'],
] as const;

type CampoImporto = (typeof CREDITI)[number][0] | 'attivo_min_cent' | 'attivo_max_cent';
const IMPORTI: readonly CampoImporto[] = [
  ...CREDITI.map(([k]) => k),
  'attivo_min_cent',
  'attivo_max_cent',
];

type Scelta<T extends string> = T | '';
const scelta = <T extends string>(v: T | null): Scelta<T> => v ?? '';
const daScelta = <T extends string>(v: Scelta<T>): T | null => (v === '' ? null : v);

export interface QuestionarioProps {
  scheda: SchedaProcedura;
  utenti: readonly UtenteProcedura[];
  saving: boolean;
  error: string | null;
  onSave: (patch: SchedaProceduraPatch) => void;
}

export function Questionario({ scheda, utenti, saving, error, onSave }: QuestionarioProps) {
  const { t } = useTranslation('procedure');
  const [crediti, setCrediti] = useState(scelta(scheda.crediti_partecipazioni_interessanti));
  const [giudizi, setGiudizi] = useState(scelta(scheda.giudizi_in_corso));
  const [asset, setAsset] = useState(scelta(scheda.asset_interessanti));
  const [importi, setImporti] = useState<Record<CampoImporto, string>>(
    () =>
      Object.fromEntries(IMPORTI.map((k) => [k, formatImporto(scheda[k])])) as Record<
        CampoImporto,
        string
      >,
  );
  const [svolta, setSvolta] = useState<Scelta<'si' | 'no'>>(
    scheda.attivita_svolta == null ? '' : scheda.attivita_svolta ? 'si' : 'no',
  );
  const [valutatoDa, setValutatoDa] = useState<string[]>(scheda.valutato_da);

  const letti = useMemo(
    () =>
      Object.fromEntries(IMPORTI.map((k) => [k, parseImporto(importi[k])])) as Record<
        CampoImporto,
        number | null | undefined
      >,
    [importi],
  );
  const nonValidi = IMPORTI.filter((k) => letti[k] === undefined);
  const min = letti.attivo_min_cent;
  const max = letti.attivo_max_cent;
  const rangeErrato = min != null && max != null && min > max;

  const patch = useMemo((): SchedaProceduraPatch => {
    const p: SchedaProceduraPatch = {};
    const cr = daScelta(crediti);
    if (cr !== scheda.crediti_partecipazioni_interessanti)
      p.crediti_partecipazioni_interessanti = cr;
    const gi = daScelta(giudizi);
    if (gi !== scheda.giudizi_in_corso) p.giudizi_in_corso = gi;
    const as = daScelta(asset);
    if (as !== scheda.asset_interessanti) p.asset_interessanti = as;
    for (const k of IMPORTI) {
      const v = letti[k];
      if (v !== undefined && v !== scheda[k]) p[k] = v;
    }
    const sv = svolta === '' ? null : svolta === 'si';
    if (sv !== scheda.attivita_svolta) p.attivita_svolta = sv;
    // Names only mean something when work was done; the server clears them
    // otherwise, so there is no point sending a list it will drop.
    const nomi = sv === true ? valutatoDa : [];
    if (JSON.stringify(nomi) !== JSON.stringify(scheda.valutato_da)) p.valutato_da = nomi;
    return p;
  }, [crediti, giudizi, asset, letti, svolta, valutatoDa, scheda]);

  const modificato = Object.keys(patch).length > 0;
  const mancanoNomi = svolta === 'si' && valutatoDa.length === 0;
  const bloccato = nonValidi.length > 0 || rangeErrato;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!modificato || bloccato) return;
    onSave(patch);
  }

  function campoImporto(k: CampoImporto, etichetta: string) {
    const invalido = letti[k] === undefined;
    return (
      <Field key={k} label={etichetta} htmlFor={`q-${k}`}>
        <span className="procedure-importo">
          <span aria-hidden="true">{'€'}</span>
          <TextInput
            id={`q-${k}`}
            inputMode="decimal"
            placeholder={t('questionario.importoPlaceholder')}
            value={importi[k]}
            aria-invalid={invalido || undefined}
            onChange={(e) => setImporti((s) => ({ ...s, [k]: e.target.value }))}
            onBlur={() => {
              // Tidy what was typed into the house format once it is readable.
              const v = letti[k];
              if (v !== undefined) setImporti((s) => ({ ...s, [k]: formatImporto(v) }));
            }}
          />
        </span>
        {invalido ? (
          <span className="procedure-field-error">{t('questionario.importoInvalid')}</span>
        ) : null}
      </Field>
    );
  }

  return (
    <form className="procedure-questionario" onSubmit={handleSubmit}>
      <h3 className="procedure-section-title">{t('questionario.title')}</h3>

      <div className="procedure-form-grid">
        <SelectField
          label={t('questionario.creditiInteressanti')}
          id="q-crediti"
          value={crediti}
          onChange={(e) => setCrediti(e.target.value as typeof crediti)}
        >
          <option value="">{t('questionario.nonRisposto')}</option>
          {RISPOSTE_CREDITI_INTERESSANTI.map((v) => (
            <option key={v} value={v}>
              {t(`questionario.risposte.${v}`)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('questionario.giudiziInCorso')}
          id="q-giudizi"
          value={giudizi}
          onChange={(e) => setGiudizi(e.target.value as typeof giudizi)}
        >
          <option value="">{t('questionario.nonRisposto')}</option>
          {RISPOSTE_SI_NO.map((v) => (
            <option key={v} value={v}>
              {t(`questionario.risposte.${v}`)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('questionario.assetInteressanti')}
          id="q-asset"
          value={asset}
          onChange={(e) => setAsset(e.target.value as typeof asset)}
        >
          <option value="">{t('questionario.nonRisposto')}</option>
          {RISPOSTE_ASSET_INTERESSANTI.map((v) => (
            <option key={v} value={v}>
              {t(`questionario.risposte.${v}`)}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="procedure-form-grid">
        {CREDITI.map(([k, chiave]) => campoImporto(k, t(`questionario.${chiave}`)))}
      </div>

      <fieldset className="procedure-fieldset">
        <legend className="ui-micro-label">{t('questionario.attivoTitle')}</legend>
        <div className="procedure-form-grid">
          {campoImporto('attivo_min_cent', t('questionario.attivoMin'))}
          {campoImporto('attivo_max_cent', t('questionario.attivoMax'))}
        </div>
        {rangeErrato ? (
          <span className="procedure-field-error">{t('questionario.attivoMinMax')}</span>
        ) : null}
      </fieldset>

      <SelectField
        label={t('questionario.attivitaSvolta')}
        id="q-svolta"
        value={svolta}
        onChange={(e) => setSvolta(e.target.value as typeof svolta)}
      >
        <option value="">{t('questionario.nonRisposto')}</option>
        {RISPOSTE_SI_NO.map((v) => (
          <option key={v} value={v}>
            {t(`questionario.risposte.${v}`)}
          </option>
        ))}
      </SelectField>

      {svolta === 'si' ? (
        <fieldset className="procedure-fieldset">
          <legend className="ui-micro-label">{t('questionario.valutatoDa')}</legend>
          <div className="procedure-operatori">
            {utenti.map((u) => (
              <label key={u.id} className="procedure-operatore">
                <input
                  type="checkbox"
                  checked={valutatoDa.includes(u.id)}
                  onChange={(e) =>
                    setValutatoDa((s) =>
                      e.target.checked ? [...s, u.id] : s.filter((id) => id !== u.id),
                    )
                  }
                />
                {u.username}
              </label>
            ))}
          </div>
          {mancanoNomi ? (
            <span className="procedure-field-hint">{t('questionario.nessunoSelezionato')}</span>
          ) : null}
        </fieldset>
      ) : null}

      {error ? <StatusDisplay variant="error" message={error} /> : null}

      <div className="procedure-questionario-actions">
        {modificato ? (
          <span className="procedure-field-hint" role="status">
            {t('questionario.modificheNonSalvate')}
          </span>
        ) : null}
        <Button type="submit" disabled={!modificato || bloccato || saving}>
          {saving ? t('actions.saving') : t('actions.save')}
        </Button>
      </div>
    </form>
  );
}
