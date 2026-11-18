// "Ricerche Sister" data hooks, and the runner of a full search.
//
// A full search is several awaited calls in a row — the nationwide lookup,
// then each province and register it found — because the server must await
// every SISTER call inside its request (Cloud Run truncates the rest). The
// page drives the sequence. It runs outside any component, so closing the
// scheda does not stop it; leaving the application does, and then the
// provinces not reached stay "da cercare" for «Continua ricerca».
import { useCallback, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  CreaPersonaSisterRequest,
  ImportaPersoneSisterRequest,
  PartecipazioniSisterResponse,
  PersonaSisterResponse,
  TipoCatasto,
} from '@pvp/shared';
import { ApiError } from '../../lib/apiClient.js';
import * as sisterApi from './api.js';

export const personeQueryKey = ['sister'] as const;
export const personaQueryKey = (id: string) => ['sister', 'persona', id] as const;
export const personaActivityQueryKey = (id: string) => ['sister', 'storico', id] as const;
export const portafogliQueryKey = ['sister', 'portafogli'] as const;
export const partecipazioniQueryKey = (id: string) => ['sister', 'partecipazioni', id] as const;

export function usePersone() {
  return useQuery({ queryKey: personeQueryKey, queryFn: sisterApi.fetchPersone });
}

export function usePortafogli() {
  return useQuery({ queryKey: portafogliQueryKey, queryFn: sisterApi.fetchPortafogli });
}

export function usePersona(id: string | undefined) {
  return useQuery({
    queryKey: personaQueryKey(id ?? ''),
    queryFn: () => sisterApi.fetchPersona(id!),
    enabled: Boolean(id),
  });
}

export function usePersonaActivity(id: string, enabled: boolean) {
  return useQuery({
    queryKey: personaActivityQueryKey(id),
    queryFn: () => sisterApi.fetchPersonaActivity(id),
    enabled,
  });
}

function dopoScrittura(queryClient: QueryClient, res: PersonaSisterResponse) {
  const id = res.persona.id;
  queryClient.setQueryData(personaQueryKey(id), res);
  void queryClient.invalidateQueries({ queryKey: personeQueryKey, exact: true });
  void queryClient.invalidateQueries({ queryKey: personaActivityQueryKey(id) });
}

export function useCreaPersona() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreaPersonaSisterRequest) => sisterApi.creaPersona(body),
    onSuccess: (res) => {
      dopoScrittura(queryClient, res);
      void queryClient.invalidateQueries({ queryKey: portafogliQueryKey });
    },
  });
}

export function useAggiornaPortafoglio(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (portafoglio: string) => sisterApi.aggiornaPortafoglio(id, portafoglio),
    onSuccess: (res) => {
      dopoScrittura(queryClient, res);
      void queryClient.invalidateQueries({ queryKey: portafogliQueryKey });
    },
  });
}

export function useEliminaPersona(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => sisterApi.eliminaPersona(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: personaQueryKey(id) });
      void queryClient.invalidateQueries({ queryKey: personeQueryKey, exact: true });
    },
  });
}

// ---- the full search ----

export type Avanzamento =
  | { fase: 'nazionale' }
  | {
      fase: 'provincia';
      chiave: string;
      provincia: string;
      denominazione: string | null;
      tipo: TipoCatasto;
      n: number;
      totale: number;
    };

const avanzamenti = new Map<string, Avanzamento>();
const errori = new Map<string, unknown>();
const ascoltatori = new Set<() => void>();
/** Bumped on every change: the snapshot of "which searches are running". */
let versione = 0;
const avvisa = () => {
  versione += 1;
  ascoltatori.forEach((a) => a());
};
const iscrivi = (a: () => void) => {
  ascoltatori.add(a);
  return () => ascoltatori.delete(a);
};

/** Failures after which going on cannot help: the service, not the province. */
const FERMANO = new Set([
  'errors.sister.nonConfigurata',
  'errors.sister.non_raggiungibile',
  'errors.sister.login',
  'errors.sister.coda_piena',
  'errors.sister.sessione_occupata',
  'errors.sister.inCorso',
]);

/** One person's full search. Resolves when it ends, with its last failure
 *  (null when it went through). */
