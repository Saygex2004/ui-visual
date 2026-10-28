// Announcements as a strip at the very top of the home page — no heading, just
// the news, styled like an iPhone notification (owner: "stile Apple con
// emoji", 2026-10-28): an emoji tile, the title, the date on the right. Absent for everyone else when nothing is published; an
// administrator always gets it, empty or not, because it is where they write.
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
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

/** The tile glyph — decorative, the strip is labelled "Annunci". */
const EMOJI = '📣';

export function AnnunciStrip() {
  const { t } = useTranslation('bacheca');
  const { data: me } = useMe();
  const isAdmin = me?.user.role === 'admin';
  const { data, isLoading, isError, error } = useBacheca('annuncio');
  const editor = useBachecaEditor('annuncio');

  const voci = data?.voci ?? [];
  if (isLoading) return null;
  if (!isAdmin && (isError || voci.length === 0)) return null;

  const nuovo =
    isAdmin && editor.bozza === null ? (
      <Button size="small" severity="ghost" onClick={() => editor.apri(null)}>
        <Plus aria-hidden="true" size={14} />
        {t('nuova.annuncio')}
      </Button>
    ) : null;

  return (
    // `annunci-novita` only when there is news: the arrival animation is for
    // something to read, not for the admin's empty placeholder.
    <section
      className={voci.length > 0 ? 'annunci annunci-novita' : 'annunci'}
      aria-label={t('titolo.annuncio')}
    >
      {isError ? (
        <StatusDisplay
          variant="error"
          message={translateApiError(t, error, t('erroreCaricamento'))}
        />
      ) : voci.length === 0 ? (
        <div className="annunci-riga annunci-riga-vuota">
          <span className="annunci-icona" aria-hidden="true">
            {EMOJI}
          </span>
          <p className="annunci-vuota">{t('vuotaAdmin')}</p>
          {nuovo}
        </div>
      ) : (
        <ul className="annunci-lista">
          {voci.map((voce) => (
            <li key={voce.id} className="annunci-riga">
              <span className="annunci-icona" aria-hidden="true">
                {EMOJI}
              </span>
              <div className="annunci-corpo">
                <p className="annunci-titolo">
                  <strong>{voce.titolo}</strong>
                  <time className="annunci-data" dateTime={voce.created_at}>
                    {dataEstesa.format(new Date(voce.created_at))}
                  </time>
                </p>
                {testoVuoto(voce.testo) ? null : (
                  <div className="annunci-testo">
                    <RichTextRenderer content={voce.testo} />
                  </div>
                )}
              </div>
              {isAdmin ? <AzioniVoce voce={voce} editor={editor} /> : null}
            </li>
          ))}
        </ul>
      )}

      {voci.length > 0 && nuovo ? <div className="annunci-piede">{nuovo}</div> : null}

      {editor.esito ? (
        <StatusDisplay
          variant={editor.esito.kind === 'error' ? 'error' : 'success'}
          message={editor.esito.text}
        />
      ) : null}

      <BachecaForm tipo="annuncio" editor={editor} ultimaVersione={null} />
      <ConfermaEliminazione editor={editor} />
    </section>
  );
}
