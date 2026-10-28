// Procedure view API calls (API_CONTRACT.md §12).
import { api } from '../../lib/apiClient.js';
import type {
  ActivityListResponse,
  CreateProceduraOperatoreRequest,
  PatchSchedaProceduraRequest,
  ProceduraDetailResponse,
  ProcedureListResponse,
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
