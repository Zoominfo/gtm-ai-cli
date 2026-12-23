---
name: gtm-ai-cli
description: This skill should be used when searching for or enriching companies and contacts, mapping a company's corporate hierarchy (parents, subsidiaries, acquisitions), surfacing buyer intent signals, fetching real-time business events (scoops) or company news, browsing engagement history (meetings, emails) or asking conversation-intelligence questions, reading or updating GTM context (offerings, ICPs, personas, competitors), looking up reference values (industries, metros, intent topics, tech products), cleaning, segmenting, or scoring the user's own records with Data Quality, sending records to a connected system with exports, or doing any ZoomInfo / GTM data lookup from the terminal. Activates when the user asks to "find companies", "search contacts", "enrich a contact", "find lookalike companies", "who owns this company / show its subsidiaries", "research a company / person", "get intent signals", "find scoops", "fetch company news", "what's happening at this account", "what did they say on the call", "show our GTM context", "look up industry codes", "clean / normalize these emails or phone numbers", "score / segment these leads", "export these accounts to our CRM", or any task involving ZoomInfo data lookup from the terminal.
version: 0.4.0
---

# GTM AI CLI Skill

Use the `gtm` CLI to drive ZoomInfo's GTM AI MCP from the terminal: search and enrich companies and contacts, map corporate hierarchies, surface intent signals, find real-time business events (scoops), pull per-company signals (intent + news + scoops), browse engagements and ask conversation-intelligence questions, read/update your organization's GTM context, look up reference values, clean, segment, and score your own records (Data Quality), and send records to connected systems (exports). Output defaults to JSON for `jq` piping; use `-f, --format` to switch to `jsonl`, `csv`, `yaml`, or `table`.

## Authentication

Before running any command, confirm the user is authenticated:

```bash
gtm auth whoami
```

If not logged in:

```bash
gtm auth login
```

To force a fresh OAuth registration (rare — only needed if the saved client_id is stale):

```bash
rm ~/.config/gtm-ai/client_id ~/.config/gtm-ai/credentials
gtm auth login
```

## The `lookup` workflow — read this first

Search filters only accept the values `lookup` returns. Depending on the filter, ZoomInfo either rejects a free-text value with an error or drops that filter from the search and the CLI prints a `Warning:` to stderr — so an unmatched `--industry` returns every company the other filters allow. **Always look up the canonical ID first**, then pass it to the search filters. Treat `gtm lookup` as a required first step for any filtered search.

```bash
# Industries containing "software"
gtm lookup --field industries --fuzzy software -f table

# Management levels (canonical names: Board Member, C Level Exec, VP Level Exec, Director, Manager, Non Manager)
gtm lookup --field management-levels -f table

# Intent topics
gtm lookup --field intent-topics --fuzzy cloud -f table

# Tech products require TWO lookups: vendor first, then products under that vendor
gtm lookup --field tech-vendors --fuzzy hubspot
gtm lookup --field tech-products --vendor "HubSpot, Inc"

# Metro regions (US + Canada only)
gtm lookup --field metro-regions --fuzzy "san francisco"
```

Valid `--field` values: `industries`, `metro-regions`, `states`, `countries`, `continents`, `management-levels`, `departments`, `job-functions`, `employee-count`, `revenue-ranges`, `funding-round-types`, `company-types`, `company-rankings`, `intent-topics`, `scoop-topics`, `scoop-types`, `scoop-departments`, `news-categories`, `naics-codes`, `sic-codes`, `tech-vendors`, `tech-products`, `tech-categories`, `tech-skills`, `hashtags`, `buying-groups`, `board-members`, `years-of-experience`, `sub-unit-types`, `job-titles`.

The response is keyed by field name: `.<fieldName>.data[]` where each entry is `{ attributes: { name }, id, type }`. Pass the `id` value (not `attributes.name`) into search filters.

## Commands

### Companies

**Search.** Requires at least one filter.

```bash
gtm companies search --name "ZoomInfo"
gtm companies search --industry software --metro "CA - San Francisco" --employees "100to249,250to499"
gtm companies search --type public --country "United States" --revenue-min 1000000 --sort -revenue --page-size 10
gtm companies search --tech "<tech_product_id>" --metro "MA - Boston"
gtm companies search --industry software --recent-funding-round "Series A,Series B"
gtm companies search --naics "541511,541512"
```

