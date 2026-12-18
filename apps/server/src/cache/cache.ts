// In-process snapshot cache (SPECIFICATIONS.md §8). One cache, no cross-instance
// coordination (production runs max-instances=1). Every dashboard read is served
// from memory; invalidation is driven by polling the three `meta` documents.
// On rebuild, active/archived membership is diffed and the observed transitions
// are recorded as `listing_archived` / `listing_reactivated` activity events —
// the one Part B write this phase owns.
import type { Firestore } from 'firebase-admin/firestore';
import {
  SCOPES,
  areaScopeOf,
  isRealEstateScope,
  selectOmiEntry,
  proceduraMatchKey,
  type Scope,
  type ListingScope,
  type AreaSnapshot,
  type BloccoSibling,
  type OmiPrice,
  type OmiSelection,
  type ProceduraConcorsualeDoc,
} from '@pvp/shared';
import { metaRepo, activityRepo } from '../repositories/index.js';
import { buildSnapshot } from './build.js';

interface Logger {
  info: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
}

const noopLogger: Logger = { info: () => {}, error: () => {} };

/** Last-seen invalidation signals: each scope's meta `last_success_at`, OMI's
 *  `fetched_at`, the procedures' `last_import_at`, the notaries' portal's
 *  `last_success_at` (its notices live in the immobili snapshot) and
 *  entimorali.it's (its properties live in the selezionate snapshot). */
interface Signals {
  scopes: Record<Scope, string | null>;
  omi: string | null;
  procedure: string | null;
  notarili: string | null;
  entimorali: string | null;
}

function emptyScopeSignals(): Record<Scope, string | null> {
  return Object.fromEntries(SCOPES.map((s) => [s, null])) as Record<Scope, string | null>;
}

interface ScopeState {
  snapshot: AreaSnapshot;
  activeIds: Set<string>;
  archivedIds: Set<string>;
  summariesById: Map<string, BloccoSibling>;
  omiBySlug: Record<string, OmiPrice>;
  proceduraByKey: Record<string, ProceduraConcorsualeDoc>;
  unrecognizedCategoryCodes: string[];
  builtAtMs: number;
  hasPrevious: boolean;
}

export interface SnapshotCacheOptions {
  metaPollSeconds: number;
  snapshotMaxAgeHours: number;
  logger?: Logger;
}

export class SnapshotCache {
  private readonly db: Firestore;
  private readonly log: Logger;
  private readonly pollMs: number;
  private readonly maxAgeMs: number;
  private readonly states = new Map<Scope, ScopeState>();
  // Last-seen invalidation signals (meta last_success_at / omi fetched_at /
  // procedure last_import_at).
  private lastSignals: Signals = {
    scopes: emptyScopeSignals(),
    omi: null,
    procedure: null,
    notarili: null,
    entimorali: null,
  };
  private timer: NodeJS.Timeout | undefined;
  // When the meta docs were last checked, and the check in progress (if any)
  // — see pollIfDue.
  private lastPollAtMs = 0;
  private polling: Promise<void> | undefined;
  /** Every rebuild of either scope — see versionStamp. */
  private ricostruzioni = 0;

  constructor(db: Firestore, opts: SnapshotCacheOptions) {
    this.db = db;
    this.log = opts.logger ?? noopLogger;
    this.pollMs = opts.metaPollSeconds * 1000;
    this.maxAgeMs = opts.snapshotMaxAgeHours * 3600 * 1000;
  }

  /** Prime both scopes. No activity events on the first build. */
  async init(): Promise<void> {
    for (const scope of SCOPES) await this.rebuild(scope);
    await this.refreshSignals();
    this.lastPollAtMs = Date.now();
  }

  get(scope: Scope): AreaSnapshot | undefined {
    return this.states.get(scope)?.snapshot;
  }

  isReady(): boolean {
    return SCOPES.every((s) => this.states.has(s));
  }

  /**
   * Blocco siblings for a listing (from the in-memory summaries; 0 Firestore
   * reads). Returns the other active lots of the same proceeding, or `null`
   * when the listing has no blocco key / no group in the current snapshot.
   */
  siblingsFor(
    scope: ListingScope,
    bloccoKeyValue: string | null,
    selfId: string,
  ): { key: string; count: number; siblings: BloccoSibling[] } | null {
    if (bloccoKeyValue === null) return null;
    const state = this.states.get(areaScopeOf(scope));
    const entry = state?.snapshot.blocco_index[bloccoKeyValue];
    if (!state || !entry || entry.count < 2) return null;
    const siblings = entry.listing_ids
      .filter((id) => id !== selfId)
      .map((id) => state.summariesById.get(id))
      .filter((s): s is BloccoSibling => s !== undefined);
    return { key: bloccoKeyValue, count: entry.count, siblings };
  }

