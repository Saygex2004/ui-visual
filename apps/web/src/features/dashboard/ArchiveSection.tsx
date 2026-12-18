// Archivio section (UI §9.1): the per-area archive from the snapshot's
// archive rows plus same-session past-sale moves (§9.2), reusing the same
// generic table with the Cluster-of-origin column added. Its toolbar has the
// cluster tables' choosers (tipo, procedura, disponibilità, tribunale, asta),
// plus filters only the archive needs: cluster of origin, Regione/Provincia
// (there is no drill-down here), outcome, sale-date range (UI §9.1) — no
// bucket split, one flat table — except in the immobili area, where two tabs
// keep the PVP's sales and the notaries' notices apart (DOMAIN_RULES.md §2.2;
// URL `fonte`), and in the selezionate area, where they keep the PVP's sales
// and entimorali.it's properties apart (§2.3), each with its own columns. The empty-state message is about the
// COMBINED row set being empty, never about the current filter narrowing it
// to zero (that's `table.empty`, same as any other table).
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Archive, Trash2 } from 'lucide-react';
import { Button } from '../../components/Button.js';
import { TabsList, TabsPanel, TabsRoot, TabsTab } from '../../components/Tabs.js';
import type {
  AreaSlug,
  ArchiveRow,
  BloccoIndexEntry,
  ClusterBlock,
  ThreadListItem,
} from '@pvp/shared';
import type { AreaSearch, FonteArchivio, SortKey } from './urlState.js';
import { applyFilterModel, distinctValues } from './filterModel.js';
import { Toolbar, type ToolbarOption } from './DataTable/Toolbar.js';
import { DataTable } from './DataTable/DataTable.js';
import { getColumns, type AreaTableKind, type ColumnContext } from './DataTable/columns.js';
import type { RatingsMap } from '../ratings/join.js';

export interface ArchiveSectionProps {
  rows: readonly ArchiveRow[];
  clusters: readonly ClusterBlock[];
  areaKind: AreaTableKind;
  area: AreaSlug;
  ratings: RatingsMap;
  chatsByListing: ReadonlyMap<string, ThreadListItem>;
  bloccoIndex: Readonly<Record<string, BloccoIndexEntry>>;
  search: AreaSearch;
  onPatch: (patch: Partial<AreaSearch>, opts?: { replace?: boolean }) => void;
  onReset: () => void;
  onIsolate: (bloccoKey: string) => void;
  onJump: (targetClusterKey: string, bloccoKey: string) => void;
  onSvuota: () => void;
}

