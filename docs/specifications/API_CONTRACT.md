# API Contract — the REST Surface

> Companion document to [`SPECIFICATIONS.md`](SPECIFICATIONS.md), expanding §6. Every endpoint of `apps/server`, in one place. All request/response schemas are Zod schemas in `packages/shared/api/` — the server validates against them, the client imports the inferred types; this document names the shapes and fixes the semantics. Behavioural references (UI §x) point to [`../FUNCTIONAL_SPECIFICATIONS_UI.md`](../FUNCTIONAL_SPECIFICATIONS_UI.md).

## 1. General conventions

- **Base path** `/api`; JSON bodies; UTF-8; gzip on responses.
- **Authentication:** the session cookie (§2) on every route except `POST /api/auth/login` and `/healthz`/`/readyz`. Missing/invalid session → `401`; insufficient role → `403`; the client redirects `401` to the login screen preserving the requested URL (UI §2.1).
- **Error envelope**, every non-2xx: `{ "error": { "code": <http-status>, "key": "<i18n key>", "details": {} } }`. `key` is a message key from the shared error namespace (e.g. `errors.auth.invalidCredentials`, `errors.chat.threadClosed`); the server never composes user-facing prose. `details` carries structured facts the client may interpolate (counts, limits, skipped ids).
- **Ids** in paths are opaque strings (listing ids are the PVP decimal strings from `DATA_MODEL.md` §3).
- **Timestamps** in responses: ISO-8601 UTC strings. Calendar dates: `YYYY-MM-DD` strings, as stored.
- **Caching short-circuit:** snapshot and poll endpoints accept `If-None-Match` with the version tag they previously returned and answer `304` with no body when nothing changed — the polling tiers (`SPECIFICATIONS.md` §8) rely on cheap 304s.
- **No API versioning** in v1: one first-party client, deployed with the server; breaking changes are coordinated deploys.

## 2. Auth (`/api/auth`)

| Method & path | Body → Response | Semantics |
|---|---|---|
| `POST /auth/login` | `{ username, password }` → `{ user }` | Verifies argon2id hash; refuses disabled accounts; sets the httpOnly session cookie. `user` = `{ id, username, role, must_change_password }`. Failure: `401 errors.auth.invalidCredentials` (identical for unknown user and wrong password). |
| `POST /auth/logout` | — → `204` | Deletes the session, clears the cookie. |
| `GET /auth/me` | — → `{ user }` | The session's account; the SPA's boot call. |
| `POST /auth/password` | `{ current_password, new_password }` → `204` | Self-service change; also the forced first-sign-in change (clears `must_change_password`). Revokes the account's **other** sessions. |

While `must_change_password` is set, every route except `/auth/me`, `/auth/password`, `/auth/logout` answers `403 errors.auth.mustChangePassword` — the forced change is server-enforced, not a client courtesy.

## 3. Listings read path (`/api/areas`, `/api/listings`)

| Method & path | Response | Semantics |
|---|---|---|
| `GET /areas/:area/snapshot` | `AreaSnapshot` | `area` ∈ `immobili` \| `crediti` \| `selezionate` (the area slug, also the view the account needs). The entire pre-computed dataset for the area, from the server cache — never from Firestore directly. ETag = snapshot version. |
| `GET /listings/:id` | `ListingDetail` | One listing in full: every stored field (untrimmed `descrizione`), its classification, blocco siblings (id + summary), OMI context per `DOMAIN_RULES.md` §9, matched procedura concorsuale per `DOMAIN_RULES.md` §12 (`null` if none), the lot's earlier auctions (`aste_precedenti`, `offerta_minima`, `cod_esito` — `DOMAIN_RULES.md` §14), current rating, thread summary (exists? unread? closed?), and the workspace header facts. A notice of the notaries' portal (`id` like `an-gav-64894`, `DOMAIN_RULES.md` §2.2) also carries `notarile` — the stored block (`DATA_MODEL.md` §3.8) plus `gemello_id`, the id of its PVP twin when that sale is one of our lots; `null` on a PVP lot. A property of entimorali.it (`em-658`, `DOMAIN_RULES.md` §2.3) carries `ente_morale`, the stored block (`DATA_MODEL.md` §3.9), `null` elsewhere; every detail also carries `first_seen_at`, the scheda's «In elenco dal» for such a property, and `indirizzo`, the street of `DOMAIN_RULES.md` §2.4 (`null` when unknown). `404` if unknown. |
| `GET /listings/:id/activity` | `{ events: ActivityEvent[] }` | The workspace timeline, newest first (UI §4.5). |

**`AreaSnapshot` shape (the payload budget):**