Common filters: `--name`, `--domain`, `--industry` (lookup `id` values, e.g. `software.health`), `--metro`, `--state`, `--country`, `--continent`, `--zip`, `--zip-radius` (10|25|50|100|250 miles), `--employees`, `--employees-min`/`-max`, `--revenue`, `--revenue-min`/`-max`, `--type`, `--ticker`, `--tech`, `--naics`, `--sic`, `--recent-funding-round` / `--any-funding-round` (lookup `funding-round-types`; pass one, not both), `--sort`, `--page`, `--page-size`. Run with no flags to see the full list and a guidance error.

**Enrich.** Provide any identifier (most accurate: `--id`).

```bash
gtm companies enrich --id 344589814
gtm companies enrich --domain stripe.com
gtm companies enrich --name "Stripe"
gtm companies enrich --ticker NVDA
gtm companies enrich --domain stripe.com --fields name description website revenue employeeCount industries

# Bulk: up to 10 via --file (JSON array of identifier objects)
gtm companies enrich --file ./companies.json
```

The `--fields` flag controls which fields the MCP returns. Valid values (subset): `name`, `description`, `website`, `phone`, `street`, `city`, `state`, `country`, `revenue`, `revenueRange`, `employeeCount`, `employeeRange`, `industries`, `primaryIndustry`, `companyFunding`, `recentFundingAmount`, `recentFundingDate`, `totalFundingAmount`, `foundedYear`, `socialMediaUrls`, `ultimateParentName`, `parentName`. Omit `--fields` to get the defaults (`name`, `description`, `city`, `state`, `country`, `revenue`, `industries`).

**Find similar companies** (ML-ranked look-alikes — useful for territory planning, lookalike prospecting):

```bash
gtm companies similar --id 344589814
gtm companies similar --name "Stripe"   # less accurate; the server resolves a best-match company first
gtm companies similar --id 344589814 --same-industry --same-country --page-size 50
```

Narrowing flags: `--same-industry`, `--same-country`, `--same-revenue-range`, `--same-employee-range`. `--page-size` defaults to 25 (max 100).

**Corporate hierarchy** (parents, subsidiaries, acquisitions, office locations). Uses one credit per returned record; a `NoMatch` is free.

```bash
gtm companies hierarchy --id 344589814
gtm companies hierarchy --name "Stripe" --website https://stripe.com
gtm companies hierarchy --id 344589814 -f table                  # indented tree, one grid per company
gtm companies hierarchy --id 344589814 --no-locations -f table   # companies only
gtm companies hierarchy --id 344589814 --fields companyId parentage familyTree

# Bulk: up to 25 via --file ([{ "id": 344589814 }, { "name": "Stripe" }])
gtm companies hierarchy --file ./companies.json
```

