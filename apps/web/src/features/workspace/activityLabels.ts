// Event type + details → i18n key + interpolation params (UI §4.5's timeline,
// DATA_MODEL.md §12's closed 11-value vocabulary). Pure — takes a
// `translateRating` callback rather than calling `useTranslation` itself, so
// it's testable with a trivial stub instead of the real i18next instance
// (mirrors translateApiError.ts's own small, separately-testable
// key-resolution helper).
import type { ActivityEventView } from '@pvp/shared';

/** `aaaa-mm-gg` as `gg/mm/aaaa`; anything else as a dash. */
function giorno(v: unknown): string {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

export interface ActivityLabel {
  key: string;
  params: Record<string, string>;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Translations the procedure events need (features/procedure): the
 *  procedure verdict scale and the questionnaire's field names. Optional, so
 *  the listing timeline does not have to supply them. */
export interface ProceduraTranslators {
  valutazione: (value: string) => string;
  campo: (field: string) => string;
}

function campi(value: unknown, campo: (field: string) => string): string {
  return Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === 'string')
        .map(campo)
        .join(', ')
    : '';
}

export function activityLabelFor(
  event: ActivityEventView,
  translateRating: (value: string) => string,
  procedura?: ProceduraTranslators,
): ActivityLabel {
  const d = event.details;
  switch (event.type) {
    case 'rating_set':
      return { key: 'activity.event.rating_set', params: { value: translateRating(str(d.value)) } };
    case 'rating_changed':
      return {
        key: 'activity.event.rating_changed',
        params: { from: translateRating(str(d.from)), to: translateRating(str(d.to)) },
      };
    case 'rating_cleared':
      return {
        key: 'activity.event.rating_cleared',
        params: { value: translateRating(str(d.value)) },
      };
    case 'thread_opened':
      return { key: 'activity.event.thread_opened', params: {} };
    case 'thread_closed':
      return { key: 'activity.event.thread_closed', params: {} };
    case 'thread_reopened':
      return { key: 'activity.event.thread_reopened', params: {} };
    case 'attachment_added':
      return { key: 'activity.event.attachment_added', params: { filename: str(d.filename) } };
    case 'calendar_assigned':
      return { key: 'activity.event.calendar_assigned', params: { date: str(d.date) } };
    case 'calendar_removed':
      return { key: 'activity.event.calendar_removed', params: {} };
    case 'listing_archived':
      return { key: 'activity.event.listing_archived', params: {} };
    case 'listing_reactivated':
      return { key: 'activity.event.listing_reactivated', params: {} };
    case 'procedura_creata':
      return { key: 'activity.event.procedura_creata', params: {} };
    case 'procedura_modificata':
      return {
        key: 'activity.event.procedura_modificata',
        params: { campi: campi(d.campi, procedura?.campo ?? String) },
      };
    case 'procedura_valutata': {
      const v = (x: unknown) =>
        typeof x === 'string' ? (procedura?.valutazione ?? String)(x) : '—';
      return { key: 'activity.event.procedura_valutata', params: { from: v(d.da), to: v(d.a) } };
    }
    case 'procedura_scheda_aggiornata':
      return {
        key: 'activity.event.procedura_scheda_aggiornata',
        params: { campi: campi(d.campi, procedura?.campo ?? String) },
      };
    case 'procedura_rimossa':
      return { key: 'activity.event.procedura_rimossa', params: {} };
    case 'procedura_ripristinata':
      return { key: 'activity.event.procedura_ripristinata', params: {} };
    case 'procedura_riconciliata':
      return { key: 'activity.event.procedura_riconciliata', params: { nome: str(d.nome) } };
    case 'relazione_cercata':
      return d.esito === 'trovato'
        ? {
            key: 'activity.event.relazione_cercata_trovato',
            params: { data: giorno(d.data_deposito) },
          }
        : { key: 'activity.event.relazione_cercata_nessun_atto', params: {} };
    case 'relazione_richiesta':
      return {
        key: 'activity.event.relazione_richiesta',
        params: { data: giorno(d.data_deposito) },
      };
    case 'relazione_caricata':
      return {
        key: 'activity.event.relazione_caricata',
        params: { data: giorno(d.data_relazione) },
      };
    case 'relazione_rimossa':
      return {
        key: 'activity.event.relazione_rimossa',
        params: { data: giorno(d.data_relazione) },
      };
    case 'relazione_scaricata':
      return {
        key: 'activity.event.relazione_scaricata',
        params: { data: giorno(d.data_deposito) },
      };
    case 'persona_creata':
      return { key: 'activity.event.persona_creata', params: { portafoglio: str(d.portafoglio) } };
    case 'persona_modificata':
      return {
        key: 'activity.event.persona_modificata',
        params: { from: str(d.portafoglio_da), to: str(d.portafoglio_a) },
      };
    case 'persona_eliminata':
      return { key: 'activity.event.persona_eliminata', params: {} };
    case 'sister_ricerca_nazionale': {
      const province = Array.isArray(d.province)
        ? d.province.filter((v): v is string => typeof v === 'string')
        : [];
      return province.length === 0
        ? { key: 'activity.event.sister_ricerca_nazionale_vuota', params: {} }
        : {
            key: 'activity.event.sister_ricerca_nazionale',
            params: {
              fabbricati: String(Number(d.fabbricati) || 0),
              terreni: String(Number(d.terreni) || 0),
              province: province.join(', '),
            },
          };
    }
    case 'partecipazioni_cercate':
      return {
        key: `activity.event.partecipazioni_cercate_${d.esito === 'trovato' ? 'trovato' : 'nessun_risultato'}`,
        params: {},
      };
    case 'partecipazioni_richieste':
      return {
        key: 'activity.event.partecipazioni_richieste',
        params: { n: String(Number(d.partecipazioni) || 0) },
      };
    case 'sister_ricerca_provincia':
      return {
        key: `activity.event.sister_ricerca_provincia_${d.tipo_catasto === 'T' ? 'T' : 'F'}`,
        params: { immobili: String(Number(d.immobili) || 0), provincia: str(d.provincia) },
      };
  }
}
