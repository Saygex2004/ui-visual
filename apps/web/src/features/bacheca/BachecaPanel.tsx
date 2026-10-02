// A whole list on its own page — today the changelog, opened from the user
// menu. Everyone reads; an administrator also gets the write controls (the
// server refuses anyone else regardless — hiding the buttons is
// presentation, not the control).
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import type { TipoBacheca } from '@pvp/shared';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { useMe } from '../auth/hooks.js';
import { RichTextRenderer } from '../chat/RichTextRenderer.js';
import { useBacheca } from './hooks.js';
import { useBachecaEditor } from './useBachecaEditor.js';
import {
  AzioniVoce,
  BachecaForm,
  ConfermaEliminazione,
  dataEstesa,
  testoVuoto,
} from './BachecaForm.js';
import './bacheca.css';

export function BachecaPanel({ tipo }: { tipo: TipoBacheca }) {
  const { t } = useTranslation('bacheca');
  const { data: me } = useMe();
  const isAdmin = me?.user.role === 'admin';
  const { data, isLoading, isError, error } = useBacheca(tipo);
  const editor = useBachecaEditor(tipo);

  const titoloId = `bacheca-${tipo}-titolo`;
  const voci = data?.voci ?? [];
  // Newest first, so the first labelled entry is the latest release: shown as
  // the hint when writing the next one.
  const ultimaVersione = voci.find((v) => v.versione)?.versione ?? null;

  return (
    <section className="bacheca-panel" aria-labelledby={titoloId}>
      <header className="bacheca-panel-header">
        <div>
          <h1 id={titoloId} className="bacheca-panel-title">
            {t(`titolo.${tipo}`)}
          </h1>
          <p className="bacheca-panel-intro">{t(`intro.${tipo}`)}</p>
        </div>
        {isAdmin && editor.bozza === null ? (
          <Button size="small" onClick={() => editor.apri(null)}>
            <Plus aria-hidden="true" size={14} />
            {t(`nuova.${tipo}`)}
          </Button>
        ) : null}
      </header>

      {editor.esito ? (
        <StatusDisplay
          variant={editor.esito.kind === 'error' ? 'error' : 'success'}
          message={editor.esito.text}
        />
      ) : null}

      <BachecaForm tipo={tipo} editor={editor} ultimaVersione={ultimaVersione} />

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
          {voci.map((voce) => (
            <li key={voce.id} className="bacheca-voce">
              <article>
                <header className="bacheca-voce-header">
                  <div>
                    <h2 className="bacheca-voce-title">
                      {voce.versione ? (
                        <Badge variant="accent" className="bacheca-versione">
                          {t('versioneEtichetta', { versione: voce.versione })}
                        </Badge>
                      ) : null}
                      {voce.titolo}
                    </h2>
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
                  {isAdmin ? <AzioniVoce voce={voce} editor={editor} /> : null}
                </header>
                {testoVuoto(voce.testo) ? null : (
                  <div className="bacheca-voce-testo">
                    <RichTextRenderer content={voce.testo} />
                  </div>
                )}
              </article>
            </li>
          ))}
        </ol>
      )}

      <ConfermaEliminazione editor={editor} />
    </section>
  );
}
