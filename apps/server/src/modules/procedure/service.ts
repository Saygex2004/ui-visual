// The procedure view, built once and reused until something it depends on
// changes. Shared by the procedure routes and the chat module (which names a
// procedure in a thread header), so both read the same memo.
//
// What it depends on: the listings snapshot of both areas (lots on sale and
// archived), the Fallco procedures the cache already holds, and three small
// app-owned collections. The first two change when the cache rebuilds — its
// version stamp; the last two only through this module's own writes — a
// counter. With one server instance (DEPLOYMENT.md) that is the whole truth.
import type { Firestore } from 'firebase-admin/firestore';
import {
  areaSlugForScope,
  chiaveProceduraOperatore,
  costruisciVistaProcedure,
  idProceduraFallco,
  idProceduraOperatore,
  proceduraDocKey,
  senzaRimosse,
  SCOPES,
  type LottoSorgente,
  type ListingRow,
  type ProceduraConcorsualeDoc,
  type ProceduraRimossa,
  type VistaProcedure,
  type RigaProcedura,
} from '@pvp/shared';
import type { SnapshotCache } from '../../cache/index.js';
import {
  procedureCorrezioniRepo,
  procedureOperatoreRepo,
  procedureRimosseRepo,
  procedureSchedeRepo,
} from '../../repositories/index.js';

export interface VistaIndicizzata extends VistaProcedure {
  perId: Map<string, RigaProcedura>;
  /** Lot id → the procedure listing it (a Fallco one first, should an
   *  operator entry share its key). */
  perLotto: Map<string, string>;
  /** Every lot the dashboard shows, by id. */
  lottiPerId: Map<string, LottoSorgente>;
  /** The keys of the removed Fallco procedures. */
  chiaviRimosse: ReadonlySet<string>;
  /** Removed Fallco procedures by key: a hand entry's twin may be one. */
  rimossePerChiave: ReadonlyMap<string, ProceduraRimossa>;
  /** Hand entries by key (§13's procedure-side key), to pair them with a
   *  removed Fallco procedure. */
  operatorePerChiave: ReadonlyMap<string, string>;
  /** Every Fallco document the cache holds, removed ones included, by
   *  procedure id (`fc-…`). */
  fallcoPerId: ReadonlyMap<string, ProceduraConcorsualeDoc>;
  /** The same documents by key (the first one, should two share it). */
  fallcoPerChiave: ReadonlyMap<string, string>;
}

function lottoDaRiga(
  row: ListingRow,
  area: LottoSorgente['area'],
  dove: Pick<LottoSorgente, 'cluster' | 'bucket'>,
): LottoSorgente {
  return {
    id: row.id,
    area,
    archiviato: dove.cluster === 'archivio',
    ...dove,
    tribunale: row.tribunale,
    numero: row.numero,
    anno: row.anno,
    tipo_procedura: row.tipo_procedura,
    tipo_bene: row.tipo_bene,
    comune: row.comune,
    provincia: row.provincia,
    valore_richiesto: row.valore_richiesto,
    data_vendita: row.data_vendita,
    esperimento: row.esperimento,
    ribasso: row.ribasso,
    cod_esito: row.cod_esito,
    riproposto: row.riproposto,
  };
}

/** Every PVP lot the dashboard shows, active (in a cluster) and archived.
 *  The notaries' notices are not read: their own tab is not walked, and the
 *  archive skips them. */
export function lottiDalCache(cache: SnapshotCache): LottoSorgente[] {
  const visti = new Set<string>();
  const out: LottoSorgente[] = [];
  const add = (l: LottoSorgente) => {
    if (visti.has(l.id)) return;
    visti.add(l.id);
    out.push(l);
  };
  for (const scope of SCOPES) {
    const snapshot = cache.get(scope);
    if (!snapshot) continue;
    const area = areaSlugForScope(scope);
    for (const c of snapshot.clusters) {
      for (const bucket of ['principali', 'fallimenti'] as const) {
        for (const row of c.buckets[bucket]) {
          add(lottoDaRiga(row, area, { cluster: c.number, bucket }));
        }
      }
    }
    for (const row of snapshot.archive) {
      // The view is the PVP's: the notaries' notices (§2.2) and
      // entimorali.it's properties (§2.3) stay out.
      if (row.notarile !== null || row.ente_morale !== null) continue;
      add(lottoDaRiga(row, area, { cluster: 'archivio', bucket: 'principali' }));
    }
  }
  return out;
}

function perChiave(docs: readonly ProceduraConcorsualeDoc[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of docs) {
    const chiave = proceduraDocKey(d);
    if (chiave !== null && !out.has(chiave)) out.set(chiave, idProceduraFallco(d.id));
  }
  return out;
}

export class ProcedureService {
  private memo: { stamp: string; vista: VistaIndicizzata } | null = null;
  private inCorso: { stamp: string; promise: Promise<VistaIndicizzata> } | null = null;
  private scritture = 0;

  constructor(
    private readonly db: Firestore,
    private readonly cache: SnapshotCache,
  ) {}

  /** Called after every write of this module. */
  invalida(): void {
    this.scritture += 1;
  }

  private stamp(): string {
    return `${this.cache.versionStamp()}#${this.scritture}`;
  }

  async vista(): Promise<VistaIndicizzata> {
    // Taken BEFORE reading: a write landing mid-build bumps the counter, so
    // the result is stored under the old stamp and the next call rebuilds.
    const stamp = this.stamp();
    if (this.memo?.stamp === stamp) return this.memo.vista;
    if (this.inCorso?.stamp === stamp) return this.inCorso.promise;
    const promise = this.costruisci().then((vista) => {
      this.memo = { stamp, vista };
      return vista;
    });
    this.inCorso = { stamp, promise };
    try {
      return await promise;
    } finally {
      if (this.inCorso?.promise === promise) this.inCorso = null;
    }
  }

  private async costruisci(): Promise<VistaIndicizzata> {
    const [operatore, schede, rimosse, correzioni] = await Promise.all([
      procedureOperatoreRepo.listAll(this.db),
      procedureSchedeRepo.listAll(this.db),
      procedureRimosseRepo.listAll(this.db),
      procedureCorrezioniRepo.listAll(this.db),
    ]);
    const lotti = lottiDalCache(this.cache);
    const docs = this.cache.proceduraDocs();
    const conId = operatore.map((p) => ({ ...p, id: idProceduraOperatore(p.id) }));
    const vista = costruisciVistaProcedure({
      fallco: senzaRimosse(docs, rimosse),
      operatore: conId,
      schede,
      lotti,
      correzioni,
    });
    // `vista.lotti` holds the Fallco procedures first.
    const perLotto = new Map<string, string>();
    for (const [id, gruppo] of vista.lotti) {
      for (const l of [...gruppo.attivi, ...gruppo.passati]) {
        if (!perLotto.has(l.id)) perLotto.set(l.id, id);
      }
    }
    return {
      ...vista,
      perId: new Map(vista.righe.map((r) => [r.id, r])),
      perLotto,
      lottiPerId: new Map(lotti.map((l) => [l.id, l])),
      chiaviRimosse: new Set(rimosse.flatMap((r) => (r.chiave === null ? [] : [r.chiave]))),
      rimossePerChiave: new Map(rimosse.flatMap((r) => (r.chiave === null ? [] : [[r.chiave, r]]))),
      operatorePerChiave: new Map(conId.map((p) => [chiaveProceduraOperatore(p), p.id])),
      fallcoPerId: new Map(docs.map((d) => [idProceduraFallco(d.id), d])),
      fallcoPerChiave: perChiave(docs),
    };
  }
}
