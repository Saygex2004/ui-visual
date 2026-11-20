// The groups bar of a view (DOMAIN_RULES.md §17), between the filters and the
// table, for the people and the procedures alike:
//   - «Gruppo»: show one group only — and then download it as CSV, rename it,
//     delete it;
//   - with items ticked in the table: put them in a group, download them as
//     CSV, take them out of the group shown, untick them.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, FolderMinus, FolderPlus, Palette, Pencil, Trash2, X } from 'lucide-react';
import type { ColoreGruppo } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { PromptDialog } from '../../components/PromptDialog.js';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from '../../components/Dialog.js';
import { SelectField } from '../../components/SelectField.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { translateApiError } from '../../lib/translateApiError.js';
import type { BaseGruppi } from './api.js';
import { AggiungiAGruppoDialog } from './AggiungiAGruppoDialog.js';
import { useEliminaGruppo, useGruppi, useMembriGruppo, useModificaGruppo } from './hooks.js';
import { Pallino, ScegliColore } from './Colori.js';
import './gruppi.css';

export interface GruppiBarProps {
  base: BaseGruppi;
  /** The group shown, from the URL. */
  gruppo: string | undefined;
  onGruppo: (id: string | undefined) => void;
  selezionati: readonly string[];
  onDeseleziona: () => void;
  /** Writes and downloads the CSV of these items; `nome` names the file. */
  scarica: (ids: readonly string[], nome: string) => Promise<void> | void;
}

export function GruppiBar({
  base,
  gruppo,
  onGruppo,
  selezionati,
  onDeseleziona,
  scarica,
}: GruppiBarProps) {
  const { t } = useTranslation('gruppi');
  const gruppi = useGruppi(base).data?.gruppi ?? [];
  const rinomina = useModificaGruppo(base);
  const elimina = useEliminaGruppo(base);
  const membri = useMembriGruppo(base);
  const [aggiungendo, setAggiungendo] = useState(false);
  const [rinominando, setRinominando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [colorando, setColorando] = useState<ColoreGruppo | null>(null);
  const [scaricando, setScaricando] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const corrente = gruppi.find((g) => g.id === gruppo);
  const onError = (err: unknown) => setErrore(translateApiError(t, err, t('errore')));

  async function esegui(ids: readonly string[], nome: string) {
    setErrore(null);
    setScaricando(true);
    try {
      await scarica(ids, nome);
    } catch (err) {
      onError(err);
    } finally {
      setScaricando(false);
    }
  }

  return (
    <div className="gruppi-bar">
      <div className="gruppi-riga">
        <SelectField
          label={t('filtro')}
          fieldClassName="gruppi-filtro"
          value={corrente ? corrente.id : ''}
          onChange={(e) => {
            setErrore(null);
            onGruppo(e.target.value || undefined);
          }}
        >
          <option value="">{t('tutti')}</option>
          {gruppi.map((g) => (
            <option key={g.id} value={g.id}>
              {t('opzione', { nome: g.nome, count: g.membri.length })}
            </option>
          ))}
        </SelectField>
        {corrente ? (
          <div className="gruppi-azioni">
            <Pallino colore={corrente.colore} />
            <Button
              size="small"
              disabled={scaricando || corrente.membri.length === 0}
              onClick={() => void esegui(corrente.membri, corrente.nome)}
            >
              <Download aria-hidden="true" size={14} />
              {t('scaricaGruppo')}
            </Button>
            <Button severity="secondary" size="small" onClick={() => setRinominando(true)}>
              <Pencil aria-hidden="true" size={14} />
              {t('rinomina')}
            </Button>
            <Button severity="secondary" size="small" onClick={() => setColorando(corrente.colore)}>
              <Palette aria-hidden="true" size={14} />
              {t('colore.cambia')}
            </Button>
            <Button severity="secondary" size="small" onClick={() => setEliminando(true)}>
              <Trash2 aria-hidden="true" size={14} />
              {t('elimina')}
            </Button>
          </div>
        ) : null}
      </div>

      {selezionati.length > 0 ? (
        <div className="gruppi-riga gruppi-selezione" role="status">
          <strong>{t('selezionati', { count: selezionati.length })}</strong>
          <div className="gruppi-azioni">
            <Button size="small" onClick={() => setAggiungendo(true)}>
              <FolderPlus aria-hidden="true" size={14} />
              {t('aggiungiA')}
            </Button>
            <Button
              severity="secondary"
              size="small"
              disabled={scaricando}
              onClick={() => void esegui(selezionati, t('nomeSelezione'))}
            >
              <Download aria-hidden="true" size={14} />
              {t('scaricaSelezionati')}
            </Button>
            {corrente ? (
              <Button
                severity="secondary"
                size="small"
                disabled={membri.isPending}
                onClick={() =>
                  membri.mutate(
                    { id: corrente.id, togli: [...selezionati] },
                    { onSuccess: onDeseleziona, onError },
                  )
                }
              >
                <FolderMinus aria-hidden="true" size={14} />
                {t('togli')}
              </Button>
            ) : null}
            <Button severity="ghost" size="small" onClick={onDeseleziona}>
              <X aria-hidden="true" size={14} />
              {t('deseleziona')}
            </Button>
          </div>
        </div>
      ) : null}

      {errore ? <StatusDisplay variant="error" message={errore} /> : null}

      <AggiungiAGruppoDialog
        base={base}
        ids={selezionati}
        open={aggiungendo}
        onOpenChange={setAggiungendo}
        onFatto={() => onDeseleziona()}
      />
      <PromptDialog
        open={rinominando}
        title={t('rinominaTitolo')}
        label={t('aggiungi.nome')}
        placeholder={corrente?.nome}
        confirmLabel={t('rinomina')}
        cancelLabel={t('annulla')}
        onSubmit={(nome) => {
          if (!corrente || !nome.trim()) return;
          rinomina.mutate({ id: corrente.id, nome }, { onError });
          setRinominando(false);
        }}
        onOpenChange={setRinominando}
      />
      <DialogRoot
        open={colorando !== null}
        onOpenChange={(aperta) => {
          if (!aperta) setColorando(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay className="gruppi-window-backdrop" />
          <DialogContent className="gruppi-window">
            <div className="gruppi-window-header">
              <DialogTitle className="gruppi-window-title">
                {t('colore.titolo', { nome: corrente?.nome ?? '' })}
              </DialogTitle>
            </div>
            <form
              className="gruppi-window-content"
              onSubmit={(e) => {
                e.preventDefault();
                if (!corrente || !colorando) return;
                rinomina.mutate({ id: corrente.id, colore: colorando }, { onError });
                setColorando(null);
              }}
            >
              {colorando ? (
                <ScegliColore
                  value={colorando}
                  onChange={setColorando}
                  name="gruppi-colore-cambia"
                />
              ) : null}
              <div className="gruppi-azioni gruppi-azioni-fine">
                <Button severity="secondary" type="button" onClick={() => setColorando(null)}>
                  {t('annulla')}
                </Button>
                <Button type="submit">{t('colore.salva')}</Button>
              </div>
            </form>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>
      <ConfirmDialog
        open={eliminando}
        title={t('eliminaTitolo', { nome: corrente?.nome ?? '' })}
        description={t('eliminaTesto')}
        confirmLabel={t('elimina')}
        cancelLabel={t('annulla')}
        destructive
        onConfirm={() => {
          if (!corrente) return;
          elimina.mutate(corrente.id, { onSuccess: () => onGruppo(undefined), onError });
        }}
        onOpenChange={setEliminando}
      />
    </div>
  );
}
