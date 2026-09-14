// The letterhead view: pick a company and a document type, fill the form,
// watch the page build itself on the right, download the Word file.
//
// Split from the standalone app's single 1,200-line component: state and
// layout here, each group of fields in its own section, validation in
// utils/validazione, generation in utils/docxGenerator.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Minus, Plus } from 'lucide-react';
import { Button } from '../../components/Button.js';
import { SelectField } from '../../components/SelectField.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { AZIENDE, TIPI_DOCUMENTO, type Azienda } from './data/aziende.js';
import { DocumentPreview } from './components/DocumentPreview.js';
import { CartaForm } from './components/CartaForm.js';
import { Section } from './components/Section.js';
import { COPPIE_LETTERE, haLettere, type CampoImporto } from './utils/lettere.js';
import { anagraficaEffettiva } from './utils/anagrafica.js';
import { aziendeDestinatarie, aziendeMittenti } from './utils/aziendeEffettive.js';
import { importoInLettere } from './utils/numeroInLettere.js';
import { oggettoPerTipo } from './utils/oggetto.js';
import { generateDocx } from './utils/docxGenerator.js';
import { missingTutto } from './utils/validazione.js';
import { datiIniziali } from './formState.js';
import { useCartaTemplates, useCartaFirmatari, useCartaAziende } from './hooks.js';
import {
  testiAggiornati,
  testiDiFabbrica,
  testiEffettivi,
  type TestiLettera,
} from './utils/testiEffettivi.js';
import type { CartaFormData, TipoLettera } from './types.js';
import './carta.css';