Identifiers are `--id` (most accurate), `--name`, and `--website` only. `--fields` takes `companyId`, `parentage` (closest parent first, ending at the ultimate parent), and `familyTree` (default `companyId familyTree`). Large trees are mostly office locations (Alphabet's is ~2,000 locations to ~260 companies), so pass `--no-locations` unless locations are the point; it applies to every output format. Only location nodes carry a `subUnitTypeInfo.typeDescription`; company nodes have just a numeric `typeId`, so the table's Relationship column is blank for them.

### Contacts

**Search.** Requires at least one filter.

```bash
gtm contacts search --first-name Henry --last-name Schuck
gtm contacts search --job-title "CFO OR VP Finance OR Treasurer" --employees "1000to4999,5000to9999"
gtm contacts search --management-level "C Level Exec,VP Level Exec" --company-id 344589814
gtm contacts search --management-level Manager --department "Engineering & Technical" --industry software --metro "CA - San Francisco" --required email,phone
gtm contacts search --management-level "VP Level Exec" --department Sales --accuracy-min 90
```

Common filters: `--first-name`, `--last-name`, `--full-name`, `--email`, `--job-title` (free-text OR queries OK), `--exact-job-title`, `--management-level` (canonical names only — use lookup), `--department`, `--job-function`, `--company-id`, `--company-name`, `--company-domain`, `--industry` (lookup `id` values, e.g. `software.health`), `--metro`, `--state`, `--country`, `--zip`, `--zip-radius` (10|25|50|100|250 miles), `--location-type`, `--employees`, `--employees-min`/`-max`, `--revenue`, `--revenue-min`/`-max`, `--tech`, `--accuracy-min`/`-max` (70-99), `--required` (subset of `email,phone,directPhone,mobilePhone,personalEmail`), `--sort`, `--page`, `--page-size`.

**`--location-type` matters for any geographic list build** — it scopes the location filters to where the *person* is vs. where the company *HQ* is: `Person` | `HQ` | `PersonOrHQ` | `PersonAndHQ` | `PersonThenHQ`. Requires at least one location filter. E.g. Boston *residents* vs. Boston-*HQ* companies:

```bash
gtm contacts search --job-title "CFO" --metro "MA - Boston" --location-type Person
```

**Enrich.** Valid identifier combinations:

```bash
gtm contacts enrich --id 1260398587                                      # most accurate
gtm contacts enrich --email henry@zoominfo.com
gtm contacts enrich --phone 555-303-1234
gtm contacts enrich --first-name Henry --last-name Schuck --company "ZoomInfo"
gtm contacts enrich --full-name "Henry Schuck" --company-id 344589814
gtm contacts enrich --email jane@acme.com --fields phone jobTitle managementLevel email

# Bulk: up to 10 via --file
gtm contacts enrich --file ./contacts.json
```

Returns business-verified data only (corporate emails / business phones). The `--fields` flag is a comma-separated list. Default returns: `firstName`, `lastName`, `email`, `companyId`, `companyName`.

**Similar contacts** (people who look like a reference person):

```bash
gtm contacts similar --person-id 1260398587
gtm contacts similar --person-id 1260398587 --company-id 239305146   # similar contacts within Salesforce
```

**Recommended contacts** at a target company, based on your account's interaction history:

```bash
gtm contacts recommended --company-id 344589814 --use-case PROSPECTING
gtm contacts recommended --company-id 344589814 --use-case DEAL_ACCELERATION
gtm contacts recommended --company-id 344589814 --use-case RENEWAL_AND_GROWTH
```

Use-case picker:
- `PROSPECTING` (default) — cold-start friendly; based on people the user has viewed/copied/exported on the ZoomInfo platform
- `DEAL_ACCELERATION` — similar to contacts in closed-won opportunities (new business)
- `RENEWAL_AND_GROWTH` — similar to contacts in closed-won renewal opportunities

### Intent signals

Every intent call requires `--topics` (1-50 names — use `gtm lookup --field intent-topics` to find exact names).

**Search across all companies:**

```bash
gtm intent search --topics "Cloud Applications" "Java" --signal-score-min 70
gtm intent search --topics "Mobile Apps" --signal-score-min 80 --signal-start 2026-05-01 --signal-end 2026-05-31 --industry software --country "United States"
gtm intent search --topics "AI Agents" --audience-strength-min B --audience-strength-max A
```

Signal scores range 60-100 (higher = stronger interest). Audience strength is A-E (A = largest audience researching). Use `--audience-strength-min E --audience-strength-max A` to include all; tighter ranges narrow to bigger groups.

For intent signals on a *specific* company, use `gtm signals --company-ids <id> --types INTENT` (see Signals below).

### Scoops (real-time business events)

Scoops capture funding, M&A, leadership moves, layoffs, product launches, partnerships, awards, hiring plans, and more. Search requires at least one filter.

```bash
gtm scoops search --scoop-types Funding --industry software --metro "MA - Boston" --published-start 2026-05-01 --published-end 2026-05-31
gtm scoops search --scoop-types "New Hire" "Executive Move" --department C-Suite --published-start 2026-05-27
gtm scoops search --scoop-types Layoffs --employees "10000plus" --published-start 2026-01-01
gtm scoops search --scoop-types "Product Launch" --description "artificial intelligence" --published-start 2026-04-01
```

Valid `--scoop-types`: `Earnings`, `Funding`, `Initial Public Offering (IPO)`, `Mergers & Acquisitions (M&A)`, `Divestiture`, `Award`, `Event`, `Facilities Relocation / Expansion`, `Product Launch`, `Partnership`, `Hiring Plans`, `Open Position`, `New Hire`, `Lateral Move`, `Promotion`, `Left Company`, `Layoffs`, `Management Move`, `Executive Move`, `Pain Point`, `Project`, `Commentary`, `Person-Based`.

For scoops on a *specific* company, use `gtm signals --company-ids <id> --types SCOOP` (see Signals below).

### Signals — per-company intent + news + scoops

One call gets the latest signals across all three categories for up to 10 companies (ideal for "what's happening at these accounts"). This replaces the former `gtm intent enrich`, `gtm scoops enrich`, and `gtm news enrich`.

```bash
gtm signals --company-ids 344589814                                    # everything, sorted by latest date
gtm signals --company-ids 344589814 --types NEWS                       # just news
gtm signals --company-ids 344589814 239305146 --types INTENT SCOOP     # batch, intent + scoops
```

Response shape is `{ results: [{ company, signals: [...] }] }` (not JSON:API) — each signal has `signalType` (`intent` | `news` | `scoop`), `date`, `summary`, and type-specific `details`. Charges data credits for companies not under management.

### Engagements & conversation intelligence

Requires the org to have a calendar / email / meeting provider integrated with ZoomInfo. `list` consumes no data credits.

```bash
gtm engagements list --limit 10                                        # default window: last 7 days → 7 days ahead
gtm engagements list --company-id 344589814 --type MEETINGS --sort -chronological
gtm engagements list --start 2026-06-01T00:00:00Z --end 2026-08-01T00:00:00Z   # ISO 8601, max 90-day window
```

**Ask** — natural-language questions over calls, meetings, and emails. Scope to *exactly one* of `--engagement-id`, `--company-id`, or `--contact-id`:

```bash
gtm engagements ask --company-id 344589814 --query "What concerns has this account raised recently?"
gtm engagements ask --contact-id 1260398587 --query "What has this person told us they care about?"
gtm engagements ask --engagement-id "<abc123@mail.example.com>" --query "What were the main objections?"
gtm engagements ask --engagement-id "abc123" --query "Summarize this call" --include-content   # append raw transcript (engagement scope only, can be huge)
```

Engagement IDs are opaque strings from `gtm engagements list` — quote them verbatim (some contain literal angle brackets). Account/contact scope samples the 5 most recent meetings + 5 most recent emails; for deeper coverage, drill into cited engagement IDs.

### GTM Context

The org's GTM configuration (offerings, ICPs, buyer personas, competitors, strategic priorities). Reading is free (zero credits). Updates require admin permissions.

```bash
gtm gtm-context get                                                 # compressed (~1k tokens)
gtm gtm-context get --detailed -f yaml                              # full expanded profiles
gtm gtm-context update --query "Update competitive intelligence" --source "Our main competitors are X, Y, Z…"
gtm gtm-context update --query "Create buyer personas from these interviews" --source-file ./interview-notes.txt
```

The `update` query frames the agent's intent; `--source` or `--source-file` (not both) provides the substance to analyze (max ~2,000 words per call). When omitted, the update agent operates on existing configuration directly (good for archive, rename, simple edits).

### Feedback

```bash
gtm feedback submit --category DATA_QUALITY --message "Henry Schuck's company should be ZoomInfo Technologies, not ZoomInfo"
gtm feedback submit --category FEATURE_REQUEST --message "Want a --csv-headers flag to control column order"
```

Categories: `DATA_QUALITY`, `FEATURE_REQUEST`, `ACCESS_ENTITLEMENT_ISSUE`, `OTHER`.

### Audiences — GTM Studio list-building workbooks

Audiences hold rows of contacts or companies plus custom / AI-populated columns. Write subcommands (`create`, `update`, `columns`, `rows`) drive a downstream AI agent and require `--instruction` — a complete, self-contained description of the task (the agent sees nothing else from the session). Never guess IDs: audience IDs come from `audiences list`, column/row IDs from `audiences get`.

```bash
gtm audiences list --search "Q3 outbound" --type COMPANY          # id in results = audienceId
gtm audiences get --id <audienceId> --preview 10                  # columns + row preview (max 25 rows)
gtm audiences create --name "Boston CFOs" --type CONTACT \
  --instruction "Build a lead list of CFOs at Boston-area companies." \
  --search-query '{"jobTitleList":["CFO"],"metroRegion":"MA - Boston"}'
gtm audiences update --id <audienceId> --name "Q4 targets" --instruction "Rename the audience to Q4 targets."
gtm audiences columns --id <audienceId> --file ./columns.json     # [{ name, dataType, agentInstruction }] (+columnId to update)
gtm audiences rows --id <audienceId> --file ./rows.json --instruction "Load these trade-show leads."   # [{ values: [{ columnId, value }] }] (+rowId to update, max 50/call)
gtm audiences analyze --id <audienceId> --query "Summarize this audience and show the top industries"
```

`--search-query` takes the exact params of the matching search (`search_companies` for `COMPANY`, `search_contacts` for `CONTACT`) as a JSON object — the `gtm companies/contacts search --debug` output shows them. Include it only when the audience is sourced from a ZoomInfo search; `page`, `pageSize`, and `sort` are dropped. `analyze` answers counts, distributions, rankings, segments, and comparisons in one call — put every metric you need in a single `--query`, quoting exact column names.

When creating an audience from ZoomInfo search criteria, pass the exact search input params as JSON via `--search-query` (company filters for `--type COMPANY`, contact filters for `--type CONTACT`).

### Data Quality — prepare, segment, and score the user's own records

Data Quality (beta) cleans records the user brings (emails, phones, addresses, job titles, person names, company names, URLs), sorts them into segments, and scores them, returning results inline. Default prepare steps are free; the enrichments (`--line-type`, `--verify`, `--threat`, `--threat-type`, `--classify`), `--config-id` / `--rules`, `score`, and `segment` use credits, so confirm with the user before running those on more than a handful of records. Limits per call: 30 values for `prepare`, 25 records and 10 configs for `score` / `segment`.

```bash
gtm dq prepare email " Jane.Doe@Example.COM " --select input.email,value.fullEmail,isValid   # free
gtm dq prepare company-name "Acme Holdings, Inc." --select value.companyName   # free; legal suffixes go to value.corporateIdentifiers
gtm dq prepare phone --file ./phones.json --line-type                 # JSON array of strings or component objects
gtm dq prepare email --file ./emails.json --verify --threat-type      # deliverability + why an address is unsafe (adds --threat)
gtm dq prepare job-title "VP of Sales" --classify                     # department, job function, management level, board member
gtm dq prepare phone "+1 617 555 0123" --rules ./rules.json           # { "phone": [{ "type": "INT_FORMAT", "value": "E164" }] }
gtm dq configs list score                                             # kinds: normalize | score | segment
gtm dq score --config-ids <configId> --file ./leads.json              # records keyed by the fields the config uses
gtm dq segment --config-ids <configId> --file ./leads.json
gtm dq configs create segment --file ./territories.json               # file = the config's attributes
```

`prepare` results are positional (`data[i]` is value `i`; failures are `PrepareError` resources in place). Validation is structural only: `isValid` does not mean an email won't bounce or is safe to send to; `--verify` checks deliverability and `--threat` flags unsafe addresses. Component objects work for phone, email, address, and person-name; the other types take strings only. Config IDs come from `configs list`; never guess them. `configs update` changes only the attributes in the file, but a list you send (score `elements`, segment `segments`) replaces the whole list: to change one element or segment, fetch the config with `configs get` and send the full list you want to end up with.

### Exports — send records to connected systems

`exports run` writes records to the user's connected system (e.g. their CRM), so confirm the export and the records with the user before running it. IDs come from searches; up to 50 per run.

```bash
gtm exports list -f table                                             # id, name, category
gtm exports run --id <exportId> --company-ids 344589814 --wait        # or --contact-ids; --wait polls to completion
gtm exports status --id <runId>                                       # PENDING | IN_PROGRESS | COMPLETED | FAILED | STOPPED
```

### Raw — universal escape hatch

Use when you need a tool that doesn't have a curated wrapper.

```bash
gtm raw list-tools -f table                                                          # show every MCP tool the server exposes
gtm raw call find_similar_companies --args '{"companyName":"Stripe"}'
```

---

## Output formats

Every subcommand accepts `-f, --format <format>`:

| Format | When to use |
|---|---|
| `json` (default) | Pretty-printed JSON, preserves exact response shape. Pipe to `jq`. |
| `jsonl` | One record per line (list responses are unwrapped from their envelope). Stream into log/data pipelines. |
| `csv` | Flat CSV with headers; one-level-nested objects are dot-flattened (`company.name`), arrays are JSON-stringified. Text cells starting with `=`, `+`, `-`, `@` are prefixed with `'` so spreadsheets don't run them as formulas. |
| `yaml` | Human-readable diffs of deeply nested responses. |
| `table` | ASCII bordered table. JSON:API envelopes are auto-unwrapped and `attributes` is hoisted to top-level columns. Best for terminal browsing of small responses. |

```bash
gtm companies search --industry software -f table
gtm contacts search --management-level "C Level Exec" -f jsonl > c-level-contacts.jsonl
gtm gtm-context get -f yaml
```

For deeply nested responses, prefer `json` + `jq` or `yaml`. `csv` / `table` will stringify second-level-nested structures into a single cell.

---

## Piping with `jq`

ZoomInfo responses follow JSON:API conventions: `{ data: [...], meta: {...} }` where each item is `{ attributes: {...}, id, type }`. So `jq` queries always go through `.data[].attributes` for the useful fields.

```bash
# Names of every result
gtm companies search --industry software --metro "CA - San Francisco" \
  | jq -r '.data[].attributes.name'

# Sorted by revenue, top 5 names + revenue
gtm companies search --type public --country "United States" --revenue-min 1000000 --page-size 50 \
  | jq '[.data[] | { name: .attributes.name, revenue: .attributes.revenue }] | sort_by(-.revenue) | .[0:5]'

# Email + phone TSV for every contact result
gtm contacts search --company-id 344589814 -f jsonl \
  | jq -r '[.attributes.email, .attributes.phone] | @tsv'

# Top 5 intent signals by score
gtm intent search --topics "Cloud Applications" --signal-score-min 80 \
  | jq '.data | sort_by(-.attributes.score) | .[0:5]'

# Lookup → extract IDs → search
INDUSTRY_IDS=$(gtm lookup --field industries --fuzzy software | jq -r '.industries.data[].id' | paste -sd, -)
gtm companies search --industry "$INDUSTRY_IDS" --metro "CA - San Francisco"
```

---

## Common multi-step workflows

> **Doing many calls? Pick the cheapest option in this order:**
>
> 1. **Native bulk (`--file`) — preferred.** `enrich` accepts up to 10 identifiers in a single MCP call, so there's no loop and no rate concern. Use it whenever you're enriching a set. (Only `enrich` has `--file` bulk mode, and `signals` accepts up to 10 `--company-ids` per call — `search`/`similar`/`scoops`/`intent` are single-call per invocation.)
>     ```bash
>     gtm companies enrich --file ./companies.json   # up to 10 in one round trip
>     gtm contacts enrich  --file ./contacts.json
>     ```
>     For >10, split into chunks of 10.
> 2. **Bounded parallelism — alternative to the sleep loop.** For commands without bulk mode (e.g. enriching from search IDs), fan out with a *small* concurrency cap instead of a sequential loop:
>     ```bash
>     gtm companies search --industry "$IDS" --page-size 20 \
>       | jq -r '.data[].id' \
>       | xargs -P4 -I{} gtm companies enrich --id {}     # max 4 in-flight
>     # or: ... | parallel -j4 gtm companies enrich --id {}
>     ```
>     Keep the cap small (`-P3`/`-P4`) — unbounded fan-out trips a 429 just like a tight loop.
> 3. **Sequential loop — fallback.** If you loop one call per item, sleep **at most 1 second** between successive calls; never longer.
>
> Parallelism and the 1s-sleep rule both exist to respect the subscription's per-tier rate limits, so they're mutually exclusive: use bounded parallelism **or** a sequential ≤1s-sleep loop, never both, and never unbounded fan-out.

### Search → enrich (top results)

```bash
gtm companies search --industry software --metro "CA - San Francisco" --page-size 3 \
  | jq -r '.data[].id' \
  | xargs -I{} gtm companies enrich --id {}
```

### Lookalikes → enrich

```bash
gtm companies similar --id 344589814 \
  | jq -r '.data[0:10][].id' \
  | xargs -I{} gtm companies enrich --id {} --fields name domain employeeCount revenue industries
```

### Export to spreadsheet

```bash
gtm contacts search --management-level "VP Level Exec" --department Sales --company-id 344589814 -f csv > vp-sales.csv
```

### Intent signal monitoring loop

```bash
# Daily run: companies showing strong intent for our topics, exclude those we already touched
gtm intent search --topics "Cloud Applications" "Data Warehouse" --signal-score-min 80 --signal-start "$(date -v-7d +%Y-%m-%d)" \
  | jq '.data[] | { company: .attributes.companyName, score: .attributes.score, topic: .attributes.topic }'
```

---

## JSON Response Keys

Every MCP search/enrich endpoint returns JSON:API shape (`{ data: [...], meta: {...} }`). Each item under `.data[]` has `{ attributes, id, type }`.

| Command | Top-level key | Item shape |
|---|---|---|
| `companies search` / `similar` | `.data[]` | `{ attributes: { name, city, country, revenue, employeeCount, … }, id, type:"Company" }` |
| `companies enrich` | `.data[]` (one per input) | `{ attributes: { …enriched fields per --fields }, id, type:"Company" }` |
| `companies hierarchy` | `.data[]` (one per input) | `{ attributes: { companyId, parentage:[{ companyName, companyId }], familyTree:[{ name, companyId, city, state, subUnitTypeInfo:{ typeId, typeDescription }, familyNodes:[…] }] }, meta: { matchStatus, input }, type:"CorporateHierarchy" }`; a miss is `type:"NoMatch"` with only `meta` |
| `contacts search` / `similar` / `recommended` | `.data[]` | `{ attributes: { firstName, lastName, jobTitle, email, phone, managementLevel, company:{id,name}, hasEmail, hasPhone, … }, id, type:"Contact" }` |
| `contacts enrich` | `.data[]` (one per input) | `{ attributes: { …enriched fields per --fields }, id, type:"Contact" }` |
| `intent search` | `.data[]` | `{ attributes: { topic, score, audienceStrength, signalDate, companyName, companyId, … }, id, type:"Intent" }` |
| `scoops search` | `.data[]` | `{ attributes: { scoopType, description, link, originalPublishedDate, companyName, … }, id, type:"Scoop" }` |
| `signals` | `.results[]` | `{ company: { zoominfoCompanyId, name, website }, signals: [{ signalType, date, summary, details }] }` — **not** JSON:API |
| `engagements list` | top-level | `{ accounts: [...], emails: { data: [...] }, meetings: { data: [...] } }` — **not** JSON:API |
| `engagements ask` | varies | natural-language answer with citations — fall back to `-f yaml` to inspect |
| `lookup` | `.<fieldName>.data[]` | `{ attributes: { name }, id, type }` — **pass `id` (not `attributes.name`) into search filters** |
| `gtm-context get` | `.result` | `{ user, organization, buyerPersonas:[…], idealCustomerProfiles:[…], competitors:[…], offerings:[…] }` |
| `gtm-context update` | `.result` | varies by update operation |
| `feedback submit` | top-level | confirmation object |
| `raw list-tools` | top-level array | `[{ name, description, inputSchema }, …]` |
| `raw call <tool>` | varies | depends on the tool — fall back to `-f yaml` to inspect |

Pagination lives at `.meta.page.{number, total}` and `.meta.totalResults` for searches.

---

## Important behaviors

- **Search commands refuse to run with zero filters.** Running e.g. `gtm companies search` with no flags exits with a guidance error listing common filters. This is intentional — unfiltered searches return unbounded uninteresting results.
- **Filter values must be canonical IDs / names** from the `lookup` endpoint. A free-text value either fails with an error or is dropped from the search with a `Warning:` on stderr. Treat that warning as a failed search: the results aren't filtered by that value, so look it up and rerun.
- **Bulk enrich caps at 10 entries per call.** Prefer `enrich --file` (one MCP call for up to 10 identifiers) over looping. For larger sets, batch into chunks of 10.
- **For high-volume calls, prefer in this order:** (1) native bulk `enrich --file`; (2) bounded shell parallelism (`xargs -P4` / `parallel -j4`); (3) a sequential loop sleeping **at most 1 second** between calls. Use bounded parallelism **or** the ≤1s-sleep loop, never both, and never unbounded fan-out — both guards exist to respect the subscription's rate limits. See the callout at the top of *Common multi-step workflows*.
- **Some MCP tools double-encode their response payload** (the text content block is a JSON string of a JSON object). The CLI handles this transparently — agents shouldn't need to care.
- **`lookup` for `tech-products` requires a two-step flow:** first lookup `tech-vendors` with a fuzzy match, then lookup `tech-products` with `--vendor "<exact vendor name>"`. Passing `--field tech-products` without `--vendor` returns nothing useful.
- **Compliance:** This skill drives ZoomInfo data. Apply data-minimization (only fetch what you need), respect the rate limits of the user's subscription tier, and never use the data for unsolicited bulk outreach without a legal basis. ZoomInfo's Terms of Service apply to everything accessed through this CLI.
