// Row/entry projection helpers: Listing (full Part A doc) → ListingRow (the
// trimmed table row, API_CONTRACT.md §3) and OmiPrice → OmiEntry.
import {
  priceBand,
  bloccoKey,
  hasProceduraConcorsuale,
  numeroEsperimento,
  ribassoDallaPrima,
  dataRoma,
  indirizzoDaMostrare,
  type Listing,
  type ListingRow,
  type OmiPrice,
  type OmiEntry,
  type ProceduraConcorsualeDoc,
} from '@pvp/shared';

export const DESCRIZIONE_EXCERPT_MAX = 200;

export function toListingRow(
  listing: Listing,
  proceduraByKey: Readonly<Record<string, ProceduraConcorsualeDoc>>,
  /** Sales some listing names among its earlier auctions (idsRiproposti). */
  riproposti: ReadonlySet<string> = new Set(),
  /** The PVP lots of the area, active or archived: a notarial court sale
   *  whose `pvp_id` is among them is also one of our lots. */
  idsPvp: ReadonlySet<string> = new Set(),
): ListingRow {
  const n = listing.notarile;
  const em = listing.ente_morale;
  return {
    id: String(listing.id),
    tipo_bene: listing.tipo_bene,
    tipo_procedura: listing.tipo_procedura,
    disponibilita: listing.disponibilita,
    descrizione_excerpt: listing.descrizione.slice(0, DESCRIZIONE_EXCERPT_MAX),
    numero: listing.numero,
    anno: listing.anno,
    tribunale: listing.tribunale,
    regione: listing.regione,
    provincia: listing.provincia,
    comune: listing.comune,
    indirizzo: indirizzoDaMostrare(listing),
    valore_richiesto: listing.valore_richiesto,
    band: priceBand(listing.valore_richiesto),
    // entimorali.it publishes no date: its property's row shows the day we
    // first saw it, «in elenco dal» (DOMAIN_RULES.md §2.3).
    data_pubblicazione:
      listing.data_pubblicazione ??
      (listing.scope === 'entimorali' ? dataRoma(new Date(listing.first_seen_at)) : null),
    data_vendita: listing.data_vendita,
    link: listing.link,
    blocco_key: bloccoKey(listing),
    archived_at: listing.archived_at,
    has_procedura_concorsuale: hasProceduraConcorsuale(proceduraByKey, {
      tribunale: listing.tribunale,
      numero: listing.numero,
      anno: listing.anno,
      // Decides WHICH register is consulted: the two number independently,
      // so without it a concordato borrows a fallimento's company.
      tipo_procedura: listing.tipo_procedura,
    }),
    esperimento: numeroEsperimento(listing.aste_precedenti),
    ribasso: ribassoDallaPrima(listing.valore_richiesto, listing.aste_precedenti),
    cod_esito: listing.cod_esito ?? null,
    riproposto: riproposti.has(String(listing.id)),
    notarile: n
      ? {
          origine: n.origine,
          tipo: n.tipo ?? null,
          ente: n.ente ?? null,
          fine_offerte: n.fine_offerte ?? null,
          pvp_id: n.pvp_id ?? null,
          gemello: n.pvp_id != null && idsPvp.has(String(n.pvp_id)),
        }
      : null,
    ente_morale: em
      ? {
          stato: em.stato,
          indirizzo: em.indirizzo ?? null,
          superficie_mq: em.superficie_mq ?? null,
        }
      : null,
  };
}

export function toOmiEntry(doc: OmiPrice): OmiEntry {
  return {
    provincia: doc.provincia,
    comune: doc.comune,
    tipologia: doc.tipologia,
    stato: doc.stato,
    min_mq: doc.min_mq,
    max_mq: doc.max_mq,
    zona: doc.zona,
    semestre: doc.semestre,
    available: doc.error === null,
  };
}
