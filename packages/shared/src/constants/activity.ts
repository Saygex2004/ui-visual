// Activity event vocabulary (DATA_MODEL.md §12) and admin event vocabulary
// (§15) — closed sets in v1. Extending is additive; renaming/reusing is not.

export const ACTIVITY_EVENT_TYPES = [
  'rating_set',
  'rating_changed',
  'rating_cleared',
  'thread_opened',
  'thread_closed',
  'thread_reopened',
  'attachment_added',
  'calendar_assigned',
  'calendar_removed',
  'listing_archived',
  'listing_reactivated',
  // The "Procedure concorsuali" view: the subject id is `proc-<procedura id>`
  // (domain/procedure.ts), stored in the same `listing_id` field.
  'procedura_creata',
  'procedura_modificata',
  'procedura_valutata',
  'procedura_scheda_aggiornata',
  // A Fallco procedure taken out of the view by an administrator, and put
  // back (DATA_MODEL.md §19).
  'procedura_rimossa',
  'procedura_ripristinata',
  // A hand entry merged into the same procedure on Fallco (DATA_MODEL.md §19);
  // recorded on the Fallco procedure, whose history then holds both.
  'procedura_riconciliata',
  // The curator's report from InfoCamere (DATA_MODEL.md §20): a paid lookup,
  // a paid document request, and the PDF arriving (a system event).
  'relazione_cercata',
  'relazione_richiesta',
  'relazione_scaricata',
  // A report uploaded by hand, and one removed (DATA_MODEL.md §20).
  'relazione_caricata',
  'relazione_rimossa',
  // The "Ricerche Sister" view: the subject id is `per-<persona id>`
  // (domain/sister.ts). Details carry provinces and counts, never the code.
  'persona_creata',
  'persona_modificata',
  'persona_eliminata',
  'sister_ricerca_nazionale',
  'sister_ricerca_provincia',
  // The person's shareholdings from InfoCamere (DATA_MODEL.md §22): a paid
  // lookup, then the paid data.
  'partecipazioni_cercate',
  'partecipazioni_richieste',
] as const;

export type ActivityEventType = (typeof ACTIVITY_EVENT_TYPES)[number];

export const ADMIN_EVENT_TYPES = [
  'account_created',
  'password_changed',
  'role_changed',
  'account_disabled',
  'account_enabled',
  'categories_changed',
  'viste_changed',
  'carta_template_changed',
  'carta_firmatari_changed',
  'viste_stati_changed',
  'slack_id_changed',
  'carta_azienda_changed',
  'bacheca_changed',
  'procedure_changed',
  /** The weekly Slack digest: approved, approval withdrawn, a lot taken out
   *  or put back, sent by hand (details.azione). */
  'slack_settimanale_changed',
] as const;

export type AdminEventType = (typeof ADMIN_EVENT_TYPES)[number];
