# Domain Rules — the Read-Time Classification Contract

> Companion document to [`SPECIFICATIONS.md`](SPECIFICATIONS.md), expanding §5. Everything in this document is a **pure function of stored listing fields** (`DATA_MODEL.md` Part A §3.1): no rule reads anything else, no rule writes anything, and no classification is ever stored. The rules are implemented **once**, in `packages/shared/domain/`, as pure TypeScript functions with exhaustive unit tests (`TESTING.md` §2), and consumed by the server's snapshot builder. Changing a rule is a constant edit — effective on the next snapshot rebuild, with no migration and no re-scrape.

## 1. The three areas

Every listing belongs to exactly one **area**, decided by its stored `scope` field (never derived from asset codes):

| `scope` | Area (URL) | Clustered by |
|---|---|---|
| `immobili` | **Cluster Immobiliari** (`/aste/immobili`, real estate) | Geographic risk (§2) |
| `selezionate` | **Aste selezionate** (`/aste/selezionate`, real estate, added 2026-12) | Which rule keeps the lot (§2.1) |
| `corporate` | **Cluster Crediti** (`/aste/crediti`, credits & company shares) | Asset type (§3) |

Both real-estate areas get geography (drill-down by region and province), occupancy and OMI; only `immobili` has exclusions (§5) and automatic calendar assignment (§8). Each area is also a view a colleague must be granted (`DATA_MODEL.md` §9).

A fourth stored scope, `notarili` (added 2026-12), is **not an area**: the notices of the notaries' portal are the immobili area's third tab (§2.2). They have no URL of their own, no snapshot and no view to grant — whoever sees Cluster Immobiliari sees them. Nor is a fifth, `entimorali` (added 2026-12-18): entimorali.it's properties are the selezionate area's third group (§2.3) — whoever sees Aste selezionate sees them.

## 2. Real-estate clusters (by `regione`)

A real-estate listing is assigned to exactly one of five clusters by its `regione` value. Matching is exact against the region names as PVP labels them (the fixture set in `seed/` carries the canonical spellings).

| # | Name | Character | Regions |
|---|---|---|---|
| 1 | **Red Zone** — Core Tradizionale | High yield, high operational risk (organized-crime presence, very slow courts) | Campania, Sicilia, Calabria, Puglia |
| 2 | **Blue Chip Zone** — Cash Flow Generativi | High liquidity, fast absorption, silent economic infiltration | Lombardia, Lazio, Piemonte, Emilia-Romagna, Veneto, Toscana |
| 3 | **Green Zone** — Basso Rischio / Basso Rendimento | Low operational risk, defensible bureaucracy | Friuli-Venezia Giulia, Trentino-Alto Adige, Marche, Umbria, Abruzzo, Sardegna, Liguria |
| 4 | **Grey Zone** — Volumi Ridotti | Micro-markets, low liquidity, risk of capital lock-up | Molise, Basilicata, Valle d'Aosta |
| 5 | **Black Zone** — Non Geolocalizzati | Catch-all for listings PVP does not geolocate in its structured fields | (assigned by absence: `regione` is null **or** not one of the 20 recognized regions) |

The three geography fields are null together when PVP recorded only a free-text address (`DATA_MODEL.md` §3.1) — such listings land in the Black Zone by the absence rule. An unrecognized region spelling also lands in the Black Zone (defensive default), and the snapshot builder logs it: it means either a PVP labeling change or a constants gap.

## 2.1 «Aste selezionate» — two groups, plus Enti morali (added 2026-12)

Real-estate lots the extraction-category selection leaves out — esecuzioni, divisioni, liquidazioni controllate and every other rito not enabled (`DATA_MODEL.md` §7) — that the scraper keeps anyway because they pass one of two rules (pvp-scraper `DATA_MODEL.md` §3.7). The scraper decides which lots; the dashboard only splits them, by the same places:

| # | Group | Rule |
|---|---|---|
| 1 | **Grandi città** — da 200.000 € | Base price (`valore_richiesto`) **≥ 200.000 €** in the comune of Roma, Napoli, Torino, Bologna, Firenze, Venezia, Verona, Trento, Bolzano or Aosta, or anywhere in the province of **Milano** (Monza e della Brianza is a province of its own) |
| 2 | **Occupati** — da 400.000 €, tutta Italia | Everything else: base price **≥ 400.000 €**, anywhere, an item PVP marks «Occupato» and none «Occupato senza titolo». PVP has no «occupied with title»: «Occupato» also covers a home lived in by the debtor |

