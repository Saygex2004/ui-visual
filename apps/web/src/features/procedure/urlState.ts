// URL contract for /procedure: tab, filters, sort, and which procedure's
// scheda is open on which panel. All in the URL so a procedure has an address
// (a chat or a colleague can link to it) and Back closes the scheda.
import { z } from 'zod';
import {
  BUCKETS,
  FONTI_PROCEDURA,
  STATI_RELAZIONE,
  TIPI_PROCEDURA,
  VALUTAZIONI_PROCEDURA,
} from '@pvp/shared';
import { NESSUNA, SORT_PROCEDURE } from './procedureData.js';

export const PANNELLI_PROCEDURA = ['dettagli', 'storico', 'chat'] as const;
export type PannelloProcedura = (typeof PANNELLI_PROCEDURA)[number];

// `.catch` everywhere: a stale or mangled link lands on the list, never on an
// error screen.
export const procedureSearchSchema = z.object({
  tab: z.enum(BUCKETS).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  tribunale: z.string().optional().catch(undefined),
  valutazione: z
    .enum([...VALUTAZIONI_PROCEDURA, NESSUNA])
    .optional()
    .catch(undefined),
  tipo: z.enum(TIPI_PROCEDURA).optional().catch(undefined),
  relazione: z
    .enum([...STATI_RELAZIONE, NESSUNA])
    .optional()
    .catch(undefined),
  fonte: z.enum(FONTI_PROCEDURA).optional().catch(undefined),
  /** A group's id: only its procedures are shown. */
  gruppo: z.string().optional().catch(undefined),
  sort: z.enum(SORT_PROCEDURE).optional().catch(undefined),
  dir: z.enum(['asc', 'desc']).optional().catch(undefined),
  procedura: z.string().optional().catch(undefined),
  pannello: z.enum(PANNELLI_PROCEDURA).optional().catch(undefined),
});

export type ProcedureSearch = z.infer<typeof procedureSearchSchema>;
