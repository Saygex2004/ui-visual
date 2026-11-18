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

async function ricerca(queryClient: QueryClient, id: string, modo: 'completa' | 'mancanti') {
  if (avanzamenti.has(id)) return;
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

/** Re-asked every 30 seconds while InfoCamere prepares the PDF: each answer
 *  is also the server's look at the batch. */
export function usePartecipazioni(id: string) {
  return useQuery({
    queryKey: partecipazioniQueryKey(id),
    queryFn: () => sisterApi.fetchPartecipazioni(id),
    refetchInterval: (q) =>
      q.state.data?.partecipazioni.documento?.stato === 'in_preparazione' ? 30_000 : false,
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

export function useRichiediPartecipazioni(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => sisterApi.richiediPartecipazioni(id),
    onSuccess: (res) => dopoPartecipazioni(queryClient, id, res),
  });
}
