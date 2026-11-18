// The person's scheda, "Dettagli" tab: who the code belongs to and the
// portfolio, the SISTER search with its progress province by province, and
// the properties found, grouped by province and municipality.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Download, Pencil, RefreshCw, Search, Trash2 } from 'lucide-react';
import {
  descrizioneCategoria,
  riepilogoImmobili,
  type ImmobileSister,
  type PersonaSisterView,
} from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { Field } from '../../components/Field.js';
import { TextInput } from '../../components/TextInput.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { Badge } from '../../components/Badge.js';
import { formatTimestamp, formatText } from '../dashboard/DataTable/formatting.js';
import { translateApiError } from '../../lib/translateApiError.js';
import {
  useAggiornaPortafoglio,
  useAvanzamento,
  useAvviaRicerca,
  usePersone,
  usePortafogli,
} from './hooks.js';
import { useGruppiDi } from '../gruppi/hooks.js';
import { nomeFileCsv, scaricaCsv } from '../../lib/csv.js';
import { csvPersone } from './esporta.js';
import { StatoPersona } from './StatoPersona.js';
import { Partecipazioni, PulsantePartecipazioni } from './Partecipazioni.js';

export interface PersonaDettagliProps {
  persona: PersonaSisterView;
  abilitata: boolean;
  onDelete: () => void;
}

function CopiaCodice({ valore }: { valore: string }) {
  const { t } = useTranslation('sister');
  const [copiato, setCopiato] = useState(false);
  return (
    <span className="sister-cf-copia">
      <span className="sister-cf">{valore}</span>
      <Button
        severity="ghost"
        size="small"
        aria-label={t('actions.copia')}
        onClick={() => {
          void navigator.clipboard?.writeText(valore).then(() => {
            setCopiato(true);
            setTimeout(() => setCopiato(false), 1500);
          });
        }}
      >
        {copiato ? <Check aria-hidden="true" size={13} /> : <Copy aria-hidden="true" size={13} />}
        {copiato ? t('actions.copiato') : t('actions.copia')}
      </Button>
    </span>
  );
}

function Portafoglio({ persona }: { persona: PersonaSisterView }) {
  const { t } = useTranslation('sister');
  const aggiorna = useAggiornaPortafoglio(persona.id);
  const portafogli = usePortafogli();
  const [modifica, setModifica] = useState(false);
  const [valore, setValore] = useState(persona.portafoglio);
  const [errore, setErrore] = useState<string | null>(null);

  if (!modifica) {
    return (
      <span className="sister-portafoglio">
        <span>{persona.portafoglio}</span>
        <Button
          severity="ghost"
          size="small"
          onClick={() => {
            setValore(persona.portafoglio);
            setErrore(null);
            setModifica(true);
          }}
        >
          <Pencil aria-hidden="true" size={13} />
          {t('actions.modifica')}
        </Button>
      </span>
    );
  }
  return (
    <form
      className="sister-portafoglio-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valore.trim()) return;
        aggiorna.mutate(valore.trim(), {
          onSuccess: () => setModifica(false),
          onError: (err) => setErrore(translateApiError(t, err, t('drawer.saveError'))),
        });
      }}
    >
      <Field label={t('persona.portafoglio')} htmlFor="sister-portafoglio-modifica">
        <TextInput
          id="sister-portafoglio-modifica"
          list="sister-portafogli-modifica"
          value={valore}
          maxLength={80}
          autoComplete="off"
          onChange={(e) => setValore(e.target.value)}
        />
        <datalist id="sister-portafogli-modifica">
          {(portafogli.data?.portafogli ?? []).map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </Field>
      <div className="sister-form-actions">
        <Button severity="secondary" size="small" type="button" onClick={() => setModifica(false)}>
          {t('actions.cancel')}
        </Button>
        <Button size="small" type="submit" disabled={aggiorna.isPending || !valore.trim()}>
          {t('actions.salva')}
        </Button>
      </div>
      {errore ? <StatusDisplay variant="error" message={errore} /> : null}
    </form>
  );
}

