// "Ricerche Sister" API calls (API_CONTRACT.md §13). The codice fiscale only
// ever travels in request bodies, never in a URL.
import { api } from '../../lib/apiClient.js';
import type {
  ActivityListResponse,
  CercaProvinciaSisterRequest,
  CreaPersonaSisterRequest,
  PersonaSisterResponse,
  PersoneSisterListResponse,
  PortafogliSisterResponse,
} from '@pvp/shared';

const persona = (id: string) => `/sister/persone/${encodeURIComponent(id)}`;

export function fetchPersone(): Promise<PersoneSisterListResponse> {
  return api.get<PersoneSisterListResponse>('/sister/persone');
}

export function fetchPortafogli(): Promise<PortafogliSisterResponse> {
  return api.get<PortafogliSisterResponse>('/sister/portafogli');
}

export function fetchPersona(id: string): Promise<PersonaSisterResponse> {
  return api.get<PersonaSisterResponse>(persona(id));
}

export function creaPersona(body: CreaPersonaSisterRequest): Promise<PersonaSisterResponse> {
  return api.post<PersonaSisterResponse>('/sister/persone', body);
}

export function aggiornaPortafoglio(
  id: string,
  portafoglio: string,
): Promise<PersonaSisterResponse> {
  return api.patch<PersonaSisterResponse>(persona(id), { portafoglio });
}

export function eliminaPersona(id: string): Promise<void> {
  return api.delete<void>(persona(id));
}

export function cercaNazionale(id: string): Promise<PersonaSisterResponse> {
  return api.post<PersonaSisterResponse>(`${persona(id)}/ricerca-nazionale`);
}

export function cercaProvincia(
  id: string,
  body: CercaProvinciaSisterRequest,
): Promise<PersonaSisterResponse> {
  return api.post<PersonaSisterResponse>(`${persona(id)}/provincia`, body);
}

export function fetchPersonaActivity(id: string): Promise<ActivityListResponse> {
  return api.get<ActivityListResponse>(`${persona(id)}/activity`);
}
