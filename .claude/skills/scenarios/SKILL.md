---
name: scenarios
description: Create, edit, copy, reorder or delete State Change and State Read scenarios via API, using Command/Event or Query/Read Model examples. Use to write or elaborate scenarios, add error cases or fix examples.
---

# Given/When/Then Scenarios

Follow [HTTP request rules](../em-board-api.md#http-requests).

**Model access:** API only ([../em-board-api.md](../em-board-api.md)). Never read, create, edit or delete files in `.em/model/`. Paths below: `http://localhost:3300/api/model`.

Read `eventmodeling-core-rules` first (Events, Commands, naming); use `model-navigation` for lookups, `element-fields` for fields. Do not guess rules.

## Rules to know

| | Rule |
|---|---|
| Scenario | `{ id, name, description, given, when, then, error }`; server-created id |
| Given | List of prior Events; any count; same Event may repeat with separate examples |
| When | One Command entry, inline Query, or `null` |
| Command Then / error | Resulting Event list or rejection text. **Nonempty `then` requires `error: null`; rejection requires `then: []` + error** |
| Query Then | Exactly one Read Model entry matching the Query's Read Model; no error. See [Scenario data](../em-board-api.md#scenario-data) for example shape |
| Entry | `{ element, example? }`; same-Chapter id. `STATE_READ` Given may reference linked Event copies; other references must be non-copy `EVENT`, `COMMAND` or `READ_MODEL` ids as allowed by scenario type |
| Query | `{ type: "query", name, readModel, example }`; only in `STATE_READ`; `readModel` is a non-copy Read Model in the same slice |
| Example | Field-name keys; values: **text** (`"42"`, never JSON number `42`), booleans, lists, nested objects. See [Scenario data](../em-board-api.md#scenario-data) for list output shape and default |
| Name / description | Name nonempty/nonblank; description Markdown, may be `""` |
| Container | `SPECIFICATIONS` in Spec lane; at most one element per slice/lane Cell. No visible title, arrows, `info` or `fields` |
| Delete / move | Deleting an Event/Command or moving it across Chapters deletes scenarios using it; deleting a Query's Read Model or moving it out of the slice does too |

## Step 1 — Find the context

1. `GET /rules` once: lane/element types.
2. Locate the target Command or `STATE_READ` slice's Read Model; retain exact-name matches. Several: ask which, naming Chapters; never guess.
3. `GET /outline`: Chapter lanes/slices/elements (`id`, `type`, `name`, `lane`, `copyOf?`, `connectsTo`). Find the target, all Chapter Events or the Read Model, and existing Specifications containers.
4. `GET /elements/:id` for the target, its Read Model and Events; use `fields` for examples.
5. For a copied Given Event, keep its id and use the original's name/fields. Other scenario references must use non-copy elements.

## Step 2 — Get a Specifications element

Reuse the slice's existing `SPECIFICATIONS` element; read its `businessRules` and existing `scenarios` before designing coverage (`eventmodeling-core-rules`). Otherwise:
1. No `SPEC` lane: **ask**, then add via `chapter-setup`: `POST /chapters/:id/lanes` `{ type: "SPEC", after: "<last Event/Integration lane id>" }`; preserve `/rules` lane order.
2. `POST /elements` `{ slice, lane: "<Spec lane id>", type: "SPECIFICATIONS" }`. Occupied Cell (Notes/Specifications): ask, never remove the user's element.

## Step 3 — Design the scenarios (do not invent facts)

- **One behavior**, business-sentence name: "Place order with a valid payment", "Reject order when stock is empty". Follow `eventmodeling-core-rules` for structured-GWT authoring preference and reading/preserving textual descriptions. Structured API entries still obey the contracts above.
- Cover happy path, **each** documented precondition rejection (`error` scenario), repeats when relevant. Only user/model rules; ask rather than invent.
- Derive applicable cases from `businessRules`; preserve the field during scenario edits. Requested rule edits: `em-edit-and-delete`, not scenario routes.
- **Given:** precondition Events in time order; empty allowed.
- **State Change:** When is one Command; Then is recorded Events or an error + `then: []`; never both.
- **State Read:** When is a named inline Query using a Read Model in the same slice. Then is exactly that Read Model with expected example data; no Events or error. Reuse a Read Model already in Then; otherwise select one from the slice and add it.
- A recorded business failure driving an alternative flow (e.g. `Payment Capture Failed`) is a Then Event with `error: null`, not a precondition rejection (`eventmodeling-core-rules`).
- Use existing elements only; report missing Commands, Events or Read Models. Query is inline, not a board element.

### Example data

Read each referenced element's `fields`, including the Query's selected Read Model:
- Include only fields relevant to that scenario, not every available field. Use exact field-name keys; board drops unknown keys on Save. `object` → nested object; `list: true` → list of values/objects.
- Booleans: `true`/`false`; **all other scalar types text**, including numbers, dates and UUIDs (`"3"`, `"19.99"`, `"2026-11-05"`).
- Keep shared Command/output Event values identical; match State Change Given ids to When references and State Read Given values to Query inputs where relevant; generated ids/timestamps get plausible fixed values.
- Omit empty text, `false`, empty lists (card hides them). `pii`: **obviously fake**, never real personal data.
- No fields: free entries `{ "name": "text" }`, unique names; preferably ask to define fields first (`element-fields`).
- Server checks value types, **not names**; check names yourself.

## Step 4 — Write

Batch ready scenarios with their structure via `POST /ops` aliases (shared API reference).

**Create** `POST /elements/:scenariosId/scenarios`
```json
{
  "name": "Place order with a valid payment",
  "description": "Stock and payment are valid.",
  "given": [{ "element": "<event id>", "example": { "sku": "A-1", "quantity": "5" } }],
  "when": { "element": "<command id>", "example": { "sku": "A-1", "quantity": "2" } },
  "then": [{ "element": "<event id>", "example": { "sku": "A-1", "quantity": "2" } }],
  "error": null,
  "index": 0
}
```
Optional `index`: list position, default end. Rejection: `"then": []`, `"error": "Insufficient stock"`.

State Read Query:
```json
{
  "name": "Find order",
  "given": [],
  "when": { "type": "query", "name": "Order details", "readModel": "<read-model id>", "example": { "orderId": "A-1" } },
  "then": [{ "element": "<same read-model id>", "example": { "orderId": "A-1", "status": "Ready" } }],
  "error": null
}
```
Query and Then examples follow the selected Read Model's fields.
For a list Read Model, `then[0].example` is an array of item objects, for example `[{"orderId":"A-1","status":"Ready"}]`; `[]` is valid.

**Change:** `PATCH /scenarios/:id` `{ name?, description?, given?, when?, then?, error?, index? }`; `index` reorders. **Lists replace whole lists:** read container first, keep unchanged entries/examples in full `given`/`then`. `when: null` clears the Command or Query. Switch Command outcomes atomically: `{ then: [...], error: null }` or `{ then: [], error: "<text>" }`. Query Then must contain its matching Read Model.

**Copy:** `POST /scenarios/:id/copy`; identical, new id, immediately after original; PATCH copy for variants.
**Delete:** `DELETE /scenarios/:id`; **ask first**.

## Step 5 — Verify and report

1. Check scenario entries and `error` in the batch summary. Validate example values before writing; read stored examples only when needed (one Chapter read for multiple containers).
2. Report container (id, Chapter, slice), scenarios (id, name, one-line GWT), invented example values, uncovered preconditions (missing elements, cross-Chapter originals, no fields), automatic board updates (pull behavior: API reference).
3. Errors: 400 invalid body, wrong type/Chapter, disallowed copy, JSON number in example or error + Then; 404 unknown id; 409 forbidden model change. Read `error`, fix cause, retry.