function Ricerca({ persona, abilitata }: { persona: PersonaSisterView; abilitata: boolean }) {
  const { t } = useTranslation('sister');
  const avvia = useAvviaRicerca();
  const { avanzamento, errore } = useAvanzamento(persona.id);
  const occupata = avanzamento !== null || persona.in_corso;
  const nazionale = persona.ricerca_nazionale;
  const tipo = (x: 'F' | 'T') => t(`ricerca.tipo.${x}`);

  const totali = useMemo(() => {
    const province = nazionale?.province ?? [];
    return {
      fabbricati: province.reduce((n, p) => n + p.fabbricati, 0),
      terreni: province.reduce((n, p) => n + p.terreni, 0),
      province: province.length,
    };
  }, [nazionale]);

  const daCompletare = persona.stato === 'da_completare' || persona.stato === 'errore';

  return (
    <section className="sister-box" aria-labelledby="sister-ricerca-title">
      <div className="sister-box-head">
        <h3 id="sister-ricerca-title" className="sister-section-title">
          {t('ricerca.title')}
        </h3>
        <StatoPersona stato={persona.stato} inCorso={occupata} />
      </div>

      {nazionale ? (
        <p className="sister-meta">
          {t('ricerca.nazionale', {
            quando: formatTimestamp(nazionale.at),
            chi: nazionale.by_nome ?? '—',
          })}{' '}
          {nazionale.esito === 'nessun_immobile'
            ? t('ricerca.nessunImmobile')
            : t('ricerca.trovati', totali)}
        </p>
      ) : (
        <p className="sister-meta">{t('ricerca.mai')}</p>
      )}

      {avanzamento ? (
        <p className="sister-avanzamento" role="status">
          <RefreshCw aria-hidden="true" size={14} className="sister-spin" />
          {avanzamento.fase === 'nazionale'
            ? t('ricerca.faseNazionale')
            : t('ricerca.faseProvincia', {
                provincia: avanzamento.denominazione ?? avanzamento.provincia,
                tipo: tipo(avanzamento.tipo),
                n: avanzamento.n,
                totale: avanzamento.totale,
              })}
        </p>
      ) : persona.in_corso ? (
        <p className="sister-avanzamento" role="status">
          {t('ricerca.inCorsoAltrove')}
        </p>
      ) : null}

      {errore ? (
        <StatusDisplay
          variant="error"
          message={translateApiError(t, errore, t('drawer.saveError'))}
        />
      ) : null}

      {persona.province.length > 0 ? (
        <ul className="sister-province">
          {persona.province.map((p) => {
            const corrente = avanzamento?.fase === 'provincia' && avanzamento.chiave === p.chiave;
            return (
              <li
                key={p.chiave}
                className="sister-provincia"
                data-stato={corrente ? 'in_corso' : p.stato}
              >
                <span className="sister-provincia-nome">
                  {t('ricerca.voce', {
                    denominazione: p.denominazione ?? p.provincia,
                    provincia: p.provincia,
                    tipo: tipo(p.tipo_catasto),
                  })}
                  <small>{t('ricerca.attesi', { n: p.attesi })}</small>
                </span>
                <span className="sister-provincia-esito">
                  {corrente ? (
                    <Badge variant="accent">{t('ricerca.inCorso')}</Badge>
                  ) : p.stato === 'pronta' ? (
                    <Badge variant="success">
                      {t('ricerca.trovatiVoce', {
                        n: p.immobili.length,
                        quando: p.at ? formatTimestamp(p.at) : '—',
                      })}
                    </Badge>
                  ) : p.stato === 'errore' ? (
                    <Badge variant="danger">{t('ricerca.errore')}</Badge>
                  ) : (
                    <Badge variant="neutral">{t('ricerca.daCercare')}</Badge>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="sister-azioni">
        {!nazionale ? (
          <Button disabled={!abilitata || occupata} onClick={() => avvia(persona.id, 'completa')}>
            <Search aria-hidden="true" size={15} />
            {t('actions.cerca')}
          </Button>
        ) : (
          <>
            {daCompletare ? (
              <Button
                disabled={!abilitata || occupata}
                onClick={() => avvia(persona.id, 'mancanti')}
              >
                <Search aria-hidden="true" size={15} />
                {persona.stato === 'errore' ? t('actions.riprova') : t('actions.continua')}
              </Button>
            ) : null}
            <Button
              severity="secondary"
              disabled={!abilitata || occupata}
              onClick={() => avvia(persona.id, 'completa')}
            >
              <RefreshCw aria-hidden="true" size={15} />
              {t('actions.aggiorna')}
            </Button>
          </>
        )}
      </div>
      {!abilitata ? <p className="sister-meta">{t('states.nonConfigurata')}</p> : null}
      <p className="sister-fonte">{t('ricerca.fonte')}</p>
    </section>
  );
}

/** Province, then municipality: how the properties are listed. */
function gruppi(persona: PersonaSisterView) {
  const per = new Map<string, { comune: string; provincia: string; immobili: ImmobileSister[] }>();
  for (const p of persona.province) {
    for (const i of p.immobili) {
      const comune = i.comune ?? '—';
      const chiave = `${p.provincia}|${comune}`;
      const g = per.get(chiave) ?? { comune, provincia: p.provincia, immobili: [] };
      g.immobili.push(i);
      per.set(chiave, g);
    }
  }
  return [...per.values()].sort(
    (a, b) => a.provincia.localeCompare(b.provincia) || a.comune.localeCompare(b.comune, 'it'),
  );
}

/** "A/2" with what it is underneath; a land quality ("VIGNETO") as it is. */
function Categoria({ categoria }: { categoria: string | null }) {
  const descrizione = descrizioneCategoria(categoria);
  return (
    <span className="sister-categoria">
      <span>{formatText(categoria)}</span>
      {descrizione ? <small>{descrizione}</small> : null}
    </span>
  );
}

function Immobili({ persona }: { persona: PersonaSisterView }) {
  const { t } = useTranslation('sister');
  const elenco = useMemo(() => gruppi(persona), [persona]);
  const riepilogo = useMemo(
    () => riepilogoImmobili(persona.province.flatMap((p) => p.immobili)),
    [persona],
  );
  return (
    <section aria-labelledby="sister-immobili-title">
      <h3 id="sister-immobili-title" className="sister-section-title">
        {t('immobili.title')}
      </h3>
      {riepilogo.length > 0 ? (
        <ul className="sister-riepilogo" aria-label={t('immobili.riepilogo')}>
          {riepilogo.map((r) => (
            <li key={r.gruppo}>
              <span>{t(`immobili.gruppi.${r.gruppo}`)}</span>
              <strong>{r.n}</strong>
            </li>
          ))}
        </ul>
      ) : null}
      {elenco.length === 0 ? (
        <p className="sister-meta">{t('immobili.nessuno')}</p>
      ) : (
        elenco.map((g) => (
          <div key={`${g.provincia}|${g.comune}`} className="sister-gruppo">
            <h4 className="sister-gruppo-title">
              {t('immobili.gruppo', { comune: g.comune, provincia: g.provincia })}
            </h4>
            <div className="sister-immobili-scroll">
              <table className="sister-immobili">
                <thead>
                  <tr>
                    <th scope="col">{t('immobili.tipo')}</th>
                    <th scope="col">{t('immobili.titolarita')}</th>
                    <th scope="col">{t('immobili.sezione')}</th>
                    <th scope="col">{t('immobili.foglio')}</th>
                    <th scope="col">{t('immobili.particella')}</th>
                    <th scope="col">{t('immobili.subalterno')}</th>
                    <th scope="col">{t('immobili.categoria')}</th>
                    <th scope="col">{t('immobili.classe')}</th>
                    <th scope="col">{t('immobili.consistenza')}</th>
                    <th scope="col">{t('immobili.rendita')}</th>
                    <th scope="col">{t('immobili.indirizzo')}</th>
                  </tr>
                </thead>
                <tbody>
                  {g.immobili.map((i, n) => (
                    <tr key={`${i.tipo_catasto}-${i.foglio}-${i.particella}-${i.subalterno}-${n}`}>
                      <td>{t(`immobili.tipoValore.${i.tipo_catasto}`)}</td>
                      <td className="sister-immobili-testo">{formatText(i.titolarita)}</td>
                      <td>{formatText(i.sezione)}</td>
                      <td>{formatText(i.foglio)}</td>
                      <td>{formatText(i.particella)}</td>
                      <td>{formatText(i.subalterno)}</td>
                      <td>
                        <Categoria categoria={i.categoria} />
                      </td>
                      <td>{formatText(i.classe)}</td>
                      <td>{formatText(i.consistenza ?? i.superficie)}</td>
                      <td>
                        {i.tipo_catasto === 'F'
                          ? formatText(i.rendita)
                          : t('immobili.redditi', {
                              dominicale: i.reddito_dominicale ?? '—',
                              agrario: i.reddito_agrario ?? '—',
                            })}
                      </td>
                      <td className="sister-immobili-testo">{formatText(i.indirizzo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}
    </section>
  );
}

export function PersonaDettagli({ persona, abilitata, onDelete }: PersonaDettagliProps) {
  const { t } = useTranslation('sister');
  const n = persona.nominativo;
  const gruppiDi = useGruppiDi('/sister');
  const gruppi = gruppiDi(persona.id);
  // The list row carries the summary the CSV holds (counts, state).
  const riga = usePersone().data?.persone.find((r) => r.id === persona.id);
  return (
    <div className="sister-dettagli">
      <section aria-labelledby="sister-persona-title">
        <h3 id="sister-persona-title" className="sister-section-title">
          {t('persona.title')}
        </h3>
        <dl className="workspace-facts">
          <div>
            <dt>{t('persona.codiceFiscale')}</dt>
            <dd>
              <CopiaCodice valore={persona.codice_fiscale} />
            </dd>
          </div>
          <div>
            <dt>{t('persona.nominativo')}</dt>
            <dd>
              {n && (n.cognome || n.nome)
                ? [n.cognome, n.nome].filter(Boolean).join(' ')
                : t('persona.nonAncora')}
            </dd>
          </div>
          {n?.data_nascita || n?.luogo_nascita ? (
            <div>
              <dt>{t('persona.nascita')}</dt>
              <dd>
                {t('persona.nascitaValore', {
                  data: n.data_nascita ?? '—',
                  luogo: n.luogo_nascita ?? '—',
                })}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t('persona.portafoglio')}</dt>
            <dd>
              <Portafoglio key={persona.portafoglio} persona={persona} />
            </dd>
          </div>
          <div>
            <dt>{t('persona.gruppi')}</dt>
            <dd>{gruppi.length > 0 ? gruppi.join(', ') : t('persona.nessunGruppo')}</dd>
          </div>
          <div>
            <dt>{t('persona.inseritaDa')}</dt>
            <dd>
              {t('persona.daQuando', {
                quando: formatTimestamp(persona.creata_at),
                chi: persona.creata_by_nome ?? '—',
              })}
            </dd>
          </div>
        </dl>
        <div className="sister-persona-azioni">
          <PulsantePartecipazioni personaId={persona.id} />
          <Button
            severity="secondary"
            size="small"
            disabled={!riga}
            onClick={() => {
              if (!riga) return;
              scaricaCsv(
                nomeFileCsv('persona', riga.nominativo ?? ''),
                csvPersone([riga], gruppiDi, t),
              );
            }}
          >
            <Download aria-hidden="true" size={14} />
            {t('csv.scarica')}
          </Button>
        </div>
      </section>

      <Ricerca persona={persona} abilitata={abilitata} />
      <Immobili persona={persona} />
      <Partecipazioni personaId={persona.id} />

      <div className="sister-elimina">
        <Button severity="secondary" size="small" onClick={onDelete}>
          <Trash2 aria-hidden="true" size={14} />
          {t('actions.elimina')}
        </Button>
      </div>
    </div>
  );
}