A third group, **Enti morali** (#3), is not a rule: it is entimorali.it's properties (§2.3).

A lot that passes both rules is a Grandi città lot. Places match by name as PVP writes them, ignoring case, spacing and the «/» alternatives («Bolzano/Bozen»); a town needs its province too, so a namesake elsewhere does not count. The places and thresholds live in `constants/luoghiTop.ts` — the scraper keeps its own copy (its `CONFIGURATION.md` §11): change both together. A lot in the selection is never here: the two real-estate areas never overlap, and a lot whose rito the admin enables moves to Immobili at the next update. No exclusions (§5) apply: esecuzioni are what the area is for. Every lot is in the Principali bucket (§4 — no FALL/NFAL rito reaches it).

## 2.2 «Avvisi notarili» — the immobili area's third tab (added 2026-12)

The notices for sale on the notaries' portal (avvisinotarili.notariato.it), stored by the scraper under the scope `notarili` (pvp-scraper `AVVISI_NOTARILI_SCRAPING.md`; `DATA_MODEL.md` §3.8). All of the portal's real-estate notices on sale, of three origins:

- **GAV** — the notaries' own notices: public bodies selling their property (ANBSC, INVIMIT, INPS, municipalities…), direct sales, and a few court sales (Tribunale di Firenze).
- **GAST / GAST_PUB** — court sales Notartel runs for the PVP: the same sale as the PVP listing `notarile.pvp_id`. Kept anyway, so the tab shows the portal whole; marked **«anche sul PVP»**.

Rules:

| | |
|---|---|
| Zone | The real-estate cluster of its `regione` (§2), Black Zone included — the same table as a PVP lot |
| Bucket | Always **Avvisi notarili** (`notarili`), the third tab of every immobili zone (§4) |
| Exclusions (§5) | Never: they are the PVP's category rules |
| Blocco (§6) | Never: a court sale here is the same lot as its PVP twin and would count twice. The link to the twin is `notarile.pvp_id` |
| «anche sul PVP» | `notarile.pvp_id` is set. The row also says whether that PVP sale is one of our lots (active or archived, immobili area): the detail then opens it |
| Calendar (§8) | Eligible like an immobili lot, except a court sale whose PVP twin is itself drawable — the same sale is studied once |
| Archive | Its own half of the immobili Archivio («Aste PVP | Avvisi notarili») |
| Repeated auctions (§14) | Like a PVP lot's (added 2026-12-16): a court sale's earlier auctions are its PVP sale's; a GAV notice's are the portal's expired notices of the same property, matched by the scraper (pvp-scraper `AVVISI_NOTARILI_SCRAPING.md` §7) — their ids are the notices' (`an-gav-58328`) and they link to the notaries' portal. The "Asta" chooser works on the tab and on the archive's half |
| Procedure view (§13), Slack digest (§18) | Not included: both are the PVP's |

A notice is otherwise a lot like any other: its scheda, OMI, rating, chat and calendar work on its string id (`an-gav-64894`, `an-gast-4627633`).

## 2.3 «Enti morali» — the selezionate area's third group (added 2026-12-18)

The properties religious and charitable bodies sell on entimorali.it, stored by the scraper under the scope `entimorali` (pvp-scraper `ENTI_MORALI_SCRAPING.md`; `DATA_MODEL.md` §3.9). Every property the site lists as on sale (about 30): private sales, not auctions — a **tender** («gara di offerte»: free offers by a deadline, the body judges the best) or a **fixed price** («compralo subito»). The site names neither the selling body nor anyone else.

Rules:

| | |
|---|---|
| Group | Always **Enti morali** (#3) of the selezionate area, whatever the region: one list for all Italy, no geographic drill-down and no tabs (bucket `entimorali`) |
| Exclusions (§5), blocco (§6) | Never: no rito, no procedure |
| Price | `valore_richiesto` is the site's **«prezzo di riferimento»**, an estimate, not a base price — the columns and the scheda say so; no price band other than by value, no auction marker |
| Dates | `data_vendita` is the offers' **deadline** (null for a fixed price). The site publishes no date of its own: the row's `data_pubblicazione` is the day we first saw it (`first_seen_at`, Italian calendar), shown as **«In elenco dal»** — the day of the first run for those already listed |
| State | From `ente_morale.stato` and the deadline: **Gara aperta** (a tender up to its deadline day), **Offerte chiuse** (past it, before the site says so), **Attesa esito**, **Compralo subito**; in the archive **Aggiudicato / Assegnato / Venduto**, or **Ritirato dal sito** when it disappeared unsold (`domain/entiMorali.ts`) |
| Same-session past sale (§11) | Never moved: past its deadline a property awaits the outcome, it is not sold |
| Archive | Its own half of the selezionate Archivio («Aste PVP | Enti morali»), entered when the site marks it sold or it disappears |
| Calendar (§8) | Not drawn (as the selezionate area's lots); an admin can still assign one by id |
| Repeated auctions (§14), procedure (§12), Procedure view (§13), Slack digest (§18) | Not included: all are the PVP's |

A property is otherwise a lot like any other: its scheda, OMI, rating, chat and groups work on its string id (`em-658`).

## 2.4 The street of a lot (added 2026-12-18)

Every real-estate row shows, under its comune, **the street where the property is**: the first street of the listing, with its house number when the listing has one, else the street alone (pvp-scraper `DATA_MODEL.md` §3.1.1 — the lot's street, else the first property's; when it has no number, a property on the same street lends its own; never the place of the sale). The scraper stores it as `indirizzo`; the server copies it into the row and the detail (`domain/indirizzo.ts`).

| | |
|---|---|
| Where | The **Comune · Indirizzo** column of Procedure principali, Fallimenti and Avvisi notarili (every zone, the archive included), of the aste selezionate's PVP groups and of the calendar; the scheda's «Indirizzo» row. Enti morali keep it in their **Tipo · Indirizzo** column. Credits: never |
| Fallbacks | A property of entimorali.it: its own `ente_morale.indirizzo`. A notarial notice stored before the field existed: `notarile.indirizzo`, until the next run rewrites it |
| Unknown | No second line under the comune (no «N/D»): every lot archived before 2026-12-18, and the ~2% of listings that write no street |
| Long streets | Cut with an ellipsis in the table; the whole street is on the cell's tooltip and in the scheda |
| Search | The free search matches it |

## 3. Credits & company-shares clusters (by `cod_tipo_categ_lotto`)

Three clusters, numbered locally within their area (UI §2.4):

| Area-local # | Name | Routed by |
|---|---|---|
| 1 | **Crediti** — Cessione di Crediti | `cod_tipo_categ_lotto == "CREDITI"` |
| 2 | **Partecipazioni** — Quote Societarie | `cod_tipo_categ_lotto == "QUOTA_SOCIETARIA"` |
| 3 | **Marchi e Brevetti** — Proprietà Intellettuale | `cod_tipo_categ_lotto == "MARCHI"` (and `BREVETTI`, via `cluster_corporate`) |

Since 2026-09 the scraper also stores credits and shares that tribunals file under mixed categories (`AZIONI_TITOLI`, the "Altra categoria" codes — e.g. an *azione revocatoria* for sale), classifying them from the description, and writes the result to `cluster_corporate` (`crediti` | `partecipazioni` | `marchi_brevetti`). Trademarks and patents come only from the portal's `MARCHI`/`BREVETTI` categories; litigation or shares filed there by mistake go to Crediti/Partecipazioni. When `cluster_corporate` is present it decides the cluster; otherwise (listings written before the field existed) routing falls back to the table above, with any other or null code going to **Crediti** as the defensive default. For both clusters the real value is often stated only in `descrizione` (hence the tables' Descrizione excerpt column, UI §4.1) and `valore_richiesto` is legitimately `0` for many credits — **zero is a value, not a gap**, and must sort and filter as such.

## 4. The bucket split: Procedure principali vs Fallimenti

Within every cluster (every area), PVP listings split into exactly two buckets by `cod_tipo_rito` — and in the immobili area the notaries' notices form a third, **Avvisi notarili**, whatever their rito (§2.2):

- **Fallimenti** — `cod_tipo_rito` ∈ { `FALL`, `NFAL` }: proceedings under the old bankruptcy law, kept visually distinct from the successor Liquidazione Giudiziale regime (UI §3.1).
- **Procedure principali** — everything else, including null/unknown rito codes.

## 5. Exclusion rules (real estate only)

Real-estate listings whose proceeding is an **ordinary real-estate enforcement** (pre- or post-Cartabia naming), **civil litigation**, **movable-goods enforcement**, or **tax-collection enforcement** are **excluded from every cluster and from automatic calendar assignment** (§8). They are not hidden data — they are counted, and the count is shown in the area header (§10). The rules never apply to the corporate scope.

**Rule:** a listing is excluded when `cod_tipo_rito` is in the exclusion set:

| Code | Label (Italian) | Excluded group |
|---|---|---|
| `EI80` | Esecuzione Immobiliare Post Legge 80 | Ordinary enforcement (pre-Cartabia) |
| `ESIM` | Esecuzione Immobiliari | Ordinary enforcement (pre-Cartabia) |
| `EICA` | Espropriazione Immobiliare (cartabia) | Ordinary enforcement (post-Cartabia) |
| `ESMO` | Esecuzioni Mobiliari Con Vendita | Movable enforcement |
| `EV80` | Esecuzioni Mobiliari Con Vendita Post Legge 80 | Movable enforcement |
| `EMCA` | Espropriazione Mobiliare (cartabia) | Movable enforcement |
| `ESECESATTIMM` | Esecuzioni Esattoriali Immobiliari | Tax-collection enforcement |
| `CONTCIV` | Contenzioso Civile | Civil litigation |

Null or unrecognized `cod_tipo_rito` is **never excluded** (the same fail-open posture as the scraper's category selection — an unknown code must never silently vanish from view). The set lives in one constants module in `packages/shared` beside the Appendix A catalog, deliberately easy to edit.

> **Verification note.** The stored `cod_tipo_registro` field partitions proceedings along the same lines and was the pilot's exclusion input; its concrete values are not documented here. The rito-code table above expresses the same intended partition through the documented catalog. During the first live-data phase (Execution Plan Phase 4's live smoke), compare the two signals on real data; if `cod_tipo_registro` distinguishes cases the rito set misses, record the observed values in this section and switch the implementation — the rule's *meaning* (the four excluded groups above) is the contract, the code set is its current encoding.

## 6. Blocco (grouped lots)

A **blocco** is the set of listings that are lots of one and the same court proceeding.

- **Grouping key:** the exact tuple (`tipo_procedura`, `tribunale`, `numero`, `anno`). A listing with **any** of the four fields null is **never grouped** — no partial-key matching, ever (false merges are worse than missed groups).
- **Counted area-wide:** the lot count spans the listing's whole area (a proceeding's lots can fall in different regions, hence different clusters), computed over **active** listings of the area. UI behaviours (badge, isolation, cross-cluster jump) are UI §4.4.
- The four key fields are load-bearing on the scraper side (`DATA_MODEL.md` §8) — the key definition here must never be "improved" unilaterally.

## 7. Price bands

Three bands over `valore_richiesto`, used by calendar diversification (§8) and available as a filter dimension:

| Band | Rule |
|---|---|
| **Bassa** | `valore_richiesto` < 100 000 |
| **Media** | 100 000 ≤ `valore_richiesto` ≤ 400 000, **or `valore_richiesto` is null** (unknown falls in the middle band) |
| **Alta** | `valore_richiesto` > 400 000 |

Note the asymmetry with sorting: for **sorting**, missing values are treated as lowest (UI §4.2); for **banding**, missing values fall in the middle. Both rules are deliberate and live side by side in the shared module.

## 8. Calendar diversification and eligibility

**Eligibility** (automatic assignment, UI §7.3): a listing is eligible when — `scope == "immobili"` (or `notarili`, unless its PVP twin is an active immobili lot — §2.2), `archived_at == null`, not excluded (§5), never completed (no `assignment_index` entry with `completed_at` set — a rating by anyone completes a listing permanently), and never previously assigned to anyone (no `assignment_index` entry at all). Corporate listings are never eligible automatically; the admin by-id path is their only calendar entry (UI §8.3).

**Diversification** (target N, default 18): the assigned set must spread across regions and price bands rather than run near-identical. Algorithm (deterministic given the pool and a shuffle seed):

1. Partition the eligible pool by (cluster, price band) — 5 clusters × 3 bands = up to 15 cells, many possibly empty.
2. Shuffle within each cell.
3. Draw round-robin across non-empty cells (cells ordered by cluster then band) until N listings are drawn or the pool is exhausted.
4. If the pool is smaller than N, assign the whole pool — a short day is correct, never padded.

Admin **random assignment** uses the same engine with the admin's chosen N (1–200), **adding** to the day's existing set without duplicating and never drawing ineligible listings.

## 9. OMI display rules

`omi_prices` is keyed per *(provincia, comune)* and its reference is **always residential** (`DATA_MODEL.md` §4). Display rules:

- **Province selected** (UI §3.3): the panel shows the document of the **province's capital comune** (the drill-down already knows the capitals present); the caption names the comune and OMI zone actually used, the `tipologia`/`stato`, the source (Agenzia delle Entrate — OMI) and `semestre`.
- **Capital municipality selected:** the same panel semantics, for that comune's document.
- **Workspace price context** (UI §4.5): the listing's own `comune` document when present, else its province capital's, with the caption naming which comune the figure belongs to.
- **No data:** a document with `error` set, or no document — the panel states plainly that OMI data is not available (UI §3.3); do not distinguish the two cases to the user.
- **Always caveat the reference class:** the caption must state the figure is a *residential* (`tipologia`) reference — next to a non-residential listing it is context, not a comparable.

## 10. Refresh-metadata mapping (UI §10.1)

The one place header figures come from mixed sources — fixed here so no implementer re-derives it differently:

| Header figure (per area) | Source |
|---|---|
| "Last fetched" moment | `meta/{scope}.last_success_at` (`meta/omi.fetched_at` + `semestre` for the OMI caption) |
| "Analyzed" | `meta/{scope}.total_stored` |
| "Total found" | `meta/{scope}.total_active` |
| "Avvisi notarili" (immobili only) | `meta/notarili.total_active` and `last_success_at` — the notices' own run |
| "Excluded by exclusion rules" (immobili only) | **Computed by the snapshot builder**: count of active immobili listings excluded per §5 — *not* a `meta` field, and distinct from the scraper's `excluded_by_selection` (which concerns the §7-Part-A category selection, not these read-time rules) |
| Never-fetched fallback | `meta` document absent → the UI's sensible-fallback state |

## 11. Same-session past-sale rule (UI §9.2)

A row moves to the session Archivio when `data_vendita < today` in the **viewer's** timezone (string comparison of `YYYY-MM-DD` against the client's local date — the dates are timezone-less by contract). A listing with `data_vendita == null` is **never** moved. This is client view state; nothing is written (`SPECIFICATIONS.md` §14).