```
{
  version: string,            // cache build id — the ETag
  built_at: string,
  meta: { last_success_at, total_active, total_stored, detail_errors,   // per DOMAIN_RULES §10
          excluded_by_rules,                                            // immobili only
          omi: { fetched_at, semestre },                                // immobili only
          notarili: { last_success_at, total_active } | null,           // immobili only
          entimorali: { last_success_at, total_active } | null },       // selezionate only
  clusters: [ { key, number, name, buckets: { principali: [ListingRow], fallimenti: [ListingRow],
                                              notarili: [ListingRow],     // immobili only
                                              entimorali: [ListingRow] } } ],   // selezionate's enti_morali only
  archive:  [ ListingRow & { cluster_key } ],
  omi_by_comune: { [slug]: OmiEntry },     // immobili only; slugs per DATA_MODEL §4
  blocco_index: { [blocco_key]: { count, listing_ids, clusters: [cluster_key] } }
}
```

`ListingRow` carries exactly the UI §4.1 columns plus routing facts (`id`, geography, band, `blocco_key`, `archived_at`, `has_procedura_concorsuale` — a boolean presence flag only, per `DOMAIN_RULES.md` §12; the matched procedure's actual facts are workspace-detail-only, not in the row; `esperimento`, `ribasso`, `cod_esito` and `riproposto` — the repeated-auction and outcome facts of `DOMAIN_RULES.md` §14, defaulted to `1`/`null`/`null`/`false` so a client tolerates an older server; a procedure's lots in `GET /procedure/:id` carry the same four; `notarile` — `{ origine, tipo, ente, fine_offerte, pvp_id, gemello }` on a notarial notice, `null` on a PVP lot, `DOMAIN_RULES.md` §2.2; `ente_morale` — `{ stato, indirizzo, superficie_mq }` on a property of entimorali.it, whose `data_pubblicazione` is the day first seen, `null` elsewhere, `DOMAIN_RULES.md` §2.3; `indirizzo` — the street to show under the comune, `null` when unknown, `DOMAIN_RULES.md` §2.4) — **`descrizione` trimmed to a 200-char excerpt** (credits tables render only an excerpt; the workspace fetches the full text via `GET /listings/:id`). Ratings are **not** embedded (they change on a faster clock — §4); the client joins them from the ratings poll. Target: a 10k-listing snapshot ≤ ~3 MB gzipped; the size is asserted in tests (`TESTING.md` §4).

## 4. Ratings (`/api/ratings`)

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /ratings?since=<ts>` | → `{ ratings: [{ listing_id, value, set_by, set_at }], now }` | All ratings changed since `since` (omit for full state). The ~20 s poll; ETag-friendly. Cleared ratings appear as `{ listing_id, value: null }` tombstones in the delta window. |
| `PUT /ratings/:listingId` | `{ value }` → `{ rating }` | Sets/changes the shared rating (`ottimo_affare` \| `da_verificare` \| `da_evitare`); records activity; marks completion (`DATA_MODEL.md` §11) on first rating. |
| `DELETE /ratings/:listingId` | → `204` | Clears (deletes) the rating (UI §5); records activity; completion stays. |

Ratings are last-write-wins by design (UI §5 — the rating is collective); no optimistic-lock error exists to translate.

## 5. Chat (`/api/chats`)

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /chats` | → `{ threads: [ThreadListItem] }` | *Le mie chat* (UI §6.3): the user's threads, `last_message_at` desc, with unread flag, closed flag, preview, participants, and the listing's meta line (or its removed-from-archive placeholder state). |
| `GET /chats/unread` | → `{ total }` | The every-screen badge (UI §6.1): reads the single `user_counters` doc. The ~20 s poll. |
| `GET /chats/:listingId?after=<msgId>` | → `{ thread, messages }` | Opens/polls a thread. **First call joins the caller as participant and marks the thread read** (UI §6.2); subsequent polls pass `after` for the delta. Messages carry sanitized rich-text bodies and attachment descriptors. |
| `POST /chats/:listingId/messages` | `{ body?, attachment_ids? }` → `{ message }` | Sends; requires text or attachments (or both). Server sanitizes `body` (TipTap schema, link allowlist, linkify — `SPECIFICATIONS.md` §11), assigns `sent_at`, updates counters/preview. Closed thread → `409 errors.chat.threadClosed`. |
| `POST /chats/:listingId/participants` | `{ user_id }` → `{ thread }` | Adds a colleague; their counter gains the whole conversation as unread (UI §6.2). Closed thread → `409`. |
| `POST /chats/:listingId/close` · `/reopen` | — → `{ thread }` | Admin only; close requires the confirmed flag from the UI dialog; records activity. |

