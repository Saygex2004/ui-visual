// Announcements and changelog: one screen, two lists. Everyone reads; an
// administrator also gets the write controls (the server refuses anyone else
// regardless — hiding the buttons is presentation, not the control).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { BachecaVoceView, RichTextNode, TipoBacheca } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { Field } from '../../components/Field.js';
import { TextInput } from '../../components/TextInput.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { useMe } from '../auth/hooks.js';
import { RichTextEditor } from '../chat/RichTextEditor.js';
import { RichTextRenderer } from '../chat/RichTextRenderer.js';
import { useBacheca, useEliminaVoce, useSalvaVoce } from './hooks.js';
import './bacheca.css';

const DOC_VUOTO: RichTextNode = { type: 'doc', content: [{ type: 'paragraph' }] };

const dataEstesa = new Intl.DateTimeFormat('it-IT', { dateStyle: 'long' });

interface Bozza {
  /** Null while writing a new entry. */
  id: string | null;
  titolo: string;
  testo: RichTextNode;
}

export function BachecaScreen({ tipo }: { tipo: TipoBacheca }) {
  const { t } = useTranslation('bacheca');
  const { data: me } = useMe();
  const isAdmin = me?.user.role === 'admin';
  const { data, isLoading, isError, error } = useBacheca(tipo);
  const salva = useSalvaVoce(tipo);
  const elimina = useEliminaVoce(tipo);

  const [bozza, setBozza] = useState<Bozza | null>(null);
  const [daEliminare, setDaEliminare] = useState<BachecaVoceView | null>(null);
  const [messaggio, setMessaggio] = useState<{ kind: 'error' | 'success'; text: string } | null>(
    null,
  );

  function apri(voce: BachecaVoceView | null) {
    setMessaggio(null);
    setBozza(
      voce
        ? { id: voce.id, titolo: voce.titolo, testo: voce.testo }
        : { id: null, titolo: '', testo: DOC_VUOTO },
    );
  }

  function salvaBozza() {
    if (!bozza) return;
    setMessaggio(null);
    salva.mutate(
      { id: bozza.id, body: { titolo: bozza.titolo, testo: bozza.testo } },
      {
        onSuccess: () => {
          setBozza(null);
          setMessaggio({ kind: 'success', text: t('salvata') });
        },
        onError: (err) =>
          setMessaggio({ kind: 'error', text: translateApiError(t, err, t('erroreSalva')) }),
      },
    );
  }

  if (isLoading) return <StatusDisplay variant="loading" message={t('caricamento')} />;
  if (isError) {
    return (
      <StatusDisplay
        variant="error"
        message={translateApiError(t, error, t('erroreCaricamento'))}
      />
    );
  }

  const voci = data?.voci ?? [];

  return (
    <div className="bacheca-screen">
      <header className="bacheca-header">
        <div>
          <h1 className="bacheca-title">{t(`titolo.${tipo}`)}</h1>
          <p className="bacheca-intro">{t(`intro.${tipo}`)}</p>
        </div>
        {isAdmin && bozza === null ? (
          <Button onClick={() => apri(null)}>
            <Plus aria-hidden="true" size={15} />
            {t(`nuova.${tipo}`)}
          </Button>
        ) : null}
      </header>

      {messaggio ? (
        <StatusDisplay
          variant={messaggio.kind === 'error' ? 'error' : 'success'}
          message={messaggio.text}
        />
      ) : null}

      {bozza ? (
        <section className="bacheca-form" aria-label={t('modulo')}>
          <Field label={t('titoloCampo')} htmlFor="bacheca-titolo">
            <TextInput
              id="bacheca-titolo"
              value={bozza.titolo}
              maxLength={200}
              onChange={(e) => setBozza({ ...bozza, titolo: e.target.value })}
            />
          </Field>
          <div className="bacheca-editor">
            <span className="ui-micro-label">{t('testoCampo')}</span>
            {/* Keyed by the entry: the editor reads its content once, at mount. */}
            <RichTextEditor
              key={bozza.id ?? 'nuova'}
              initialContent={bozza.testo}
              ariaLabel={t('testoCampo')}
              disabled={salva.isPending}
              onChange={(testo) => setBozza((b) => (b ? { ...b, testo } : b))}
            />
          </div>
          <div className="bacheca-form-actions">
            <Button onClick={salvaBozza} disabled={salva.isPending || bozza.titolo.trim() === ''}>
              {salva.isPending ? t('salvataggio') : t('pubblica')}
            </Button>
            <Button severity="secondary" onClick={() => setBozza(null)}>
              {t('annulla')}
            </Button>
          </div>
        </section>
      ) : null}

      {voci.length === 0 ? (
        <StatusDisplay variant="empty" message={t(`nessuna.${tipo}`)} />
      ) : (
        <ol className="bacheca-list">
          {voci.map((voce) => (
            <li key={voce.id}>
              <article className="bacheca-voce">
                <header className="bacheca-voce-header">
                  <div>
                    <h2 className="bacheca-voce-title">{voce.titolo}</h2>
                    <p className="bacheca-voce-meta">
                      <time dateTime={voce.created_at}>
                        {dataEstesa.format(new Date(voce.created_at))}
                      </time>
                      {voce.autore ? ` · ${voce.autore}` : null}
                      {voce.updated_at
                        ? ` · ${t('modificata', { data: dataEstesa.format(new Date(voce.updated_at)) })}`
                        : null}
                    </p>
                  </div>
                  {isAdmin ? (
                    <div className="bacheca-voce-actions">
                      <Button
                        severity="ghost"
                        size="icon"
                        aria-label={t('modifica')}
                        title={t('modifica')}
                        onClick={() => apri(voce)}
                      >
                        <Pencil aria-hidden="true" size={15} />
                      </Button>
                      <Button
                        severity="ghost"
                        size="icon"
                        aria-label={t('elimina')}
                        title={t('elimina')}
                        onClick={() => setDaEliminare(voce)}
                      >
                        <Trash2 aria-hidden="true" size={15} />
                      </Button>
                    </div>
                  ) : null}
                </header>
                <div className="bacheca-voce-testo">
                  <RichTextRenderer content={voce.testo} />
                </div>
              </article>
            </li>
          ))}
        </ol>
      )}

      <ConfirmDialog
        open={daEliminare !== null}
        title={t('eliminaTitolo')}
        description={t('eliminaCorpo', { titolo: daEliminare?.titolo ?? '' })}
        confirmLabel={t('elimina')}
        destructive
        onConfirm={() => {
          const id = daEliminare?.id;
          setDaEliminare(null);
          if (!id) return;
          elimina.mutate(id, {
            onSuccess: () => setMessaggio({ kind: 'success', text: t('eliminata') }),
            onError: (err) =>
              setMessaggio({ kind: 'error', text: translateApiError(t, err, t('erroreSalva')) }),
          });
        }}
        onOpenChange={(open) => {
          if (!open) setDaEliminare(null);
        }}
      />
    </div>
  );
}
