// Bulk insertion from a CSV file (DOMAIN_RULES.md §16). The file is read in
// the page and shown before anything is sent: how many people, how many with
// «S» (the shareholdings from InfoCamere, paid — so the most paid calls that
// can follow is said here, and the operator's click is the confirmation), and
// every row that cannot go in, with why. Then the people are inserted and the
// searches start, one after the other.
import { useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Upload } from 'lucide-react';
import { Button } from '../../components/Button.js';
import { Field } from '../../components/Field.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from '../../components/Dialog.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { leggiFilePersone, modelloCsv, type FilePersone } from './csv.js';
import { useImportaPersone } from './hooks.js';

/** Excel writes UTF-8 or, in older Italian setups, Windows-1252: try the
 *  first strictly, fall back to the second, so accents survive either way. */
async function testoDelFile(file: File): Promise<string> {
  const byte = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(byte);
  } catch {
    return new TextDecoder('windows-1252').decode(byte);
  }
}

const MAX_ERRORI_MOSTRATI = 20;

export interface ImportaDialogProps {
  open: boolean;
  /** A queue already running: a new file waits for it. */
  codaAttiva: boolean;
  onOpenChange: (open: boolean) => void;
  /** The people inserted (or already there), in file order. */
  onImportati: (ids: string[]) => void;
}

export function ImportaDialog({ open, codaAttiva, onOpenChange, onImportati }: ImportaDialogProps) {
  const { t } = useTranslation('sister');
  const importa = useImportaPersone();
  const [file, setFile] = useState<{ nome: string; letto: FilePersone } | null>(null);
  const [errore, setErrore] = useState<string | null>(null);

  async function scegli(e: ChangeEvent<HTMLInputElement>) {
    setErrore(null);
    const f = e.target.files?.[0];
    if (!f) {
      setFile(null);
      return;
    }
    setFile({ nome: f.name, letto: leggiFilePersone(await testoDelFile(f)) });
  }

  function chiudi(aperta: boolean) {
    if (!aperta) {
      setFile(null);
      setErrore(null);
    }
    onOpenChange(aperta);
  }

  function inserisci() {
    if (!file || file.letto.righe.length === 0) return;
    setErrore(null);
    importa.mutate(
      {
        persone: file.letto.righe.map((r) => ({
          codice_fiscale: r.codice_fiscale,
          portafoglio: r.portafoglio,
          partecipazioni: r.partecipazioni,
        })),
      },
      {
        onSuccess: (res) => {
          onImportati(res.risultati.map((r) => r.id));
          chiudi(false);
        },
        onError: (err) => setErrore(translateApiError(t, err, t('import.errore'))),
      },
    );
  }

  const righe = file?.letto.righe ?? [];
  const errori = file?.letto.errori ?? [];
  const conPartecipazioni = righe.filter((r) => r.partecipazioni).length;

  return (
    <DialogRoot open={open} onOpenChange={chiudi}>
      <DialogPortal>
        <DialogOverlay className="sister-window-backdrop" />
        <DialogContent className="sister-window sister-window-import">
          <div className="sister-window-header">
            <DialogTitle className="sister-window-title">{t('import.title')}</DialogTitle>
          </div>
          <div className="sister-window-content">
            <p className="sister-meta">{t('import.intro')}</p>
            <a
              className="sister-import-modello"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(modelloCsv())}`}
              download="modello-ricerche-sister.csv"
            >
              <Download aria-hidden="true" size={14} />
              {t('import.modello')}
            </a>

            <Field label={t('import.file')} htmlFor="sister-import-file">
              <input
                id="sister-import-file"
                type="file"
                accept=".csv,text/csv,text/plain"
                className="sister-import-input"
                onChange={(e) => void scegli(e)}
              />
            </Field>

            {file ? (
              <div className="sister-import-anteprima" role="status">
                <p>
                  <strong>{t('import.persone', { n: righe.length })}</strong>
                </p>
                {conPartecipazioni > 0 ? (
                  <p className="sister-import-pagamento">
                    {t('import.partecipazioni', {
                      n: conPartecipazioni,
                      chiamate: conPartecipazioni * 2,
                    })}
                  </p>
                ) : null}
                {errori.length > 0 ? (
                  <div className="sister-import-errori">
                    <p>{t('import.scartate', { n: errori.length })}</p>
                    <ul>
                      {errori.slice(0, MAX_ERRORI_MOSTRATI).map((e) => (
                        <li key={e.riga}>
                          {t(`import.motivo.${e.motivo}`, { riga: e.riga, prima: e.primaRiga })}
                        </li>
                      ))}
                    </ul>
                    {errori.length > MAX_ERRORI_MOSTRATI ? (
                      <p className="sister-meta">
                        {t('import.altriErrori', { n: errori.length - MAX_ERRORI_MOSTRATI })}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {righe.length === 0 ? (
                  <p className="sister-meta">{t('import.nessunaRiga')}</p>
                ) : null}
              </div>
            ) : null}

            {codaAttiva ? <p className="sister-meta">{t('import.codaAttiva')}</p> : null}
            {errore ? <StatusDisplay variant="error" message={errore} /> : null}

            <div className="sister-form-actions">
              <Button severity="secondary" type="button" onClick={() => chiudi(false)}>
                {t('actions.cancel')}
              </Button>
              <Button
                disabled={righe.length === 0 || importa.isPending || codaAttiva}
                onClick={inserisci}
              >
                <Upload aria-hidden="true" size={15} />
                {t('import.inserisci', { n: righe.length })}
              </Button>
            </div>
          </div>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  );
}