async function ricerca(
  queryClient: QueryClient,
  id: string,
  modo: 'completa' | 'mancanti',
): Promise<unknown> {
  if (avanzamenti.has(id)) return null;
  errori.delete(id);
  const imposta = (a: Avanzamento) => {
    avanzamenti.set(id, a);
    avvisa();
  };
  try {
    let res: PersonaSisterResponse;
    if (modo === 'completa') {
      imposta({ fase: 'nazionale' });
      res = await sisterApi.cercaNazionale(id);
    } else {
      res = await sisterApi.fetchPersona(id);
    }
    dopoScrittura(queryClient, res);
    const daFare = res.persona.province.filter((p) => p.stato !== 'pronta');
    for (const [i, p] of daFare.entries()) {
      imposta({
        fase: 'provincia',
        chiave: p.chiave,
        provincia: p.provincia,
        denominazione: p.denominazione,
        tipo: p.tipo_catasto,
        n: i + 1,
        totale: daFare.length,
      });
      try {
        res = await sisterApi.cercaProvincia(id, {
          provincia: p.provincia,
          tipo_catasto: p.tipo_catasto,
        });
        dopoScrittura(queryClient, res);
      } catch (err) {
        // The failure is recorded on the province: show it, go on with the
        // next one unless the service itself is the problem.
        errori.set(id, err);
        void queryClient.invalidateQueries({ queryKey: personaQueryKey(id) });
        if (err instanceof ApiError && FERMANO.has(err.key)) break;
      }
    }
  } catch (err) {
    errori.set(id, err);
    void queryClient.invalidateQueries({ queryKey: personaQueryKey(id) });
  } finally {
    avanzamenti.delete(id);
    avvisa();
    void queryClient.invalidateQueries({ queryKey: personeQueryKey, exact: true });
    void queryClient.invalidateQueries({ queryKey: personaActivityQueryKey(id) });
  }
  return errori.get(id) ?? null;
}

/** Starts a search: 'completa' from the nationwide lookup, 'mancanti' only
 *  the provinces not fetched yet (or failed). A second start while one runs
 *  for the same person does nothing. */
export function useAvviaRicerca() {
  const queryClient = useQueryClient();
  return useCallback(
    (id: string, modo: 'completa' | 'mancanti') => void ricerca(queryClient, id, modo),
    [queryClient],
  );
}

/** Where the running search of a person is, and the last failure. */
export function useAvanzamento(id: string): { avanzamento: Avanzamento | null; errore: unknown } {
  const avanzamento = useSyncExternalStore(iscrivi, () => avanzamenti.get(id) ?? null);
  const errore = useSyncExternalStore(iscrivi, () => errori.get(id) ?? null);
  return { avanzamento, errore };
}

/** Whether this page is running a search of the person. */
export function useRicercheInCorso(): (id: string) => boolean {
  useSyncExternalStore(iscrivi, () => versione);
  return (id) => avanzamenti.has(id);
}

// ---- shareholdings from InfoCamere ----

export function usePartecipazioni(id: string) {
  return useQuery({
    queryKey: partecipazioniQueryKey(id),
    queryFn: () => sisterApi.fetchPartecipazioni(id),
  });
}

function dopoPartecipazioni(
  queryClient: QueryClient,
  id: string,
  res: PartecipazioniSisterResponse,
) {
  queryClient.setQueryData(partecipazioniQueryKey(id), res);
  void queryClient.invalidateQueries({ queryKey: personaActivityQueryKey(id) });
}

export function useCercaPartecipazioni(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => sisterApi.cercaPartecipazioni(id),
    onSuccess: (res) => dopoPartecipazioni(queryClient, id, res),
  });
}

export function useDatiPartecipazioni(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => sisterApi.datiPartecipazioni(id),
    onSuccess: (res) => dopoPartecipazioni(queryClient, id, res),
  });
}

// ---- the bulk queue: a file, or «Completa le ricerche» ----
//
// One person after the other (SISTER allows one session): the SISTER search
// when it is not complete, then — for a person whose file row said «S» — the
// shareholdings from InfoCamere, lookup then data. Driven by the page, like a
// single search; leaving the page stops it, and «Completa le ricerche» picks
// up whatever is left.

export interface StatoCoda {
  attiva: boolean;
  totale: number;
  fatte: number;
  correnteId: string | null;
  /** People whose search or shareholdings failed. */
  errori: number;
  /** Why the queue stopped early (the SISTER service itself), if it did. */
  fermata: unknown;
  /** Why InfoCamere was skipped for the rest of the queue, if it was. */
  avvisoInfocamere: unknown;
  /** Whether it stopped because the operator asked. */
  interrotta: boolean;
  /** Asked to stop: it will once the person in progress is done. */
  arresto: boolean;
  /** Which run this is (1, 2, …): a run's outcome can be dismissed. */
  esecuzione: number;
}

