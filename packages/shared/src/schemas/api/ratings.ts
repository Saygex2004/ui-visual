// API — ratings bodies (API_CONTRACT.md §4). Delta poll returns tombstones
// ({ value: null }) for cleared ratings within the `since` window.
import { z } from 'zod';
import { RatingValueSchema, RatingSchema } from '../partB/ratings.js';

export const RatingDeltaEntrySchema = z.object({
  listing_id: z.string(),
  value: RatingValueSchema.nullable(), // null = tombstone (cleared)
  set_by: z.string().nullable(),
  set_at: z.string().nullable(),
});

export const RatingsDeltaResponseSchema = z.object({
  ratings: z.array(RatingDeltaEntrySchema),
  now: z.string(),
});

export const SetRatingRequestSchema = z.object({
  value: RatingValueSchema,
  /** Estende la stessa valutazione a TUTTI i lotti attivi della stessa
   *  procedura, non solo a quello indicato nell'indirizzo.
   *
   *  Quali siano quei lotti lo decide il server leggendo l'istantanea, non chi
   *  chiama: «stessa procedura» e' una regola del dominio, e un elenco di id
   *  scelto dal cliente potrebbe essere vecchio o semplicemente sbagliato.
   *
   *  Con valore predefinito, cosi' una richiesta scritta prima che questo
   *  campo esistesse continua a valere e a significare «solo questo lotto». */
  tutta_procedura: z.boolean().default(false),
});

export const SetRatingResponseSchema = z.object({
  rating: RatingSchema,
  /** Gli annunci effettivamente valutati, quello indicato compreso. Sempre
   *  presente: chi chiama non deve dedurre da `tutta_procedura` quanti ne sono
   *  stati toccati, perche' una procedura di un lotto solo ne tocca uno. */
  listing_ids: z.array(z.string()),
});

export type RatingDeltaEntry = z.infer<typeof RatingDeltaEntrySchema>;
export type RatingsDeltaResponse = z.infer<typeof RatingsDeltaResponseSchema>;
export type SetRatingRequest = z.infer<typeof SetRatingRequestSchema>;
export type SetRatingResponse = z.infer<typeof SetRatingResponseSchema>;
