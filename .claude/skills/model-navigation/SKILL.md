---
name: model-navigation
description: Efficiently read the model via API: choose endpoints, navigate outlines, inspect arrows/copies, filter results and reuse reads. Use for model lookups ("find X", "what feeds this", "which slices/fields/screens") and large reads.
---

# Model Navigation (cheap reads)

Follow [HTTP request rules](../em-board-api.md#http-requests).

**Model access:** API only ([../em-board-api.md](../em-board-api.md)); never read model files in `.em/model/` directly. Reads change nothing. Paths below are relative to `http://localhost:3300/api/model`.

## Principles

1. **Read narrowly.** Never fetch the whole model (`GET /api/model`) for lookups. Pick the smallest read below; use `screenContent=false` unless reading mockups.
2. **Filter before printing.** Select needed ids, names and properties in the same command, not the whole response.
3. **Reuse reads and write responses.** Read again only after outside changes or for missing evidence.
4. **Look up ids, never recall them from memory.** Use search/outline. Names are not unique: ask which match, naming Chapters; never choose one.

## Which call for which question

| Need | GET path | Result / query |
|---|---|---|
| Changes since last read | `/revision` | `{ revision }` + `ETag`; unchanged text = unchanged model |
| Contexts and Chapter locations only | `/outline?detail=chapters` | IDs, names and Chapter positions; optional `context` id |
| Global info | `/global` | `{ info }`: Markdown for all Contexts, `""` when empty. Not in the outline; Context `info` is on the Context's own reads |
| Structure and arrows | `/outline?context=<id>` | Context list with Chapters, lanes, slices, elements; ids, names, types, positions, `copyOf?`, `connectsTo`, slice `width`. No `html`, `fields`, `info`, scenarios. Omit filter for all; unknown Context: 404 |
| Element by name | `/search?q=<text>&type=<TYPE>&context=<id>` | `[{ id, type, name, chapterId, sliceId, lane }]`; `q`: case-insensitive substring; `type`: uppercase |
| Element content | `/elements/:id` | Stored element: `fields`, `info`, `isList?`, Screen `views`/`selectedView`/`viewHighlights`, `markdown`, `scenarios`, `connectsTo`, `copyOf` |
| Chapter content | `/chapters/:id?screenContent=false` | Stored Chapter without View HTML |
| Context content | `/contexts/:id?screenContent=false` | Multi-document YAML, one document per Chapter |
| Screens | `/contexts/:id/screens` | Screen metadata + `views: [{ id, name, hasHtml, hasUrl, isFigmaDesign }]`, `selectedView?`; no content. Copies resolve original name/Views across Contexts; own identity/location/selection. Filters: `?name=`, `?contains=true`, `?chapter=` |
| Screen mockup | `/contexts/:id/screens/:screenId` | Full ordered `views`; copy resolves original definitions, own selection/highlights |
| Types, lanes, arrows, colours, field types | `/rules` | Read once per session |

## Reading the outline

Element: `{ id, type, name, lane, x, copyOf?, connectsTo }`.

- **Slice:** `elements` ordered by `x`; board-derived `type`: `STATE_CHANGE`, `STATE_READ`, `AUTOMATION`, `TRANSLATION` or `null` (including empty).
- **Lane:** element `lane` references the same Chapter's `lanes`; look up its `type` there.
- **Children:** `connectsTo` target ids. **Parents:** elements listing this id in `connectsTo`; build target-id → source-ids map once for multiple lookups.
- **Downstream/upstream:** traverse targets/parents with a visited set; loops exist (Read Model → Screen → Command → Event → Read Model). `PROCESSOR` passes things on.
- **Linked copy:** `copyOf` = original id; original supplies name/content. Read original for fields/mockup; follow `copyOf` for cross-Chapter dependencies (normally connected through local copies).
- **Scenarios:** `SPECIFICATIONS` in Spec lane; read entries with `GET /elements/:id`.
- **Chapter/slice arrows:** their `connectsTo` lists target Chapter ids.
- Empty slice, Chapter with one empty slice, or Context without Chapters: normal.

## Typical lookups

| Question | How |
|---|---|
| Element location | Search's `chapterId`, `sliceId`; names from outline |
| Slice content/type | Outline's `elements`, `type` |
| What feeds a Screen/Command/Read Model? | Parents, through Processors |
| Is a Read Model a list? | Element/Chapter content, not outline/search; `isList: true` means list, omitted means `false`. Linked copy: read original |
| What does an Event reach? | Traverse `connectsTo` downstream |
| Scenario choices | Outline's same-Chapter, non-copy `COMMAND`/`EVENT` elements |
| All Command fields in a Chapter | Chapter read; filter `COMMAND`, print `name`, `fields` |
| Screens without mockups | Screens endpoint: no View has `hasHtml` or `hasUrl` |
| Missing names/fields/arrows | Outline for names/arrows; Chapter read for fields |

## Reading without flooding the conversation

Print projections, not responses (PowerShell):

```powershell
$response = curl.exe --silent --show-error --fail-with-body "http://localhost:3300/api/model/outline?context=<id>"
if ($LASTEXITCODE -ne 0) { throw "Outline request failed: $response" }
$o = $response | ConvertFrom-Json
$o.chapters.slices | ForEach-Object { "$($_.id) $($_.type) $($_.name): " + (($_.elements | ForEach-Object { "$($_.type):$($_.name)" }) -join ', ') }
```

Check response shape once (first item or property names), then script the rest. For output offloaded to a file, search it and read only needed ranges.

## After a change

- Use write responses (creation: 201) for new ids; compact batches follow the shared API reference.
- Use the batch slice summary to verify type and arrows. If you still need Chapter order or other structure, read its Context-filtered outline.
- Server changes notify the open board automatically; no manual notification.
