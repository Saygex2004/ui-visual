// Create or edit a procedure entered by hand. The same six fields either way;
// editing sends only what changed, so a field nobody touched is never
// overwritten with a stale copy.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TIPI_PROCEDURA, type ProceduraOperatoreInput, type TipoProcedura } from '@pvp/shared';
import { TextInput } from '../../components/TextInput.js';
import { SelectField } from '../../components/SelectField.js';
import { Field } from '../../components/Field.js';
import { Button } from '../../components/Button.js';

export interface ProceduraFormProps {
  /** The values to start from: the procedure being edited, or (with
   *  `nuova`) a new one filled in from a lot. */
  iniziale?: Partial<ProceduraOperatoreInput> | null;
  /** A new procedure even though `iniziale` is given. */
  nuova?: boolean;
  submitting: boolean;
  onSubmit: (dati: ProceduraOperatoreInput) => void;
  onCancel: () => void;
}

export function ProceduraForm({
  iniziale,
  nuova = false,
  submitting,
  onSubmit,
  onCancel,
}: ProceduraFormProps) {
  const { t } = useTranslation('procedure');
  const [tipo, setTipo] = useState<TipoProcedura>(iniziale?.tipo ?? 'concordato');
  const [tribunale, setTribunale] = useState(iniziale?.tribunale ?? '');
  const [numero, setNumero] = useState(iniziale?.numero ?? '');
  const [anno, setAnno] = useState(iniziale?.anno ?? '');
  const [nome, setNome] = useState(iniziale?.nome ?? '');
  const [cf, setCf] = useState(iniziale?.codice_fiscale ?? '');
  const [tentato, setTentato] = useState(false);

  const annoValido = /^\d{4}$/.test(anno.trim());
  const completo = tribunale.trim() && numero.trim() && nome.trim() && annoValido;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setTentato(true);
    if (!completo) return;
    onSubmit({
      tipo,
      tribunale: tribunale.trim(),
      numero: numero.trim(),
      anno: anno.trim(),
      nome: nome.trim(),
      codice_fiscale: cf.trim() ? cf.trim().toUpperCase() : null,
    });
  }

  const errore = (vuoto: boolean) =>
    tentato && vuoto ? <span className="procedure-field-error">{t('form.required')}</span> : null;

  return (
    <form className="procedure-form" onSubmit={handleSubmit} noValidate>
      <div className="procedure-form-grid">
        <SelectField
          label={t('form.tipo')}
          id="procedura-tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoProcedura)}
        >
          {TIPI_PROCEDURA.map((v) => (
            <option key={v} value={v}>
              {t(`tipo.${v}`)}
            </option>
          ))}
        </SelectField>
        <Field label={t('form.tribunale')} htmlFor="procedura-tribunale">
          <TextInput
            id="procedura-tribunale"
            value={tribunale}
            placeholder={t('form.tribunalePlaceholder')}
            maxLength={120}
            onChange={(e) => setTribunale(e.target.value)}
          />
          {errore(!tribunale.trim())}
        </Field>
        <Field label={t('form.numero')} htmlFor="procedura-numero">
          <TextInput
            id="procedura-numero"
            value={numero}
            maxLength={20}
            onChange={(e) => setNumero(e.target.value)}
          />
          {errore(!numero.trim())}
        </Field>
        <Field label={t('form.anno')} htmlFor="procedura-anno">
          <TextInput
            id="procedura-anno"
            value={anno}
            inputMode="numeric"
            maxLength={4}
            onChange={(e) => setAnno(e.target.value)}
          />
          {tentato && !annoValido ? (
            <span className="procedure-field-error">{t('form.annoInvalid')}</span>
          ) : null}
        </Field>
        <Field label={t('form.nome')} htmlFor="procedura-nome" className="procedure-form-full">
          <TextInput
            id="procedura-nome"
            value={nome}
            maxLength={300}
            onChange={(e) => setNome(e.target.value)}
          />
          {errore(!nome.trim())}
        </Field>
        <Field label={t('form.codiceFiscale')} htmlFor="procedura-cf">
          <TextInput
            id="procedura-cf"
            value={cf}
            maxLength={16}
            placeholder={t('form.codiceFiscaleHint')}
            onChange={(e) => setCf(e.target.value)}
          />
        </Field>
      </div>
      <div className="procedure-form-actions">
        <Button type="button" severity="secondary" onClick={onCancel} disabled={submitting}>
          {t('actions.cancel')}
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting
            ? t('actions.saving')
            : iniziale && !nuova
              ? t('actions.save')
              : t('actions.create')}
        </Button>
      </div>
    </form>
  );
}
