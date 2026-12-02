// API — the weekly Slack digest's preview and approval (API_CONTRACT.md §15).
import { z } from 'zod';
import { calendarDate } from '../common.js';
import { StatoSettimanaleSchema, TipoSettimanaleSchema } from '../partB/slackSettimanale.js';

/** One lot as the preview shows it, and as Slack will. */
export const SlackLottoSchema = z.object({
  id: z.string(),
  area: z.enum(['immobili', 'crediti', 'selezionate']),
  tipo_bene: z.string().nullable(),
  comune: z.string().nullable(),
  provincia: z.string().nullable(),
  valore_richiesto: z.number().nullable(),
  data_vendita: z.string().nullable(),
  disponibilita: z.string().nullable(),
  tipo_procedura: z.string().nullable(),
  tribunale: z.string().nullable(),
  /** Which attempt this auction is (2 = second), and the cut since the first
   *  (0.27 = 27% less), as the tables show them (DOMAIN_RULES.md §14). */
  esperimento: z.number().int().positive(),
  ribasso: z.number().nullable(),
  link: z.string(),
  /** Withdrawn since: it will not go out. */
  archiviato: z.boolean(),
});
export type SlackLotto = z.infer<typeof SlackLottoSchema>;

export const SlackSezioneSchema = z.object({
  chiave: z.string(),
  titolo: z.string(),
  lotti: z.array(SlackLottoSchema),
  /** The week's other lots of this section, left out of the message. */
  altri: z.number().int().nonnegative(),
});
export type SlackSezione = z.infer<typeof SlackSezioneSchema>;

export const SlackMessaggioSchema = z.object({
  tipo: TipoSettimanaleSchema,
  stato: StatoSettimanaleSchema,
  sezioni: z.array(SlackSezioneSchema),
  /** Taken out by an administrator, in the order they were. */
  esclusi: z.array(SlackLottoSchema),
  /** The Slack text, message by message, exactly as it would be posted. */
  testo: z.array(z.string()),
  approvato_by_nome: z.string().nullable(),
  approvato_at: z.string().nullable(),
  inviato_at: z.string().nullable(),
  errore: z.string().nullable(),
  /** Approved and not yet sent: «Invia ora» posts it now. */
  puo_inviare: z.boolean(),
});
export type SlackMessaggio = z.infer<typeof SlackMessaggioSchema>;

export const SlackSettimanaResponseSchema = z.object({
  dal: calendarDate,
  al: calendarDate,
  /** Monday 09:00 in Italy, ISO. */
  invio_previsto: z.string(),
  /** The week still running (`?quale=corrente`): its lots so far. */
  in_corso: z.boolean(),
  messaggi: z.array(SlackMessaggioSchema),
});
export type SlackSettimanaResponse = z.infer<typeof SlackSettimanaResponseSchema>;
