// Cluster section (UI §3.1, Phase 13): header (colored cluster dot + title)
// + subtitle, bucket tabs, the active table. The geographic drill-down and
// OMI panel moved up into AreaView's selector toolbar (Phase 13 layout).
// Owns the INNER `TabsRoot` (principali/fallimenti, plus notarili in the
// immobili area — DOMAIN_RULES.md §2.2, with its own columns). The
// selezionate area's Enti morali group (§2.3) has no tabs at all: one list
// of entimorali.it's properties, with columns of its own; Radix
// only renders the active bucket's children (see components/Tabs.tsx), so
// its table is the only one ever mounted. Scrolls
// itself into view whenever a blocco isolation is active — covers both a
// same-cluster isolate click (a harmless no-op nudge) and landing here via a
// cross-cluster jump (UI §4.4: "brings it into view"), honouring reduced
// motion since `scrollIntoView`'s `behavior` bypasses CSS `scroll-behavior`.
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { TabsRoot, TabsPanel } from '../../components/Tabs.js';
import type { AreaSlug, ClusterBlock, BloccoIndexEntry, ThreadListItem } from '@pvp/shared';
import type { AreaSearch, BucketTab, SortKey } from './urlState.js';
import { applyFilterModel, distinctValues } from './filterModel.js';
import { BucketTabs } from './BucketTabs.js';
import { Toolbar } from './DataTable/Toolbar.js';
import { DataTable } from './DataTable/DataTable.js';
import { getColumns, type AreaTableKind, type ColumnContext } from './DataTable/columns.js';
import type { RatingsMap } from '../ratings/join.js';

