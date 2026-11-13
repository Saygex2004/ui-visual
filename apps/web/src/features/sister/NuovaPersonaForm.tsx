// A new person: the codice fiscale (checked as it is typed) and the portfolio
// of credits, with the portfolios already in use as suggestions. The name is
// not asked for: SISTER says it.
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { codiceFiscalePersonaValido, normalizzaCodiceFiscale } from '@pvp/shared';
import { Field } from '../../components/Field.js';
import { TextInput } from '../../components/TextInput.js';
import { Button } from '../../components/Button.js';
import { usePortafogli } from './hooks.js';

export interface NuovaPersonaFormProps {
  /** False when searches are off: the button then only inserts. */
  cercaSubito: boolean;
  submitting: boolean;
  onSubmit: (dati: { codice_fiscale: string; portafoglio: string }) => void;
  onCancel: () => void;
}

export function NuovaPersonaForm({
  cercaSubito,
  submitting,
  onSubmit,
  onCancel,
}: NuovaPersonaFormProps) {
  const { t } = useTranslation('sister');
  const portafogli = usePortafogli();
  const listaId = useId();
  const [cf, setCf] = useState('');
  const [portafoglio, setPortafoglio] = useState('');
  const [tentato, setTentato] = useState(false);

  const normalizzato = normalizzaCodiceFiscale(cf);
  const cfValido = codiceFiscalePersonaValido(normalizzato);
  // Say it once the code is complete, or after a submit: not while typing.
  const mostraErrore = !cfValido && (normalizzato.length >= 16 || tentato);
  const portafoglioValido = portafoglio.trim().length > 0;

  function invia(e: FormEvent) {
    e.preventDefault();
    setTentato(true);
    if (!cfValido || !portafoglioValido) return;
    onSubmit({ codice_fiscale: normalizzato, portafoglio: portafoglio.trim() });
  }

  return (
    <form className="sister-form" onSubmit={invia} noValidate>
      <Field label={t('form.codiceFiscale')} htmlFor="sister-cf">
        <TextInput
          id="sister-cf"
          className="sister-cf-input"
          value={cf}
          onChange={(e) => setCf(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          maxLength={24}
          aria-invalid={mostraErrore || undefined}
          aria-describedby="sister-cf-nota"
          autoFocus
        />
        <span
          id="sister-cf-nota"
          className={mostraErrore ? 'sister-field-error' : 'sister-field-hint'}
          role={mostraErrore ? 'alert' : undefined}
        >
          {mostraErrore ? t('form.codiceFiscaleErrato') : t('form.codiceFiscaleHint')}
        </span>
      </Field>
      <Field label={t('form.portafoglio')} htmlFor="sister-portafoglio">
        <TextInput
          id="sister-portafoglio"
          list={listaId}
          value={portafoglio}
          onChange={(e) => setPortafoglio(e.target.value)}
          maxLength={80}
          autoComplete="off"
          aria-invalid={(tentato && !portafoglioValido) || undefined}
        />
        <datalist id={listaId}>
          {(portafogli.data?.portafogli ?? []).map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <span className="sister-field-hint">{t('form.portafoglioHint')}</span>
      </Field>
      <div className="sister-form-actions">
        <Button severity="secondary" type="button" onClick={onCancel}>
          {t('actions.cancel')}
        </Button>
        <Button type="submit" disabled={submitting || !cfValido || !portafoglioValido}>
          {cercaSubito ? t('form.submit') : t('form.submitSenzaRicerca')}
        </Button>
      </div>
    </form>
  );
}