A `:listingId` of the form `proc-<procedure id>` is a procedure's thread (§12): every route above refuses it with `403` unless the caller holds the `procedure` view, `GET /chats` leaves such threads out for an account without it, and opening one for a procedure that is not listed → `404`. Its `thread.listing.listing_available` is false and `thread.procedura` names it (`{ id, nome, tipo, tribunale, numero, anno }`); `procedura` is null on every listing thread.

## 6. Attachments (`/api/attachments`)

| Method & path | Body → Response | Semantics |
|---|---|---|
| `POST /attachments?listing_id=<id>` | multipart file → `{ attachment }` | Uploads ahead of send; enforces size/type limits (`CONFIGURATION.md` §5) with `413 errors.attachments.tooLarge` / `415 errors.attachments.type`; stores blob + metadata doc. Unreferenced uploads older than a day are pruned by a startup sweep. |
| `GET /attachments/:id/file` [`?scarica=1`] | → the file | Served by the API itself after checking the caller participates in the thread: the stored type, `Content-Disposition` `inline` (or `attachment` with `scarica=1`) carrying the original filename (ASCII fallback + RFC 5987), `Cache-Control: private, no-store`, `nosniff`. Image previews use the same address. Not a participant → `403`; no session → `401`; blob gone → `404`. The only way to a file — no signed or public link exists, so a copied link opens nothing outside the app (owner's call, 2026-11-23; it replaced `GET /attachments/:id/url`, a 15-minute signed URL anyone holding it could open). |

## 7. Calendar (`/api/calendar`)

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /calendar/:month` | → `{ days: [{ date, assigned, completed, actionable }] }` | Month view badges (UI §7.1), computed server-side from `calendar_days` + ratings. |
| `GET /calendar/day/:date` | → `{ listings: [CalendarRow], progress }` | Day view. **If `date` is today and the caller has no `calendar_days` doc for it, the transactional auto-assignment runs first** (`SPECIFICATIONS.md` §12), then the day is returned; past/future days never generate. `CalendarRow` = the UI §7.2 columns (internal id admin-only), `indirizzo` included (`DOMAIN_RULES.md` §2.4). |

**Admin assignment (`/api/admin/calendar`, admin-only):**

| Method & path | Body → Response | Semantics |
|---|---|---|
| `POST /admin/calendar/random` | `{ user_id, date, count }` → `{ assigned: [ids], day }` | The §8-DOMAIN_RULES engine; additive, no duplicates, eligibility enforced (UI §8.3.1). |
| `GET /admin/calendar/:userId/:date` | → `{ listings }` | What is assigned, for the removal screen. |
| `DELETE /admin/calendar/:userId/:date` | `{ listing_ids }` → `{ removed }` | Severs the calendar link only (UI §8.3.2); never touches listing or rating. |
| `GET /admin/listings/search?q=` | → `{ results }` | The by-id screen's search (id, court, municipality, region, description) with completed/area markers (UI §8.3.3). |
| `POST /admin/calendar/by-id` | `{ user_id, date, listing_ids }` → `{ assigned, skipped: [{ id, reason }] }` | The only corporate path; nonexistent/completed ids are skipped and reported. |

## 8. Administration (`/api/admin`, admin-only)

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /admin/users` | → `{ users }` | Accounts table (UI §8.1) — no password hashes, ever. |
| `POST /admin/users` | `{ username, password, role }` → `{ user }` | Duplicate username → `409 errors.admin.usernameTaken`. Created with `must_change_password`. |
| `POST /admin/users/:id/password` | `{ new_password }` → `204` | Lifecycle: sets hash, sets `must_change_password`, revokes the account's sessions, records `admin_events`. |
| `POST /admin/users/:id/role` | `{ role }` → `{ user }` | Last-active-admin demotion → `409 errors.admin.lastAdmin`. |
| `POST /admin/users/:id/disable` · `/enable` | — → `{ user }` | Disable revokes sessions; last-active-admin → `409`. |
| `GET /admin/events` | → `{ events }` | The lifecycle audit (UI §8.1). |
| `GET /admin/categories` | → `{ catalog, selection, updated_at, updated_by }` | Catalog groups from `DOMAIN_RULES.md` Appendix A + current selection (absent doc → default set, flagged as such). |
| `PUT /admin/categories` | `{ codes }` → `{ selection }` | Writes `settings/extraction_categories` with `updated_by` = caller (`DATA_MODEL.md` §7); response reiterates the applies-at-next-refresh semantics for the confirmation copy. |
| `GET /admin/runs` | → `{ runs }` | Recent scraper runs, display-only (`DATA_MODEL.md` §6). |

## 9. Health

`GET /healthz` — liveness, always `200` once the process is up. `GET /readyz` — `200` only when config validated and the snapshot cache primed; Cloud Run's readiness probe and the runbook's first check.

## 10. The polling contract (client obligations)

| What | Endpoint | Cadence | Cheap path |
|---|---|---|---|
| Area snapshot | `GET /areas/:area/snapshot` | ~60 s + on window refocus | `304` on unchanged version |
| Ratings | `GET /ratings?since` | ~20 s while a table/workspace is visible | delta by `since` |
| Unread total | `GET /chats/unread` | ~20 s, every screen | single-doc read, `304` |
| Open thread | `GET /chats/:id?after` | ~5–10 s while open | delta by `after` |
| Calendar day progress | `GET /calendar/day/:date` | ~20 s while open | `304` |

Cadences are constants in `packages/shared` (`CONFIGURATION.md` §6) — tuned in one place, never sprinkled.

## 11. Announcements and changelog (`/api/bacheca`, added 2026-10)

`:tipo` is `annuncio` or `changelog`; anything else → `404`. An entry is only reachable through its own list: editing or deleting a changelog id under `annuncio` → `404`.

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /bacheca/:tipo` | → `{ voci }` | Any signed-in account, no view required. Newest first; each entry carries `autore` (the creator's username, null if the account is gone). |
| `POST /bacheca/:tipo` | `{ titolo, testo, versione? }` → `201 { voce }` | Admin-only. `testo` is sanitized server-side (`SPECIFICATIONS.md` §11); empty title or over-long text → `400 errors.common.validation`. Logged as `bacheca_changed`. |
| `PUT /bacheca/:tipo/:id` | `{ titolo, testo, versione? }` → `{ voce }` | Admin-only. Replaces the fields (a blank or missing `versione` clears it), stamps `updated_at`/`updated_by`. |
| `DELETE /bacheca/:tipo/:id` | — → `204` | Admin-only. |

## 12. Procedure concorsuali (`/api/procedure`, added 2026-10)

Every route requires the `procedure` view (`403` otherwise); every account holding it may do everything below, except the four operations marked **admin**. A procedure id is `fc-<Fallco id>` or `op-<generated id>` (`DATA_MODEL.md` §19).

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /procedure` | → `{ procedure, utenti }` | All listed procedures as table rows (`id, fonte, tipo, bucket, numero, anno, tribunale, nome, codice_fiscale, codice_fiscale_corretto, gemella, valutazione, relazione, lotti_attivi, lotti_passati`), newest year first. A Fallco row's `codice_fiscale` is the hand correction when there is one (`codice_fiscale_corretto` true); `gemella` = the listed procedure of the other source with the same key — the hand entry also on Fallco, or the reverse (`DOMAIN_RULES.md` §13) — else null; `utenti` = active accounts `{ id, username }`, for "chi ha valutato". |
| `GET /procedure/:id` | → `{ dettaglio }` | `{ procedura, codice_fiscale_fallco, gemella, scheda, fallco, operatore, lotti_attivi, lotti_passati, utenti }`. `codice_fiscale_fallco` = Fallco's own code for a Fallco procedure, else null; `gemella` = `{ id, nome, rimossa, fallco }`: for a hand entry, its Fallco twin with the Fallco facts — a removed one (`rimossa` true) only for an administrator; for a Fallco procedure, its hand twin (`fallco` null); else null. `fallco` = the debtor facts (§3's `procedura_concorsuale` shape) for a Fallco procedure, else null; `operatore` = the hand-entered record, else null; the two lot lists are "Vende qualcosa?" (on sale, soonest first) and "Vendeva qualcosa?" (archived, latest first), each lot `{ id, area, cluster, bucket, tipo_bene, comune, provincia, valore_richiesto, data_vendita }`. Unknown id → `404`; a hand entry reconciled since → `404 errors.procedure.riconciliata` with `details.id` of the Fallco procedure. |
| `POST /procedure` | `{ tipo, tribunale, numero, anno, nome, codice_fiscale? }` → `201 { dettaglio }` | Enters a procedure by hand. Invalid → `400 errors.common.validation`; already listed (same court, number, year and kind) → `409 errors.procedure.duplicata` with `details.id` of the existing one. Records `procedura_creata`. |
| `PATCH /procedure/:id` | any subset of the above → `{ dettaglio }` | A hand entry: same `409`. Records `procedura_modificata` with the changed fields. A Fallco procedure (added 2026-12-10): only `{ codice_fiscale }` — 11 digits or 16 letters and digits, spaces dropped, upper-cased, or null — corrects its code (`DATA_MODEL.md` §19 `procedure_correzioni`); null or Fallco's own code removes the correction. Any other field → `400 errors.procedure.soloOperatore`; a malformed code → `400 errors.procedure.codiceFiscaleNonValido`. Records `procedura_modificata` with `campi: ['codice_fiscale']` when the correction changes — never the code. |
| `DELETE /procedure/:id` | — → `204` | A hand entry: deletes the record and its questionnaire. A Fallco procedure, **admin** (`403 errors.auth.forbidden` otherwise): hides it from the view for everyone, imports included, and drops it from its groups; nothing else is deleted (`DATA_MODEL.md` §19). Not listed → `404`. Records `procedura_rimossa`. |
| `GET /procedure/rimosse` | → `{ procedure }` | **Admin.** The removed Fallco procedures, latest first: `{ id, tipo, tribunale, numero, anno, nome, rimossa_at, rimossa_by_nome, gemella }` — `gemella` = the hand entry with the same key, entered meanwhile, else null. |
| `POST /procedure/:id/ripristina` | — → `204` | **Admin.** Puts a removed procedure back, with its questionnaire, chat, history and reports. Not removed → `404`; the same procedure entered by hand meanwhile → `409 errors.procedure.ripristinoDuplicata` with `details.id` of that entry. Records `procedura_ripristinata`. |
| `PATCH /procedure/:id/scheda` | any subset of the questionnaire → `{ dettaglio }` | Both kinds. Fields not sent are untouched. `valutato_da` must name active accounts (`400`), is de-duplicated, and is cleared whenever `attivita_svolta` is not true; `attivo_min_cent > attivo_max_cent` → `400 errors.procedure.attivoMinMax`. `stato_registro` / `stato_registro_data_chiusura` (status read on the public registry): the server stamps `stato_registro_verificato_at/_by` on every save of them, clears the date unless `chiusa`, refuses a future date (`400 errors.procedure.chiusuraFutura`); the stamp itself cannot be sent. Records `procedura_valutata` (`da`, `a`) when the verdict changes and `procedura_scheda_aggiornata` (`campi`) for anything else. |
| `POST /procedure/:id/riconcilia` | — → `{ dettaglio }` | **Admin**, added 2026-12-10. Reconciles hand entry `:id` with its Fallco twin (`DOMAIN_RULES.md` §13) and answers with the Fallco procedure's detail. Questionnaire and reports merged, chat and attachments moved (unread counters adjusted), groups re-pointed, a different typed code kept as the correction, a removed twin restored; then the entry is deleted and `procedure_riconciliate` records it. A Fallco id → `400 errors.procedure.soloOperatore`; unknown → `404`; no twin → `409 errors.procedure.nessunaGemella`; an InfoCamere lookup or PDF under way on either side → `409 errors.procedure.relazioneInCorso`. Re-runnable after an interruption. Records `procedura_riconciliata` (`nome`, `conflitti`) and `admin_events procedure_changed` (`azione: 'riconciliata'`). |
| `GET /procedure/:id/activity` | → `{ events }` | The procedure's history, same shape as §3's listing timeline — for a Fallco procedure, together with the events of the hand entries reconciled into it, newest first. |
| `GET /procedure/:id/relazione` | → `{ relazione }` | The curator's report state (§12.3). While a PDF is being prepared, checks InfoCamere at most every 20 seconds and stores the PDF once it is ready. |
| `POST /procedure/:id/relazione/ricerca` | — → `{ relazione }` | **Paid.** Looks the company's acts up by codice fiscale (or partita IVA). No identifier → `409 …senzaIdentificativo`; another paid call running → `409 …inCorso`; a lookup within the last 60 seconds answers with that one, unpaid. Records `relazione_cercata`. |
| `POST /procedure/:id/relazione/documento` | `{ kdoc }` → `{ relazione }` | **Paid, once per act.** Only the act the last lookup found (`409 …ricercaDaRifare` otherwise); already ready or on its way → answered without a call. Records `relazione_richiesta`. |
| `POST /procedure/:id/relazione/caricate?data=AAAA-MM-GG` | multipart `file` → `201 { relazione }` | A report uploaded by hand, with its date. PDF by content (`%PDF`), else `415 …soloPdf`; above `PVPDASH_RELAZIONE_MAX_MB` → `413 …troppoGrande`; missing or future date → `400 …dataNonValida`. Works with InfoCamere off. Records `relazione_caricata`. |
| `DELETE /procedure/:id/relazione/caricate/:cid` | — → `{ relazione }` | Removes an uploaded report and its file. Records `relazione_rimossa`. |
| `GET /procedure/:id/relazione/pdf?kdoc=…` or `?caricata=…` [`&scarica=1`] | → `application/pdf` | A stored PDF, `Cache-Control: private, no-store`, opened inline or saved (`scarica=1`), always named `relazione_<procedure name>_<report date>.pdf` (InfoCamere: the act's date, else its filing date). Not ready / unknown → `404`. The only way to the files — no public or signed link exists. |

### 12.3 The curator's report (`DATA_MODEL.md` §20, added 2026-11)

`relazione` = `{ abilitata, identificativo, cod_atto, ricerca, documenti, caricate, in_corso }`: `abilitata` false while the InfoCamere credentials are not configured (the scheda hides the InfoCamere part, uploads still work; the paid routes answer `503 errors.procedure.relazione.nonConfigurata`); `identificativo` = `codice_fiscale` \| `partita_iva` \| null; `ricerca` adds `by_nome`; each of `documenti` (newest filing first) adds `richiesto_by_nome` and leaves out the batch name and the Storage path. InfoCamere failures map to `errors.procedure.relazione.<code>`: `credenziali`, `non_abilitato`, `richiesta_errata`, `formato` → `502`; `credito` (Telemaco credit exhausted) → `402`; `limite` → `429`; `timeout`, `indisponibile` → `503`; `scaduto` → `502`.

### 12.4 CSV export and groups (added 2026-11)

`POST /procedure/export` `{ ids }` (1–2000) → `{ righe }`: for each listed procedure, in the order asked, `{ procedura, scheda, valutato_da_nomi, stato_registro_verificato_by_nome }` — the table row, the whole questionnaire (an untouched one as all nulls) and the names behind its account ids. Unknown or repeated ids are skipped. The page writes the CSV (`DOMAIN_RULES.md` §17); the server writes no file. The view's named groups are under `/procedure/gruppi` (§14).

### 12.5 From a cluster lot (added 2026-11)

`GET /procedure/lotto/:listingId` → `{ procedura, proposta }`, behind the same view gate: `procedura` = the table row (§12) of the procedure listing the lot — a Fallco one first — else null; `proposta` = `{ tipo, tribunale, numero, anno }` to enter by `POST /procedure` when no procedure lists the lot but the lot names one (`DOMAIN_RULES.md` §13), else null. A lot that is unknown, an esecuzione, missing a part, or of a removed procedure → both null (`200`).

## 13. Ricerche Sister (`/api/sister`, added 2026-11)

Every route requires the `sister` view (`403` otherwise); every account holding it may do everything below. A person id is generated (`DATA_MODEL.md` §21); the codice fiscale travels only in request bodies, never in a URL.

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /sister/persone` | → `{ persone, abilitata }` | All people as table rows (`id, codice_fiscale, nominativo, portafoglio, stato, fabbricati, terreni, ultima_ricerca_at, ultima_ricerca_by_nome, creata_at, partecipazioni`); `partecipazioni` = `{ auto, esito, n }` — asked for by a file, the InfoCamere lookup's outcome (null before it), the companies in the data (null before them). `stato` ∈ `mai_cercata`, `nessun_immobile`, `da_completare`, `errore`, `completa`; the counts are the properties fetched so far. `abilitata` false while the SISTER service is not configured. |
| `GET /sister/portafogli` | → `{ portafogli }` | Portfolio names in use, here and on the pratiche, sorted — suggestions for the field. |
| `POST /sister/persone` | `{ codice_fiscale, portafoglio }` → `201 { persona, abilitata }` | Inserts a person. Spaces and case in the code are ignored; a code that is not a natural person's or fails its check character → `400 errors.sister.codiceFiscale`; empty portfolio → `400 errors.common.validation`; code already present → `409 errors.sister.duplicata` with `details.id`. Records `persona_creata`. |
| `POST /sister/persone/import` | `{ persone: [{ codice_fiscale, portafoglio, partecipazioni }] }` (1–200) → `{ risultati: [{ id, codice_fiscale, esito }] }` | Bulk insertion from a file. A new code is created (`esito: creata`, records `persona_creata` with `details.import`); a code already present keeps its portfolio (`esito: esistente`); a code twice in the request counts once. `partecipazioni: true` sets the person's `partecipazioni_auto`. A wrong code → `400 errors.sister.codiceFiscale`, anything else invalid → `400 errors.common.validation`, nothing inserted. No search starts here: the page drives them. |
| `GET /sister/persone/:id` | → `{ persona, abilitata }` | `persona` = `{ id, codice_fiscale, portafoglio, stato, nominativo, creata_at, creata_by_nome, modificata_at, modificata_by_nome, ricerca_nazionale (+ by_nome), province, in_corso }`; `province` is a list (province by province, buildings before land), each entry with `chiave` and `by_nome`; `in_corso` true while a search holds the person. Unknown → `404`. |
| `PATCH /sister/persone/:id` | `{ portafoglio }` → `{ persona, abilitata }` | Changes the portfolio. Records `persona_modificata`. |
| `DELETE /sister/persone/:id` | — → `204` | Deletes the person and what was found. While a search holds them → `409 errors.sister.inCorso`. Records `persona_eliminata` (the history stays). |
| `POST /sister/persone/:id/ricerca-nazionale` | — → `{ persona, abilitata }` | Searches SISTER nationwide: who the code belongs to and which provinces hold buildings or land; lays out the provinces to fetch (`da_cercare`). The call is awaited (up to `PVPDASH_SISTER_TIMEOUT_SECONDS`; the first of a burst also starts the service and logs in). Another search of the person running → `409 errors.sister.inCorso`; one within the last 60 seconds answers with that one, without searching. Records `sister_ricerca_nazionale`. |
| `POST /sister/persone/:id/provincia` | `{ provincia, tipo_catasto }` → `{ persona, abilitata }` | Fetches the properties of one province and register. Only an entry the last nationwide lookup found (`409 errors.sister.ricercaDaRifare` otherwise); a fetch of the same entry within 60 seconds answers with that one. A failure is kept on the entry (`stato: errore`, earlier properties stay). Records `sister_ricerca_provincia`. |
| `GET /sister/persone/:id/activity` | → `{ events }` | The person's history, same shape as §3's listing timeline. |

Service off → the two search routes answer `503 errors.sister.nonConfigurata` (people can still be inserted and read). Service failures map to `errors.sister.<code>`: `non_raggiungibile`, `timeout`, `coda_piena`, `sessione_occupata` → `503`; `login`, `risposta_inattesa` → `502`.

### 13.1 The SISTER service (our visura-api fork)

A separate private Cloud Run service; the dashboard calls it with a Google identity token (the runtime service account holds `roles/run.invoker` on it). `POST /soggetto/nazionale { codice_fiscale, tipo_catasto: "TF" }` and `POST /soggetto/immobili { codice_fiscale, provincia, tipo_catasto: "F" | "T" }` queue a search and answer `{ request_id }`; `GET /visura/{request_id}` answers `{ status: processing | completed | error, data, error_code }`. `data` is `{ soggetti: [{ cognome, nome, data_nascita, luogo_nascita }], province: [{ provincia, denominazione, fabbricati, terreni }] }` for the nationwide search and `{ immobili: [...] }` (the §21 property fields as text) for a province. `error_code` ∈ `login`, `sessione_occupata`, `timeout`, `pagina_inattesa`. "Nessuna corrispondenza" is an empty result, not an error.

### 13.2 Shareholdings from InfoCamere (`DATA_MODEL.md` §22, added 2026-11)

Same view gate. Nothing is asked by itself: both POSTs are paid on the Telemaco account and the scheda confirms each (from the block, or from the button at the top of the scheda).

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /sister/persone/:id/partecipazioni` | → `{ partecipazioni }` | `{ abilitata, ricerca (+ by_nome), dati (+ by_nome), in_corso }`. Unknown person → `404`. |
| `POST /sister/persone/:id/partecipazioni/ricerca` | — → `{ partecipazioni }` | **Paid.** Does the code hold shares anywhere? `esito: nessun_risultato` is an answer, not an error. Another paid call running → `409 …inCorso`; a lookup within the last 60 seconds answers with that one, unpaid. Records `partecipazioni_cercate`. |
| `POST /sister/persone/:id/partecipazioni/dati` | — → `{ partecipazioni }` | **Paid.** The shareholdings as data, online. Only after a lookup that found something (`409 …ricercaDaRifare` otherwise); a request within 60 seconds of the last data answers with them, unpaid; an answer with nothing to report is kept as `esito: nessun_risultato` with an empty list. Records `partecipazioni_richieste`. |

InfoCamere off → the two POSTs answer `503 errors.sister.infocamere.nonConfigurata` (the block is hidden). Failures map to `errors.sister.infocamere.<code>` with the statuses of §12.3.

## 14. Named groups (`/api/sister/gruppi`, `/api/procedure/gruppi`, added 2026-11)

The same routes under each view's prefix, behind that view's gate (`403` otherwise); a group of one view is unknown (`404`) to the other's routes (`DATA_MODEL.md` §23). Every account holding the view may do everything below.

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET …/gruppi` | → `{ gruppi }` | The view's groups by name: `{ id, nome, membri, colore, aggiunti, creato_at, creato_by_nome, modificato_at }`; `membri` (and `aggiunti`, member → when put in) leave out items no longer in the view. |
| `POST …/gruppi` | `{ nome, membri?, colore? }` → `201 { gruppo }` | Creates a group, optionally with members. No `colore` → the first colour no group of the view uses (the least used when all are). Name taken in this view (ignoring case and spacing) → `409 errors.gruppi.duplicato` with `details.id` of the existing group. |
| `PATCH …/gruppi/:gid` | `{ nome?, colore? }` (at least one) → `{ gruppo }` | Renames, recolours, or both. Same `409` (without `details`). |
| `POST …/gruppi/:gid/membri` | `{ aggiungi?, togli? }` → `{ gruppo }` | Adds and removes members at once; adding one already there is harmless. An id the view does not know → `400 errors.gruppi.membroSconosciuto`; past 2000 members → `400 errors.gruppi.troppi`. |
| `DELETE …/gruppi/:gid` | — → `204` | Deletes the group only. |

Invalid bodies → `400 errors.common.validation`; unknown group → `404`.

## 15. Weekly Slack digest (`/api/slack/digest`, `/api/admin/slack/settimana`; daily from 2026-11, weekly from 2026-12)

Two messages a week, Immobili and Crediti, each posted only once an administrator approved it (`DOMAIN_RULES.md` §18). "The week" is always the **last closed** one — Friday to Thursday, Italian time — so from Friday on the routes act on the week that ended the day before. The posting is awaited before answering.

**The scraper's Monday call.** Not for the browser: no session; instead `Authorization: Bearer <Google identity token>`, minted for the audience `PVPDASH_PUBLIC_BASE_URL` by a service account of the project (checked with Google's tokeninfo: issuer, audience, verified `…@<project>.iam.gserviceaccount.com`, not expired) — else `401 errors.auth.unauthenticated`.

| Method & path | Body → Response | Semantics |
|---|---|---|
| `POST /slack/digest` | `{ settimanale: true }` → `{ settimana, esiti: { immobili, crediti } }` | Posts the week's approved messages that have not gone out. Each `esito`: `inviato`; `gia_inviato`; `in_corso` (another request is posting it); `non_approvato` (nothing goes out); `non_ancora` (before Monday 09:00 of the week after — nothing goes out). Any other body (the daily `{ scope, started_at }`) → `400 errors.common.validation`. Slack failing → `502 errors.digest.invioFallito`, recorded on the message (`errore`), which stays approved: asking again retries it, and what went out stays out. No webhook configured → `404`. |

**The administrators' preview** (role admin, else `403`). Every route takes `?quale=corrente` to work on the week still running instead of the closed one (its lots so far; `in_corso: true`) — to send a week early by hand; anything else than `chiusa`/`corrente` → `400`:

| Method & path | Body → Response | Semantics |
|---|---|---|
| `GET /admin/slack/settimana` | → `{ dal, al, invio_previsto, in_corso, messaggi: [{ tipo, stato, sezioni: [{ chiave, titolo, lotti, altri }], esclusi, testo, approvato_by_nome, approvato_at, inviato_at, errore, puo_inviare }] }` | Each message as it would go out: chosen afresh, or as frozen when approved (lots withdrawn since are listed with `archiviato: true` and do not go out). `testo` is the Slack text, post by post. `puo_inviare`: approved and not sent — the screen's «Invia ora» |
| `PUT /admin/slack/settimana/:tipo/esclusi/:id` | → `204` | Takes the lot out of the message (the next one moves up). Withdraws the approval |
| `DELETE /admin/slack/settimana/:tipo/esclusi/:id` | → `204` | Puts it back. Withdraws the approval |
| `POST /admin/slack/settimana/:tipo/approva` | → `{ stato: "approvato" \| "inviato" }` | Freezes the message as it is now. The closed week after its Monday 09:00 is posted at once (`inviato`); the running week never is. Slack failing → `502` |
| `DELETE /admin/slack/settimana/:tipo/approva` | → `204` | Withdraws the approval. Not approved → `409 errors.slackSettimanale.nonApprovato` |
| `POST /admin/slack/settimana/:tipo/invia` | → `{ stato: "inviato" }` | Posts an approved message now, whatever the day: a Monday call that never came, or a week sent early. Not approved → `409 errors.slackSettimanale.nonApprovato`; already sent or being sent → `409 …giaInviato` |

A message being posted or already posted can no longer change: every write route then answers `409 errors.slackSettimanale.giaInviato`. `:tipo` is `immobili` or `crediti`; anything else → `400`. Each change is appended to `admin_events` as `slack_settimanale_changed`.

