// Announcements or changelog, as a panel on the home page. Everyone reads;
// an administrator also gets the write controls in place (the server refuses
// anyone else regardless — hiding the buttons is presentation, not the
// control). Only the latest few show until asked, so the panel never pushes
// the view cards off the first screen.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { BachecaVoceView, RichTextNode, TipoBacheca } from '@pvp/shared';
import { Badge } from '../../components/Badge.js';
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

const VISIBILI = 3;

const DOC_VUOTO: RichTextNode = { type: 'doc', content: [{ type: 'paragraph' }] };

const dataEstesa = new Intl.DateTimeFormat('it-IT', { dateStyle: 'long' });

interface Bozza {
  /** Null while writing a new entry. */
  id: string | null;
  titolo: string;
  testo: RichTextNode;
  versione: string;
}

export function BachecaPanel({
  tipo,
  nascondiSeVuota = false,
  pagina = false,
}: {
  tipo: TipoBacheca;
  /** The panel IS the page: its title is the page's h1 and nothing is
   *  folded away — someone who opened the page came to read all of it. */
  pagina?: boolean;
  /** Render nothing for a non-admin when there is nothing published: an
   *  empty box at the top of the home page is noise. Admins still get it,
   *  since it is where they write the first one. */
  nascondiSeVuota?: boolean;
}) {
  const { t } = useTranslation('bacheca');
  const { data: me } = useMe();
  const isAdmin = me?.user.role === 'admin';
  const { data, isLoading, isError, error } = useBacheca(tipo);
  const salva = useSalvaVoce(tipo);
  const elimina = useEliminaVoce(tipo);

  const [bozza, setBozza] = useState<Bozza | null>(null);
  const [tutte, setTutte] = useState(false);
  const [daEliminare, setDaEliminare] = useState<BachecaVoceView | null>(null);
  const [messaggio, setMessaggio] = useState<{ kind: 'error' | 'success'; text: string } | null>(
    null,
  );

  const titoloId = `bacheca-${tipo}-titolo`;
  const campoTitoloId = `bacheca-${tipo}-campo-titolo`;
  const campoVersioneId = `bacheca-${tipo}-campo-versione`;

  function apri(voce: BachecaVoceView | null) {
    setMessaggio(null);
    setBozza(
      voce
        ? { id: voce.id, titolo: voce.titolo, testo: voce.testo, versione: voce.versione ?? '' }
        : { id: null, titolo: '', testo: DOC_VUOTO, versione: '' },
    );
  }

  function salvaBozza() {
    if (!bozza) return;
    setMessaggio(null);
    salva.mutate(
      {
        id: bozza.id,
        body: { titolo: bozza.titolo, testo: bozza.testo, versione: bozza.versione },
      },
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

  const voci = data?.voci ?? [];
  const mostrate = tutte || pagina ? voci : voci.slice(0, VISIBILI);
  const Titolo = pagina ? 'h1' : 'h2';
  // Newest first, so the first labelled entry is the latest release: shown as
  // the hint when writing the next one.
  const ultimaVersione = voci.find((v) => v.versione)?.versione ?? null;

  if (nascondiSeVuota && !isAdmin && (isLoading || isError || voci.length === 0)) return null;

  return (
    <section className="bacheca-panel" aria-labelledby={titoloId}>
      <header className="bacheca-panel-header">
        <div>
          <Titolo id={titoloId} className="bacheca-panel-title">
            {t(`titolo.${tipo}`)}
          </Titolo>
          <p className="bacheca-panel-intro">{t(`intro.${tipo}`)}</p>
        </div>
        {isAdmin && bozza === null ? (
          <Button size="small" onClick={() => apri(null)}>
            <Plus aria-hidden="true" size={14} />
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
        <div className="bacheca-form" role="group" aria-label={t('modulo')}>
          <Field label={t('titoloCampo')} htmlFor={campoTitoloId}>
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
        </div>
      ) : null}

      {isLoading ? (
        <p className="bacheca-nota">{t('caricamento')}</p>
      ) : isError ? (
        <StatusDisplay
          variant="error"
          message={translateApiError(t, error, t('erroreCaricamento'))}
        />
      ) : voci.length === 0 ? (
        <p className="bacheca-nota">{t(`nessuna.${tipo}`)}</p>
      ) : (
        <ol className="bacheca-list">
          {mostrate.map((voce) => (
            <li key={voce.id} className="bacheca-voce">
              <article>
                <header className="bacheca-voce-header">
                  <div>
                    <h3 className="bacheca-voce-title">
                      {voce.versione ? (
                        <Badge variant="accent" className="bacheca-versione">
                          {t('versioneEtichetta', { versione: voce.versione })}
                        </Badge>
                      ) : null}
                      {voce.titolo}
                    </h3>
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

      {!pagina && voci.length > VISIBILI ? (
        <Button severity="ghost" size="small" onClick={() => setTutte((v) => !v)}>
          {tutte ? t('mostraMeno') : t('mostraTutte', { count: voci.length })}
        </Button>
      ) : null}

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
    </section>
  );
}