export function ArchiveSection({
  rows: allRows,
  clusters,
  areaKind,
  area,
  ratings,
  chatsByListing,
  bloccoIndex,
  search,
  onPatch,
  onReset,
  onIsolate,
  onJump,
  onSvuota,
}: ArchiveSectionProps) {
  const { t } = useTranslation('dashboard');
  // The archive's other half, beside the PVP's sales: the notaries' notices
  // in the immobili area, entimorali.it's properties in the selezionate one.
  const altraFonte: FonteArchivio | null =
    area === 'immobili' ? 'notarili' : area === 'selezionate' ? 'entimorali' : null;
  const fonte: FonteArchivio =
    altraFonte != null && search.fonte === altraFonte ? altraFonte : 'pvp';
  const rowsPvp = useMemo(
    () => allRows.filter((r) => r.notarile == null && r.ente_morale == null),
    [allRows],
  );
  const rowsAltra = useMemo(
    () => allRows.filter((r) => r.notarile != null || r.ente_morale != null),
    [allRows],
  );
  const rows = fonte === 'pvp' ? rowsPvp : rowsAltra;
  const columns = useMemo(
    () =>
      getColumns(areaKind, {
        showClusterColumn: true,
        notarili: fonte === 'notarili',
        entimorali: fonte === 'entimorali',
      }),
    [areaKind, fonte],
  );
  const filtered = useMemo(() => applyFilterModel(rows, search), [rows, search]);

  // Choosers list only values present in the whole archive, never just the
  // filtered rows, so picking one never makes the others disappear.
  const tipoOptions = useMemo(() => distinctValues(rows, 'tipo_bene'), [rows]);
  const proceduraOptions = useMemo(() => distinctValues(rows, 'tipo_procedura'), [rows]);
  const disponibilitaOptions = useMemo(() => distinctValues(rows, 'disponibilita'), [rows]);
  const tribunaleOptions = useMemo(() => distinctValues(rows, 'tribunale'), [rows]);
  const regioneOptions = useMemo(() => distinctValues(rows, 'regione'), [rows]);
  // Provinces of the chosen region only, once one is chosen.
  const provinciaOptions = useMemo(
    () =>
      distinctValues(
        search.regione ? rows.filter((r) => r.regione === search.regione) : rows,
        'provincia',
      ),
    [rows, search.regione],
  );
  const origineOptions: ToolbarOption[] = useMemo(() => {
    const present = new Set(rows.map((r) => r.cluster_key));
    return clusters
      .filter((c) => present.has(c.key))
      .map((c) => ({ value: c.key, label: `${c.number} · ${t(`cluster.name.${c.key}`)}` }));
  }, [rows, clusters, t]);
  const isRealEstate = areaKind === 'real_estate';
  const columnContext: ColumnContext = useMemo(
    () => ({
      bloccoIndex,
      activeBlocco: search.blocco ?? null,
      currentClusterKey: null,
      clusters,
      ratings,
      onIsolate,
      onJump,
    }),
    [bloccoIndex, search.blocco, clusters, ratings, onIsolate, onJump],
  );

  function handleSort(key: SortKey) {
    const nextDir = search.sort === key && search.dir === 'asc' ? 'desc' : 'asc';
    onPatch({ sort: key, dir: nextDir });
  }

  const notariliTab = fonte === 'notarili';
  // entimorali.it's properties: one group, no court, no auction rounds; the
  // outcome is their state column.
  const entiMoraliTab = fonte === 'entimorali';
  const body = () => (
    <>
      <Toolbar
        areaKind={areaKind}
        search={search}
        onPatch={onPatch}
        onReset={onReset}
        visibleCount={filtered.visibleCount}
        totalCount={filtered.totalCount}
        origineOptions={entiMoraliTab ? undefined : origineOptions}
        regioneOptions={isRealEstate ? regioneOptions : undefined}
        provinciaOptions={isRealEstate ? provinciaOptions : undefined}
        tipoOptions={tipoOptions}
        proceduraOptions={proceduraOptions}
        disponibilitaOptions={disponibilitaOptions}
        tribunaleOptions={entiMoraliTab ? undefined : tribunaleOptions}
        showGeoChips
        showAstaFilter={!entiMoraliTab}
        // A notice, or a property of entimorali.it, has no published outcome.
        showEsitoFilter={!notariliTab && !entiMoraliTab}
        showPeriodoFilter
      />
      <DataTable
        rows={filtered.rows}
        columns={columns}
        columnContext={columnContext}
        ratings={ratings}
        chatsByListing={chatsByListing}
        area={area}
        search={search}
        sortKey={search.sort}
        sortDir={search.dir}
        onSort={handleSort}
        emptyMessage={rows.length === 0 ? t('archive.empty') : t('table.empty')}
        onEmptyReset={rows.length === 0 ? undefined : onReset}
      />
    </>
  );

  return (
    <section className="cluster-section" aria-labelledby="archive-title">
      <div className="archive-section-header">
        <div className="cluster-section-heading">
          <Archive aria-hidden="true" size={16} className="archive-section-icon" />
          <h2 id="archive-title" className="cluster-section-title">
            {t('archive.title')}
          </h2>
        </div>
        <Button
          severity="secondary"
          size="small"
          className="archive-svuota-control"
          onClick={onSvuota}
        >
          <Trash2 aria-hidden="true" size={14} />
          {t('archive.svuotaControl')}
        </Button>
      </div>
      {altraFonte != null ? (
        <TabsRoot
          value={fonte}
          onValueChange={(value) =>
            // The PVP's half is the default: no parameter for it.
            onPatch({
              fonte: value === altraFonte ? altraFonte : undefined,
              esito: undefined,
              // Filters the Enti morali half has no chooser for.
              ...(altraFonte === 'entimorali'
                ? { asta: undefined, origine: undefined, tribunale: undefined }
                : {}),
            })
          }
        >
          <TabsList className="ui-tabs-list bucket-tabs">
            <TabsTab value="pvp" className="ui-tab">
              {t('archive.fontePvp')}
              <span className="ui-badge bucket-tab-count">{rowsPvp.length}</span>
            </TabsTab>
            <TabsTab value={altraFonte} className="ui-tab">
              {t(altraFonte === 'notarili' ? 'archive.fonteNotarili' : 'archive.fonteEntiMorali')}
              <span className="ui-badge bucket-tab-count">{rowsAltra.length}</span>
            </TabsTab>
          </TabsList>
          {/* Radix renders only the active panel's children: one table. */}
          <TabsPanel value="pvp">{body()}</TabsPanel>
          <TabsPanel value={altraFonte}>{body()}</TabsPanel>
        </TabsRoot>
      ) : (
        body()
      )}
    </section>
  );
}
