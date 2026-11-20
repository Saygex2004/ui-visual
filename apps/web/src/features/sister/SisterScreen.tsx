// The "Ricerche Sister" view: the people searched on SISTER, a filter bar,
// the person's scheda, and the form that adds a person and starts their
// search. Laid out like a cluster (dashboard.css) so it reads as the same
// application.
import { useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ListRestart, Plus, Search, Upload } from 'lucide-react';
import { STATI_PERSONA_SISTER } from '@pvp/shared';
import { Field } from '../../components/Field.js';
import { TextInput } from '../../components/TextInput.js';
import { SelectField } from '../../components/SelectField.js';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from '../../components/Dialog.js';
import { ApiError } from '../../lib/apiClient.js';
import { translateApiError, translateLoadError } from '../../lib/translateApiError.js';
import {
  useAvviaRicerca,
  useCoda,
  useCreaPersona,
  usePersone,
  useRicercheInCorso,
} from './hooks.js';
import {
  daCompletare,
  filtraPersone,
  ordinaPersone,
  portafogliPresenti,
  type SortPersone,
} from './sisterData.js';
import { PersoneTable } from './PersoneTable.js';
import { PersonaDrawer } from './PersonaDrawer.js';
import { NuovaPersonaForm } from './NuovaPersonaForm.js';
import { ImportaDialog } from './ImportaDialog.js';
import { GruppiBar } from '../gruppi/GruppiBar.js';
import { useGruppi, useGruppiDelleRighe, useGruppiDi } from '../gruppi/hooks.js';
import { csvPersone } from './esporta.js';
import { nomeFileCsv, scaricaCsv } from '../../lib/csv.js';
import { CodaBanner } from './CodaBanner.js';
import type { PannelloPersona, SisterSearch } from './urlState.js';
import '../dashboard/dashboard.css';
import './sister.css';

