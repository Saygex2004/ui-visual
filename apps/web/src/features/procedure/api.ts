// Procedure view API calls (API_CONTRACT.md §12).
import { api, apiUrl } from '../../lib/apiClient.js';
import type {
  ActivityListResponse,
  CorrezioneProceduraRequest,
  CreateProceduraOperatoreRequest,
  EsportaProcedureResponse,
  ProceduraDelLottoResponse,
  PatchSchedaProceduraRequest,
  ProceduraDetailResponse,
  ProcedureListResponse,
  ProcedureRimosseResponse,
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

/** A Fallco procedure's codice fiscale corrected by hand; null goes back to
 *  Fallco's. */
export function correggiCodiceFiscale(
  id: string,
  body: CorrezioneProceduraRequest,
): Promise<ProceduraDetailResponse> {
  return api.patch<ProceduraDetailResponse>(`/procedure/${encodeURIComponent(id)}`, body);
}

/** Administrators only: a hand entry becomes its Fallco twin. Answers with
 *  the Fallco procedure. */
export function riconciliaProcedura(id: string): Promise<ProceduraDetailResponse> {
  return api.post<ProceduraDetailResponse>(`/procedure/${encodeURIComponent(id)}/riconcilia`);
}

export function deleteProcedura(id: string): Promise<void> {
  return api.delete<void>(`/procedure/${encodeURIComponent(id)}`);
}

/** Administrators only: the Fallco procedures taken out of the view. */
export function fetchProcedureRimosse(): Promise<ProcedureRimosseResponse> {
  return api.get<ProcedureRimosseResponse>('/procedure/rimosse');
}

export function ripristinaProcedura(id: string): Promise<void> {
  return api.post<void>(`/procedure/${encodeURIComponent(id)}/ripristina`);
}

export function patchScheda(
  id: string,
  body: PatchSchedaProceduraRequest,
): Promise<ProceduraDetailResponse> {
  return api.patch<ProceduraDetailResponse>(`/procedure/${encodeURIComponent(id)}/scheda`, body);
}

/** A cluster lot's procedure, or what to enter (API_CONTRACT.md §12.5). */
export function fetchProceduraDelLotto(listingId: string): Promise<ProceduraDelLottoResponse> {
  return api.get<ProceduraDelLottoResponse>(`/procedure/lotto/${encodeURIComponent(listingId)}`);
}

/** Each procedure's full row, for the CSV (API_CONTRACT.md §12.4). */
export function esportaProcedure(ids: readonly string[]): Promise<EsportaProcedureResponse> {
  return api.post<EsportaProcedureResponse>('/procedure/export', { ids });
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

/** A stored report: one fetched from InfoCamere, or one uploaded by hand. */
export type RifRelazione = { kdoc: string } | { caricata: string };

/** Opened in a new tab (or saved, with `scarica`); served only to a signed-in
 *  account with the view, named relazione_<procedura>_<data>.pdf. */
export function urlPdfRelazione(id: string, rif: RifRelazione, scarica = false): string {
  const q =
    'kdoc' in rif
      ? `kdoc=${encodeURIComponent(rif.kdoc)}`
      : `caricata=${encodeURIComponent(rif.caricata)}`;
  return apiUrl(`${relazione(id)}/pdf?${q}${scarica ? '&scarica=1' : ''}`);
}

/** Uploads a report by hand, with the date the operator states for it. */
export function caricaRelazione(
  id: string,
  file: File,
  data: string,
): Promise<RelazioneCuratoreResponse> {
  const form = new FormData();
  form.append('file', file);
  return api.upload<RelazioneCuratoreResponse>(
    `${relazione(id)}/caricate?data=${encodeURIComponent(data)}`,
    form,
  );
}

export function rimuoviRelazione(id: string, caricata: string): Promise<RelazioneCuratoreResponse> {
  return api.delete<RelazioneCuratoreResponse>(
    `${relazione(id)}/caricate/${encodeURIComponent(caricata)}`,
  );
}
