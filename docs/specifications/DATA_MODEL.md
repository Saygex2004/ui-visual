# Data Model — the Firestore Contract

> Companion document to [`SPECIFICATIONS.md`](SPECIFICATIONS.md), expanding §4. It has two parts. **Part A** is the boundary contract with the **scraper project** — the separate system that keeps the shared database current. It is reproduced here (adapted from the scraper's own contract document) because this repository is self-contained; it is **that project's law as much as ours**, and it must not drift: any change to Part A must be coordinated with the scraper project's owners. **Part B** defines the collections **this application owns outright** — the scraper never reads or writes them, and their shapes evolve at this project's sole discretion.

## 1. Ownership and change discipline

| Collection | Writer | Reader | Defined in |
|---|---|---|---|
| `listings`, `omi_prices`, `meta`, `runs` | scraper project only | this application | Part A |
| `procedure_concorsuali` | scraper project only (a separate, manually-run source within it — §17) | this application | Part A §17 |
| `settings` | this application (admin panel); the scraper's CLI wrote it as a stopgap before this app existed | scraper (at save time) + this application | Part A §7 |
| `users`, `sessions`, `ratings`, `chat_threads` (+ subcollections), `attachments`, `user_counters`, `calendar_days`, `assignment_index`, `listing_activity`, `admin_events`, `bacheca` (§18), `procedure_operatore`, `procedure_schede` and `procedure_rimosse` (§19), `procedure_relazioni` (§20), `sister_persone` (§21), `sister_partecipazioni` (§22), `gruppi` (§23), `slack_settimanale` and the retired `slack_digest` (§24) | this application only | this application | Part B |

Binding rules:

- **This application never writes a Part A collection** except `settings/extraction_categories`. The repository layer must contain **no code path** that creates, updates, or deletes documents in `listings`, `omi_prices`, `meta`, `runs`, or `procedure_concorsuali` — the guarantee is structural, not a runtime check.
- **Additive tolerance:** the scraper may add new optional fields to Part A documents unilaterally. This application must ignore fields it does not know — never error, never strip-and-rewrite.
- **Renames, removals, or semantic changes** on either side of the boundary require updating both projects together.
- **`content_hash` is scraper bookkeeping** (its delta-write digest). This application must never read, compare, or otherwise interpret it. Likewise `runs` is an operational audit trail: it may be *displayed* on admin surfaces, but no feature may *depend* on its contents.

## 2. General conventions (both parts)

- **Naming:** Part A field names use **Italian domain terms**, matching the PVP portal's vocabulary (`tribunale`, `valore_richiesto`, `disponibilita`, …); bookkeeping fields use plain English (`scope`, `archived_at`, `first_seen_at`, `content_hash`, `error`, `fetched_at`). Part B follows the same rule: English `snake_case` bookkeeping, Italian only where a value is itself domain vocabulary.
- **Calendar dates** (a day, no time-of-day): strings in `YYYY-MM-DD` form — they are dates in the Italian legal calendar, not instants; ISO strings sort correctly and carry no timezone ambiguity.
- **Instants:** native Firestore timestamps.
- **Missing values:** explicit `null` — never omitted, never a sentinel string such as `"N/D"`. Presentation fallbacks are the frontend's concern.
- **Free text is untrusted** — both portal-sourced (`descrizione`, labels) and user-authored (messages). Escaping/encoding for safe display is entirely the consumer's responsibility; rich text is additionally schema-sanitized at write time (`SPECIFICATIONS.md` §11).
- **Document ids** are strings; rules per collection below.

---

# Part A — Scraper-owned collections (read-only)

## 3. Collection `listings`

One document per auction lot ever seen by the scraper. Documents are **never deleted**; disappearance from the portal is expressed through `archived_at` (§3.3).

**Document id:** the PVP listing id rendered as a decimal string — except a notice of the notaries' portal (scope `notarili`, §3.8), whose id names its source: `an-gav-64894`, `an-gast-4627633`, `an-gastpub-4645580`; and a property of entimorali.it (scope `entimorali`, §3.9): `em-658`.

### 3.1 Field dictionary

| Field | Type | Null? | Meaning |
|---|---|---|---|
| `id` | integer (string for `notarili`) | no | The PVP listing id, duplicated from the document id for queries and exports. The application reads it as the string the document id is, so a notice's `an-…` id is handled like any other |
| `scope` | string | no | Which scraper refresh owns the record: `"immobili"`, `"corporate"` or `"selezionate"` — stored explicitly, never derived from asset codes. `selezionate` (added 2026-12): real-estate lots outside the category selection kept by one of the «aste selezionate» rules (`DOMAIN_RULES.md` §2.1), written by the immobili refresh with their own `meta/selezionate` and `runs`. `notarili` (added 2026-12): a notice of the notaries' portal (§3.8), written by its own daily refresh with `meta/notarili` and `runs` — shown in the immobili area, never an area of its own. `entimorali` (added 2026-12-18): a property of entimorali.it (§3.9), likewise with `meta/entimorali` and `runs` — shown in the selezionate area |
| `tipo_bene` | string | yes | Asset-type label (property type, or "company share"/"credit" label) |
| `cod_tipo_categ_lotto` | string | yes | Raw asset-category code — the credits area's routing input (`DOMAIN_RULES.md` §3) |
| `tipo_procedura` | string | yes | Procedure-type label |
| `cod_tipo_rito` | string | yes | Procedural-regime code — the Fallimenti-split and extraction-category input (`DOMAIN_RULES.md` §4, Appendix A) |
| `cod_tipo_registro` | string | yes | Registry-type code — the exclusion-rule input (`DOMAIN_RULES.md` §5) |
| `numero` | string | yes | Proceeding number |
| `anno` | string | yes | Proceeding year |
| `tribunale` | string | yes | Court name |
| `valore_richiesto` | number | yes | Base auction price in euro; **legitimately `0` for many credits** — zero is a value, not a gap |
| `data_pubblicazione` | string `YYYY-MM-DD` | yes | Publication date |
| `data_vendita` | string `YYYY-MM-DD` | yes | Sale date |
| `regione` | string | yes | Region, as labeled by PVP |
| `provincia` | string | yes | Province, as labeled by PVP |
| `comune` | string | yes | Municipality, as labeled by PVP |
| `indirizzo` | string | yes | The street to show: the first street of the listing, with its house number when it has one (pvp-scraper `DATA_MODEL.md` §3.1.1). Absent on credits and on lots stored before 2026-12-18 (added 2026-12) |
| `link` | string | no | Public URL of the listing on the portal |
| `disponibilita` | string | no | Single representative occupancy label (§3.2) |
| `descrizione` | string | no (may be empty) | Full free-text lot description, verbatim from the portal |
| `id_procedura` | integer | yes | The portal's own procedure id (added 2026-10; absent on older documents) |
| `codice_lotto` | string | yes | The lot code as the delegate typed it (added 2026-10) |
| `offerta_minima` | number | yes | Minimum admissible offer in euro (added 2026-10) |
| `cod_esito` | string | yes | The auction's published outcome: `ASDES` deserted, `AGGIU` awarded, `SOSPE` suspended, other codes possible. Always `null` on an active listing; the scraper copies it onto the archived listing once the portal publishes it (added 2026-10) |
| `aste_precedenti` | list of objects | no (may be empty; absent on older documents) | Earlier auctions of the same lot, oldest first, each `{id, data_vendita, valore_richiesto, offerta_minima, cod_esito}` — self-contained, most of them were never stored as listings. `id` is the PVP sale's number — or, for a notarial notice's earlier notice, that notice's id as notices are stored (`"an-gav-58328"`, added 2026-12-16). Built by the scraper (its `DATA_MODEL.md` §3.6); read by `DOMAIN_RULES.md` §14 (added 2026-10) |
| `archived_at` | timestamp | yes | When the scraper observed the listing gone from the active list; `null` while active (§3.3) |
| `first_seen_at` | timestamp | no | When the scraper first stored the listing |
| `last_seen_at` | timestamp | no | Most recent scraper run that saw the listing active |
| `content_hash` | string | no | Scraper-internal delta digest — **must not be interpreted here** (§1) |

**Geography note:** `regione`, `provincia`, and `comune` are null **together** in the common failure mode (PVP recorded the address only in free text). Such listings are routed to the non-geolocated catch-all cluster (`DOMAIN_RULES.md` §2); nothing else may be inferred from the nulls.

### 3.8 Notices of the notaries' portal — `notarile` (scope `notarili`, added 2026-12)

A notice carries the lot fields above — geography, price, sale date, occupancy, description, attachments; court and procedure only for a court sale; `aste_precedenti` as for a lot (a court sale's PVP history; a GAV notice's earlier notices on the portal, `an-gav-…` ids) — and one more object, `notarile`, written by the scraper (pvp-scraper `DATA_MODEL.md` §3.8). Nothing personal is stored: no tax codes, phone numbers, e-mails, judges or receivers.

| Field | Type | Meaning |
|---|---|---|
| `origine` | string | `GAV` (the notaries' own notices), `GAST` / `GAST_PUB` (Notartel's court sales — the same sale as a PVP listing) |
| `id_avviso` | string | The notice's number on the portal |
| `tipo` | string \| null | Dismissioni, Vendita Diretta, Esecuzione Immobiliare… |
| `ente`, `tipologia_ente` | string \| null | The selling body and whether it is public or private (GAV) |
| `notaio_banditore` | string \| null | The auctioneer notary |
| `metodo_asta`, `modalita_asta` | string \| null | How the auction runs (Asta Telematica RAN, Asincrona Telematica…; con/senza incanto) |
| `inizio_offerte`, `fine_offerte`, `data_ora_vendita` | string \| null | Local date-times as the portal writes them, `YYYY-MM-DDTHH:MM`, no zone — shown as written |
| `rilancio_minimo`, `cauzione` | number \| null | Euro; null when the notice states a percentage |
| `indirizzo`, `superficie_mq`, `categoria`, `numero_lotto` | | Where the property is, its area, category and lot number, as the notice gives them |
| `numero_beni` | integer | Properties in the lot (default 1) |
| `pvp_id` | integer \| null | GAST / GAST_PUB: the same sale's PVP listing id |

Read by `DOMAIN_RULES.md` §2.2. `meta/notarili` has the shape of the other scopes' documents (§5) and is the cache's signal to rebuild the immobili snapshot.

### 3.9 Properties of entimorali.it — `ente_morale` (scope `entimorali`, added 2026-12-18)

A property carries the lot fields above — geography (the PVP's spellings), price, occupancy, description; no court, procedure, rito, attachments or earlier auctions — and one more object, `ente_morale`, written by the scraper (pvp-scraper `DATA_MODEL.md` §3.9). `valore_richiesto` is the site's «prezzo di riferimento», an estimate; `data_vendita` the offers' deadline (null for a fixed price); `data_pubblicazione` is always null — the site publishes no date. Nothing personal is stored: the site names no seller, and the agency's contacts are cut from the description. An archived property's `ente_morale.stato` says how it left the site, and `cod_esito` is `AGGIU` when sold.

| Field | Type | Meaning |
|---|---|---|
| `id_immobile` | string | The site's own number (`scheda.asp?idd=…`) |
| `modalita` | string \| null | «gara di offerte» or «compralo subito», as written |
| `stato` | string | `gara`, `compralo_subito`, `attesa_esito`; once off sale `aggiudicato`, `assegnato`, `venduto`, or `ritirato` (gone unsold) |
| `scadenza_gara` | string \| null | `YYYY-MM-DD`, the offers' deadline |
| `indirizzo`, `tipologia` | string \| null | Street and number, and the kind of property, as the site writes them |
| `superficie_mq`, `locali`, `bagni` | number \| null | |
| `dotazioni` | list of strings | Those present among Cantina, Balcone, Terrazzo, Giardino, Posto auto |
| `stato_occupazione`, `dati_catastali`, `classe_energetica` | string \| null | As written |
| `latitudine`, `longitudine`, `foto` | | The map's coordinates and the main photo's URL |

Read by `DOMAIN_RULES.md` §2.3. `meta/entimorali` (§5) is the cache's signal to rebuild the selezionate snapshot.

### 3.2 Occupancy (`disponibilita`)

Exactly one of six labels, already summarized by the scraper (highest-risk-wins over the lot's items): `Libero`, `Occupato`, `Occupato senza titolo`, `In corso di liberazione`, `Parzialmente occupato`, `Non specificato`. The application treats the label as authoritative — it never re-derives occupancy.

### 3.3 Archival semantics (`archived_at`)

- `archived_at = null` — part of the stored active set at the owning scope's most recent successful refresh.
- `archived_at = <timestamp>` — the scraper found the listing **either** missing from the portal's active enumeration **or** excluded by the extraction-category selection (§7). Either way this is the **permanent archive** (UI §9.1): the document stays retrievable forever.
- **Re-activation:** if an archived listing re-enters the fresh stored set, the scraper clears `archived_at` back to `null`. The application must handle both transitions appearing between snapshot rebuilds (and records them as activity events, Part B §9).
- The scraper never deletes documents — and neither does this application: **no API operation deletes, hides, or edits a listing** (`SPECIFICATIONS.md` §14). The UI-spec protection clause for *Svuota archivio* (UI §9.3) is satisfied structurally.

## 4. Collection `omi_prices`

One document per **(provincia, comune) pair** appearing in the stored real-estate data. Each scraper OMI run (monthly) **replaces** a comune's document in full.

**Document id:** a composite slug, `{slug(provincia)}-{slug(comune)}` — lowercased, accents removed, non-alphanumerics collapsed to hyphens. Consumers must treat the `provincia`/`comune` **fields**, not the id, as display values.

| Field | Type | Null? | Meaning |
|---|---|---|---|
| `provincia` | string | no | Province name exactly as it appears in the listings data |
| `comune` | string | no | Comune name exactly as it appears in the listings data — the municipality actually queried |
| `tipologia` | string | yes | Tipology of the quotation row used (normally `"Abitazioni civili"`) |
| `stato` | string | yes | Property state of the row used (normally `"NORMALE"`) |
| `min_mq` | number | yes | Minimum of the €/m² range |
| `max_mq` | number | yes | Maximum of the €/m² range |
| `zona` | string | yes | Display label of the OMI zone the sample comes from |
| `semestre` | string | no | The OMI semester the values refer to (e.g. `"20252"` = 2025 H2) |
| `fetched_at` | timestamp | no | When this comune was fetched |
| `error` | string | yes | `null` on success; otherwise a human-readable error marker, and the five data fields above are null |

Two semantics the UI depends on:

- **`error` set ⇒ "we tried, and there is no data"** — render the §3.3-UI "OMI data not available" state. An **absent document** means "not processed yet" — the same rendered outcome, but the distinction matters in diagnostics.
- **The reference is always residential.** The scraper queries the OMI service for residential use only and prefers the *Abitazioni civili / NORMALE* row, **regardless of the listing's asset type** — a comune present only because of a warehouse listing still carries a residential €/m². `tipologia` records this precisely so the UI can caption the panel honestly (`DOMAIN_RULES.md` §9). There is no commercial/industrial OMI data anywhere in the system.

## 5. Collection `meta`

Well-known documents powering the per-area "last refreshed" header (UI §10.1) and the cache's rebuild signals — one per scope (`immobili`, `corporate`, `selezionate`, `notarili`, `entimorali`), plus `omi` and `procedure_concorsuali`. `notarili` rebuilds the immobili snapshot, which holds the notices (§3.8); `entimorali` the selezionate snapshot, which holds entimorali.it's properties (§3.9).

**Documents `immobili` and `corporate`:**

| Field | Type | Meaning |
|---|---|---|
| `last_success_at` | timestamp | End time of the scope's last successful refresh (degraded counts as successful; failed does not update `meta`) |
| `total_active` | integer | Active listings found by that refresh's **enumeration** — the UI's "total found" |
| `total_stored` | integer | Listings actually persisted after the extraction-category selection — the UI's "analyzed" numerator |
| `detail_errors` | integer | Listings whose detail fetch or validation failed in that refresh |

**Document `omi`:**

| Field | Type | Meaning |
|---|---|---|
| `fetched_at` | timestamp | End time of the last OMI run |
| `semestre` | string | The semester that run used |

These three documents are also the application's **cache-invalidation signal** (`SPECIFICATIONS.md` §8): a change in `last_success_at`/`fetched_at` means the underlying collections changed. The mapping of every UI §10.1 figure to its source is fixed in `DOMAIN_RULES.md` §10.

## 6. Collection `runs`

One document per scraper execution — its audit trail. **Document id:** scope name + start timestamp (sortable). Fields: `scope` (`immobili`/`corporate`/`selezionate`/`notarili`/`omi`), `status` (`success`/`degraded`/`failed`), `started_at`, `finished_at`, `total_enumerated`, `written`, `archived`, `errors`, `selection_codes` (list \| null), `excluded_by_selection` (integer), `error_samples` (list of strings). Display-only on admin surfaces (§1).

## 7. Collection `settings` — the extraction-category selection

One well-known document, **`settings/extraction_categories`** — the deliberate application→scraper channel, and the **only Part A document this application writes** (UI §8.2, `SPECIFICATIONS.md` §13).

| Field | Type | Meaning |
|---|---|---|
| `codes` | list of strings | The **enabled** procedural-category (rito) codes for the immobili scope |
| `updated_at` | timestamp | When the selection was last changed |
| `updated_by` | string | The acting account id (historically `"scraper-cli"` for the pre-app stopgap) |

Semantics binding on both projects:

- **Absent document ⇒ the default selection applies** (the 10 "base" insolvency codes — `DOMAIN_RULES.md` Appendix A). Only an explicit admin choice writes the document.
- **Fail-open:** the scraper always stores a record whose `cod_tipo_rito` is missing or unrecognized, whatever `codes` says — a new portal category can never silently vanish.
- **Immobili scope only, save time only:** corporate records are never filtered; the selection does not shorten a scraper run (no server-side category filter exists on the portal). The admin panel must state both facts (UI §8.2).
- **Effect timing:** narrowing archives affected listings at the **next scraper refresh**; widening re-activates them at the next refresh. The panel's confirmation copy reflects this.
- The scraper tolerates unknown extra fields on this document; this application may add presentation state alongside `codes` if ever needed (additive, documented here first).

## 8. Read patterns Part A guarantees

The scraper project has committed to keeping these queries working; the application builds on exactly these and nothing more:

- Active listings of a scope: `scope == X` and `archived_at == null`. All cluster/exclusion classification happens **here, in memory** — the raw codes (`cod_tipo_registro`, `cod_tipo_rito`, `cod_tipo_categ_lotto`) and geography fields are guaranteed present (possibly null) for that purpose.
- Archived listings of a scope: `scope == X` and `archived_at != null`.
- The full `omi_prices` collection, read as a lookup map.
- The three `meta` documents by id.
- Recent `runs` ordered by `started_at` descending.
- `settings/extraction_categories` by id.
- **Blocco grouping:** the four fields (`tipo_procedura`, `tribunale`, `numero`, `anno`) are **load-bearing** — the scraper will not change their semantics; grouping rules are `DOMAIN_RULES.md` §6.
- **`procedure_concorsuali`:** the full collection, read as a lookup map, with no independent invalidation signal — full detail in §17.3.

**Quota context:** this per-document contract prices a whole-set read at ~1 Firestore read per document. That is why all listing reads are funneled through the server-side snapshot cache invalidated by `meta` polling (`SPECIFICATIONS.md` §8) — the application must never let per-client traffic reach these collections.

---

# Part B — Application-owned collections

> Shapes below are the v1 contract for this project's own data. Changes are this project's to make, but the same discipline applies internally: additive changes are cheap; renames and semantic changes require migrating stored data and updating every reader. All writes go through `apps/server`; Zod schemas for every document live in `packages/shared`.

## 9. Accounts and sessions

**Collection `users`** — document id: a server-generated opaque id (usernames are unique but mutable-hostile as ids).

| Field | Type | Meaning |
|---|---|---|
| `username` | string | Unique, case-insensitively; the sign-in identifier and display name |
| `password_hash` | string | argon2id hash |
| `role` | string | `user` \| `admin` |
| `disabled` | boolean | A disabled account cannot sign in; its sessions are revoked at once (UI §8.1) |
| `must_change_password` | boolean | Set at creation and on admin password change; forces the UI §2.1 first-sign-in change |
| `created_at` / `updated_at` | timestamps | Bookkeeping |

Invariants: usernames unique (transactionally enforced via a `usernames/{lowercased}` claim document); the last active administrator can be neither disabled nor demoted; accounts are never deleted (authorship stays attributed forever).

**Collection `sessions`** — document id: a cryptographically random 128-bit+ token (the cookie value's hash — store the hash, not the token). Fields: `user_id`, `created_at`, `last_used_at`, `expires_at`. Sessions are long-lived and renewed on use; password change and disable delete the account's other sessions.

## 10. Ratings

**Collection `ratings`** — document id: **the listing id** (one shared rating per listing, UI §5).

| Field | Type | Meaning |
|---|---|---|
| `value` | string | `ottimo_affare` \| `da_verificare` \| `da_evitare` |
| `set_by` | string | Acting user id |
| `set_at` | timestamp | When set |

Clearing a rating **deletes the document** — an unrated listing stores nothing. Ratings survive listing archival (keyed by listing id, never joined destructively). Every set/change/clear also appends a `listing_activity` event (§12) and, if the listing was never completed before, a completion record (§11).

## 11. Calendar

**Collection `calendar_days`** — document id: **`{user_id}_{YYYY-MM-DD}`** (deterministic — the id *is* the concurrency guard: automatic assignment creates it in a transaction, so two racing first-opens cannot double-assign, `SPECIFICATIONS.md` §12).

| Field | Type | Meaning |
|---|---|---|
| `user_id` / `date` | string | Duplicated from the id for queries |
| `listing_ids` | list of strings | The day's assigned listings, in assignment order |
| `generated` | string | `auto` \| `admin` \| `mixed` — how the set came to be |
| `created_at` / `updated_at` | timestamps | Admin additions/removals update the list and `updated_at` |

**Collection `assignment_index`** — document id: **the listing id**. The "never assigned twice, never after completion" ledger (UI §7.3): `assigned_to` (user id), `date`, `assigned_at`, `completed_at` (timestamp \| null — set when any user rates the listing, and **never cleared**: completion is permanent even if the rating is later cleared, `SPECIFICATIONS.md` §10). Eligibility checks and the admin by-id screen read this index; removal of an assignment (UI §8.3) deletes the index entry only if the listing is not completed.

## 12. Activity history

**Collection `listing_activity`** — document id: auto. Immutable, append-only events rendering the workspace timeline (UI §4.5).

| Field | Type | Meaning |
|---|---|---|
| `listing_id` | string | The listing the event belongs to |
| `type` | string | Closed vocabulary, below |
| `actor_id` | string \| null | The acting user; `null` for system-observed events |
| `at` | timestamp | When |
| `details` | map | Small, type-specific payload (e.g. old/new rating value) |

**Event vocabulary (v1, closed):** `rating_set`, `rating_changed`, `rating_cleared`, `thread_opened`, `thread_closed`, `thread_reopened`, `attachment_added`, `calendar_assigned`, `calendar_removed`, `listing_archived`, `listing_reactivated` (the last two are system events recorded when a snapshot rebuild observes the transition); added 2026-10 for the procedure view (§19): `procedura_creata`, `procedura_modificata` (`details.campi`), `procedura_valutata` (`details.da`, `details.a`), `procedura_scheda_aggiornata` (`details.campi`); added 2026-12: `procedura_rimossa` and `procedura_ripristinata` (`details.nome`); added 2026-12-10: `procedura_riconciliata` (`details.nome` — the hand entry's name, `details.conflitti` — questionnaire fields both sides answered differently), recorded on the Fallco procedure. Added 2026-11 for the curator's report (§20): `relazione_cercata` (`details.esito`, `details.data_deposito`), `relazione_richiesta` and `relazione_scaricata` (`details.kdoc`, `details.data_deposito`; the last one is system-observed, `actor_id` null). Added 2026-11 for the "Ricerche Sister" view (§21): `persona_creata` (`details.portafoglio`), `persona_modificata` (`details.portafoglio_da`, `details.portafoglio_a`), `persona_eliminata`, `sister_ricerca_nazionale` (`details.province`, `details.fabbricati`, `details.terreni`), `sister_ricerca_provincia` (`details.provincia`, `details.tipo_catasto`, `details.immobili`) — never the codice fiscale; `partecipazioni_cercate` (`details.esito`, `details.posizioni`), `partecipazioni_richieste` (`details.esito`, `details.partecipazioni` — the count) for the shareholdings (§22).

**Subject of an event.** `listing_id` is a listing id, or `proc-<procedure id>` for an event about a procedure of the "Procedure concorsuali" view (§19). Listing ids are numeric, so the prefix cannot collide; the same string is the procedure's chat thread id (§13). The listing timeline route refuses `proc-` subjects — a procedure's history is served only behind its view. Likewise `per-<person id>` for a person of the "Ricerche Sister" view (§21): served only behind that view, and with no chat thread (the chat routes refuse it). Extending the vocabulary is additive; renaming or reusing a type is not. Events are never edited or deleted; no retention pruning in v1 (volumes are small — revisit only with evidence).

## 13. Chat

**Collection `chat_threads`** — document id: **the listing id** (exactly one thread per listing, UI §6).

| Field | Type | Meaning |
|---|---|---|
| `participant_ids` | list of strings | Everyone who ever opened the thread or was added to it |
| `closed` | boolean | Admin-closed threads accept no messages/participants and stop counting toward unread (UI §6.2) |
| `closed_by` / `closed_at` | string \| null, timestamp \| null | Close bookkeeping |
| `last_message_at` | timestamp \| null | Drives the *Le mie chat* ordering |
| `last_message_preview` | map \| null | `{ author_id, excerpt }` — denormalized for the list screen |
| `message_count` | integer | Denormalized counter |
| `created_at` | timestamp | First open |

**Subcollection `chat_threads/{listing_id}/messages`** — document id: auto, ordered by `sent_at`.

| Field | Type | Meaning |
|---|---|---|
| `author_id` | string | Sender |
| `sent_at` | timestamp | Server-assigned send time |
| `body` | map \| null | Sanitized TipTap JSON (constrained schema, `SPECIFICATIONS.md` §11); `null` for attachment-only messages |
| `attachment_ids` | list of strings | Attached files (§14); may be empty |

A message carries text, attachments, or both — never neither. Bodies are sanitized **at write time**; readers render stored truth without further transformation.

**Subcollection `chat_threads/{listing_id}/reads`** — document id: **user id**. Fields: `last_read_at` (timestamp). Opening the thread upserts it; unread = messages with `sent_at > last_read_at` from other authors.

**Collection `user_counters`** — document id: **user id**. Fields: `unread_total` (integer), `updated_at`. Maintained transactionally on message send (increment every other participant), thread read (decrement by the amount read), participant add (increment by the thread's message count — "the entire conversation arrives unread", UI §6.2), and thread close/reopen (subtract/re-add that thread's unread). This single small document is what every screen's badge polls — **never** a fan-out over threads (`SPECIFICATIONS.md` §8).

## 14. Attachments

**Collection `attachments`** — document id: auto (also the Storage object key suffix).

| Field | Type | Meaning |
|---|---|---|
| `listing_id` / `message_id` | string | Where it belongs |
| `uploader_id` | string | Who uploaded |
| `filename` | string | Original name, for display/download |
| `content_type` | string | Validated MIME type |
| `size_bytes` | integer | Validated size |
| `storage_path` | string | Object path in the Firebase Storage bucket |
| `uploaded_at` | timestamp | When |

Blobs live in Firebase Storage under `attachments/{listing_id}/{attachment_id}` — a server-generated path; the original filename is metadata only (never a path segment). Size/type limits are configuration (`CONFIGURATION.md`); downloads are served by the API itself after an authorization check — no signed or public link; the bucket is closed to direct client access (`DEPLOYMENT.md`).

## 15. Admin events

**Collection `admin_events`** — document id: auto. The lifecycle audit of UI §8.1: `type` (`account_created`, `password_changed`, `role_changed`, `account_disabled`, `account_enabled`, `categories_changed`), `actor_id`, `subject` (user id or `settings/extraction_categories`), `at`, `details`. Append-only, admin-visible.

## 16. Indexes

Part A queries are equality-shaped and served by automatic single-field indexes (the scraper project already maintains its own composite for `runs`). Part B needs (declared in `firebase/firestore.indexes.json`, created in the emulator and deployed with the rules):

- `calendar_days`: `user_id ASC, date DESC` (month view).
- `listing_activity`: `listing_id ASC, at DESC` (timeline).
- `listing_activity`: `type ASC, at ASC` (Phase 6 — reconstructing rating-cleared tombstones for `GET /ratings?since` from the activity log, §10/§12; clearing a rating deletes the `ratings` document, so the delta poll's tombstone can only be found here).
- `chat_threads`: `participant_ids ARRAY_CONTAINS, last_message_at DESC` (*Le mie chat*).
- `messages` (collection group): `sent_at ASC` per thread is automatic; no composite needed in v1.

Any further composite Firestore names at first use; add it to the file rather than clicking it into existence.

## 17. Collection `procedure_concorsuali` (Part A, added Phase 14)

> Numbered last for append-only stability (every other section number is referenced throughout the codebase) — it is a **Part A** collection in every other respect: scraper-owned, read-only here, same binding rules as §1.

One document per Italian insolvency procedure, written by a **separate, independent scraper source** (`portalecreditori.it`) that is part of the same scraper project as `listings`/`omi_prices` but is **not on any schedule** — unlike those two, it is refreshed only when the operator manually re-runs its crawl/export/import cycle (documented in the scraper project's own README, not this one). Treat its contents as a slow-moving, occasionally-stale reference, not a live feed: there is no `meta` document for it and no cache-invalidation signal tied to it (§8 addendum below).

**Document id:** the source portal's own opaque procedure id (a short alphanumeric string, e.g. `q5KwNjWqMx`).

| Field | Type | Null? | Meaning |
|---|---|---|---|
| `id` | string | no | Duplicated from the document id, per this project's own convention (§3.1) |
| `nome` | string | no (may be empty) | Procedure name as published |
| `rg` | object | yes | `{ completo, numero, numero_base, anno }` — `numero_base`/`anno` are the **join fields** (below); `null` (never partial) when the source RG didn't parse |
| `data_dichiarazione` | string `YYYY-MM-DD` | yes | Declaration date |
| `tipo_code` | string | yes | One-letter procedure-type code |
| `tipo_procedura` | string | yes | Spelled-out procedure type (e.g. `"Fallimento"`) — populated only once the detail page has been read (null until then, independent of `rg`/`tribunale`) |
| `tribunale` | object | no | `{ nome, chiave }` — `nome` as published, `chiave` a normalized comparison key (accents stripped, `"Tribunale (ordinario) di"` prefix removed, uppercased, plus a small seat-spelling override table) — the **join field** (below) |
| `professionista` | string | yes | Appointed curatore/commissario/liquidatore |
| `giudice_delegato` | string | yes | As published |
| `debitore` | object | yes | `{ codice_fiscale, partita_iva, ragione_sociale, citta, indirizzo }`, every sub-field individually nullable — **personal data** for individual debtors (a natural person's codice fiscale identifies them); populated only once the detail page has been read, `null` until then (not an error state — see §17.2) |
| `link` | string | no | Public URL of the procedure on the source portal |
| `estratto_il` | timestamp | no | When the index row was captured |
| `scheda_letta_il` | timestamp | yes | When the detail page (and therefore `debitore`/`tipo_procedura`) was captured; `null` means "indexed, debtor data not yet collected" |

### 17.1 The join to `listings` (load-bearing)

`procedure_concorsuali` is not geography-keyed like `omi_prices` — it is joined to a `listings` document **per-procedure**: court, number, year **and register**. The register is part of the key because the source publishes two lists (fallimenti `F`, liquidazioni giudiziali `LG`) numbered independently — "Fallimento 2/2022" and "Liquidazione giudiziale 2/2022" at the same court are unrelated companies (271 such collisions measured 2026-09-02). The listing's register is derived from the start of its `tipo_procedura` (`DOMAIN_RULES.md` §12); a listing of any other kind is never joined:

```
listings.tribunale  (normalized the same way as procedure_concorsuali.tribunale.chiave)
   + listings.numero
   + listings.anno
   + register(listings.tipo_procedura)      F | LG
       ⋈
procedure_concorsuali.tribunale.chiave
   + procedure_concorsuali.rg.numero_base
   + procedure_concorsuali.rg.anno
   + procedure_concorsuali.tipo_code        F | LG
```

`rg.numero_base`, not `rg.numero`, is the correct field: a group-insolvency sub-procedure's `rg.numero` (e.g. `"29-1"`) carries a suffix `listings.numero` never has — only `rg.numero_base` (`"29"`) is directly comparable. The normalization function for `tribunale`/`tribunale.chiave` is specified once, in `DOMAIN_RULES.md`, and used on **both** sides of the join so PVP's occasionally fuller court-name spelling (`"Tribunale di VICENZA ex Tribunale di BASSANO DEL GRAPPA"`) and the source portal's abbreviation (`"Vicenza - ex Bassano"`) still match.

A `listings` document with `tribunale`, `numero`, or `anno` null is **never joined** — same "no partial-key matching" discipline as blocco grouping (§8).

### 17.2 Two independent "not yet" states (not errors)

Both are legitimate, common, non-error states the UI must render as "not available" without alarming copy:

- **No matching procedure at all** — most listings are not insolvency procedures with a matching entry in this collection (the source only covers ~24k of the many kinds of proceedings PVP lists). Absence of a match is the default expectation, not a gap to explain.
- **A match exists, but `scheda_letta_il` is still null** — the procedure is indexed but its debtor details haven't been collected yet by the source scraper (a large fraction of the collection, by design — see the scraper project's own operational notes). Show what's known (`nome`, `tipo_code`, `tribunale`) and state plainly that debtor details aren't available yet, rather than treating it the same as "no match."

### 17.3 Addendum to §8's read patterns

- The full `procedure_concorsuali` collection, read as a lookup map keyed by the §17.1 join tuple — same shape as the `omi_prices` full-collection read, but **not scope-restricted** (a matching procedure is relevant to both `immobili` and `corporate` listings, unlike OMI which is real-estate-only).
- **Invalidation signal: `meta/procedure_concorsuali.last_import_at`.** The import step writes it; when it changes, the cache rebuilds both scopes (the collection is relevant to both). The max-age safety rebuild covers the rest. (Before 2026-10 there was no such document and the collection was refreshed only when a scope rebuilt for another reason.)

## 18. Collection `bacheca` — announcements and changelog (Part B, added 2026-10)

> Numbered last for the same append-only reason as §17.

**Collection `bacheca`** — document id: auto. One collection for two lists, told apart by `tipo` (`annuncio` | `changelog`): they differ only in where they are shown.

| Field | Type | Meaning |
|---|---|---|
| `tipo` | string | `annuncio` or `changelog` |
| `titolo` | string | 1–200 characters, trimmed |
| `testo` | rich-text JSON | The chat's allowlisted shape (`SPECIFICATIONS.md` §11), **sanitized by the server before storing**; at most 20,000 characters of plain text |
| `versione` | string, nullable | Release label shown beside the title (`1.13.0`), at most 20 characters; used by the changelog. Absent on entries written before the field existed — read as null |
| `created_at` / `created_by` | timestamp / user id | Set once |
| `updated_at` / `updated_by` | timestamp / user id, nullable | Null until the first edit |

Written only by an administrator (`POST`/`PUT`/`DELETE /api/bacheca/...`), each write appended to `admin_events` as `bacheca_changed` with `details: { tipo, azione }`. Read by every signed-in account, whatever its views. Listed with an equality filter on `tipo` and sorted by `created_at` in memory — no composite index, the collection stays in the tens of documents.

## 19. The "Procedure concorsuali" view — `procedure_operatore`, `procedure_schede`, `procedure_rimosse`, `procedure_correzioni` and `procedure_riconciliate` (Part B, added 2026-10)

> Numbered last for the same append-only reason as §17.

The view lists insolvency procedures from two sources: those in `procedure_concorsuali` (Part A, §17 — read-only here) and those an operator enters by hand. What operators say about either kind lives in this application's own collections, keyed by one shared **procedure id**:

- `fc-<procedure_concorsuali document id>` for a Fallco procedure;
- `op-<procedure_operatore document id>` for one entered by hand.

The same id names the procedure's chat thread and history subject as `proc-<procedure id>` (§12, §13).

**Collection `procedure_operatore`** — document id: auto. A procedure entered by hand (today the only source of concordati: the Fallco crawl does not read that list).

| Field | Type | Meaning |
|---|---|---|
| `tipo` | string | `liquidazione_giudiziale`, `concordato` or `fallimento` |
| `tribunale` | string | As typed, 1–120 characters; normalized only for comparison (`DOMAIN_RULES.md` §12) |
| `numero` | string | As written on the register (`"401"`, `"29-1"`), 1–20 characters |
| `anno` | string | Four digits |
| `nome` | string | 1–300 characters |
| `codice_fiscale` | string, nullable | Upper-cased, at most 16 characters, not checksum-validated. **Personal data** when the debtor is a natural person |
| `created_at` / `created_by` | timestamp / user id | Set once |
| `updated_at` / `updated_by` | timestamp / user id, nullable | Null until the first edit |

Two entries (or an entry and a listed Fallco procedure) with the same court, number, year and kind are refused (`409`): one procedure entered twice would split its questionnaire and its chat. Deleting an entry deletes its questionnaire; its history and chat stay, as a record of what was said.

The scraper reads this collection — `tipo`, `tribunale`, `numero`, `anno`, never the code — to publish the Fallco record of every hand-entered fallimento and liquidazione giudiziale (the scraper's `PORTALECREDITORI_SCRAPING.md` §8.1), so that an entry can be reconciled with it (`DOMAIN_RULES.md` §13).

**Collection `procedure_schede`** — document id: the procedure id. The operator's verdict and questionnaire, for either kind of procedure. **Absent** means nobody has filled anything in — nothing is pre-created.

| Field | Type | Meaning |
|---|---|---|
| `valutazione` | string, nullable | `impossibile`, `ottimo_affare`, `da_monitorare`, `in_chiusura`, `da_evitare` — a different scale from listing ratings |
| `relazione` | string, nullable | Is the curator's report on file: `si_aggiornata`, `si_non_aggiornata`, `no` (set by hand) |
| `crediti_partecipazioni_interessanti` | string, nullable | `si`, `no`, `probabile_futuro` |
| `giudizi_in_corso` | string, nullable | `si`, `no` |
| `asset_interessanti` | string, nullable | `si`, `no`, `si_soci` |
| `credito_privilegiato_cent`, `credito_ipotecario_cent`, `credito_prededuzione_cent`, `credito_chirografario_cent`, `cassa_cent` | integer, nullable | Amounts in **cents**, never negative; null = not answered (different from a declared zero) |
| `attivo_min_cent`, `attivo_max_cent` | integer, nullable | Attivo da realizzare, cents; min ≤ max when both are set |
| `attivita_svolta` | boolean, nullable | Was work done on it |
| `valutato_da` | array of user ids | Who evaluated it, at most 20; always empty unless `attivita_svolta` is true (the server clears it) |
| `stato_registro` | string, nullable | The procedure's status as an operator read it on the Ministry's public registry consultation: `aperta`, `chiusa`, `non_trovata` (`DOMAIN_RULES.md` §13) |
| `stato_registro_data_chiusura` | date, nullable | Closing date read there; only with `chiusa`, never in the future |
| `stato_registro_verificato_at` / `stato_registro_verificato_by` | timestamp / user id, nullable | Set by the server on every save of the two fields above (a client cannot send them); cleared with the status |
| `updated_at` / `updated_by` | timestamp / user id | Last write |

**Collection `procedure_rimosse`** (added 2026-12) — document id: the procedure id, always `fc-…`. A Fallco procedure an administrator took out of the view (`DOMAIN_RULES.md` §13). It hides the Part A document and never touches it: an import rewrites those documents whole, and the scraper compares their number with its own to decide whether there is anything to publish — a delete there would undo itself. Deleting the record puts the procedure back.

| Field | Type | Meaning |
|---|---|---|
| `chiave` | string, nullable | The procedure-side key (`DOMAIN_RULES.md` §12): keeps out the same procedure published again under another portal id |
| `tipo`, `tribunale`, `numero`, `anno`, `nome` | as in the table row | What it was when removed, so the list can name it even once the portal no longer has it |
| `rimossa_at` / `rimossa_by` | timestamp / user id | Who removed it, and when |

Its questionnaire, chat, history and reports are kept, so putting it back restores them; its group memberships (§23) are dropped.

**Collection `procedure_correzioni`** (added 2026-12-10) — document id: the procedure id, always `fc-…`. A Fallco procedure's codice fiscale corrected by hand (`DOMAIN_RULES.md` §13). Beside the Part A document for the same reason as `procedure_rimosse`: the import rewrites that one whole.

| Field | Type | Meaning |
|---|---|---|
| `codice_fiscale` | string | 11 digits or 16 letters and digits, upper-cased. **Personal data** when the debtor is a person — never logged, never in the history |
| `updated_at` / `updated_by` | timestamp / user id | Last change |

No document = Fallco's code; a correction equal to Fallco's is never stored. Written by every account holding the view (`PATCH /procedure/:id` on a Fallco id, `API_CONTRACT.md` §12); each change recorded in the history as `procedura_modificata` with `campi: ['codice_fiscale']`.

**Collection `procedure_riconciliate`** (added 2026-12-10) — document id: the hand entry's procedure id (`op-…`). One per entry reconciled into its Fallco twin (`DOMAIN_RULES.md` §13), written by the reconciliation just before the entry is deleted.

| Field | Type | Meaning |
|---|---|---|
| `procedura_id` | string | The Fallco procedure it became (`fc-…`) |
| `nome`, `tribunale`, `numero`, `anno` | string | The entry as it was |
| `riconciliata_at` / `riconciliata_by` | timestamp / user id | When, and which administrator |

What it is for: the history is append-only (§12), so the entry's events stay under `proc-op-…`; the Fallco procedure's history reads them through this record (`where procedura_id ==`). It also turns an old link to the entry into a pointer (`404 errors.procedure.riconciliata` with the Fallco id). Everything else moves at reconciliation: the questionnaire (`procedure_schede`, merged), the reports (`procedure_relazioni`, merged — files stay where their `storage_path` says), the chat thread with its messages and read marks (`chat_threads`, §13 there; `user_counters` adjusted in the same transaction) and its attachments' `listing_id` (§14), the group memberships (§23); a typed code different from Fallco's becomes a `procedure_correzioni` document. Each reconciliation is also in `admin_events` as `procedure_changed` with `details: { azione: 'riconciliata', nome, da }`. Only an administrator writes or lists this collection; each removal and restoration is recorded in the procedure's history and in `admin_events` as `procedure_changed` (`subject: procedure/<id>`, `details: { azione, nome }`).

Every account holding the `procedure` view reads and writes the first two collections; there is no separate editor role. All three are read whole when the view's memo is rebuilt (after any write of the module, or when the listings snapshot rebuilds) — fine at the expected size of a few thousand documents; no index needed.

## 20. The curator's report from InfoCamere — `procedure_relazioni` (Part B, added 2026-11)

> Numbered last for the same append-only reason as §17.

For a procedure of the view (§19), the newest act with the configured code (`PVPDASH_AIWS_COD_ATTO`, default `A15` "Altro documento" — where curators file their reports) that the debtor company filed with the Registro Imprese, read through InfoCamere's AIWS web services (`DOMAIN_RULES.md` §15). Every AIWS call is paid on the Telemaco account, so what was found and what was bought is kept.

**Collection `procedure_relazioni`** — document id: the procedure id (`fc-…` / `op-…`). **Absent** = nobody has looked it up.

| Field | Type | Meaning |
|---|---|---|
| `ricerca` | map, nullable | The last lookup: `at`, `by` (user id), `identificativo` (`codice_fiscale` \| `partita_iva`), `esito` (`trovato` \| `nessun_atto`), `atto` (the newest act, or null), `totale` (acts with the code), `id_richiesta` (AIWS lookup id, for the 150-second discount) |
| `documenti` | map: InfoCamere document key → map | Every act whose PDF was asked for: `kdoc`, `atto` (copy of the act), `stato` (`in_preparazione` \| `pronto` \| `errore`), `lotto` (AIWS batch name), `richiesto_at` / `richiesto_by`, `controllato_at`, `pronto_at`, `storage_path`, `bytes`, `errore` |
| `caricate` | map: generated id → map | Reports an operator uploaded by hand (added 2026-11): `id`, `data_relazione` (the report's date, as stated), `nome_file` (the uploaded name, for reference), `caricata_at` / `caricata_by`, `storage_path` (`procedure-relazioni/{procedure id}/caricate/{id}.pdf`), `bytes` |
| `in_corso` | map, nullable | `{ at, by }` — a reservation held during one paid call (2 minutes at most), so a double click cannot pay twice |

An **act** (`atto`) is `{ kdoc, codice, descrizione, data_deposito, data_atto, protocollo }`: `kdoc` is AIWS's `KDocFisico` (what a document request takes); `data_deposito` is when the act was filed — the date the operator sees before deciding to buy the PDF; dates are `YYYY-MM-DD`.

**The PDFs** live in the private Storage bucket — `procedure-relazioni/{procedure id}/{kdoc}.pdf` from InfoCamere, `…/caricate/{id}.pdf` uploaded by hand — (Storage rules deny every direct access). Like chat attachments (§14) it never gets a signed URL: the API reads it and serves it to a signed-in account holding the `procedure` view, and nothing else.

Every account holding the `procedure` view reads the collection and may trigger the paid calls; the history (§12) records who did.

## 21. Ricerche Sister — `sister_persone` (Part B, added 2026-11)

> Numbered last for the same append-only reason as §17.

A natural person known by their codice fiscale, and the properties the cadastre lists under that code, searched on SISTER (the Agenzia delle Entrate's portal) through our visura-api fork (`DOMAIN_RULES.md` §16).

**Collection `sister_persone`** — document id: **generated**. The codice fiscale is personal data and must never appear in a URL; it is unique all the same, checked inside the creating transaction.

| Field | Type | Meaning |
|---|---|---|
| `codice_fiscale` | string | A natural person's code: 16 characters, normalized (no spaces, upper case), check character verified |
| `portafoglio` | string | The portfolio of credits the person belongs to — free text, required (the same names as the pratiche's `portafoglio`) |
| `creata_at` / `creata_by` | timestamp / user id | Insertion |
| `modificata_at` / `modificata_by` | timestamp / user id, nullable | Last portfolio change |
| `ricerca_nazionale` | map, nullable | The last nationwide lookup: `at`, `by`, `esito` (`trovato` \| `nessun_immobile`), `nominativo` (`{ cognome, nome, data_nascita, luogo_nascita }` as SISTER writes them, or null), `province` (`[{ provincia, denominazione, fabbricati, terreni }]`, provinces with something only) |
| `province` | map: `<sigla>-<F\|T>` → map | One entry per province and register the last nationwide lookup found: `provincia`, `denominazione`, `tipo_catasto` (`F` buildings, `T` land), `stato` (`da_cercare` \| `pronta` \| `errore`), `attesi` (the count announced), `at` / `by` (last fetch), `immobili` (below), `errore` (code of the last failure). A new nationwide lookup rewrites the map: provinces no longer found go; those found again keep their properties until fetched again |
| `in_corso` | map, nullable | `{ at, by }` — a reservation held during one SISTER call (5 minutes at most), so two searches of one person never overlap |
| `partecipazioni_auto` | boolean | Shareholdings from InfoCamere (§22) to be fetched by themselves after the SISTER search — a file row with «S» (`DOMAIN_RULES.md` §16). Set only by a confirmed import, never cleared by a later file |

A **property** (`immobili[]`) is `{ tipo_catasto, comune, codice_comune, sezione, foglio, particella, subalterno, categoria, classe, consistenza, superficie, rendita, rendita_euro, reddito_dominicale, reddito_agrario, indirizzo, partita, titolarita, quota }`: text as SISTER writes it ("Euro 1.234,56", "Proprieta' per 1/2"); `categoria` is the category for a building and the quality for land; `rendita_euro` and `quota` are read from the text.

Every account holding the `sister` view reads and writes the collection; the history (§12) records who searched whom. Read whole for the list — fine at the expected size of a few hundred documents; the only query (by `codice_fiscale`) uses the automatic single-field index.

## 22. Shareholdings from InfoCamere — `sister_partecipazioni` (Part B, added 2026-11)

> Numbered last for the same append-only reason as §17.

For a person of the "Ricerche Sister" view (§21), their current shares in companies (block PAR, "Assetti proprietari") from the Registro Imprese through InfoCamere AIWS, read as data (`DOMAIN_RULES.md` §16). Asked for by hand only: every AIWS call is paid on the Telemaco account.

**Collection `sister_partecipazioni`** — document id: the person id. **Absent** = nobody asked. Deleted with the person.

| Field | Type | Meaning |
|---|---|---|
| `ricerca` | map, nullable | The last lookup (`registroimprese/assettiproprietari/soci/ricerca/codicefiscale`): `at`, `by`, `esito` (`trovato` \| `nessun_risultato` — no shares, or the code is not on the register), `posizioni` (positions with the code holding at least one share; null when found but not countable), `id_richiesta` |
| `dati` | map, nullable | The last data (`registroimprese/assettiproprietari/partecipazioni/codicefiscale/xml`, online): `at`, `by`, `esito`, `partecipazioni` (below) |
| `in_corso` | map, nullable | `{ at, by }` — a reservation held during one paid call (2 minutes at most), so a double click cannot pay twice |

A **shareholding** is `{ impresa, codice_fiscale, quota, diritto, campi }`: the company's name and code, the share (percentage, else nominal value) and the right held, when recognised by field name, and `campi` — every scalar field InfoCamere sent for it, `{ etichetta, valore }`, labelled from the tag name (at most 60). The PAR layout is not published: the server logs its value-free outline on every answer, so the reading can be refined from the real thing.

## 23. Named groups — `gruppi` (Part B, added 2026-11)

> Numbered last for the same append-only reason as §17.

Named groups of people of the "Ricerche Sister" view (§21) or of procedures of the "Procedure concorsuali" view (§19), shared by every account holding that view (`DOMAIN_RULES.md` §17). An item may sit in any number of groups.

**Collection `gruppi`** — document id: auto.

| Field | Type | Meaning |
|---|---|---|
| `vista` | `sister` \| `procedure` | The view the group belongs to; each view reads and writes only its own |
| `nome` | string | As typed, trimmed, spaces squeezed, 1–80 characters |
| `nome_chiave` | string | `nome` lower-cased — unique within the view, checked inside the creating (or renaming) transaction |
| `membri` | array of ids | Person ids (`ps-…`) or procedure ids (`fc-…`, `op-…`), at most 2000 — enforced inside the transaction that changes them |
| `colore` | `blu` \| `azzurro` \| `verde` \| `giallo` \| `arancio` \| `rosa` \| `viola` \| `grigio` | Tints the members' rows. Absent on groups made before colours: a steady colour derived from the id |
| `aggiunti` | map: member id → timestamp | When each member was put in (again): a row takes the colour of the group its item joined last. Kept with `membri` in the same transaction; absent for members added before it existed |
| `creato_at` / `creato_by` | timestamp / user id | Creation |
| `modificato_at` / `modificato_by` | timestamp / user id, nullable | Last rename or change of members |

Deleting a person or a hand-entered procedure takes it out of every group of its view; a Fallco procedure no longer listed is left in place and filtered out of the answers. Deleting a group deletes nothing else. Group changes are not in the history (§12): a group is a working list, not a fact about the item. Read whole per view — a few dozen documents.

## 24. The weekly Slack digest — `slack_settimanale` (Part B, added 2026-12)

> Numbered last for the same append-only reason as §17.

One document per weekly Slack message (Immobili, Crediti) and week (`DOMAIN_RULES.md` §18): what an administrator took out, the approval that freezes the message, and whether it went out — so each message goes out once, and only as approved.

**Collection `slack_settimanale`** — document id: `<tipo>-<Friday the week starts>` (e.g. `immobili-2026-11-27`). No document = nothing touched yet: to approve, nothing taken out.

| Field | Type | Meaning |
|---|---|---|
| `tipo` | `immobili` \| `crediti` | Which message |
| `dal` / `al` | `YYYY-MM-DD` | The week, Friday to Thursday (Italian calendar) |
| `stato` | `da_approvare` \| `approvato` \| `in_invio` \| `inviato` \| `errore` | Waiting; approved; being posted (an `in_invio` older than 10 minutes — a process that died — may be taken over); posted; Slack refused (still approved, posted again at the next ask) |
| `esclusi` | list of listing ids | Lots the administrator took out; the next lot moves up in their place |
| `approvato` | map, nullable | `{ by, at, sezioni: { <section key>: { ids, altri } } }` — the message frozen at the approval: each section's lots in order, and how many of the week's lots it left out; `at` also bounds the days the text says it covers, for a week approved before its Thursday was over. Null until approved, and again after any change |
| `at` | timestamp, nullable | When the posting started or ended |
| `inviato_at` | timestamp, nullable | When it went out |
| `messaggi` | integer | Slack posts sent |
| `errore` | string, nullable | What went wrong, short |

Written in transactions by the digest module only (`POST /api/slack/digest` and the administrators' `/api/admin/slack/settimana/...`); each administrator action is also appended to `admin_events` as `slack_settimanale_changed` (`subject: slack/<id>`, `details: { azione, listing_id? }`).

**Retired: `slack_digest`** (2026-11 to 2026-12). One document per update of a scope digested daily (`<scope>-<update start, UTC, compact>`; `scope`, `started_at`, `stato`, `at`, `lotti`, `messaggi`, `errore`). Nothing writes or reads it any more; it stays as the record of what went out.
