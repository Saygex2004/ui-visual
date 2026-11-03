// Procedure view API calls (API_CONTRACT.md §12).
import { api, apiUrl } from '../../lib/apiClient.js';
import type {
  ActivityListResponse,
  CreateProceduraOperatoreRequest,
  PatchSchedaProceduraRequest,
  ProceduraDetailResponse,
  ProcedureListResponse,
  RelazioneCuratoreResponse,
  UpdateProceduraOperatoreRequest,
} from '@pvp/shared';

export function fetchProcedure(): Promise<ProcedureListResponse> {
  return api.get<ProcedureListResponse>('/procedure');
}

export function fetchProcedura(id: string): Promise<ProceduraDetailResponse> {
  return api.get<ProceduraDetailResponse>(`/procedure/${encodeURIComponent(id)}`);
}

export function createProcedura(
  body: CreateProceduraOperatoreRequest,
): Promise<ProceduraDetailResponse> {
  return api.post<ProceduraDetailResponse>('/procedure', body);
}

export function updateProcedura(
  id: string,
  body: UpdateProceduraOperatoreRequest,
): Promise<ProceduraDetailResponse> {
  return api.patch<ProceduraDetailResponse>(`/procedure/${encodeURIComponent(id)}`, body);
}

export function deleteProcedura(id: string): Promise<void> {
  return api.delete<void>(`/procedure/${encodeURIComponent(id)}`);
}

export function patchScheda(
  id: string,
  body: PatchSchedaProceduraRequest,
): Promise<ProceduraDetailResponse> {
  return api.patch<ProceduraDetailResponse>(`/procedure/${encodeURIComponent(id)}/scheda`, body);
}

export function fetchProceduraActivity(id: string): Promise<ActivityListResponse> {
  return api.get<ActivityListResponse>(`/procedure/${encodeURIComponent(id)}/activity`);
}

// ---- the curator's report from InfoCamere (API_CONTRACT.md §12.3) ----

const relazione = (id: string) => `/procedure/${encodeURIComponent(id)}/relazione`;

export function fetchRelazione(id: string): Promise<RelazioneCuratoreResponse> {
  return api.get<RelazioneCuratoreResponse>(relazione(id));
}

/** Paid: one lookup of the company's acts on the Registro Imprese. */
export function cercaRelazione(id: string): Promise<RelazioneCuratoreResponse> {
  return api.post<RelazioneCuratoreResponse>(`${relazione(id)}/ricerca`);
}

/** Paid, once per act: InfoCamere prepares the PDF asynchronously. */
export function richiediRelazione(id: string, kdoc: string): Promise<RelazioneCuratoreResponse> {
  return api.post<RelazioneCuratoreResponse>(`${relazione(id)}/documento`, { kdoc });
}

/** Opened in a new tab; served only to a signed-in account with the view. */
export function urlPdfRelazione(id: string, kdoc: string): string {
  return apiUrl(`${relazione(id)}/pdf?kdoc=${encodeURIComponent(kdoc)}`);
}
