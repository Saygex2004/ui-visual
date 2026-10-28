// Procedure view data hooks. The list is one query; the open scheda is its
// own. A write answers with the fresh detail, which goes straight into that
// query's cache — so the drawer never flickers back to the old answer — and
// marks the list and the history stale, since both now say something else.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  CreateProceduraOperatoreRequest,
  PatchSchedaProceduraRequest,
  ProceduraDetailResponse,
  UpdateProceduraOperatoreRequest,
} from '@pvp/shared';
import * as procedureApi from './api.js';

export const procedureQueryKey = ['procedure'] as const;
export const proceduraQueryKey = (id: string) => ['procedure', 'dettaglio', id] as const;
export const proceduraActivityQueryKey = (id: string) => ['procedure', 'storico', id] as const;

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
}

export function useCreateProcedura() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProceduraOperatoreRequest) => procedureApi.createProcedura(body),
    onSuccess: (res) => dopoScrittura(queryClient, res),
  });
}

export function useUpdateProcedura(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProceduraOperatoreRequest) => procedureApi.updateProcedura(id, body),
    onSuccess: (res) => dopoScrittura(queryClient, res),
  });
}

export function useDeleteProcedura(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => procedureApi.deleteProcedura(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: proceduraQueryKey(id) });
      void queryClient.invalidateQueries({ queryKey: procedureQueryKey, exact: true });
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
