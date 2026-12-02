// Part B — `slack_settimanale` (DATA_MODEL.md §24): one document per weekly
// Slack message (Immobili, Crediti) and week, holding what an administrator
// took out, the approval that freezes the message, and whether it went out.
// Document id: `<tipo>-<dal>`, e.g. `immobili-2026-11-27`. No document yet
// = nothing touched: to approve, nothing taken out.
import { z } from 'zod';
import { calendarDate, instant } from '../common.js';

export const TIPI_SETTIMANALE = ['immobili', 'crediti'] as const;
export const TipoSettimanaleSchema = z.enum(TIPI_SETTIMANALE);
export type TipoSettimanale = z.infer<typeof TipoSettimanaleSchema>;

export const StatoSettimanaleSchema = z.enum([
  'da_approvare',
  'approvato',
  /** Being posted right now (a reservation; retaken after 10 minutes). */
  'in_invio',
  'inviato',
  /** Slack refused: still approved, sent again at the next ask. */
  'errore',
]);
export type StatoSettimanale = z.infer<typeof StatoSettimanaleSchema>;

/** One section of a frozen message: its lots in order, and how many of the
 *  week's lots it left out («… e altre N»). */
export const SezioneCongelataSchema = z.object({
  ids: z.array(z.string()),
  altri: z.number().int().nonnegative(),
});

export const SlackSettimanaleDocSchema = z.object({
  tipo: TipoSettimanaleSchema,
  dal: calendarDate,
  al: calendarDate,
  stato: StatoSettimanaleSchema,
  /** Lots the administrator took out: the next one moves up in their place. */
  esclusi: z.array(z.string()).default([]),
  approvato: z
    .object({
      by: z.string(),
      at: instant,
      /** Section key → its lots, as approved. */
      sezioni: z.record(z.string(), SezioneCongelataSchema),
    })
    .nullable()
    .default(null),
  /** When the posting started (`in_invio`) or ended. */
  at: instant.nullable().default(null),
  inviato_at: instant.nullable().default(null),
  messaggi: z.number().int().nonnegative().default(0),
  errore: z.string().nullable().default(null),
});
export type SlackSettimanaleDoc = z.infer<typeof SlackSettimanaleDocSchema>;
