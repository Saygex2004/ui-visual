// The "Procedure concorsuali" view: tabs (Procedure principali / Fallimenti)
// over a filter bar and the table, the scheda drawer, and the form for a
// procedure entered by hand. Laid out like a cluster (dashboard.css) so it
// reads as the same application.
import { useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArchiveRestore, GitMerge, Plus, Search } from 'lucide-react';
import {
  FONTI_PROCEDURA,
  STATI_RELAZIONE,
  TIPI_PROCEDURA,
  soggettoProcedura,
  type ProceduraOperatoreInput,
} from '@pvp/shared';
import { TabsRoot, TabsPanel } from '../../components/Tabs.js';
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
import { BucketTabs } from '../dashboard/BucketTabs.js';
import { useMyThreadsMap } from '../chat/hooks.js';
import { useMe } from '../auth/hooks.js';
import { useCreateProcedura, useProcedure, useProcedureRimosse } from './hooks.js';
import { esportaProcedure } from './api.js';
import { csvProcedure } from './esporta.js';
import { GruppiBar } from '../gruppi/GruppiBar.js';
import { useGruppi, useGruppiDelleRighe, useGruppiDi } from '../gruppi/hooks.js';
import { nomeFileCsv, scaricaCsv } from '../../lib/csv.js';
import {
  NESSUNA,
  filtraProcedure,
  filtriAttivi,
  ordinaProcedure,
  tribunaliPresenti,
  type ProcedureFilters,
  type SortProcedure,
} from './procedureData.js';
import { ProcedureTable } from './ProcedureTable.js';
import { ProceduraDrawer } from './ProceduraDrawer.js';
import { ProceduraForm } from './ProceduraForm.js';
import { ProcedureRimosse } from './ProcedureRimosse.js';
import { ProcedureDaRiconciliare, daRiconciliare } from './ProcedureDaRiconciliare.js';
import { ORDINE_VALUTAZIONI } from './Valutazione.js';
import type { PannelloProcedura, ProcedureSearch } from './urlState.js';
import '../dashboard/dashboard.css';
import './procedure.css';

const FILTRI: readonly (keyof ProcedureFilters | 'gruppo')[] = [
  'q',
  'tribunale',
  'valutazione',
  'tipo',
  'relazione',
  'fonte',
  'gruppo',
];

