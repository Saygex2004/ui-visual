// URL contract for /sister: filters, sort, and which person's scheda is open
// on which panel. The text search is deliberately NOT here: what an operator
// types is a codice fiscale or a name, personal data that must not end up in
// a URL (history, logs, a link pasted in a chat).
import { z } from 'zod';
import { STATI_PERSONA_SISTER } from '@pvp/shared';
import { SORT_PERSONE } from './sisterData.js';

export const PANNELLI_PERSONA = ['dettagli', 'storico'] as const;
export type PannelloPersona = (typeof PANNELLI_PERSONA)[number];

// `.catch` everywhere: a stale or mangled link lands on the list.
export const sisterSearchSchema = z.object({
  portafoglio: z.string().optional().catch(undefined),
  stato: z.enum(STATI_PERSONA_SISTER).optional().catch(undefined),
  /** A group's id: only its people are shown. */
  gruppo: z.string().optional().catch(undefined),
  sort: z.enum(SORT_PERSONE).optional().catch(undefined),
  dir: z.enum(['asc', 'desc']).optional().catch(undefined),
  persona: z.string().optional().catch(undefined),
  pannello: z.enum(PANNELLI_PERSONA).optional().catch(undefined),
});

export type SisterSearch = z.infer<typeof sisterSearchSchema>;
