---
name: prototype
description: Build/update a clickable one-Context prototype in `/prototype` with board HTML Screens, browser event store, GWT-driven Commands, projected Read Models, Automations/todo lists and scenario checks. Script exports the model; board stays read-only. Use to prototype or update a Context.
disable-model-invocation: true
---

Follow [HTTP request rules](../em-board-api.md#http-requests).

**Model access:** API only ([../em-board-api.md](../em-board-api.md)); board read-only for this skill. Never read, create, edit or delete files in `.em/model/`.

Clarification: Posting the questions means reporting.

## Step 1 — Gather inputs

Use requested **Context name** (e.g. `Registration`, `Orders`); ask only if absent.

## Step 2 — Export the model

**Do not read model yourself.** Run bundled script from repository root:

```
node .claude/skills/prototype/export-model.mjs --context <context id or name> [--base http://localhost:3300] [--out prototype/model.js]
```

Reads all Chapters via API to resolve cross-Chapter copies/older arrows; folds copies into originals. Writes `prototype/model.js`: `const MODEL = { context, screens, commands, events, readModels, processors, scenarios }`. Reports counts; tell user missing-mockup Screen count (tabs show placeholders).

| In `MODEL` | Holds |
|---|---|
| `screens[]` | `id, name, chapter, slice, html, url, fields, commandIds, readModelIds` (triggered Commands, displayed Read Models) |
| `commands[]` | `id, name, fields, screenIds, processorIds, eventIds` |
| `events[]` | `id, name, fields` |
| `readModels[]` | `id, name, isList, fields, eventIds, openingEventIds, closingEventIds, processorIds, screenIds`; `isList` is the original's list-result hint (default `false`); `fields` describe one item; worker todo closes on its Command's output Events; translation feed never closes |
| `processors[]` | `id, name, readModelIds, commandIds` |
| `scenarios[]` | `id, name, description, chapter, given, when, then, error`; entries `{ element, example }`, Event/Command id |

Field: `{ name, type, list, id, optional, generated, pii, technical, fields? }`. Absent example field = empty text/`false`/empty list.

Wrong export/unknown Context: fix reported cause; **never hand-edit `model.js`**, overwritten each run.

## Step 3 — Write `prototype/index.html`

Hand-write page once; rewrite only for engine/layout changes. Model-only changes need Step 2. Plain HTML/CSS/JavaScript, **no build/framework/server logic/network**; works from file system. Load `<script src="model.js">` before page script.

Header: Screen tabs, **Automations** only if `MODEL.processors` nonempty, **Scenarios**, **Events**, **Reset** (empties store). Toast shows every action's result.

Keep tabs horizontal and content-sized. Render view content in its pane, never its tab button; scope pane lookup to the views container because both may share `data-view`.

**Screen tabs:** one per Screen name; duplicate names across Chapters still get separate tabs labelled by Chapter.
- HTML is full document with global styles: isolate in `<iframe srcdoc>`.
- Parent attaches listeners/renders via `frame.contentDocument` after `load`. **Set handler for every HTML Screen; clear `frame.onload = null` for URL/placeholders** to prevent stale handlers and cross-origin access.
- **No iframe `sandbox`:** without `allow-scripts`, browser blocks parent's listeners; adding `allow-scripts` + `allow-same-origin` cancels sandbox. Content is user's board HTML.
- URL-only: iframe at URL. Neither HTML nor URL: named placeholder.

## Step 4 — The engine (rules the page implements)

`norm(s)` = lowercase, retaining only letters/digits.

**Event store:** append-only `localStorage` array, key `prototype-<MODEL.context.id>`, initially **empty**; Reset clears it. Entry `{ id: Event id, type: Event name, data, at }`. All displayed data derives from store.

**Command values:** Screen text inputs → text, checkboxes → booleans. `list: true` unsupported: warn. Empty = `''` / `false`.

**Executing a Command** `execute(command, values, store)`:
**Outcome selection:** Apply explicit, unambiguous scenario descriptions/examples before generic matching; if several rules apply, use scenario list order.
1. Candidates: scenarios with `when.element` = Command id.
2. Applies only if both match:
   - **Given:** every entry matches stored Event id = `element`; for each shared Command/Event field, Command value is empty or equals Event value. Repeated entries for same Event need **distinct stored Events**.
   - **When:** compare actual values against `when.example` (absent = empty) for **nongenerated** Command fields. Booleans equal; others both empty or both nonempty. **Do not compare typed text itself.**
3. Use **first matching scenario in list order**.
4. **Before applying it**, validate every Command field where `optional !== true` and `generated !== true`. A nonblank value from Screen, Read Model row, Automation values or matching Given Events satisfies it; `false` and `0` count as present. Validate required nested object fields recursively. If any required value is missing or unsupported, refuse with its field path and write no Events. Keep this guard in shared `execute()` so Screen actions, Automations and scenario checks all enforce it; never rely on mockup `required` attributes.
5. `error`: refuse with exact text; store nothing.
6. Otherwise append one Event per `then`, in order. Each data field's precedence: **nonempty same-name Command value → matching Given Event's same-name value → generated value if marked (`uuid`: new UUID; `date`/`datetime`: now) → Then example → empty**.
7. No match: refuse **"No scenario covers this case"**, naming missing Given Events or mismatched field. Model gap; never invent behavior.

**Read Models** `project(readModel, store)`: fold entries with id in `readModel.eventIds`, in store order. **Only Events with feeding arrows count**; worker completion without arrow never closes item (export warns).
- Key: Read Model `identifier: true` fields also present on Event. No key: append-only rows; warn to mark an identifier.
- Fields describe one result item. Use exported `isList` as the list/single-result hint; ask if documented behavior conflicts, never infer from field `list` or silently choose the first row. No outer `list: true` wrapper for multiple results; field `list` is only for a collection-valued attribute within one item.
- `closingEventIds`: remove same-key row. Others: add/upsert same-key row, replacing same-named fields.
- Translation feeds retain rows after translation; exporter excludes translation Processors' output Events from `closingEventIds` and missing-closing-arrow warnings. Uses outline's derived `TRANSLATION` type, not names; copies use original Processor's slice. Never add closing arrows or hide processed rows to simulate a queue.
- Plain Read Model removal Events: **ask**, never infer from Deleted/Removed/Cancelled/Closed names. Record answer as `const REMOVING = [Event ids]` atop page script; treat like `closingEventIds`.

**Screen data:** for each `readModelIds` entry, match normalized element id/class to normalized field name. Set `textContent` (`value` for inputs). For a multi-item query, list template = first repeated sibling with same tag/class containing matching elements; clone/fill once per result item, remove template. Empty result: one **"No items"** line.
- If no id/class bindings exist, propose a table-header-to-field mapping and ask the user to confirm it. Confirmed mappings are prototype-only; never edit board HTML for this fallback. Ask/report unmapped or ambiguous headers.

**Acting on a Screen.**
- `input`/`select`/`textarea` → Command field by normalized field name matching input id or label text. Label: `label[for]` or wrapping label; neither: nearest preceding element in same container (`previousElementSibling`, else parent's `previousElementSibling`), e.g. div/span/heading.
- Warn under tab **and in report** for unmatched inputs and unmatched Command fields; exempt `generated` fields and same-named fields supplied by displayed Read Model rows.
- One Command: **every button** runs it; repeated-row buttons also supply row's same-named values. Several Commands: **ask button mapping**, never guess. None: buttons only show **"No command on this Screen"**.
- Every action: toast recorded Events/refusal, then re-render **all tabs**.

**Automations tab:** each Processor's name, projected `readModelIds[0]` todo rows, **Run** per row executing `commandIds[0]` with same-named row values. Worker completion closes via `closingEventIds`; translation rows remain runnable (duplicate handling comes from model/scenarios, never inferred). Several Read Models/Commands: **ask**. Missing either: list Processor with warning.

**Scenarios tab:** run each on **fresh in-memory store, never user's store**. Preload Given entries (Event name from `MODEL`, data = example); execute Command using `when.example` (absent = empty/`false`).
- When implementing checks, read scenario `description` alongside GWT/example data; apply its stated setup, action and assertion requirements, not just its name. Report ambiguous/conflicting requirements or checks the engine cannot exercise as coverage gaps; a GWT match alone does not prove description coverage.
- Error scenario passes only on refusal with that error text.
- Then scenario passes only on same Events in same order.
- Otherwise fail with reason: **"applies instead: X"**, refusal text or actual recorded Events.

Show row per scenario, Chapter-grouped, pass/fail/reason + total. No `when`: not runnable. Warn on **every unknown example key** in Given/When/Then; ignored keys can cause unchecked passes.

**Events tab:** store table, time/Event name/JSON data, newest last.

## Step 5 — Report

- Written files (`prototype/model.js`, `prototype/index.html` if changed); open HTML in browser with `model.js` beside it.
- Export counts, missing mockups, **all warnings**: unmatched inputs/fields, required button mappings, missing Read Model ids, Commands without scenarios (always refused), removal Events needing decisions.
- Questions/decisions (`REMOVING`, button mappings).
- After model changes: rerun Step 2, reload page.

**Do not test unasked:** ask whether user wants you to open page and try flows.