export function SisterScreen() {
  const { t } = useTranslation('sister');
  const search = useSearch({ from: '/protected-layout/sister' });
  const navigate = useNavigate({ from: '/sister' });
  const { data, isLoading, isError, error } = usePersone();
  const crea = useCreaPersona();
  const avvia = useAvviaRicerca();
  const inCorso = useRicercheInCorso();
  const coda = useCoda();
  const [importando, setImportando] = useState(false);
  const [selezionati, setSelezionati] = useState<ReadonlySet<string>>(new Set());
  const gruppi = useGruppi('/sister').data?.gruppi ?? [];
  const gruppiDi = useGruppiDi('/sister');
  const gruppiRighe = useGruppiDelleRighe('/sister');
  // A link to a group since deleted shows everyone, as the select does.
  const membriGruppo = useMemo(() => {
    const g = gruppi.find((x) => x.id === search.gruppo);
    return g ? new Set(g.membri) : null;
  }, [gruppi, search.gruppo]);
  // Kept out of the URL on purpose: it holds codes and names.
  const [q, setQ] = useState('');
  const [creando, setCreando] = useState(false);
  const [erroreCrea, setErroreCrea] = useState<{ message: string; esistente?: string } | null>(
    null,
  );

  const patch = (p: Partial<SisterSearch>) =>
    void navigate({ to: '/sister', search: (prev) => ({ ...prev, ...p }), replace: true });

  const righe = useMemo(() => data?.persone ?? [], [data]);
  const visibili = useMemo(
    () =>
      ordinaPersone(
        filtraPersone(membriGruppo ? righe.filter((r) => membriGruppo.has(r.id)) : righe, {
          q,
          portafoglio: search.portafoglio,
          stato: search.stato,
        }),
        search.sort,
        search.dir ?? 'asc',
      ),
    [righe, membriGruppo, q, search.portafoglio, search.stato, search.sort, search.dir],
  );
  const portafogli = useMemo(() => portafogliPresenti(righe), [righe]);
  const filtriAttivi = Boolean(q || search.portafoglio || search.stato || membriGruppo);
  // A ticked person deleted meanwhile drops out of the selection.
  const scelti = useMemo(() => {
    const esistenti = new Set(righe.map((r) => r.id));
    return [...selezionati].filter((id) => esistenti.has(id));
  }, [righe, selezionati]);
  const abilitata = data?.abilitata ?? false;
  const daFare = useMemo(() => daCompletare(righe), [righe]);

  function apri(id: string, pannello: PannelloPersona = 'dettagli') {
    void navigate({ to: '/sister', search: (prev) => ({ ...prev, persona: id, pannello }) });
  }

  function chiudi() {
    void navigate({
      to: '/sister',
      search: (prev) => {
        const { persona: _p, pannello: _q, ...rest } = prev;
        return rest;
      },
    });
  }

  function scarica(ids: readonly string[], nome: string) {
    const scelti = new Set(ids);
    scaricaCsv(
      nomeFileCsv('persone', nome),
      csvPersone(
        righe.filter((r) => scelti.has(r.id)),
        gruppiDi,
        t,
      ),
    );
  }

  function ordina(key: SortPersone) {
    const dir = search.sort === key && (search.dir ?? 'asc') === 'asc' ? 'desc' : 'asc';
    patch({ sort: key, dir });
  }

  function azzera() {
    setQ('');
    patch({ portafoglio: undefined, stato: undefined, gruppo: undefined });
  }

  function inserisci(dati: { codice_fiscale: string; portafoglio: string }) {
    setErroreCrea(null);
    crea.mutate(dati, {
      onSuccess: (res) => {
        setCreando(false);
        apri(res.persona.id);
        // One click: inserted, then searched (DOMAIN_RULES.md §16).
        if (res.abilitata) avvia(res.persona.id, 'completa');
      },
      onError: (err) => {
        const esistente =
          err instanceof ApiError && typeof err.details.id === 'string'
            ? err.details.id
            : undefined;
        setErroreCrea({ message: translateApiError(t, err, t('form.saveError')), esistente });
      },
    });
  }

  return (
    <div className="area-view sister-view">
      <header className="area-header">
        <div className="area-header-main">
          <button
            type="button"
            className="area-back-control"
            onClick={() => void navigate({ to: '/' })}
          >
            {t('backControl')}
          </button>
          <h1 className="area-title">{t('title')}</h1>
          <p className="sister-subtitle">{t('subtitle')}</p>
        </div>
        <div className="sister-header-azioni">
          {abilitata && daFare.length > 0 && !coda.stato.attiva ? (
            <Button severity="secondary" onClick={() => coda.avvia(daFare)}>
              <ListRestart aria-hidden="true" size={15} />
              {t('coda.completa', { n: daFare.length })}
            </Button>
          ) : null}
          <Button severity="secondary" onClick={() => setImportando(true)}>
            <Upload aria-hidden="true" size={15} />
            {t('import.apri')}
          </Button>
          <Button
            onClick={() => {
              setErroreCrea(null);
              setCreando(true);
            }}
          >
            <Plus aria-hidden="true" size={15} />
            {t('actions.new')}
          </Button>
        </div>
      </header>

      <CodaBanner righe={righe} />

      {isLoading ? <StatusDisplay variant="loading" message={t('states.loading')} /> : null}
      {isError ? (
        <StatusDisplay variant="error" message={translateLoadError(t, error, 'states.loadError')} />
      ) : null}
      {data && !abilitata ? (
        <StatusDisplay variant="info" message={t('states.nonConfigurata')} />
      ) : null}

      {data ? (
        <section className="cluster-section">
          <div className="dashboard-toolbar">
            <div className="dashboard-toolbar-fields">
              <Field
                label={t('filters.searchLabel')}
                htmlFor="sister-q"
                className="dashboard-toolbar-search-field"
              >
                <span className="dashboard-toolbar-search">
                  <Search aria-hidden="true" size={14} className="dashboard-toolbar-search-icon" />
                  <TextInput
                    id="sister-q"
                    type="search"
                    autoComplete="off"
                    placeholder={t('filters.searchPlaceholder')}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </span>
              </Field>
              <SelectField
                label={t('filters.portafoglioLabel')}
                fieldClassName="dashboard-toolbar-select"
                value={search.portafoglio ?? ''}
                onChange={(e) => patch({ portafoglio: e.target.value || undefined })}
              >
                <option value="">{t('filters.allPortafogli')}</option>
                {portafogli.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label={t('filters.statoLabel')}
                fieldClassName="dashboard-toolbar-select"
                value={search.stato ?? ''}
                onChange={(e) =>
                  patch({ stato: (e.target.value || undefined) as SisterSearch['stato'] })
                }
              >
                <option value="">{t('filters.allStati')}</option>
                {STATI_PERSONA_SISTER.map((v) => (
                  <option key={v} value={v}>
                    {t(`stato.${v}`)}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="dashboard-toolbar-footer">
              <div className="dashboard-toolbar-chips">
                {filtriAttivi ? (
                  <Button severity="secondary" size="small" onClick={azzera}>
                    {t('filters.reset')}
                  </Button>
                ) : null}
              </div>
              <span className="dashboard-toolbar-count" role="status">
                {t('filters.count', { visible: visibili.length, total: righe.length })}
              </span>
            </div>
          </div>
          <GruppiBar
            base="/sister"
            gruppo={search.gruppo}
            onGruppo={(id) => patch({ gruppo: id })}
            selezionati={scelti}
            onDeseleziona={() => setSelezionati(new Set())}
            scarica={scarica}
          />
          <PersoneTable
            rows={visibili}
            sortKey={search.sort}
            sortDir={search.dir ?? 'asc'}
            inCorso={inCorso}
            onSort={ordina}
            onOpen={(id) => apri(id)}
            emptyMessage={filtriAttivi ? t('table.noMatches') : t('table.empty')}
            onEmptyReset={filtriAttivi ? azzera : undefined}
            gruppi={gruppiRighe}
            selezione={{
              selezionati,
              onCambia: (ids, on) =>
                setSelezionati((prima) => {
                  const dopo = new Set(prima);
                  for (const id of ids) {
                    if (on) dopo.add(id);
                    else dopo.delete(id);
                  }
                  return dopo;
                }),
            }}
          />
        </section>
      ) : null}

      {search.persona ? (
        <PersonaDrawer
          key={search.persona}
          id={search.persona}
          pannello={search.pannello ?? 'dettagli'}
          onPannello={(p) => patch({ pannello: p })}
          onClose={chiudi}
        />
      ) : null}

      <ImportaDialog
        open={importando}
        codaAttiva={coda.stato.attiva}
        onOpenChange={setImportando}
        onImportati={(ids) => {
          if (abilitata) coda.avvia(ids);
        }}
      />

      <DialogRoot
        open={creando}
        onOpenChange={(open) => {
          setCreando(open);
          if (!open) setErroreCrea(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay className="sister-window-backdrop" />
          <DialogContent className="sister-window">
            <div className="sister-window-header">
              <DialogTitle className="sister-window-title">{t('actions.new')}</DialogTitle>
            </div>
            <div className="sister-window-content">
              {erroreCrea ? (
                <div className="sister-create-error">
                  <StatusDisplay variant="error" message={erroreCrea.message} />
                  {erroreCrea.esistente ? (
                    <Button
                      severity="secondary"
                      size="small"
                      onClick={() => {
                        setCreando(false);
                        apri(erroreCrea.esistente!);
                      }}
                    >
                      {t('form.apriEsistente')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <NuovaPersonaForm
                cercaSubito={abilitata}
                submitting={crea.isPending}
                onSubmit={inserisci}
                onCancel={() => setCreando(false)}
              />
            </div>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>
    </div>
  );
}
