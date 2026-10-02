// API — announcements and changelog. Read by every signed-in account,
// written by an administrator.
import { z } from 'zod';
import { BachecaInputSchema, BachecaVoceSchema } from '../partB/bacheca.js';

/** A stored entry plus its author's name: `GET /admin/users` is admin-only,
 *  so the server resolves the name for everyone else. Null when the account
 *  no longer exists. */
export const BachecaVoceViewSchema = BachecaVoceSchema.extend({
  autore: z.string().nullable(),
});

export const BachecaResponseSchema = z.object({
  voci: z.array(BachecaVoceViewSchema),
});

export const SetBachecaVoceRequestSchema = BachecaInputSchema;
export const BachecaVoceResponseSchema = z.object({ voce: BachecaVoceViewSchema });

export type BachecaVoceView = z.infer<typeof BachecaVoceViewSchema>;
export type BachecaResponse = z.infer<typeof BachecaResponseSchema>;
export type SetBachecaVoceRequest = z.infer<typeof SetBachecaVoceRequestSchema>;
export type BachecaVoceResponse = z.infer<typeof BachecaVoceResponseSchema>;