## 12. Procedura concorsuale matching (`DATA_MODEL.md` §17)

A listing is joined to at most one `procedure_concorsuali` document, by the exact tuple `(tribunale key, numero, anno, register)` — never a fuzzy or partial match, same discipline as blocco grouping (§6).

**Register.** The source publishes two registers, numbered independently: `F` (fallimenti) and `LG` (liquidazioni giudiziali). A listing's register is read from the **start** of its `tipo_procedura`: `Fallimentare…`/`Fallimento…` → `F`, `Liquidazione giudiziale…` → `LG`, anything else → no register, never joined (a concordato, a liquidazione coatta or controllata, an esecuzione has no counterpart in the source, and must not borrow a procedure that merely shares its number). Prefix, not substring: "Liquidazione Volontaria - Giudiziale" is not a liquidazione giudiziale.

**Tribunale-key normalization** — applied identically to `listings.tribunale` and to `procedure_concorsuali.tribunale.nome` (the source collection already ships the normalized form as `tribunale.chiave`, computed by the scraper the same way; this function exists here so the **listing's own** raw `tribunale` string can be normalized to the same key before lookup):

1. Unicode-normalize and strip accents/diacritics/apostrophes (`Forlì` / `Forli'` → `FORLI`).
2. Strip a leading `"Tribunale di"` or `"Tribunale (ordinario) di"` (with or without the parenthesized word) prefix.
3. Uppercase; collapse whitespace/punctuation runs to a single space; trim.
4. Apply the override table below (dataset spelling → the *portale creditori* source's own abbreviated spelling), since PVP occasionally spells out a historical court merger in full where the source collection abbreviates it:

| PVP-side normalized form | Overridden to |
|---|---|
| `NAPOLI NORD IN AVERSA` | `NAPOLI NORD` |
| `VICENZA EX BASSANO DEL GRAPPA` | `VICENZA EX BASSANO` |
| `ASCOLI PICENO` | `ASCOLI P` |
| `REGGIO CALABRIA`, `REGGIO DI CALABRIA` | `REGGIO C` |
| `REGGIO EMILIA`, `REGGIO NELL EMILIA` | `REGGIO E` |
| `NOCERA INFERIORE` | `NOCERA I` |
| `VIBO VALENTIA` | `VIBO V` |
| `SANTA MARIA CAPUA VETERE`, `S MARIA CAPUA VETERE` | `SMCV` |

The last six rows (added 2026-11-05) are seats the source abbreviates while PVP spells them out; together they joined 248 auctions to procedures the source does list. `RAGUSA EX MODICA` is deliberately **not** mapped to `RAGUSA`: the former Modica seat numbers its own procedures, so the merged key would join other companies.

**Procedure number.** The listing's `numero` is compared without leading zeros when it is a plain number (`"08"` → `"8"`); the source never writes them. Composite numbers (`"29-1"`) are compared as they are.

**Match key construction:**

- Listing side: `tribunaleKey(listings.tribunale) + numeroKey(listings.numero) + listings.anno + register`; `null` (never attempted) if any part is missing.
- Procedure side: keyed by `procedure_concorsuali.tribunale.chiave + rg.numero_base + rg.anno + tipo_code` (already-normalized fields — no re-normalization needed on this side, `rg.numero_base` not `rg.numero`, per `DATA_MODEL.md` §17.1); a document whose `tipo_code` is neither `F` nor `LG` gets no key.

**Two display states, both non-error** (`DATA_MODEL.md` §17.2):

- **No match** — render nothing extra; this is the default outcome for most listings, not a state to caption or explain.
- **Match found, `scheda_letta_il` still null** — show the matched procedure's `nome`/`tipo_code`/`tribunale` and state that debtor details aren't collected yet; never show a `debitore` section with all-null fields as if it were populated.
- **Match found, `scheda_letta_il` set** — show the full `debitore` facts (ragione sociale, codice fiscale, città, indirizzo) alongside `tipo_procedura`, `professionista`, `giudice_delegato`.

**Table indicator:** every listing row carries a boolean, computed the same way (a match exists in the lookup map, regardless of whether its detail has been read yet) — a small presence indicator, not a data preview; the workspace detail panel is where the actual facts render.

## 13. The "Procedure concorsuali" view (`DATA_MODEL.md` §19)

**What is listed.** Every Fallco procedure the cache holds (§12's lookup set) whose register is `F` or `LG`, plus every procedure entered by hand. A Fallco record of unknown register is left out rather than guessed into a tab.

**Kind and tab.** `F` → fallimento, `LG` → liquidazione giudiziale; a hand entry carries its own kind (liquidazione giudiziale, concordato, fallimento). Tabs split like the auction clusters: **Fallimenti** holds fallimenti, **Procedure principali** everything else.

**Lots ("Vende qualcosa?" / "Vendeva qualcosa?").** A procedure's lots are the dashboard's own rows — active rows of every cluster of both areas ("vende"), and archived rows ("vendeva") — whose key matches the procedure's:

- the lot key is §12's listing-side key, extended with a third family for concordati: `tipo_procedura` starting with `concordato` or `nuovo concordato` → `C` ("Ricorso concordato minore" is a petition, not a concordato, and gets no key);
- a Fallco procedure's key is §12's procedure-side key (so the view and the listing badge always agree);
- a hand entry's key is `tribunaleKey(tribunale) + numero + anno + family-of-its-kind`, normalized the same way as a lot because both are typed by people.

Active lots are ordered by sale date, soonest first; archived ones latest first. On screen, an active lot whose sale date is already past is shown under "vendeva" — §11's same-session rule, applied with the viewer's date so the scheda and the lot's cluster never disagree.

**Removing a Fallco procedure (added 2026-12).** Only an administrator may, from its scheda («Rimuovi», confirmed). It leaves the view for everyone — table, scheda, CSV, groups, the link from its lots — and later imports do not bring it back, whether the portal sends the same record or the same procedure (§12's key) under a new id. Nothing else is lost: questionnaire, chat, history and reports stay stored. Administrators see «Procedure rimosse (N)» above the table when there are any: each with who removed it and when, and «Ripristina», which puts it back with all of that; groups have to be assigned again. Its lots keep their Fallco facts but are not offered «Crea in Procedure concorsuali». Entering it by hand from «Nuova procedura» remains possible; the Fallco one then cannot be put back by «Ripristina», or it would be listed twice — reconciling the hand entry (below) brings it back, and the removed list points there. A hand entry is still deleted («Elimina») by any account holding the view, and that is final.

**Duplicates.** A hand entry whose key equals a listed procedure's (Fallco or another hand entry) is refused, pointing at the existing one.

**Twins and reconciliation (added 2026-12-10).** A procedure can still end up listed twice: entered by hand while it was not on the view, then published from Fallco — the scraper publishes the Fallco record of every hand-entered fallimento and liquidazione giudiziale, auction or not. A hand entry and a Fallco procedure with the same key are **twins**: both rows carry «Doppione», each scheda points at the other, and administrators see «Da riconciliare con Fallco (N)» above the table. A Fallco twin an administrator removed counts too, for administrators only. «Riconcilia con Fallco», on the hand entry's scheda, administrators only and confirmed, leaves the Fallco procedure alone in the view, carrying everything done on the entry:

- **questionnaire** — an answer given on one side only is taken; where both sides answered differently, the hand entry's answer is kept and the field is named in the history. The *attivo* range moves as one answer; the registry status keeps the most recent check; evaluators are joined while work done stays yes;
- **reports** — the InfoCamere lookups and documents and the uploaded reports of both, files untouched; refused while a lookup or a PDF is under way;
- **chat** — messages and read marks move into the Fallco procedure's thread, participants joined; unread counts change only where the two threads' read marks differ (the earlier mark is kept, so nothing unread is hidden);
- **groups** — the entry's memberships become the Fallco procedure's;
- **codice fiscale** — a code typed on the entry that differs from Fallco's, and is one a lookup can use, becomes the correction (next paragraph), unless one exists;
- **history** — never rewritten: the Fallco procedure's history also shows the entry's events, and records the reconciliation with the entry's name.

A removed Fallco twin is restored by the reconciliation. The entry is deleted last, so a reconciliation cut short is finished by pressing again; it cannot be undone. An old link to the entry says where it went.

**Correcting a Fallco procedure's codice fiscale (added 2026-12-10).** Fallco sometimes has no code (the detail page not read yet, or blank on the portal) or a wrong one. Any account holding the view may correct it from the scheda: 11 digits (a company) or 16 letters and digits (a person), spaces dropped, upper-cased; empty, or Fallco's own code, goes back to Fallco's. The import never touches the correction. The corrected code is the one the table, the CSV, the InfoCamere lookup (§15) and the lot's procedure panel use; the scheda shows it as corrected, with Fallco's beside it, and the Fallco panel keeps Fallco's. The history records that the code changed, never the code. Nothing else of a Fallco procedure is editable.

**From a lot to its procedure (added 2026-11).** The lot's scheda, in the immobili and crediti clusters alike, shows the procedure the same key links it to, for an account holding the `procedure` view: its name, kind, number, court and verdict, and «Apri la scheda della procedura» to its scheda in the view (the way back is the lot's link in "Vende qualcosa?"). When no listed procedure has the lot, but the lot names one — a fallimento, a liquidazione giudiziale or a concordato, with court, number and a four-digit year — the scheda offers «Crea in Procedure concorsuali»: the entry form filled in from the lot (kind from the family, court, number and year as the lot writes them, so the new entry's key is the lot's; name and code from the Fallco facts when there are any), the operator adds the name, and the new procedure's scheda opens. An esecuzione, or a lot missing a part, shows nothing. Should a Fallco procedure and a hand entry share a key, the lot opens the Fallco one.

**Status on the court registry (read by hand).** The procedure's status (aperta / chiusa / non trovata, with the closing date when shown) comes from the Ministry's *Consultazione pubblica dei registri* (`servizipst.giustizia.it/PST/it/pst_2_6_1.wp`, registro «Procedure Concorsuali», search by «Ruolo generale»). That page requires a CAPTCHA for every search, and the Ministry's web services need a ReGIndE certificate or an accredited Punto di Accesso — so the application never queries it. The scheda guides the operator there (court as the PST names it, «Tribunale Ordinario - <città>»; number and year to copy) and records what they read; the server stamps who checked and when, and every save — a confirmation of the same status too — goes in the history.

## 14. Repeated auctions (`DATA_MODEL.md` §3.1 `aste_precedenti`)

A lot that goes unsold is put up again, usually cheaper; the portal publishes each attempt as an unrelated sale. The scraper ties them together and stores, on each listing, its earlier auctions oldest first. The dashboard reads that list as follows:

- **Attempt number** (`esperimento`): `1 +` the earlier auctions whose outcome is not `SOSPE`. A suspended auction was postponed, not held; an auction with no recorded outcome (older ones) counts. A listing without the field is a first auction.
- **Cut** (`ribasso`): `1 − valore_richiesto / ` the **first** auction's `valore_richiesto`, as a fraction; `null` without earlier auctions or when either price is missing or zero (credits are often at 0). Under half a percent either way reads as no cut.
- **How an auction ended** (`statoEsito`), from `cod_esito` and whether the lot came back to auction afterwards (`riproposto`: some listing, active or archived, names this sale among its earlier auctions):
  - `AGGIU` and not re-auctioned → **Venduto** — the only state that means the lot was sold;
  - `AGGIU` and re-auctioned → **Aggiudicata, poi riproposta** — the buyer did not complete;
  - `ASDES` → **Deserta**; `SOSPE` → **Sospesa**; any other code is shown raw; no code → nothing (outcome not published).
  An earlier auction in a listing's history is re-auctioned by definition, so an award there always reads "Aggiudicata, poi riproposta".
- **Table.** Under the price: "3ª asta · −44%" from the 2nd attempt on (no marker on a first auction); on an archived row, how that auction ended instead.
- **Filters.** The cluster tables' "Asta" chooser keeps rows whose attempt number is at least 2, 3 or 4 (URL `asta`). The Archivio's "Esito" chooser keeps one of the states above, or "Senza esito" (URL `esito`: `venduto`, `riproposta`, `deserta`, `sospesa`, `nd`). The Archivio also has the "Asta" chooser, so "sold at the 3rd auction or later" is `esito=venduto&asta=3`.
- **Scheda.** Under the price facts: the summary line, then each earlier auction (date linking to its own notice on the portal — the PVP for a sale, the notaries' portal for a notarial notice's earlier notice, `an-gav-…` — base, minimum offer, outcome) and finally this one. Nothing is shown for a first auction.
- **Notarial notices** (§2.2) follow the same rules. A Florence court's notice often keeps its base from one attempt to the next and lowers the minimum offer: the cut (base to base) can then read 0% while each attempt's minimum offer, in the scheda, shows the fall.
- **Procedure concorsuali view.** Each lot of a procedure carries the same mark as its row: the attempt on lots on sale, how it ended on archived ones.

The rule is deliberately not "25% per attempt": art. 591 c.p.c. allows *up to* a quarter, and insolvency sales follow their own programme — in the data a cut of 20% is common and 10–15% frequent. The attempt number comes from the portal's history, never from the price.

## 15. The curator's report from InfoCamere (`DATA_MODEL.md` §20)

**What is fetched.** The newest act with code `A15` ("Altro documento", configurable) that the procedure's debtor filed with the Registro Imprese — where curators and liquidators file their reports. Newest = latest filing date, then latest act date.

**How the company is found.** By the procedure's codice fiscale (11 digits for a company, 16 characters for a person) — for a Fallco procedure, the one corrected by hand when there is one (§13); failing that, a Fallco procedure's partita IVA. Neither → the lookup is not offered (the scheda says what is missing).

**Two paid steps, each confirmed.** The lookup (one AIWS act search) shows the act and its filing date; only then may the operator buy the PDF (one AIWS document). The document request carries the lookup's id, so a purchase within 150 seconds of the lookup gets the lookup discounted. InfoCamere prepares the PDF asynchronously — minutes to a day; the scheda shows it as "in preparazione" and the server stores it as soon as it is ready (an AIWS batch lives about two weeks; past that the request is marked failed and can be repeated).

**Never paid twice.** A PDF already bought (or on its way) is never asked for again; a lookup repeated within 60 seconds answers with the previous one; a reservation stops two overlapping paid calls on the same procedure.

**Uploaded by hand.** An operator may add a report they obtained elsewhere (the procedure's PEC, the curator, Fallco): a PDF (checked by content) with the report's date, not in the future. It joins the same list, newest report first; uploaded ones can be removed (after a confirmation, recorded in the history).

**File names.** Every report, opened or saved, is named `relazione_<procedure name>_<report date>.pdf` — accents dropped, characters a file system refuses removed, spaces as underscores, date `AAAA-MM-GG` so files sort by date. For InfoCamere reports the date is the act's own, else its filing date.

**Who.** Every account with the `procedure` view; the history records each lookup, request and arrival.

**Privacy.** The PDF is served only through the API to a signed-in account with the view — no public or signed link. Logs carry AIWS paths and statuses, never the tax code, the credentials or the act's values; an unrecognised answer is logged as its value-free outline.

## 16. Ricerche Sister (`DATA_MODEL.md` §21)

**What is searched.** The properties the cadastre lists under a natural person's codice fiscale, on SISTER (the Agenzia delle Entrate's portal), through our fork of visura-api logged in with the convention holder's own SISTER credentials. Searches are free under the convention.

**One click, the whole search.** «Cerca immobili» (and inserting a person, when the service is on) runs the nationwide lookup — who the code belongs to, and how many buildings (F) and plots of land (T) in which provinces — then fetches every province and register it found, one after the other, with the progress shown province by province. Each step is its own awaited request (Cloud Run truncates work left after a response); the page drives the sequence. Leaving the page stops it: the provinces not reached stay «da cercare» and «Continua ricerca» picks up from there. A failed province is kept as failed (its earlier properties stay) and can be retried; the search goes on with the next province unless the service itself is the problem (unreachable, login refused, session busy).

**One session.** SISTER allows one session per user: the service holds one, logs out after 10 minutes without searches, and two searches of the same person never overlap (a reservation). An operator logging into SISTER by hand while the service holds the session will see one of the two sessions closed.

**What the debtor owns, at a glance.** The purpose is a creditor's: what a debtor owns that a credit could reach. The scheda opens the properties with a summary per kind — abitazioni (A, except A/10), uffici (A/10), negozi (C/1), box e posti auto (C/6, C/7), magazzini e cantine (C/2), capannoni e attività (D, C/3), in costruzione o ruderi (F), altri fabbricati, terreni — and every building category carries its meaning next to the code (`constants/catasto.ts`: "A/2 · Abitazione civile"). The ownership share («Proprietà per 1/2») is the second column, right after the kind.

**Shareholdings, when asked.** Below the properties, and from a button at the top of the scheda, the person's shares in companies from the Registro Imprese (InfoCamere, "Assetti proprietari"), shown as data: for each, the company, its code, the share and the right held, and every other field InfoCamere sends. A possibility, never automatic — unlike the SISTER search, inserting a person asks InfoCamere nothing. Two paid steps, each confirmed: the lookup by codice fiscale says whether the code holds shares anywhere — "nothing found" (no shares, or the code not on the register) is shown as the answer; only then may the operator ask for the data, which the scheda keeps. Never paid twice: the same call repeated within 60 seconds answers with the last one, a reservation stops overlapping paid calls.

**Many at once, from a file.** «Carica file» takes a CSV of people — codice fiscale, portfolio of credits, «S»/«N» for the shareholdings — as Excel writes it («;» or «,», a BOM, quoted cells, an optional header in any column order; Windows-1252 accents survive). The file is read in the page and shown before anything is sent: how many people, how many with «S» and so the most paid InfoCamere calls that can follow (two each), every row that cannot go in and why (wrong code, no portfolio, S/N unreadable, a code repeated, beyond 200). The operator's click on «Inserisci e cerca» is the confirmation. A code already in the list keeps its portfolio. Then the page works through the people one after the other — the SISTER search when not complete, then, for an «S» row, the InfoCamere lookup and, if it found something, the data — with the progress on top. The page must stay open; leaving it, or «Interrompi» (the person in progress finishes), stops the run, and «Completa le ricerche (N)» picks up whatever is left: searches not complete, shareholdings asked for and not there. The SISTER service down stops the run; InfoCamere refusing for credit, credentials or enablement skips InfoCamere for the rest and goes on with SISTER. The list carries the shareholdings flag: «N società», «Trovate», «Nessuna», «Da cercare», or «—» when not asked.

**Who.** Every account with the `sister` view. No reason is asked; the portfolio of credits is (required, free text, the pratiche's names suggested). The history records each insertion, portfolio change, search and deletion.

**Privacy.** The codice fiscale is personal data: never in a URL (the person's id is generated; the list's text search is kept out of the address), never in a log (the service masks it, the dashboard logs paths and statuses only), never in the history's details. A person can be deleted with what was found.

**Source.** Shown in the scheda: data from the Agenzia delle Entrate's cadastre (SISTER), through visura-api (AGPL-3.0, whose source is offered to the users of the service).

## 17. Named groups and CSV downloads (`DATA_MODEL.md` §23)

**Groups.** In «Ricerche Sister» and in «Procedure concorsuali» the operator ticks rows in the table and puts them in a named group — an existing one or a new one named on the spot. An item may sit in several groups; a group belongs to its view and is shared by everyone holding it. A name is unique within the view, ignoring case and spacing. The «Gruppo» filter shows one group only (its id goes in the address, never a codice fiscale); with a group shown, it can be downloaded, renamed or deleted, and ticked rows can be taken out of it. Deleting a group deletes nothing else; deleting a person or a procedure takes it out of its groups. The scheda lists the groups the item is in.

**Colours.** Every group has one of eight colours (blu, azzurro, verde, giallo, arancio, rosa, viola, grigio — shades in the theme, light and dark). A new group is offered a colour no other group of the view uses; «Colore», beside «Rinomina», changes it. A member's row takes its group's colour as background; in «Procedure concorsuali» the stripe on the left stays the verdict's. An item in several groups takes the colour of the group it was put in last. The table shows each item's groups with their colour dot: a «Gruppi» column in «Ricerche Sister», under the procedure's name in «Procedure concorsuali» (a column would push that table past the screen).

**CSV downloads.** One row per item (one per property for a person's scheda, below), for Italian Excel: «;» between cells, a BOM, CRLF line ends, decimal comma, dates as gg/mm/aaaa, Sì/No. Three ways: a whole group («Scarica CSV del gruppo»), the rows ticked («Scarica CSV»), one item from its scheda. The file is named `persone_…`, `procedure_…`, `persona_…` or `procedura_…` with the group's or the item's name and today's date — never a codice fiscale.

- **People, from the table** (a group, the rows ticked) — codice fiscale, nominativo, portfolio, groups, buildings and plots found, shareholdings flag, search state, last search and who ran it, insertion date. A summary: no properties.
- **A person, from the scheda** («Scarica scheda (CSV)») — one row per property: the person (codice fiscale, surname, name, birth date and place, portfolio) on every row, then the province (name and code), the municipality and its code, building or land, title and share, sezione, foglio, particella, subalterno, category or quality with its meaning, class, consistency, surface, the rent or the two land incomes in euros, address, partita, and the date the province was fetched. Provinces by code, buildings before land, municipalities in alphabetical order. Where the search is not complete the file says so in «Note», on a row of its own: a person never searched, one SISTER finds nothing for, a province not fetched yet, failed, or that returned nothing.
- **A procedure** — number and year, court, name, codice fiscale, kind, source, groups, verdict, the curator's report, lots on sale and sold (counts), every questionnaire answer (amounts in euros), who evaluated it, the registry status with its closing date and who checked it when. No lots.

Codes are kept as written: a partita IVA with a leading zero, a number like «29-1» that Excel would read as a date, are written as `="…"`, which Excel shows as text. A cell starting with «=», «+», «-» or «@» is prefixed with «'» so that Excel never runs a name or a note as a formula.

## 18. The weekly Slack digest (`DATA_MODEL.md` §24; daily until 2026-12)

**The week.** Friday to Thursday, Italian time. A message is made of the lots **first seen** that week (`first_seen_at` from Friday 00:00 to Thursday 24:00) that are still on sale; lots first seen on a Friday belong to the next week.

**Two messages.**
- **Immobili** — no zones (owner's call, 2026-12-02): two groups, each made of the lots of **both** real-estate areas and of every kind of procedure — fallimenti, liquidazioni and concordati of Cluster Immobiliari as much as the aste selezionate:
  - **Grandi città** — the **10** most valuable from **200.000 €** in the places of §2.1 (Milano with its province, and the ten capitals as towns);
  - **Occupati** — the **10** most valuable of the others from **400.000 €**, anywhere, occupied: an asta selezionata outside the places (the scraper kept it by this rule), or an Immobili lot whose occupancy is «Occupato» — not «Occupato senza titolo», nor «Parzialmente occupato», which the dashboard cannot tell apart once summarized (§2.1).
  Every lot's line shows its occupancy. There is no ⭐ any more.
- **Crediti** — the **10** most valuable of each cluster (Crediti, Partecipazioni, Marchi e Brevetti).
- A section with more lots than it shows ends with «… e altri N nella dashboard»; a section with nothing is left out; a week with nothing says so in one line.

**Approval.** From Friday an administrator sees, in `/admin/slack`, each message exactly as it would go out — lot by lot, and its Slack text. They can take a lot out (the next one moves up in its place) and put it back; then they **approve** each message on its own. Approving freezes the message: what goes out is what was approved, minus lots withdrawn since. Any change after the approval withdraws it. **Without an approval the message does not go out.** From Friday until it is approved, the administrators' landing page says so.

**When.** **Monday at 09:00**: the scraper's machine asks the dashboard (`pvp-scraper slack-digest`, a LaunchAgent; retried for hours if the network is not back yet), and the dashboard posts the approved messages of the week, each once. Never before Monday 09:00. A message approved after that goes out at the approval itself; one Slack refused stays approved, is posted again at the next ask, and shows «Invia ora» to the administrator, as does an approved message whose Monday call never came (the Mac was off). Once posted — or while being posted — a message no longer changes. **Early, by hand.** The administrator may also open the week still running (its lots so far), approve it and post it with «Invia ora» before it ends (first used 2026-12-02); the text then says the days it covers («dal 27/11 al 02/12»). Its Monday call finds it already sent, so the lots first seen in its remaining days go in no message. An approved closed week, too, may be posted by hand before Monday.

**Each lot.** What it is (an emoji for the kind of property, or the cluster's), where (town, and province when different), value, sale date — with which attempt it is and the cut since the first auction when it already went unsold («📅 3ª asta 15/01/2027 (−27% dalla prima)», §14); for real estate, the occupancy; which procedure sells it — «Vende un fallimento», «Vende una liquidazione giudiziale», «Vende un concordato», else the procedure as PVP writes it — with court and number; then «Apri nell'app» (the lot's scheda) and «Annuncio PVP». A blank line between lots, two before a section. A message too long for one Slack post (≈3.500 characters) goes out as several, never splitting a lot.

**Who is trusted.** The posting request carries a Google identity token of the scraper's service account; nothing else is accepted. The preview and the approval are administrators' only. The webhook of the channel is a secret on the server only.

## Appendix A (informative) — Procedural-category catalog

The full rito-code catalog observed on real-estate listings, with the four-group presentation the admin panel renders as grouped checkboxes (UI §8.2). The **default selection** — in effect when `settings/extraction_categories` is absent — is the "base" insolvency set:

`ASP, COPR, CP, LCAM, LCA, LG, LIQUVOLGIU, NUCP, FALL, NFAL`

| Code | Label (Italian) | Group |
|---|---|---|
| ASP | Amministrazione Straordinaria Prodi Bis (cci) | Procedure concorsuali |
| CM | Concordato Minore (cci) | Procedure concorsuali |
| COPR | Concordato Preventivo | Procedure concorsuali |
| CP | Concordato Preventivo Omologato (cci) | Procedure concorsuali |
| CSCI | Concordato Semplificato (cci) | Procedure concorsuali |
| LCAM | Liquidazione Coatta Amministrativa | Procedure concorsuali |
| LCA | Liquidazione Coatta Amministrativa (cci) | Procedure concorsuali |
| LC | Liquidazione Controllata (cci) | Procedure concorsuali |
| LDPD | Liquidazione del Patrimonio del Debitore | Procedure concorsuali |
| LG | Liquidazione Giudiziale (cci) | Procedure concorsuali |
| NUCP | Nuovo Concordato Preventivo | Procedure concorsuali |
| PDCC | Piano del Consumatore | Procedure concorsuali |
| PRO | Piano di Ristrutturazione Omologato (cci) | Procedure concorsuali |
| RD | Ristrutturazione dei Debiti (cci) | Procedure concorsuali |
| FALL | Fallimentare | Procedure concorsuali |
| NFAL | Fallimentare (nuovo rito) | Procedure concorsuali |
| ADCC | Accordo di Composizione della Crisi | Procedure concorsuali |
| PU09 | Ricorso Concordato Minore | Procedure concorsuali |
| PU02 | Ricorso Fissazione Termine per Deposito Proposta o Accordi | Procedure concorsuali |
| PU10 | Ricorso Liquidazione Controllata | Procedure concorsuali |
| PU03 | Ricorso per Ammissione Concordato Preventivo | Procedure concorsuali |
| PU05 | Ricorso per la Dichiarazione Stato Insolvenza (lca) | Procedure concorsuali |
| PU01 | Ricorso per Liquidazione Giudiziale | Procedure concorsuali |
| PU11 | Ricorso per Omologazione Piano di Ristrutturazione | Procedure concorsuali |
| PU08 | Ricorso Ristrutturazione Debiti del Consumatore | Procedure concorsuali |
| LIQUVOLGIU | Liquidazione Volontaria - Giudiziale | Liquidazione volontaria e volontaria giurisdizione |
| VOLGIU | Volontaria Giurisdizione | Liquidazione volontaria e volontaria giurisdizione |
| EI80 | Esecuzione Immobiliare Post Legge 80 | Esecuzioni |
| ESIM | Esecuzione Immobiliari | Esecuzioni |
| EICA | Espropriazione Immobiliare (cartabia) | Esecuzioni |
| ESMO | Esecuzioni Mobiliari Con Vendita | Esecuzioni |
| EV80 | Esecuzioni Mobiliari Con Vendita Post Legge 80 | Esecuzioni |
| EMCA | Espropriazione Mobiliare (cartabia) | Esecuzioni |
| ESECESATTIMM | Esecuzioni Esattoriali Immobiliari | Esecuzioni |
| CONTCIV | Contenzioso Civile | Contenzioso civile |

A code missing from this table is handled fail-open by the scraper (always stored) and by this project (never excluded, shown in *Procedure principali*); the admin panel lists unknown observed codes in a fifth "unrecognized" group, checked and non-uncheckable, so the fail-open posture is visible rather than silent.
