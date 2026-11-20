// "Aggiungi a un gruppo": the selected items go into an existing group, or a
// new one named here. Shared by the people and the procedures.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.js';
import { Field } from '../../components/Field.js';
import { SelectField } from '../../components/SelectField.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { TextInput } from '../../components/TextInput.js';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from '../../components/Dialog.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { coloreLibero, type ColoreGruppo } from '@pvp/shared';
import { ScegliColore } from './Colori.js';
import type { BaseGruppi } from './api.js';
import { useCreaGruppo, useGruppi, useMembriGruppo } from './hooks.js';

export interface AggiungiAGruppoDialogProps {
  base: BaseGruppi;
  ids: readonly string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After a success: the group the items went into. */
  onFatto: (gruppoId: string) => void;
}

export function AggiungiAGruppoDialog({
  base,
  ids,
  open,
  onOpenChange,
  onFatto,
}: AggiungiAGruppoDialogProps) {
  const { t } = useTranslation('gruppi');
  const gruppi = useGruppi(base).data?.gruppi ?? [];
  const crea = useCreaGruppo(base);
  const membri = useMembriGruppo(base);
  const [modo, setModo] = useState<'esistente' | 'nuovo'>(
    gruppi.length > 0 ? 'esistente' : 'nuovo',
  );
  const [scelto, setScelto] = useState('');
  const [nome, setNome] = useState('');
  // A colour no other group uses, proposed; the operator may pick another.
  const [colore, setColore] = useState<ColoreGruppo | null>(null);
  const coloreScelto = colore ?? coloreLibero(gruppi.map((g) => g.colore));
  const [errore, setErrore] = useState<string | null>(null);
  const inCorso = crea.isPending || membri.isPending;
  const usaEsistente = modo === 'esistente' && gruppi.length > 0;

  function chiudi(aperta: boolean) {
    if (!aperta) {
      setNome('');
      setColore(null);
      setScelto('');
      setErrore(null);
    }
    onOpenChange(aperta);
  }

  function conferma() {
    setErrore(null);
    const onError = (err: unknown) => setErrore(translateApiError(t, err, t('errore')));
    if (usaEsistente) {
      if (!scelto) return;
      membri.mutate(
        { id: scelto, aggiungi: [...ids] },
        {
          onSuccess: () => {
            onFatto(scelto);
            chiudi(false);
          },
          onError,
        },
      );
    } else {
      if (!nome.trim()) return;
      crea.mutate(
        { nome, membri: [...ids], colore: coloreScelto },
        {
          onSuccess: (res) => {
            onFatto(res.gruppo.id);
            chiudi(false);
          },
          onError,
        },
      );
    }
  }

  return (
    <DialogRoot open={open} onOpenChange={chiudi}>
      <DialogPortal>
        <DialogOverlay className="gruppi-window-backdrop" />
        <DialogContent className="gruppi-window">
          <div className="gruppi-window-header">
            <DialogTitle className="gruppi-window-title">
              {t('aggiungi.title', { count: ids.length })}
            </DialogTitle>
          </div>
          <form
            className="gruppi-window-content"
            onSubmit={(e) => {
              e.preventDefault();
              conferma();
            }}
          >
            {gruppi.length > 0 ? (
              <fieldset className="gruppi-modo">
                <legend className="ui-visually-hidden">{t('aggiungi.modo')}</legend>
                <label>
                  <input
                    type="radio"
                    name="gruppi-modo"
                    checked={modo === 'esistente'}
                    onChange={() => setModo('esistente')}
                  />
                  {t('aggiungi.esistente')}
                </label>
                <label>
                  <input
                    type="radio"
                    name="gruppi-modo"
                    checked={modo === 'nuovo'}
                    onChange={() => setModo('nuovo')}
                  />
                  {t('aggiungi.nuovo')}
                </label>
              </fieldset>
            ) : null}
            {usaEsistente ? (
              <SelectField
                label={t('aggiungi.gruppo')}
                value={scelto}
                onChange={(e) => setScelto(e.target.value)}
              >
                <option value="">{t('aggiungi.scegli')}</option>
                {gruppi.map((g) => (
                  <option key={g.id} value={g.id}>
                    {t('opzione', { nome: g.nome, count: g.membri.length })}
                  </option>
                ))}
              </SelectField>
            ) : (
              <>
                <Field label={t('aggiungi.nome')} htmlFor="gruppi-nome">
                  <TextInput
                    id="gruppi-nome"
                    value={nome}
                    maxLength={80}
                    autoComplete="off"
                    onChange={(e) => setNome(e.target.value)}
                  />
                </Field>
                <ScegliColore
                  value={coloreScelto}
                  onChange={setColore}
                  name="gruppi-colore-nuovo"
                />
              </>
            )}
            {errore ? <StatusDisplay variant="error" message={errore} /> : null}
            <div className="gruppi-azioni gruppi-azioni-fine">
              <Button severity="secondary" type="button" onClick={() => chiudi(false)}>
                {t('annulla')}
              </Button>
              <Button type="submit" disabled={inCorso || (usaEsistente ? !scelto : !nome.trim())}>
                {t('aggiungi.conferma')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  );
}