export interface ClusterSectionProps {
  cluster: ClusterBlock;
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
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

const CAT_COUNT = 7;

export function ClusterSection({
  cluster,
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
}: ClusterSectionProps) {
  const { t } = useTranslation('dashboard');
  const columns = useMemo(() => getColumns(areaKind), [areaKind]);
  const notariliColumns = useMemo(() => getColumns(areaKind, { notarili: true }), [areaKind]);
  const entiMoraliColumns = useMemo(() => getColumns(areaKind, { entimorali: true }), [areaKind]);
  // The notaries' notices are real estate: only the immobili area has them.
  const showNotarili = area === 'immobili';
  // entimorali.it's group is one list: its bucket is the only "tab", and no
  // other group has it.
  const soloEntiMorali = cluster.key === 'enti_morali';
  const tab: BucketTab = soloEntiMorali
    ? 'entimorali'
    : (search.tab === 'notarili' && !showNotarili) || search.tab === 'entimorali'
      ? 'principali'
      : search.tab;
  const sectionRef = useRef<HTMLElement>(null);

  const columnContext: ColumnContext = useMemo(
    () => ({
      bloccoIndex,
      activeBlocco: search.blocco ?? null,
      currentClusterKey: cluster.key,
      clusters,
      ratings,
      onIsolate,
      onJump,
    }),
    [bloccoIndex, search.blocco, cluster.key, clusters, ratings, onIsolate, onJump],
  );

  useEffect(() => {
    if (search.blocco) {
      sectionRef.current?.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }, [search.blocco]);

  const principali = useMemo(
    () => applyFilterModel(cluster.buckets.principali, search),
    [cluster, search],
  );
  const fallimenti = useMemo(
    () => applyFilterModel(cluster.buckets.fallimenti, search),
    [cluster, search],
  );
  const notarili = useMemo(
    () => applyFilterModel(cluster.buckets.notarili, search),
    [cluster, search],
  );
  const entimorali = useMemo(
    () => applyFilterModel(cluster.buckets.entimorali, search),
    [cluster, search],
  );
  const active =
    tab === 'fallimenti'
      ? fallimenti
      : tab === 'notarili'
        ? notarili
        : tab === 'entimorali'
          ? entimorali
          : principali;

  const activeBucketRows = cluster.buckets[tab];
  const tipoOptions = useMemo(
    () => distinctValues(activeBucketRows, 'tipo_bene'),
    [activeBucketRows],
  );
  const proceduraOptions = useMemo(
    () => distinctValues(activeBucketRows, 'tipo_procedura'),
    [activeBucketRows],
  );
  const disponibilitaOptions = useMemo(
    () => distinctValues(activeBucketRows, 'disponibilita'),
    [activeBucketRows],
  );
  const tribunaleOptions = useMemo(
    () => distinctValues(activeBucketRows, 'tribunale'),
    [activeBucketRows],
  );

  function handleSort(key: SortKey) {
    const nextDir = search.sort === key && search.dir === 'asc' ? 'desc' : 'asc';
    onPatch({ sort: key, dir: nextDir });
  }

  return (
    <section
      className="cluster-section"
      aria-labelledby={`cluster-title-${cluster.key}`}
      ref={sectionRef}
    >
      <div className="cluster-section-heading">
        <span
          className={`cluster-dot cluster-dot-lg cluster-dot-${((cluster.number - 1) % CAT_COUNT) + 1}`}
          aria-hidden="true"
        />
        <h2 id={`cluster-title-${cluster.key}`} className="cluster-section-title">
          {t('cluster.title', { number: cluster.number, name: t(`cluster.name.${cluster.key}`) })}
        </h2>
      </div>
      <p className="cluster-section-subtitle">{t(`cluster.subtitle.${cluster.key}`)}</p>

      {soloEntiMorali ? (
        <>
          <Toolbar
            areaKind={areaKind}
            search={search}
            onPatch={onPatch}
            onReset={onReset}
            visibleCount={entimorali.visibleCount}
            totalCount={entimorali.totalCount}
            tipoOptions={tipoOptions}
            proceduraOptions={proceduraOptions}
            disponibilitaOptions={disponibilitaOptions}
            showGeoChips
          />
          <DataTable
            rows={entimorali.rows}
            columns={entiMoraliColumns}
            columnContext={columnContext}
            ratings={ratings}
            chatsByListing={chatsByListing}
            area={area}
            search={search}
            sortKey={search.sort}
            sortDir={search.dir}
            onSort={handleSort}
            emptyMessage={
              cluster.buckets.entimorali.length === 0 ? t('entiMorali.empty') : t('table.empty')
            }
            onEmptyReset={cluster.buckets.entimorali.length === 0 ? undefined : onReset}
          />
        </>
      ) : (
        <TabsRoot value={tab} onValueChange={(value) => onPatch({ tab: value as BucketTab })}>
          <BucketTabs
            principaliCount={principali.totalCount}
            fallimentiCount={fallimenti.totalCount}
            notariliCount={showNotarili ? notarili.totalCount : undefined}
          />
          <Toolbar
            areaKind={areaKind}
            search={search}
            onPatch={onPatch}
            onReset={onReset}
            visibleCount={active.visibleCount}
            totalCount={active.totalCount}
            tipoOptions={tipoOptions}
            proceduraOptions={proceduraOptions}
            disponibilitaOptions={disponibilitaOptions}
            tribunaleOptions={tribunaleOptions}
            showGeoChips
            // A notice is always a first auction on the portal: no repeats to filter.
            showAstaFilter
          />
          <TabsPanel value="principali">
            <DataTable
              rows={principali.rows}
              columns={columns}
              columnContext={columnContext}
              ratings={ratings}
              chatsByListing={chatsByListing}
              area={area}
              search={search}
              sortKey={search.sort}
              sortDir={search.dir}
              onSort={handleSort}
              emptyMessage={t('table.empty')}
              onEmptyReset={onReset}
            />
          </TabsPanel>
          <TabsPanel value="fallimenti">
            <DataTable
              rows={fallimenti.rows}
              columns={columns}
              columnContext={columnContext}
              ratings={ratings}
              chatsByListing={chatsByListing}
              area={area}
              search={search}
              sortKey={search.sort}
              sortDir={search.dir}
              onSort={handleSort}
              emptyMessage={t('table.empty')}
              onEmptyReset={onReset}
            />
          </TabsPanel>
          {showNotarili ? (
            <TabsPanel value="notarili">
              <DataTable
                rows={notarili.rows}
                columns={notariliColumns}
                columnContext={columnContext}
                ratings={ratings}
                chatsByListing={chatsByListing}
                area={area}
                search={search}
                sortKey={search.sort}
                sortDir={search.dir}
                onSort={handleSort}
                emptyMessage={
                  cluster.buckets.notarili.length === 0 ? t('notarili.empty') : t('table.empty')
                }
                onEmptyReset={cluster.buckets.notarili.length === 0 ? undefined : onReset}
              />
            </TabsPanel>
          ) : null}
        </TabsRoot>
      )}
    </section>
  );
}