let coda: StatoCoda = {
  attiva: false,
  totale: 0,
  fatte: 0,
  correnteId: null,
  errori: 0,
  fermata: null,
  avvisoInfocamere: null,
  interrotta: false,
  arresto: false,
  esecuzione: 0,
};
let stopRichiesto = false;

function impostaCoda(c: Partial<StatoCoda>) {
  coda = { ...coda, ...c };
  avvisa();
}

/** InfoCamere answers after which no further paid call can go through. */
const INFOCAMERE_FERMANO = new Set([
  'errors.sister.infocamere.credito',
  'errors.sister.infocamere.credenziali',
  'errors.sister.infocamere.non_abilitato',
  'errors.sister.infocamere.nonConfigurata',
]);

async function lavoraPersona(
  queryClient: QueryClient,
  id: string,
  saltaInfocamere: boolean,
): Promise<{ sister: unknown; infocamere: unknown }> {
  const res = await sisterApi.fetchPersona(id);
  const p = res.persona;
  let sister: unknown = null;
  if (res.abilitata && ['mai_cercata', 'da_completare', 'errore'].includes(p.stato)) {
    sister = await ricerca(queryClient, id, p.ricerca_nazionale ? 'mancanti' : 'completa');
  }
  let infocamere: unknown = null;
  if (p.partecipazioni_auto && !saltaInfocamere) {
    try {
      let r = await sisterApi.fetchPartecipazioni(id);
      if (r.partecipazioni.abilitata) {
        if (!r.partecipazioni.ricerca) r = await sisterApi.cercaPartecipazioni(id);
        if (r.partecipazioni.ricerca?.esito === 'trovato' && !r.partecipazioni.dati) {
          r = await sisterApi.datiPartecipazioni(id);
        }
        queryClient.setQueryData(partecipazioniQueryKey(id), r);
      }
    } catch (err) {
      infocamere = err;
    }
  }
  return { sister, infocamere };
}

async function eseguiCoda(queryClient: QueryClient, ids: readonly string[]) {
  if (coda.attiva || ids.length === 0) return;
  stopRichiesto = false;
  impostaCoda({
    attiva: true,
    totale: ids.length,
    fatte: 0,
    correnteId: null,
    errori: 0,
    fermata: null,
    avvisoInfocamere: null,
    interrotta: false,
    arresto: false,
    esecuzione: coda.esecuzione + 1,
  });
  let saltaInfocamere = false;
  try {
    for (const id of ids) {
      if (stopRichiesto) {
        impostaCoda({ interrotta: true });
        break;
      }
      impostaCoda({ correnteId: id });
      let r: { sister: unknown; infocamere: unknown };
      try {
        r = await lavoraPersona(queryClient, id, saltaInfocamere);
      } catch (err) {
        r = { sister: err, infocamere: null };
      }
      impostaCoda({
        fatte: coda.fatte + 1,
        errori: coda.errori + (r.sister || r.infocamere ? 1 : 0),
      });
      void queryClient.invalidateQueries({ queryKey: personeQueryKey, exact: true });
      if (r.sister instanceof ApiError && FERMANO.has(r.sister.key)) {
        impostaCoda({ fermata: r.sister });
        break;
      }
      if (r.infocamere instanceof ApiError && INFOCAMERE_FERMANO.has(r.infocamere.key)) {
        saltaInfocamere = true;
        impostaCoda({ avvisoInfocamere: r.infocamere });
      }
    }
  } finally {
    impostaCoda({ attiva: false, correnteId: null, arresto: false });
    void queryClient.invalidateQueries({ queryKey: personeQueryKey, exact: true });
  }
}

/** The bulk queue: where it is, and how to start or stop it. Stopping lets
 *  the person in progress finish. */
export function useCoda() {
  const queryClient = useQueryClient();
  const stato = useSyncExternalStore(iscrivi, () => coda);
  const avvia = useCallback(
    (ids: readonly string[]) => void eseguiCoda(queryClient, ids),
    [queryClient],
  );
  const ferma = useCallback(() => {
    stopRichiesto = true;
    impostaCoda({ arresto: true });
  }, []);
  return { stato, avvia, ferma };
}

export function useImportaPersone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ImportaPersoneSisterRequest) => sisterApi.importaPersone(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: personeQueryKey, exact: true });
      void queryClient.invalidateQueries({ queryKey: portafogliQueryKey });
    },
  });
}
