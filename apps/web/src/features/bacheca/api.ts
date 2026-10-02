import { api } from '../../lib/apiClient.js';
import type {
  BachecaResponse,
  BachecaVoceResponse,
  SetBachecaVoceRequest,
  TipoBacheca,
} from '@pvp/shared';

export function fetchVoci(tipo: TipoBacheca): Promise<BachecaResponse> {
  return api.get<BachecaResponse>(`/bacheca/${tipo}`);
}

export function creaVoce(
  tipo: TipoBacheca,
  body: SetBachecaVoceRequest,
): Promise<BachecaVoceResponse> {
  return api.post<BachecaVoceResponse>(`/bacheca/${tipo}`, body);
}

export function aggiornaVoce(
  tipo: TipoBacheca,
  id: string,
  body: SetBachecaVoceRequest,
): Promise<BachecaVoceResponse> {
  return api.put<BachecaVoceResponse>(`/bacheca/${tipo}/${id}`, body);
}

export function eliminaVoce(tipo: TipoBacheca, id: string): Promise<void> {
  return api.delete<void>(`/bacheca/${tipo}/${id}`);
}
