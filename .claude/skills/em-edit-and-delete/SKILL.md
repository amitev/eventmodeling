---
name: em-edit-and-delete
description: Rename, edit, move or delete elements via API; check impact and confirm destructive edits, including type changes. Use for renames, moves, deletes, Specifications business rules, Read Model list changes, Command type changes or cleanup.
---

# Edit and Delete Elements

Follow [HTTP request rules](../em-board-api.md#http-requests).

**Model access:** API only ([../em-board-api.md](../em-board-api.md)). Never read, create, edit or delete files in `.em/model/`. Paths below: `http://localhost:3300/api/model`.

Read `eventmodeling-core-rules` first; use `model-navigation` for lookups. Do not guess rules. Related: `element-fields`, `em-connections`, `scenarios`, `chapter-setup`.

## Rules to know

| | Rule |
|---|---|
| Change | `PATCH /elements/:id` `{ name?, info?, isList?, views?, selectedView?, viewHighlights?, markdown?, color?, fields?, businessRules?, slice?, lane?, x? }`; `null` removes optional property; unknown keys: 400 |
| Type | Immutable; replace element (below), never PATCH `type` |
| Content | Screen Views/state follow shared API reference. PATCH replaces all Views; preserve unrequested ones. Notes only: `markdown`/`color`. Fields only: Screen, Command, Event, Read Model |
| Read Model list | `isList`: list result shape/code-generation hint; default `false`. `true` stores it; `false`/`null` removes it; other values or element types: 400. Query Then examples must match the new shape; incompatible writes are rejected |
| Linked copy | PATCH only `slice`, `lane`, `x`, Screen `selectedView`/`viewHighlights`; other fields: 409 naming original. Edit original for Views |
| Move | `slice` + `lane` together; lane must accept type. Omitted `x`: board placement; supplied: given offset. `x` alone moves within Cell. Keeps arrows, adds none. Moving a Query's Read Model out of its slice deletes scenarios using that Query |
| Cross-Chapter move | Allowed, including copies; **deletes scenarios using element**. Scenario references include Query `when.readModel`. Existing arrows may cross Chapters: report, offer local-copy replacements (`em-connections`, Across Chapters). `SPECIFICATIONS` cannot change Chapter (409) |
| Spec lane | At most one element per slice; occupied destination Cell refused |
| Rename | References use id; scenarios/copies show new name automatically. Field renames never propagate (`element-fields`) |
| Info | Markdown, default empty; not on Specifications/Notes. Mainly implementation details (formats, limits, integrations, technical constraints); never citations, summaries or traceability. Summaries go in Notes, which may also hold implementation details |
| Delete | `DELETE /elements/:id`: element **and linked copies, all their incoming/outgoing arrows, every scenario using them**; `{ removed: { elements, scenarios } }` |
| Copied fields | Element/arrow deletion leaves previously copied downstream fields |

## Step 1 — Find the element and its impact

1. Search/outline; multiple matches: ask which, naming Chapters. For copy content, use original.
2. **Before moves/deletes**, inspect:
   - Incoming/outgoing arrows: `connectsTo` and elements listing this id.
   - Copies in any Chapter: `copyOf` = this id.
   - Scenarios: `GET /chapters/:id?screenContent=false`; list entries using element/copies in `given`, Command `when`, `then`, or Query `when.readModel`.
   - Downstream fields: children and further consumers.
3. Summarize impact (counts/names). **Confirm before every delete, cross-Chapter move dropping scenarios, or irreversible change.** Side-effect-free rename/content edit needs no confirmation.

## Step 2 — Do it

| Do | Call |
|---|---|
| Rename | `PATCH /elements/:id` `{ name }`; use `naming` |
| Info / mockup / notes | PATCH `info`, `views`, `markdown` or `color`; respect content restrictions above. Screen mockup: `html-screen` |
| Business rules | Read Specifications with `GET /elements/:id?only=businessRules,scenarios`, then PATCH `{ businessRules }`; type/value/removal contract: shared API reference. Keep scenarios unchanged; flag contradictions per `eventmodeling-core-rules` |
| List / single Read Model | PATCH `{ isList: true }` / `{ isList: false }`; linked copy: edit original |
| Move | PATCH `{ slice, lane, x? }`; destination slice/lane may be in another Chapter |
| Delete | `DELETE /elements/:id` |

Several changes: one atomic `POST /ops` (all or none).

## Changing the type

**Replace**, never mutate type:
1. Record name, fields, parents/children, scenarios and copies.
2. Confirm loss of old arrows/copies/scenarios; copied downstream fields remain.
3. One `POST /ops`: create replacement with fields in valid lane; add still-valid arrows; **then delete old element**. Account for automatic arrows (`slice-modeler`, `em-connections`) and new type's allowed pairs.
4. Report arrows/copies/scenarios not carried over; redo scenarios with `scenarios`.

## After a change

- Run `model-check` on Chapter; report findings (removed arrows/elements may orphan Commands, Events or Read Models).
- Report changes (names, ids, Chapter), `removed.elements`, `removed.scenarios`, losses and automatic board updates (pull behavior: API reference).
- Errors: 400 invalid body/value or incompatible lane; 404 unknown id; 409 copy content or `SPECIFICATIONS` Chapter move. Read `error`, fix cause, retry.
