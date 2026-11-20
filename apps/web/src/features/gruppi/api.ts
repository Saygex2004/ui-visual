// Named groups of a view's items (API_CONTRACT.md §14), under the view's own
// prefix: '/sister' or '/procedure'.
import { api } from '../../lib/apiClient.js';
import type {
  CreaGruppoRequest,
  GruppiListResponse,
  GruppoResponse,
  MembriGruppoRequest,
  ModificaGruppoRequest,
} from '@pvp/shared';

export type BaseGruppi = '/sister' | '/procedure';

export function fetchGruppi(base: BaseGruppi): Promise<GruppiListResponse> {
  return api.get<GruppiListResponse>(`${base}/gruppi`);
}

export function creaGruppo(base: BaseGruppi, body: CreaGruppoRequest): Promise<GruppoResponse> {
  return api.post<GruppoResponse>(`${base}/gruppi`, body);
}

export function modificaGruppo(
  base: BaseGruppi,
  id: string,
  body: ModificaGruppoRequest,
): Promise<GruppoResponse> {
  return api.patch<GruppoResponse>(`${base}/gruppi/${encodeURIComponent(id)}`, body);
}

export function membriGruppo(
  base: BaseGruppi,
  id: string,
  body: MembriGruppoRequest,
): Promise<GruppoResponse> {
  return api.post<GruppoResponse>(`${base}/gruppi/${encodeURIComponent(id)}/membri`, body);
}

export function eliminaGruppo(base: BaseGruppi, id: string): Promise<void> {
  return api.delete<void>(`${base}/gruppi/${encodeURIComponent(id)}`);
}
