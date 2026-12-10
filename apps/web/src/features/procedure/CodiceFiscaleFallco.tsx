// Correcting a Fallco procedure's codice fiscale (DOMAIN_RULES.md §13): the
// import's record is never touched; the correction lives beside it and is
// what the table, the CSV and the InfoCamere lookup use. Any account with the
// view may correct it; the history records that it changed, never the code.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizzaCodiceFiscale } from '@pvp/shared';
import { Field } from '../../components/Field.js';
import { TextInput } from '../../components/TextInput.js';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { useCorreggiCodiceFiscale } from './hooks.js';

/** The server's rule: 11 digits (a company) or 16 letters and digits. */
const FORMATO = /^(\d{11}|[A-Z0-9]{16})$/;

export interface CodiceFiscaleFallcoProps {
  proceduraId: string;
  /** What the table shows now: the correction, or Fallco's. */
  attuale: string | null;
  corretto: boolean;
  /** Fallco's own code. */
  fallco: string | null;
  onChiudi: () => void;
}

export function CodiceFiscaleFallco({
  proceduraId,
  attuale,
  corretto,
  fallco,
  onChiudi,
}: CodiceFiscaleFallcoProps) {
  const { t } = useTranslation('procedure');
  const correggi = useCorreggiCodiceFiscale(proceduraId);
  const [valore, setValore] = useState(attuale ?? '');
  const [errore, setErrore] = useState<string | null>(null);

  function salva(codice: string | null) {
    setErrore(null);
    correggi.mutate(
      { codice_fiscale: codice },
      {
        onSuccess: onChiudi,
        onError: (err) => setErrore(translateApiError(t, err, t('codiceFiscale.errore'))),
      },
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const codice = normalizzaCodiceFiscale(valore);
    if (codice === '') return salva(null);
    if (!FORMATO.test(codice)) {
      setErrore(t('codiceFiscale.formato'));
      return;
    }
    salva(codice);
  }

  return (
    <form className="procedure-cf" onSubmit={handleSubmit} noValidate>
      <h3 className="procedure-section-title">{t('codiceFiscale.title')}</h3>
      <p className="procedure-cf-testo">{t('codiceFiscale.testo')}</p>
      <Field label={t('codiceFiscale.label')} htmlFor="procedura-cf-corretto">
        <TextInput
          id="procedura-cf-corretto"
          value={valore}
          maxLength={20}
          autoComplete="off"
          spellCheck={false}
          aria-describedby="procedura-cf-fallco"
          onChange={(e) => setValore(e.target.value)}
        />
      </Field>
      <p id="procedura-cf-fallco" className="procedure-cf-fallco">
        {fallco ? t('codiceFiscale.fallco', { valore: fallco }) : t('codiceFiscale.fallcoVuoto')}{' '}
        {t('codiceFiscale.hint')}
      </p>
      {errore ? <StatusDisplay variant="error" message={errore} /> : null}
      <div className="procedure-form-actions">
        <Button type="button" severity="secondary" onClick={onChiudi} disabled={correggi.isPending}>
          {t('actions.cancel')}
        </Button>
        {corretto ? (
          <Button
            type="button"
            severity="secondary"
            disabled={correggi.isPending}
            onClick={() => salva(null)}
          >
            {t('codiceFiscale.usaFallco')}
          </Button>
        ) : null}
        <Button type="submit" disabled={correggi.isPending}>
          {correggi.isPending ? t('actions.saving') : t('actions.save')}
        </Button>
      </div>
    </form>
  );
}
