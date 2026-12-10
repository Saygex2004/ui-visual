// Procedure view data hooks. The list is one query; the open scheda is its
// own. A write answers with the fresh detail, which goes straight into that
// query's cache — so the drawer never flickers back to the old answer — and
// marks the list and the history stale, since both now say something else.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  CorrezioneProceduraRequest,
  CreateProceduraOperatoreRequest,
  PatchSchedaProceduraRequest,
  ProceduraDetailResponse,
  RelazioneCuratoreResponse,
  UpdateProceduraOperatoreRequest,
} from '@pvp/shared';
import { gruppiQueryKey } from '../gruppi/hooks.js';
import * as procedureApi from './api.js';

export const procedureQueryKey = ['procedure'] as const;
export const proceduraQueryKey = (id: string) => ['procedure', 'dettaglio', id] as const;
export const proceduraActivityQueryKey = (id: string) => ['procedure', 'storico', id] as const;
export const procedureRimosseQueryKey = ['procedure', 'rimosse'] as const;
export const proceduraDelLottoQueryKey = (listingId: string) =>
  ['procedure', 'lotto', listingId] as const;

/** From a lot's scheda: its procedure in the view, or what to enter. */
export function useProceduraDelLotto(listingId: string, enabled: boolean) {
  return useQuery({
    queryKey: proceduraDelLottoQueryKey(listingId),
    queryFn: () => procedureApi.fetchProceduraDelLotto(listingId),
    enabled,
  });
}

export function useProcedure() {
  return useQuery({ queryKey: procedureQueryKey, queryFn: procedureApi.fetchProcedure });
}

export function useProcedura(id: string | undefined) {
  return useQuery({
    queryKey: proceduraQueryKey(id ?? ''),
    queryFn: () => procedureApi.fetchProcedura(id!),
    enabled: Boolean(id),
  });
}

export function useProceduraActivity(id: string, enabled: boolean) {
  return useQuery({
    queryKey: proceduraActivityQueryKey(id),
    queryFn: () => procedureApi.fetchProceduraActivity(id),
    enabled,
  });
}

function dopoScrittura(queryClient: QueryClient, res: ProceduraDetailResponse) {
  const id = res.dettaglio.procedura.id;
  queryClient.setQueryData(proceduraQueryKey(id), res);
  void queryClient.invalidateQueries({ queryKey: procedureQueryKey, exact: true });
  void queryClient.invalidateQueries({ queryKey: proceduraActivityQueryKey(id) });
  // A lot's link may now point here.
  void queryClient.invalidateQueries({ queryKey: ['procedure', 'lotto'] });
}

/** A hand entry written: it may now be, or no longer be, the twin of a removed
 *  Fallco procedure, which the removed list names. */
function dopoScritturaAMano(queryClient: QueryClient, res: ProceduraDetailResponse) {
  dopoScrittura(queryClient, res);
  void queryClient.invalidateQueries({ queryKey: procedureRimosseQueryKey });
}

export function useCreateProcedura() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProceduraOperatoreRequest) => procedureApi.createProcedura(body),
    onSuccess: (res) => dopoScritturaAMano(queryClient, res),
  });
}

export function useUpdateProcedura(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProceduraOperatoreRequest) => procedureApi.updateProcedura(id, body),
    onSuccess: (res) => dopoScritturaAMano(queryClient, res),
  });
}

export function useCorreggiCodiceFiscale(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CorrezioneProceduraRequest) => procedureApi.correggiCodiceFiscale(id, body),
    onSuccess: (res) => {
      dopoScrittura(queryClient, res);
      // The lot's Fallco panel shows the corrected code too.
      void queryClient.invalidateQueries({ queryKey: ['workspace', 'detail'] });
      // The InfoCamere lookup may now be possible.
      void queryClient.invalidateQueries({ queryKey: ['procedure', 'relazione', id] });
    },
  });
}

/** Reconciles hand entry `id` into its Fallco twin; the twin's detail comes
 *  back and the entry's is dropped. */
export function useRiconciliaProcedura(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => procedureApi.riconciliaProcedura(id),
    onSuccess: (res) => {
      queryClient.removeQueries({ queryKey: proceduraQueryKey(id) });
      dopoScrittura(queryClient, res);
      dopoRimozione(queryClient);
      const nuovo = res.dettaglio.procedura.id;
      void queryClient.invalidateQueries({ queryKey: ['procedure', 'relazione', nuovo] });
      void queryClient.invalidateQueries({ queryKey: gruppiQueryKey('/procedure') });
      void queryClient.invalidateQueries({ queryKey: ['chats'] });
    },
  });
}

export function useDeleteProcedura(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => procedureApi.deleteProcedura(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: proceduraQueryKey(id) });
      dopoRimozione(queryClient);
      // It left its groups too.
      void queryClient.invalidateQueries({ queryKey: gruppiQueryKey('/procedure') });
    },
  });
}

function dopoRimozione(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: procedureQueryKey, exact: true });
  void queryClient.invalidateQueries({ queryKey: procedureRimosseQueryKey });
  void queryClient.invalidateQueries({ queryKey: ['procedure', 'lotto'] });
}

/** Administrators only: anyone else is refused, so it is not even asked. */
export function useProcedureRimosse(enabled: boolean) {
  return useQuery({
    queryKey: procedureRimosseQueryKey,
    queryFn: procedureApi.fetchProcedureRimosse,
    enabled,
  });
}

export function useRipristinaProcedura() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => procedureApi.ripristinaProcedura(id),
    onSuccess: (_res, id) => {
      void queryClient.invalidateQueries({ queryKey: proceduraQueryKey(id) });
      void queryClient.invalidateQueries({ queryKey: proceduraActivityQueryKey(id) });
      dopoRimozione(queryClient);
    },
  });
}

export function usePatchScheda(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PatchSchedaProceduraRequest) => procedureApi.patchScheda(id, body),
    onSuccess: (res) => dopoScrittura(queryClient, res),
  });
}

// ---- the curator's report ----

export const relazioneQueryKey = (id: string) => ['procedure', 'relazione', id] as const;

/** While a PDF is being prepared, the server is asked every 30 seconds — each
 *  ask lets it check InfoCamere once and store the PDF when it is there. */
export function useRelazione(id: string) {
  return useQuery({
    queryKey: relazioneQueryKey(id),
    queryFn: () => procedureApi.fetchRelazione(id),
    refetchInterval: (q) =>
      q.state.data?.relazione.documenti.some((d) => d.stato === 'in_preparazione') ? 30_000 : false,
  });
}

function dopoRelazione(queryClient: QueryClient, id: string, res: RelazioneCuratoreResponse) {
  queryClient.setQueryData(relazioneQueryKey(id), res);
  void queryClient.invalidateQueries({ queryKey: proceduraActivityQueryKey(id) });
}

export function useCercaRelazione(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => procedureApi.cercaRelazione(id),
    onSuccess: (res) => dopoRelazione(queryClient, id, res),
  });
}

export function useRichiediRelazione(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (kdoc: string) => procedureApi.richiediRelazione(id, kdoc),
    onSuccess: (res) => dopoRelazione(queryClient, id, res),
  });
}

export function useCaricaRelazione(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, data }: { file: File; data: string }) =>
      procedureApi.caricaRelazione(id, file, data),
    onSuccess: (res) => dopoRelazione(queryClient, id, res),
  });
}

export function useRimuoviRelazione(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (caricata: string) => procedureApi.rimuoviRelazione(id, caricata),
    onSuccess: (res) => dopoRelazione(queryClient, id, res),
  });
}
