// Named groups: one query per view, every write refreshes it.
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ColoreGruppo,
  CreaGruppoRequest,
  GruppoView,
  MembriGruppoRequest,
  ModificaGruppoRequest,
} from '@pvp/shared';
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

export interface GruppoBreve {
  id: string;
  nome: string;
  colore: ColoreGruppo;
}

/** What a table needs to show groups: an item's groups, by name, and the
 *  colour of its row. */
export interface GruppiDelleRighe {
  gruppiDi: (id: string) => GruppoBreve[];
  /** The group the item joined last (DOMAIN_RULES.md §17); null if none. */
  coloreDi: (id: string) => ColoreGruppo | null;
}

export function useGruppiDelleRighe(base: BaseGruppi): GruppiDelleRighe {
  const { data } = useGruppi(base);
  return useMemo(() => {
    const per = new Map<string, { g: GruppoBreve; quando: number }[]>();
    for (const g of data?.gruppi ?? []) {
      const breve = { id: g.id, nome: g.nome, colore: g.colore };
      // A member put in before join times were kept counts from the group's
      // creation.
      const creato = Date.parse(g.creato_at) || 0;
      for (const m of g.membri) {
        const quando = g.aggiunti[m] ? Date.parse(g.aggiunti[m]) : creato;
        const lista = per.get(m) ?? [];
        lista.push({ g: breve, quando });
        per.set(m, lista);
      }
    }
    return {
      gruppiDi: (id) =>
        (per.get(id) ?? []).map((x) => x.g).sort((a, b) => a.nome.localeCompare(b.nome, 'it')),
      coloreDi: (id) => {
        const lista = per.get(id);
        if (!lista?.length) return null;
        return lista.reduce((ultimo, x) => (x.quando > ultimo.quando ? x : ultimo)).g.colore;
      },
    };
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

export function useModificaGruppo(base: BaseGruppi) {
  return useScrittura(base, ({ id, ...body }: { id: string } & ModificaGruppoRequest) =>
    gruppiApi.modificaGruppo(base, id, body),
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