  /**
   * OMI selection for a listing (DOMAIN_RULES.md §9), from the in-memory raw
   * OMI map (real-estate scopes only). The province-capital fallback needs the
   * drill-down capital lookup (Phase 4/5); here we resolve the listing's own comune doc.
   */
  selectOmi(
    scope: ListingScope,
    provincia: string | null,
    comune: string | null,
  ): OmiSelection | null {
    if (!isRealEstateScope(scope)) return null;
    const state = this.states.get(areaScopeOf(scope));
    if (!state) return null;
    return selectOmiEntry(state.omiBySlug, { provincia, comune });
  }

  /**
   * Matched procedura concorsuale for a listing (DOMAIN_RULES.md §12), from
   * the in-memory raw map -- zero further Firestore reads. Not scope-gated
   * (unlike `selectOmi`): relevant to both immobili and corporate listings.
   * The document itself, so the caller has its id (a hand correction of its
   * codice fiscale is keyed by it) as well as the facts to show.
   */
  selectProcedura(
    scope: ListingScope,
    tribunale: string | null,
    numero: string | null,
    anno: string | null,
    tipoProcedura: string | null,
  ): ProceduraConcorsualeDoc | null {
    const state = this.states.get(areaScopeOf(scope));
    if (!state) return null;
    const key = proceduraMatchKey(tribunale, numero, anno, tipoProcedura);
    return key === null ? null : (state.proceduraByKey[key] ?? null);
  }

  /** Every Fallco procedure the cache holds, once: both scopes load the same
   *  collection, so either scope's map is the whole set. */
  proceduraDocs(): ProceduraConcorsualeDoc[] {
    const state = this.states.get('immobili') ?? this.states.get('corporate');
    if (!state) return [];
    // Keyed by match key, so one document could in principle sit under two.
    return [...new Map(Object.values(state.proceduraByKey).map((d) => [d.id, d])).values()];
  }

  /** Changes whenever either scope rebuilds — what the procedure view keys its
   *  own memo on, so it follows listings and Fallco imports with no poll of
   *  its own.
   *
   *  A rebuild counter, not the snapshots' content hash: that hash covers the
   *  listings only, so an import that adds a procedure without changing any
   *  listing (or only refreshes a debtor's details) left it unchanged — and
   *  the procedure view kept serving the list from before the import. */
  versionStamp(): string {
    return String(this.ricostruzioni);
  }

  /** `cod_tipo_rito` values observed on active immobili listings but not in
   *  the catalog (DOMAIN_RULES.md Appendix A) — feeds the admin categories
   *  screen's non-uncheckable 5th group (UI §8.2). Always empty for corporate. */
  getUnrecognizedCategoryCodes(): string[] {
    return this.states.get('immobili')?.unrecognizedCategoryCodes ?? [];
  }

  /** Rebuild a scope; diff membership vs the previous build and record events. */
  async rebuild(scope: Scope): Promise<AreaSnapshot> {
    const prev = this.states.get(scope);
    const {
      snapshot,
      activeIds,
      archivedIds,
      summariesById,
      omiBySlug,
      proceduraByKey,
      unrecognizedCategoryCodes,
    } = await buildSnapshot(this.db, scope);

    if (prev) {
      await this.recordTransitions(prev, activeIds, archivedIds);
    }

    this.states.set(scope, {
      snapshot,
      activeIds,
      archivedIds,
      summariesById,
      omiBySlug,
      proceduraByKey,
      unrecognizedCategoryCodes,
      builtAtMs: Date.now(),
      hasPrevious: true,
    });
    this.ricostruzioni += 1;
    this.log.info({ scope, version: snapshot.version }, 'snapshot rebuilt');
    return snapshot;
  }

  private async recordTransitions(
    prev: ScopeState,
    activeIds: Set<string>,
    archivedIds: Set<string>,
  ): Promise<void> {
    for (const id of prev.activeIds) {
      if (archivedIds.has(id) && !activeIds.has(id)) {
        await activityRepo.appendEvent(this.db, {
          listing_id: id,
          type: 'listing_archived',
          actor_id: null,
        });
      }
    }
    for (const id of prev.archivedIds) {
      if (activeIds.has(id) && !archivedIds.has(id)) {
        await activityRepo.appendEvent(this.db, {
          listing_id: id,
          type: 'listing_reactivated',
          actor_id: null,
        });
      }
    }
  }

