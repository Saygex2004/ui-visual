// The "Procedure concorsuali" view: closed vocabularies. Stored as these codes,
// never as the Italian labels — a label is presentation and may be reworded, a
// stored answer must not change meaning when it is.

/** What kind of procedure. Fallco supplies the first and the last; concordati
 *  are entered by an operator (the Fallco crawl does not read that list). */
export const TIPI_PROCEDURA = ['liquidazione_giudiziale', 'concordato', 'fallimento'] as const;
export type TipoProcedura = (typeof TIPI_PROCEDURA)[number];

/** Where the row comes from. */
export const FONTI_PROCEDURA = ['fallco', 'operatore'] as const;
export type FonteProcedura = (typeof FONTI_PROCEDURA)[number];

/** The operator's verdict on a procedure — a different scale from the one on
 *  auction lots, because a procedure is followed over time, not bought once. */
export const VALUTAZIONI_PROCEDURA = [
  'impossibile',
  'ottimo_affare',
  'da_monitorare',
  'in_chiusura',
  'da_evitare',
] as const;
export type ValutazioneProcedura = (typeof VALUTAZIONI_PROCEDURA)[number];

/** Whether the curator's report is on file, and current. */
export const STATI_RELAZIONE = ['si_aggiornata', 'si_non_aggiornata', 'no'] as const;
export type StatoRelazione = (typeof STATI_RELAZIONE)[number];

/** The procedure's status as an operator read it on the Ministry's public
 *  registry consultation (DOMAIN_RULES.md §13): the page needs a CAPTCHA, so
 *  it is read by hand and recorded here, never fetched by the application. */
export const STATI_REGISTRO = ['aperta', 'chiusa', 'non_trovata'] as const;
export type StatoRegistro = (typeof STATI_REGISTRO)[number];

/** The Ministry's public registry consultation (Portale dei Servizi Telematici). */
export const PST_CONSULTAZIONE_PUBBLICA_URL = 'https://servizipst.giustizia.it/PST/it/pst_2_6_1.wp';

export const RISPOSTE_CREDITI_INTERESSANTI = ['si', 'no', 'probabile_futuro'] as const;
export type RispostaCreditiInteressanti = (typeof RISPOSTE_CREDITI_INTERESSANTI)[number];

export const RISPOSTE_SI_NO = ['si', 'no'] as const;
export type RispostaSiNo = (typeof RISPOSTE_SI_NO)[number];

export const RISPOSTE_ASSET_INTERESSANTI = ['si', 'no', 'si_soci'] as const;
export type RispostaAssetInteressanti = (typeof RISPOSTE_ASSET_INTERESSANTI)[number];

/** The amounts of the questionnaire, stored in CENTS like every amount the
 *  application writes (pratiche: a float column accumulates rounding as soon
 *  as anyone totals it). */
export const IMPORTI_SCHEDA = [
  'credito_privilegiato_cent',
  'credito_ipotecario_cent',
  'credito_prededuzione_cent',
  'credito_chirografario_cent',
  'cassa_cent',
  'attivo_min_cent',
  'attivo_max_cent',
] as const;
export type ImportoScheda = (typeof IMPORTI_SCHEDA)[number];
