// Admin accounts + categories + activity + calendar assignment + weekly Slack
// digest API calls (API_CONTRACT.md §7/§8/§15).
import { api } from '../../lib/apiClient.js';
import type {
  SetSlackIdRequest,
  SetSlackIdResponse,
  VisteStatiResponse,
  SetVisteStatiRequest,
  UsersResponse,
  CreateUserRequest,
  CreateUserResponse,
  AdminUser,
  CategoriesResponse,
  SetCategoriesResponse,
  EventsResponse,
  RunsResponse,
  RandomAssignRequest,
  RandomAssignResponse,
  RemoveAssignResponse,
  ByIdAssignRequest,
  ByIdAssignResponse,
  ListingSearchResponse,
  CalendarRow,
  SetVisteRequest,
  SetVisteResponse,
  SlackSettimanaResponse,
  TipoSettimanale,
} from '@pvp/shared';

export function fetchUsers(): Promise<UsersResponse> {
  return api.get<UsersResponse>('/admin/users');
}

export function createUser(body: CreateUserRequest): Promise<CreateUserResponse> {
  return api.post<CreateUserResponse>('/admin/users', body);
}

export function setPassword(userId: string, newPassword: string): Promise<void> {
  return api.post<void>(`/admin/users/${userId}/password`, { new_password: newPassword });
}

export function setRole(userId: string, role: 'user' | 'admin'): Promise<{ user: AdminUser }> {
  return api.post<{ user: AdminUser }>(`/admin/users/${userId}/role`, { role });
}

export function setDisabled(userId: string, disabled: boolean): Promise<{ user: AdminUser }> {
  return api.post<{ user: AdminUser }>(`/admin/users/${userId}/${disabled ? 'disable' : 'enable'}`);
}

export function fetchCategories(): Promise<CategoriesResponse> {
  return api.get<CategoriesResponse>('/admin/categories');
}

export function saveCategories(codes: readonly string[]): Promise<SetCategoriesResponse> {
  return api.put<SetCategoriesResponse>('/admin/categories', { codes });
}

export function fetchEvents(): Promise<EventsResponse> {
  return api.get<EventsResponse>('/admin/events');
}

export function fetchRuns(): Promise<RunsResponse> {
  return api.get<RunsResponse>('/admin/runs');
}

export function randomAssign(body: RandomAssignRequest): Promise<RandomAssignResponse> {
  return api.post<RandomAssignResponse>('/admin/calendar/random', body);
}

export function fetchAssignedForRemoval(
  userId: string,
  date: string,
): Promise<{ listings: CalendarRow[] }> {
  return api.get<{ listings: CalendarRow[] }>(`/admin/calendar/${userId}/${date}`);
}

export function removeAssignments(
  userId: string,
  date: string,
  listingIds: readonly string[],
): Promise<RemoveAssignResponse> {
  return api.delete<RemoveAssignResponse>(`/admin/calendar/${userId}/${date}`, {
    listing_ids: listingIds,
  });
}

export function searchListings(q: string): Promise<ListingSearchResponse> {
  return api.get<ListingSearchResponse>(`/admin/listings/search?q=${encodeURIComponent(q)}`);
}

export function byIdAssign(body: ByIdAssignRequest): Promise<ByIdAssignResponse> {
  return api.post<ByIdAssignResponse>('/admin/calendar/by-id', body);
}

export function setViste(
  userId: string,
  viste: SetVisteRequest['viste'],
): Promise<SetVisteResponse> {
  return api.post<SetVisteResponse>(`/admin/users/${userId}/viste`, { viste });
}

export function fetchVisteStati(): Promise<VisteStatiResponse> {
  return api.get<VisteStatiResponse>('/admin/viste/stati');
}

export function setVisteStati(body: SetVisteStatiRequest): Promise<VisteStatiResponse> {
  return api.put<VisteStatiResponse>('/admin/viste/stati', body);
}

export function setSlackId(userId: string, body: SetSlackIdRequest): Promise<SetSlackIdResponse> {
  return api.post<SetSlackIdResponse>(`/admin/users/${userId}/slack-id`, body);
}

// ---- the weekly Slack digest (API_CONTRACT.md §15) ----

/** The closed week (the Monday message) or the one still running. */
export type QualeSettimana = 'chiusa' | 'corrente';

const conQuale = (path: string, quale: QualeSettimana) =>
  quale === 'corrente' ? `${path}?quale=corrente` : path;

export function fetchSlackSettimana(quale: QualeSettimana): Promise<SlackSettimanaResponse> {
  return api.get<SlackSettimanaResponse>(conQuale('/admin/slack/settimana', quale));
}

export function escludiLottoSlack(
  quale: QualeSettimana,
  tipo: TipoSettimanale,
  listingId: string,
  fuori: boolean,
): Promise<void> {
  const path = conQuale(
    `/admin/slack/settimana/${tipo}/esclusi/${encodeURIComponent(listingId)}`,
    quale,
  );
  return fuori ? api.put<void>(path) : api.delete<void>(path);
}

export function approvaSlack(
  quale: QualeSettimana,
  tipo: TipoSettimanale,
): Promise<{ stato: string }> {
  return api.post<{ stato: string }>(conQuale(`/admin/slack/settimana/${tipo}/approva`, quale));
}

export function annullaSlack(quale: QualeSettimana, tipo: TipoSettimanale): Promise<void> {
  return api.delete<void>(conQuale(`/admin/slack/settimana/${tipo}/approva`, quale));
}

export function inviaSlack(
  quale: QualeSettimana,
  tipo: TipoSettimanale,
): Promise<{ stato: string }> {
  return api.post<{ stato: string }>(conQuale(`/admin/slack/settimana/${tipo}/invia`, quale));
}