  /** Read the meta docs (one per scope, OMI, procedures) and their signals. */
  private async readSignals(): Promise<Signals> {
    const [metas, omi, proc, notarili, entimorali] = await Promise.all([
      Promise.all(SCOPES.map((scope) => metaRepo.getScopeMeta(this.db, scope))),
      metaRepo.getOmiMeta(this.db),
      metaRepo.getProcedureMeta(this.db),
      metaRepo.getScopeMeta(this.db, 'notarili'),
      metaRepo.getScopeMeta(this.db, 'entimorali'),
    ]);
    const scopes = emptyScopeSignals();
    SCOPES.forEach((scope, i) => {
      scopes[scope] = metas[i]?.last_success_at ?? null;
    });
    return {
      scopes,
      omi: omi?.fetched_at ?? null,
      procedure: proc?.last_import_at ?? null,
      notarili: notarili?.last_success_at ?? null,
      entimorali: entimorali?.last_success_at ?? null,
    };
  }

  private async refreshSignals(): Promise<void> {
    this.lastSignals = await this.readSignals();
  }

  /**
   * One poll cycle: rebuild a scope whose `meta.last_success_at` changed (or,
   * for immobili, whose `omi.fetched_at` changed; or, for both, whose
   * procedures were re-imported), plus the max-age safety rebuild. Returns
   * the scopes rebuilt (for tests).
   */
  async poll(): Promise<Scope[]> {
    const next = await this.readSignals();

    const toRebuild = new Set<Scope>();
    for (const scope of SCOPES) {
      if (next.scopes[scope] !== this.lastSignals.scopes[scope]) toRebuild.add(scope);
    }
    // OMI feeds the real-estate scopes.
    if (next.omi !== this.lastSignals.omi) {
      for (const scope of SCOPES) if (isRealEstateScope(scope)) toRebuild.add(scope);
    }
    // Every scope: a matching procedure is relevant to any listing (DATA_MODEL.md
    // §17.1), unlike OMI which feeds only real estate.
    if (next.procedure !== this.lastSignals.procedure) {
      for (const scope of SCOPES) toRebuild.add(scope);
    }
    // The notaries' notices are the immobili area's third tab.
    if (next.notarili !== this.lastSignals.notarili) toRebuild.add('immobili');
    // entimorali.it's properties are the selezionate area's Enti morali group.
    if (next.entimorali !== this.lastSignals.entimorali) toRebuild.add('selezionate');

    // Max-age safety rebuild.
    const now = Date.now();
    for (const scope of SCOPES) {
      const state = this.states.get(scope);
      if (state && now - state.builtAtMs > this.maxAgeMs) toRebuild.add(scope);
    }

    for (const scope of toRebuild) {
      try {
        await this.rebuild(scope);
      } catch (err) {
        // Keep serving the last good cache on a rebuild failure (§15).
        this.log.error({ err, scope }, 'snapshot rebuild failed; serving stale cache');
      }
    }
    this.lastSignals = next;
    return [...toRebuild];
  }

  /**
   * Check the meta docs (and rebuild what changed) when a poll interval has
   * passed since the last check. Meant to be AWAITED at the start of a
   * request.
   *
   * On Cloud Run the CPU is throttled to almost nothing between requests, so
   * the background timer below barely runs there: a scrape or a Fallco import
   * stayed invisible until the next cold start. Found 2026-10-29: procedures
   * imported at 15:51 were still missing at 16:00, the last rebuild being the
   * 15:21 cold start. Inside a request is the only place this work gets CPU.
   *
   * One check at a time: a request arriving while one runs waits for it, and
   * so is served the new data too. A failed check is logged and the current
   * cache stays in service — never a failed request.
   */
  pollIfDue(): Promise<void> {
    if (this.polling) return this.polling;
    if (Date.now() - this.lastPollAtMs < this.pollMs) return Promise.resolve();
    this.lastPollAtMs = Date.now();
    this.polling = this.poll()
      .then(() => undefined)
      .catch((err: unknown) => {
        this.log.error({ err }, 'meta poll failed; serving current cache');
      })
      .finally(() => {
        this.polling = undefined;
      });
    return this.polling;
  }

  startPolling(): void {
    if (this.timer) return;
    // Still useful where the CPU is not throttled (local dev); it goes
    // through the same gate as requests, so the two never poll twice.
    this.timer = setInterval(() => {
      void this.pollIfDue();
    }, this.pollMs);
    this.timer.unref?.();
  }

  stopPolling(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