export function ProcedureScreen() {
  const { t } = useTranslation('procedure');
  const search = useSearch({ from: '/protected-layout/procedure' });
  const navigate = useNavigate({ from: '/procedure' });
  const { data, isLoading, isError, error } = useProcedure();
  const threads = useMyThreadsMap();
  const create = useCreateProcedura();
  const [creating, setCreating] = useState(false);
  const isAdmin = useMe().data?.user.role === 'admin';
  const rimosse = useProcedureRimosse(isAdmin).data?.procedure ?? [];
  const [vediRimosse, setVediRimosse] = useState(false);
  const [vediDaRiconciliare, setVediDaRiconciliare] = useState(false);
  const [selezionati, setSelezionati] = useState<ReadonlySet<string>>(new Set());
  const gruppi = useGruppi('/procedure').data?.gruppi ?? [];
  const gruppiDi = useGruppiDi('/procedure');
  const gruppiRighe = useGruppiDelleRighe('/procedure');
  // A link to a group since deleted shows everything, as the select does.
  const membriGruppo = useMemo(() => {
    const g = gruppi.find((x) => x.id === search.gruppo);
    return g ? new Set(g.membri) : null;
  }, [gruppi, search.gruppo]);
  const [createError, setCreateError] = useState<{ message: string; esistente?: string } | null>(
    null,
  );

  const patch = (p: Partial<ProcedureSearch>) =>
    void navigate({ to: '/procedure', search: (prev) => ({ ...prev, ...p }), replace: true });

  const tab = search.tab ?? 'principali';
  const righe = useMemo(() => data?.procedure ?? [], [data]);
  const { q, tribunale, valutazione, tipo: tipoFiltro, relazione, fonte, sort, dir } = search;
  const filters: ProcedureFilters = useMemo(
    () => ({ q, tribunale, valutazione, tipo: tipoFiltro, relazione, fonte }),
    [q, tribunale, valutazione, tipoFiltro, relazione, fonte],
  );

  const perTab = useMemo(() => {
    const filtrate = filtraProcedure(
      membriGruppo ? righe.filter((r) => membriGruppo.has(r.id)) : righe,
      filters,
    );
    const per = (b: 'principali' | 'fallimenti') =>
      ordinaProcedure(
        filtrate.filter((r) => r.bucket === b),
        sort,
        dir ?? 'asc',
      );
    return { principali: per('principali'), fallimenti: per('fallimenti') };
  }, [righe, membriGruppo, filters, sort, dir]);

  const totali = useMemo(
    () => ({
      principali: righe.filter((r) => r.bucket === 'principali').length,
      fallimenti: righe.filter((r) => r.bucket === 'fallimenti').length,
    }),
    [righe],
  );
  const tribunali = useMemo(() => tribunaliPresenti(righe), [righe]);
  const doppie = useMemo(() => daRiconciliare(righe, rimosse), [righe, rimosse]);

  const unreadById = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of righe) {
      const u = threads.get(soggettoProcedura(r.id))?.unread ?? 0;
      if (u > 0) m.set(r.id, u);
    }
    return m;
  }, [righe, threads]);

  function apri(id: string, pannello: PannelloProcedura) {
    void navigate({ to: '/procedure', search: (prev) => ({ ...prev, procedura: id, pannello }) });
  }

  function chiudi() {
    void navigate({
      to: '/procedure',
      search: (prev) => {
        const { procedura: _p, pannello: _q, ...rest } = prev;
        return rest;
      },
    });
  }

  async function scarica(ids: readonly string[], nome: string) {
    const { righe: esportate } = await esportaProcedure(ids);
    scaricaCsv(nomeFileCsv('procedure', nome), csvProcedure(esportate, gruppiDi, t));
  }

  function handleSort(key: SortProcedure) {
    const dir = search.sort === key && (search.dir ?? 'asc') === 'asc' ? 'desc' : 'asc';
    patch({ sort: key, dir });
  }

  function reset() {
    patch(Object.fromEntries(FILTRI.map((k) => [k, undefined])));
  }

  function handleCreate(dati: ProceduraOperatoreInput) {
    setCreateError(null);
    create.mutate(dati, {
      onSuccess: (res) => {
        setCreating(false);
        const nuova = res.dettaglio.procedura;
        // Land on the new procedure, in its own tab, with nothing hiding it.
        void navigate({
          to: '/procedure',
          search: { tab: nuova.bucket, procedura: nuova.id, pannello: 'dettagli' },
        });
      },
      onError: (err) => {
        const esistente =
          err instanceof ApiError && typeof err.details.id === 'string'
            ? err.details.id
            : undefined;
        setCreateError({ message: translateApiError(t, err, t('drawer.saveError')), esistente });
      },
    });
  }

  const visibili = perTab[tab];
  const attivi = filtriAttivi(filters) || membriGruppo !== null;
  // A ticked procedure deleted meanwhile drops out of the selection.
  const scelti = useMemo(() => {
    const esistenti = new Set(righe.map((r) => r.id));
    return [...selezionati].filter((id) => esistenti.has(id));
  }, [righe, selezionati]);
  const selezione = {
    selezionati,
    onCambia: (ids: readonly string[], on: boolean) =>
      setSelezionati((prima) => {
        const dopo = new Set(prima);
        for (const id of ids) {
          if (on) dopo.add(id);
          else dopo.delete(id);
        }
        return dopo;
      }),
  };

  return (
    <div className="area-view procedure-view">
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
          <p className="procedure-subtitle">{t('subtitle')}</p>
        </div>
        <div className="procedure-header-actions">
          {isAdmin && doppie.length > 0 ? (
            <Button severity="secondary" onClick={() => setVediDaRiconciliare(true)}>
              <GitMerge aria-hidden="true" size={15} />
              {t('daRiconciliare.apri', { count: doppie.length })}
            </Button>
          ) : null}
          {isAdmin && rimosse.length > 0 ? (
            <Button severity="secondary" onClick={() => setVediRimosse(true)}>
              <ArchiveRestore aria-hidden="true" size={15} />
              {t('rimosse.apri', { count: rimosse.length })}
            </Button>
          ) : null}
          <Button
            onClick={() => {
              setCreateError(null);
              setCreating(true);
            }}
          >
            <Plus aria-hidden="true" size={15} />
            {t('actions.new')}
          </Button>
        </div>
      </header>

      {isLoading ? <StatusDisplay variant="loading" message={t('states.loading')} /> : null}
      {isError ? (
        <StatusDisplay variant="error" message={translateLoadError(t, error, 'states.loadError')} />
      ) : null}

      {data ? (
        <section className="cluster-section">
          <TabsRoot value={tab} onValueChange={(v) => patch({ tab: v as typeof tab })}>
            <BucketTabs principaliCount={totali.principali} fallimentiCount={totali.fallimenti} />
            <div className="dashboard-toolbar">
              <div className="dashboard-toolbar-fields">
                <Field
                  label={t('filters.searchLabel')}
                  htmlFor="procedure-q"
                  className="dashboard-toolbar-search-field"
                >
                  <span className="dashboard-toolbar-search">
                    <Search
                      aria-hidden="true"
                      size={14}
                      className="dashboard-toolbar-search-icon"
                    />
                    <TextInput
                      id="procedure-q"
                      type="search"
                      placeholder={t('filters.searchPlaceholder')}
                      value={search.q ?? ''}
                      onChange={(e) => patch({ q: e.target.value || undefined })}
                    />
                  </span>
                </Field>
                <SelectField
                  label={t('filters.tribunaleLabel')}
                  fieldClassName="dashboard-toolbar-select"
                  value={search.tribunale ?? ''}
                  onChange={(e) => patch({ tribunale: e.target.value || undefined })}
                >
                  <option value="">{t('filters.allTribunali')}</option>
                  {tribunali.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label={t('filters.valutazioneLabel')}
                  fieldClassName="dashboard-toolbar-select"
                  value={search.valutazione ?? ''}
                  onChange={(e) =>
                    patch({
                      valutazione: (e.target.value || undefined) as ProcedureSearch['valutazione'],
                    })
                  }
                >
                  <option value="">{t('filters.allValutazioni')}</option>
                  {ORDINE_VALUTAZIONI.map((v) => (
                    <option key={v} value={v}>
                      {t(`valutazione.value.${v}`)}
                    </option>
                  ))}
                  <option value={NESSUNA}>{t('valutazione.nessuna')}</option>
                </SelectField>
                <SelectField
                  label={t('filters.tipoLabel')}
                  fieldClassName="dashboard-toolbar-select"
                  value={search.tipo ?? ''}
                  onChange={(e) =>
                    patch({ tipo: (e.target.value || undefined) as ProcedureSearch['tipo'] })
                  }
                >
                  <option value="">{t('filters.allTipi')}</option>
                  {TIPI_PROCEDURA.map((v) => (
                    <option key={v} value={v}>
                      {t(`tipo.${v}`)}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label={t('filters.relazioneLabel')}
                  fieldClassName="dashboard-toolbar-select"
                  value={search.relazione ?? ''}
                  onChange={(e) =>
                    patch({
                      relazione: (e.target.value || undefined) as ProcedureSearch['relazione'],
                    })
                  }
                >
                  <option value="">{t('filters.allRelazioni')}</option>
                  {STATI_RELAZIONE.map((v) => (
                    <option key={v} value={v}>
                      {t(`relazione.value.${v}`)}
                    </option>
                  ))}
                  <option value={NESSUNA}>{t('relazione.nessuna')}</option>
                </SelectField>
                <SelectField
                  label={t('filters.fonteLabel')}
                  fieldClassName="dashboard-toolbar-select"
                  value={search.fonte ?? ''}
                  onChange={(e) =>
                    patch({ fonte: (e.target.value || undefined) as ProcedureSearch['fonte'] })
                  }
                >
                  <option value="">{t('filters.allFonti')}</option>
                  {FONTI_PROCEDURA.map((v) => (
                    <option key={v} value={v}>
                      {t(`fonte.${v}`)}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className="dashboard-toolbar-footer">
                <div className="dashboard-toolbar-chips">
                  {attivi ? (
                    <Button severity="secondary" size="small" onClick={reset}>
                      {t('filters.reset')}
                    </Button>
                  ) : null}
                </div>
                <span className="dashboard-toolbar-count" role="status">
                  {t('filters.count', { visible: visibili.length, total: totali[tab] })}
                </span>
              </div>
            </div>
            <GruppiBar
              base="/procedure"
              gruppo={search.gruppo}
              onGruppo={(id) => patch({ gruppo: id })}
              selezionati={scelti}
              onDeseleziona={() => setSelezionati(new Set())}
              scarica={scarica}
            />
            {(['principali', 'fallimenti'] as const).map((b) => (
              <TabsPanel key={b} value={b}>
                <ProcedureTable
                  rows={perTab[b]}
                  unreadById={unreadById}
                  sortKey={search.sort}
                  sortDir={search.dir ?? 'asc'}
                  onSort={handleSort}
                  onOpen={apri}
                  emptyMessage={attivi ? t('table.noMatches') : t('table.empty')}
                  onEmptyReset={attivi ? reset : undefined}
                  selezione={selezione}
                  gruppi={gruppiRighe}
                />
              </TabsPanel>
            ))}
          </TabsRoot>
        </section>
      ) : null}

      {search.procedura ? (
        <ProceduraDrawer
          // A different procedure is a different scheda: start it fresh.
          key={search.procedura}
          id={search.procedura}
          pannello={search.pannello ?? 'dettagli'}
          unread={threads.get(soggettoProcedura(search.procedura))?.unread ?? 0}
          onPannello={(p) => patch({ pannello: p })}
          onClose={chiudi}
          onApri={(id) => apri(id, 'dettagli')}
        />
      ) : null}

      {isAdmin ? (
        <>
          <ProcedureRimosse
            open={vediRimosse}
            onOpenChange={setVediRimosse}
            procedure={rimosse}
            onApri={(id) => apri(id, 'dettagli')}
          />
          <ProcedureDaRiconciliare
            open={vediDaRiconciliare}
            onOpenChange={setVediDaRiconciliare}
            elenco={doppie}
            onApri={(id) => apri(id, 'dettagli')}
          />
        </>
      ) : null}

      <DialogRoot
        open={creating}
        onOpenChange={(open) => {
          setCreating(open);
          if (!open) setCreateError(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay className="procedure-window-backdrop" />
          <DialogContent className="procedure-window">
            <div className="procedure-window-header">
              <DialogTitle className="procedure-window-title">{t('actions.new')}</DialogTitle>
            </div>
            <div className="procedure-window-content">
              {createError ? (
                <div className="procedure-create-error">
                  <StatusDisplay variant="error" message={createError.message} />
                  {createError.esistente ? (
                    <Button
                      severity="secondary"
                      size="small"
                      onClick={() => {
                        setCreating(false);
                        apri(createError.esistente!, 'dettagli');
                      }}
                    >
                      {t('errors.apriEsistente')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <ProceduraForm
                submitting={create.isPending}
                onSubmit={handleCreate}
                onCancel={() => setCreating(false)}
              />
            </div>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>
    </div>
  );
}
