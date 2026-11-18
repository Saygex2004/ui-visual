// Named groups: one query per view, every write refreshes it.
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreaGruppoRequest, GruppoView, MembriGruppoRequest } from '@pvp/shared';
import * as gruppiApi from './api.js';
import type { BaseGruppi } from './api.js';

export const gruppiQueryKey = (base: BaseGruppi) => ['gruppi', base] as const;

export function useGruppi(base: BaseGruppi) {
  return useQuery({ queryKey: gruppiQueryKey(base), queryFn: () => gruppiApi.fetchGruppi(base) });
}

/** The names of the groups each item is in, sorted. */
export function useGruppiDi(base: BaseGruppi): (id: string) => string[] {
  const { data } = useGruppi(base);
  return useMemo(() => {
    const per = new Map<string, string[]>();
    for (const g of data?.gruppi ?? []) {
      for (const m of g.membri) per.set(m, [...(per.get(m) ?? []), g.nome]);
    }
    return (id: string) => per.get(id) ?? [];
  }, [data]);
}

function useScrittura<T, R>(base: BaseGruppi, fn: (v: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: gruppiQueryKey(base) }),
  });
}

export function useCreaGruppo(base: BaseGruppi) {
  return useScrittura(base, (body: CreaGruppoRequest) => gruppiApi.creaGruppo(base, body));
}

export function useRinominaGruppo(base: BaseGruppi) {
  return useScrittura(base, ({ id, nome }: { id: string; nome: string }) =>
    gruppiApi.rinominaGruppo(base, id, nome),
  );
}

export function useMembriGruppo(base: BaseGruppi) {
  return useScrittura(base, ({ id, ...body }: { id: string } & MembriGruppoRequest) =>
    gruppiApi.membriGruppo(base, id, body),
  );
}

export function useEliminaGruppo(base: BaseGruppi) {
  return useScrittura(base, (id: string) => gruppiApi.eliminaGruppo(base, id));
}

export type { GruppoView };
