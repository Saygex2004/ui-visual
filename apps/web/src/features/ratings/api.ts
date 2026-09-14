// Ratings API calls (API_CONTRACT.md §4).
import { api } from '../../lib/apiClient.js';
import type { RatingsDeltaResponse, SetRatingResponse, RatingValue } from '@pvp/shared';

export function fetchRatingsDelta(since: string | null): Promise<RatingsDeltaResponse> {
  const query = since ? `?since=${encodeURIComponent(since)}` : '';
  return api.get<RatingsDeltaResponse>(`/ratings${query}`);
}

export function setRating(
  listingId: string,
  value: RatingValue,
  tuttaProcedura = false,
): Promise<SetRatingResponse> {
  return api.put<SetRatingResponse>(`/ratings/${listingId}`, {
    value,
    tutta_procedura: tuttaProcedura,
  });
}

export function clearRating(listingId: string, tuttaProcedura = false): Promise<void> {
  // Nella query e non nel corpo: una DELETE con un corpo e' ammessa ma mal
  // servita da proxy e client, e qui basta un flag.
  const query = tuttaProcedura ? '?tutta_procedura=1' : '';
  return api.delete<void>(`/ratings/${listingId}${query}`);
}