export function CartaScreen() {
  const { t } = useTranslation('carta');
  const [azId, setAzId] = useState(AZIENDE[0]!.id);
  const [tipo, setTipo] = useState<TipoLettera>('proposta');
  const [formData, setFormData] = useState<CartaFormData>(() => datiIniziali(AZIENDE[0]!));
  // The page is 794px wide (A4 at 96dpi). 0.9 fits comfortably beside the
  // form on a laptop; the control exists because the right size depends on
  // the screen, and reading a dense legal body at 0.72 is a squint.
  // The admin's overrides, where any exist; the shipped text otherwise.
  const { data: templates } = useCartaTemplates();
  const overrides = useMemo(() => templates?.templates ?? [], [templates]);
  // Same contract for who may sign: the admin's list where one exists.
  const { data: firmatariData } = useCartaFirmatari();
  const anagrafica = useMemo(() => anagraficaEffettiva(firmatariData?.anagrafica), [firmatariData]);
  // Shipped companies plus the ones an administrator has added. Senders and
  // recipients are two different lists: a company added purely to be written
  // to is not offered as a sender.
  const { data: aziendeData } = useCartaAziende();
  const custom = useMemo(() => aziendeData?.aziende ?? [], [aziendeData]);
  const mittenti = useMemo(() => aziendeMittenti(custom), [custom]);
  const destinatarie = useMemo(() => aziendeDestinatarie(custom), [custom]);
  // La formula effettiva per il tipo scelto: quella dell'amministratore dove
  // c'e', quella di fabbrica altrimenti.
  const testiCorrenti = useMemo(() => testiEffettivi(tipo, overrides), [tipo, overrides]);
  // La formula messa nel modulo l'ultima volta, per riconoscere i campi che
  // l'utente NON ha toccato. In un ref e non in uno stato: cambiarla non deve
  // ridisegnare niente da sola — serve solo al confronto qui sotto.
  const semeTesti = useRef<TestiLettera>(testiDiFabbrica('proposta'));

  // Il modulo copia la formula nei propri campi, e da quel momento i due
  // vivono separati: senza questo, le modifiche dell'amministratore non si
  // vedrebbero mai nel modulo che si compila.
  //
  // Succede perche' la copia avviene una volta sola, al montaggio, quando la
  // richiesta degli override non e' ancora tornata — e a quel punto l'unico
  // testo disponibile e' quello di fabbrica. L'unico posto che rileggeva la
  // formula era il cambio di tipo documento, per cui la modifica compariva
  // solo cambiando tipo e tornando indietro.
  useEffect(() => {
    const seme = semeTesti.current;
    semeTesti.current = testiCorrenti;
    setFormData((f) => {
      const agg = testiAggiornati(
        { apertura: f.apertura, corpo: f.testo, chiusura: f.chiusura },
        seme,
        testiCorrenti,
      );
      return { ...f, apertura: agg.apertura, testo: agg.corpo, chiusura: agg.chiusura };
    });
  }, [testiCorrenti]);

  const [zoom, setZoom] = useState(0.9);
  const [generando, setGenerando] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  const azienda = useMemo(
    () => mittenti.find((a) => a.id === azId) ?? mittenti[0]!,
    [azId, mittenti],
  );
  const mancanti = useMemo(() => missingTutto(tipo, azienda, formData), [tipo, azienda, formData]);

  // Which amounts the user has taken over by hand. Everything else keeps its
  // words in step with the figure automatically.
  const [lettereManuali, setLettereManuali] = useState<Partial<Record<CampoImporto, boolean>>>({});

  const set = <K extends keyof CartaFormData>(campo: K, valore: CartaFormData[K]) =>
    setFormData((f) => {
      const next = { ...f, [campo]: valore };
      // Typing a figure rewrites its companion in words, in the same update:
      // the document quotes both, and a figure that has moved on while its
      // words have not is exactly the discrepancy that makes the words
      // authoritative in the first place. Unless the user is writing them.
      if (haLettere(campo) && !lettereManuali[campo]) {
        const parola = typeof valore === 'string' && valore ? importoInLettere(valore) : '';
        next[COPPIE_LETTERE[campo]] = parola;
      }
      return next;
    });

  // Handing the words back to the machine recomputes them at once, so the
  // field cannot sit there stale and grey after the switch.
  const cambiaModoLettere = (campo: CampoImporto) =>
    setLettereManuali((m) => {
      const eraManuale = m[campo] ?? false;
      if (eraManuale) {
        setFormData((f) => ({
          ...f,
          [COPPIE_LETTERE[campo]]: f[campo] ? importoInLettere(f[campo]) : '',
        }));
      }
      return { ...m, [campo]: !eraManuale };
    });

  // Fills the recipient block from a company already on file. One state
  // update, not six calls to `set`: the six fields belong to a single act,
  // and a half-applied recipient must never be a state the form can be in.
  // `referente` is deliberately left alone — it names a person, not the
  // company, so it is not something the registry can know.
  function compilaDestinatario(az: Azienda) {
    setFormData((f) => ({
      ...f,
      // `?? ''` throughout: several entries in the registry carry no PEC or
      // no tax code, and an absent value has to land in the form as an empty
      // field the user can fill, never as the string "undefined" in a letter.
      destinatarioNome: az.nome ?? '',
      destinatarioVia: az.via ?? '',
      destinatarioCap: az.cap ?? '',
      destinatarioCitta: az.citta ?? '',
      destinatarioPec: az.pec ?? '',
      destinatarioCF: az.cf ?? '',
    }));
  }

  function cambiaTipo(nuovo: TipoLettera) {
    setTipo(nuovo);
    // Each document type brings its own boilerplate — an admin's override
    // where one exists, the shipped text otherwise. Switching type replaces
    // the boilerplate but leaves the recipient and figures already typed.
    const testi = testiEffettivi(nuovo, overrides);
    // Anche il seme, o l'effetto qui sopra confronterebbe i campi appena
    // scritti con la formula del tipo PRECEDENTE.
    semeTesti.current = testi;
    setFormData((f) => ({
      ...f,
      // The subject names the instrument, so it follows the type — unless the
      // user has written their own, which survives the switch untouched.
      oggetto: oggettoPerTipo(nuovo, f.oggetto),
      apertura: testi.apertura,
      testo: testi.corpo,
      chiusura: testi.chiusura,
    }));
  }

  async function scarica() {
    setErrore(null);
    setGenerando(true);
    try {
      await generateDocx(azienda, { ...formData, tipo });
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t('errors.generateFailed'));
    } finally {
      setGenerando(false);
    }
  }

  return (
    <div className="carta-screen">
      <header className="carta-header">
        <div>
          <h1 className="carta-title">{t('title')}</h1>
          <p className="carta-subtitle">{t('subtitle')}</p>
        </div>
        <Button onClick={() => void scarica()} disabled={generando}>
          <Download aria-hidden="true" size={15} />
          {generando ? t('actions.generating') : t('actions.download')}
        </Button>
      </header>

      {errore ? <StatusDisplay variant="error" message={errore} /> : null}

      <div className="carta-layout">
        <div className="carta-form">
          {/* The two choices everything else depends on, in their own block:
              which company is writing, and what kind of document it is. They
              decide which of the blocks below even appear. */}
          <Section title={t('sezioni.documento')}>
            <SelectField
              label={t('fields.azienda')}
              id="carta-azienda"
              value={azId}
              onChange={(e) => setAzId(e.target.value)}
            >
              {mittenti.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome ?? a.id}
                </option>
              ))}
            </SelectField>

            <SelectField
              label={t('fields.tipo')}
              id="carta-tipo"
              value={tipo}
              onChange={(e) => cambiaTipo(e.target.value as TipoLettera)}
            >
              {TIPI_DOCUMENTO.map((td) => (
                <option key={td.id} value={td.id}>
                  {td.label}
                </option>
              ))}
            </SelectField>
          </Section>

          <CartaForm
            azienda={azienda}
            tipo={tipo}
            formData={formData}
            set={set}
            compilaDestinatario={compilaDestinatario}
            lettereManuali={lettereManuali}
            cambiaModoLettere={cambiaModoLettere}
            anagrafica={anagrafica}
            destinatarie={destinatarie}
          />

          {mancanti.length > 0 ? (
            <StatusDisplay
              variant="info"
              message={t('states.missing', { campi: mancanti.join(', ') })}
            />
          ) : null}
        </div>

        <div className="carta-preview">
          <div className="carta-zoom">
            <button
              type="button"
              className="carta-zoom-btn"
              aria-label={t('actions.zoomOut')}
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))}
              disabled={zoom <= 0.5}
            >
              <Minus aria-hidden="true" size={14} />
            </button>
            <span className="carta-zoom-value">
              {t('actions.zoomValue', { pct: Math.round(zoom * 100) })}
            </span>
            <button
              type="button"
              className="carta-zoom-btn"
              aria-label={t('actions.zoomIn')}
              onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 10) / 10))}
              disabled={zoom >= 1.5}
            >
              <Plus aria-hidden="true" size={14} />
            </button>
          </div>
          <DocumentPreview
            azienda={azienda}
            formData={formData}
            tipo={tipo}
            scale={zoom}
            onBodyChange={(html) => set('testo', html)}
          />
        </div>
      </div>
    </div>
  );
}
