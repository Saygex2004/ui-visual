import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SetBachecaVoceRequest, TipoBacheca } from '@pvp/shared';
import * as bachecaApi from './api.js';

export const bachecaQueryKey = (tipo: TipoBacheca) => ['bacheca', tipo] as const;

export function useBacheca(tipo: TipoBacheca) {
  return useQuery({ queryKey: bachecaQueryKey(tipo), queryFn: () => bachecaApi.fetchVoci(tipo) });
}

function useInvalida(tipo: TipoBacheca) {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: bachecaQueryKey(tipo) });
}

export function useSalvaVoce(tipo: TipoBacheca) {
  const invalida = useInvalida(tipo);
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: SetBachecaVoceRequest }) =>
      id ? bachecaApi.aggiornaVoce(tipo, id, body) : bachecaApi.creaVoce(tipo, body),
    onSuccess: invalida,
  });
}

export function useEliminaVoce(tipo: TipoBacheca) {
  const invalida = useInvalida(tipo);
  return useMutation({
    mutationFn: (id: string) => bachecaApi.eliminaVoce(tipo, id),
    onSuccess: invalida,
  });
}
