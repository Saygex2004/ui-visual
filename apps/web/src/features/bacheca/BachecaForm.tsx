// The entry form and the delete confirmation, shared by the announcements
// strip and the changelog page. Labels differ per list: an announcement is
// often a single sentence, so its long text is optional.
import { useTranslation } from 'react-i18next';
import { Pencil, Trash2 } from 'lucide-react';
import {
  extractPlainText,
  type BachecaVoceView,
  type RichTextNode,
  type TipoBacheca,
} from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { Field } from '../../components/Field.js';
import { TextInput } from '../../components/TextInput.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { RichTextEditor } from '../chat/RichTextEditor.js';
import type { useBachecaEditor } from './useBachecaEditor.js';

type Editor = ReturnType<typeof useBachecaEditor>;

export const dataEstesa = new Intl.DateTimeFormat('it-IT', { dateStyle: 'long' });

/** True when the rich text holds no words: a title-only announcement. */
export function testoVuoto(testo: RichTextNode): boolean {
  return extractPlainText(testo).trim() === '';
}

export function BachecaForm({
  tipo,
  editor,
  ultimaVersione,
}: {
  tipo: TipoBacheca;
  editor: Editor;
  ultimaVersione: string | null;
}) {
  const { t } = useTranslation('bacheca');
  const { bozza, setBozza } = editor;
  if (!bozza) return null;
  const campoTitoloId = `bacheca-${tipo}-campo-titolo`;
  const campoVersioneId = `bacheca-${tipo}-campo-versione`;

  return (
    <div className="bacheca-form" role="group" aria-label={t('modulo')}>
      <Field label={t(`campoTitolo.${tipo}`)} htmlFor={campoTitoloId}>
        <TextInput
          id={campoTitoloId}
          value={bozza.titolo}
          maxLength={200}
          onChange={(e) => setBozza({ ...bozza, titolo: e.target.value })}
        />
      </Field>
      {tipo === 'changelog' ? (
        <Field label={t('versioneCampo')} htmlFor={campoVersioneId}>
          <TextInput
            id={campoVersioneId}
            value={bozza.versione}
            maxLength={20}
            placeholder={
              ultimaVersione
                ? t('versionePlaceholder', { ultima: ultimaVersione })
                : t('versioneEsempio')
            }
            onChange={(e) => setBozza({ ...bozza, versione: e.target.value })}
          />
        </Field>
      ) : null}
      <div className="bacheca-editor">
        <span className="ui-micro-label">{t(`campoTesto.${tipo}`)}</span>
        {/* Keyed by the entry: the editor reads its content once, at mount. */}
        <RichTextEditor
          key={bozza.id ?? 'nuova'}
          initialContent={bozza.testo}
          ariaLabel={t(`campoTesto.${tipo}`)}
          disabled={editor.salvando}
          onChange={(testo) => setBozza((b) => (b ? { ...b, testo } : b))}
        />
      </div>
      <div className="bacheca-form-actions">
        <Button
          onClick={editor.salvaBozza}
          disabled={editor.salvando || bozza.titolo.trim() === ''}
        >
          {editor.salvando ? t('salvataggio') : t('pubblica')}
        </Button>
        <Button severity="secondary" onClick={() => setBozza(null)}>
          {t('annulla')}
        </Button>
      </div>
    </div>
  );
}

export function AzioniVoce({ voce, editor }: { voce: BachecaVoceView; editor: Editor }) {
  const { t } = useTranslation('bacheca');
  return (
    <div className="bacheca-voce-actions">
      <Button
        severity="ghost"
        size="icon"
        aria-label={t('modifica')}
        title={t('modifica')}
        onClick={() => editor.apri(voce)}
      >
        <Pencil aria-hidden="true" size={15} />
      </Button>
      <Button
        severity="ghost"
        size="icon"
        aria-label={t('elimina')}
        title={t('elimina')}
        onClick={() => editor.setDaEliminare(voce)}
      >
        <Trash2 aria-hidden="true" size={15} />
      </Button>
    </div>
  );
}

export function ConfermaEliminazione({ editor }: { editor: Editor }) {
  const { t } = useTranslation('bacheca');
  return (
    <ConfirmDialog
      open={editor.daEliminare !== null}
      title={t('eliminaTitolo')}
      description={t('eliminaCorpo', { titolo: editor.daEliminare?.titolo ?? '' })}
      confirmLabel={t('elimina')}
      destructive
      onConfirm={editor.confermaEliminazione}
      onOpenChange={(open) => {
        if (!open) editor.setDaEliminare(null);
      }}
    />
  );
}
