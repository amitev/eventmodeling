---
name: html-screen
description: Design/render HTML/CSS on a new or existing Screen, optionally matching a named Screen. Default for "design a screen" or "storyboard this"; use `storyboard-screen` wireframes only when explicitly requested.
---

# HTML Screen Designer

Follow [HTTP request rules](../em-board-api.md#http-requests).

**Model access:** API only ([../em-board-api.md](../em-board-api.md)). Never read, create, edit or delete files in `.em/model/`. Paths below: `http://localhost:3300/api/model`. Lookups: `model-navigation`.

> **DEFAULT SCREEN SKILL:** realistic HTML/CSS mockups (forms, tables, page layouts), not wireframes unless explicitly requested.

> **MANDATORY RENDER:** Step 4 must store HTML in requested Views. Skipped/failed writes mean incomplete task; retry or report error.

Create Screen if missing, otherwise update in place. **One standalone document per named View.** Popup-open, validation and other visual states of the same Screen are Views, not separate elements or hidden sections. Separate business steps may need separate Screens; confirm scope. Server compacts each View's HTML.

## Step 1 — Parse arguments

Get user-provided Screen name and Chapter, if named.
Confirm target View when several exist; for a new Screen, agree View names/states. First View is default. UI-only states share Screen fields, Screen-level info and arrows; no interaction links.
1. `GET /search?q=<name>&type=SCREEN` → `[{ id, type, name, chapterId, sliceId, lane }]`; case-insensitive substring search, then retain exact-name matches.
   - One: update it.
   - Several: ask which, naming Chapters; never guess.
   - None: `GET /outline`; ask target Chapter/slice and Actor lane if several. Lane must be same-Chapter `ACTOR` (`GET /rules`).
2. Linked copy (`copyOf` in `GET /elements/:id`): edit shared Views/fields on original; keep occurrence id for its selection/highlights.
3. **Style reference:** only when user or calling skill (e.g. `add-next-slice`) **names** one ("in the style of X", "same look as X", "based on X"). Record for Step 2a; **never choose one yourself**.

## Step 2 — If updating an existing screen, load its current HTML first

`GET /elements/:id` (`?only=views.meta,fields` when HTML isn't needed): ordered `views: [{ id, name, info?, html?, url?, isFigmaDesign? }]`, plus shared `fields`. HTML takes precedence; URL is fallback when HTML is blank.
- Preserve HTML look/structure except requested changes.
- Keep fields for Step 5.

## Step 2a — Style from another Screen (only when the user named one)

Skip unless Step 1 supplied a reference.
1. Search as Step 1; multiple exact-name matches: ask which, naming Chapters; none: report and ask.
2. `GET /elements/:id`; confirm reference View if several (copy: read original). Shell-filter its HTML for `<style>` blocks and repeated header/navigation/buttons/inputs/tables/cards; never print whole document (`model-navigation`).
3. URL-only reference: no reusable styling; explain and ask. No mockup: report.
4. **Take look:** background, colours, fonts/sizes, spacing, borders/radii/shadows; shared components' styling, classes and markup patterns (buttons, inputs, labels, tables, cards, header/navigation/footer). Copy only used CSS.
5. **Not content, layout or width:** no reference texts/data/field names/headings or width/layout. Step 3 determines target sizing, including mobile handling. Narrow reference card becomes inner-panel styling. Layout only if explicitly requested ("same layout").
6. **Never change reference.** Updating target with a reference restyles look only; preserve target content/structure.
7. Multiple references: ask which look wins conflicts.

## Figma design input

When designing a View with `isFigmaDesign: true`, check whether Figma MCP tools are available. If available and the View has a URL, ask Figma MCP for its HTML design and use the response in Steps 3–4. If the tools or URL are unavailable, follow the existing workflow. When the flag is false, do not call Figma MCP.

Call interaction/prototype tools (e.g. `get_interaction_context`) only when the user asks for prototype behaviour; mockups are static. Start the design read in parallel with the Screen lookup (Step 1/2) once the Figma node is known.

**HTML-only rebuild** (existing View, only its HTML changes, e.g. "rebuild from Figma"): read the Screen with `GET /elements/:id?only=views.meta` (includes View `url`; add `fields` only when needed) and print small responses directly. Start independent calls (this read, Figma skill/session) in the same turn. Design, write with the HTML-only `PUT` (Step 4). Skip fields work (Step 5) and don't load further modeling skills.

## Step 3 — Design the page

Design for the board's **1024x768 (4:3)** preview, not a thumbnail; desktop fills the canvas, then board scales it down. Overflow is clipped, no scrolling. Fit realistic scale (e.g. 16px body text, generous padding). Named reference's look must read as same product.

Guidelines:
- **Static, view-only:** no JavaScript or interactivity beyond static HTML; sandbox blocks scripts/form submission.
- **Omit `<html>`, `<head>`, `<body>`**; server adds them.
- Put repeated component styles (cards, chips, rows, icons) in one small `<style>` block with classes; inline `style` for one-offs. Keep decorative icons to simple one-line shapes. Keep the design's look; cut only repetition. No CSS frameworks, CDN links or external files.
- **Desktop width by default:** no outer fixed/max width or auto-centred narrow card. Use `width:100%` or block default, ordinary padding. Inner layout may use grid/percentages/flex. For mobile, use the rule below. Prefer realistic full-bleed background (e.g. light gray) over bare white form. Put the page background on the outermost element, and size content by itself: no `min-height:768px`/`100vh` to fill the page. The board fits the visible content and fills the rest of the preview with that background colour.
- **Mobile layout:** detect mobile intent from the request, Screen name/content, existing HTML, or available Figma/source-frame dimensions. Ask if cues conflict or are unclear. Preserve known source dimensions/aspect; otherwise use a centered portrait layout with `width:100%; max-width:390px`. Never stretch mobile content across the 1024px canvas.
- **Stable HTML ids:** give relevant field controls and highlightable targets (e.g. inputs, buttons/links, key displayed values) unique, semantic `id` attributes when applicable. Keep them stable; omit them on decorative wrappers. IDs survive compaction and anchor highlights across layout changes.
- Server **removes on every write**; never rely on:
  - tags `script`, `noscript`, `title`, `meta`, `base`, `template`, `iframe`, `object`, `embed`, and `link` unless it is a stylesheet;
  - attributes `on*`, `data-*`, `aria-*`, `role`, `name`, `required`, `pattern`, `min/maxlength`, `autocomplete`, `autofocus`, `action`, `method`, `target`, `rel`, `title`, `tabindex`, `contenteditable`, `spellcheck`, `draggable`;
  - HTML comments.
- Removed `name` ungroups radios: exactly one `checked` per group, or style choice yourself.
- Whitespace collapses; never lay out with spaces.

## Step 4 — Write the HTML

Send serialized JSON; preserve HTML quotes/newlines.

**Updating an existing screen**

**Default for HTML changes:** `PUT /contexts/:contextId/screens/:id/views/:viewId/html` `{ html: "<markup>" }` (View ids: `GET /elements/:id?only=views.meta`). It leaves other Views, URLs and fields untouched. Returns `{ html, clearedHighlights? }`.

Use `PATCH /elements/:id?compact=true` `{ views: [...], fields: [...] }` only to change View metadata (names, URLs, order, `isFigmaDesign`, info), add/remove Views or change fields; send the full `views` list, preserving unrequested Views with their ids, order, URLs, `isFigmaDesign` and info. Fields follow Step 5, omit if unchanged. Without `compact` it returns the stored element, HTTP 200.

Include ready HTML in the structure batch, on Screen creation or PATCH. A successful write (HTTP 200/201) confirms persistence; never read back unless rendering details need verification (`GET /elements/:id?only=views`).

**State-change action highlight:** highlight the button that executes the slice's Command in red using the Screen occurrence's `viewHighlights`, not button CSS. For repeated row buttons in a table representing a list, highlight only the first data row's Command button, not later rows. Give it a stable HTML id; merge `{ id: "<button id>", color: "red" }` into its View's highlights, preserving unrelated targets/Views. Apply to the copy when modeling a linked occurrence; never change other occurrences' highlights. Ask if the Command button or View is unclear; report missing/URL-only targets rather than guessing. API details: [Elements](../em-board-api.md#elements).

**Creating a new screen**

`POST /elements`:
```json
{ "slice": "<slice id>", "lane": "<actor lane id>", "type": "SCREEN", "name": "<screen name>", "views": [{ "id": "<stable view id>", "name": "Default", "html": "<markup>" }], "fields": [...] }
```
Returns new element, HTTP 201. Omit optional `x` for board placement. Default `autoConnect: true` links same-slice Read Model below → Screen, copying its fields. Other arrows: `em-connections`.

Errors 400/404/409/412/422: read `error`, fix cause, retry; never silently leave Screen without HTML.

## Step 5 — Define field data lineage (mandatory)

**Every new Screen, and every update that changes shown/entered data, needs fields for all of it, named exactly as in mockup** (not for pure restyling or HTML-only rebuilds with unchanged data). Title-only Screen with no fields remains a lineage placeholder despite complete-looking HTML.

Field: `{ name, type?, list?, id?, optional?, generated?, pii?, technical?, fields? }`; types `string`, `integer`, `decimal`, `boolean`, `date`, `datetime`, `uuid`, `object` (nested `fields`). `list: true` for lists; flags default `false`.
- Read Model → Screen: use its fields, never invent.
- User input → Command: `generated: false`.
- Session/display-only calculations (current user, today, totals): `generated: true`.
- Personal data: `pii: true`; identifier flag: `identifier: true`.
- Apply the core completeness rule to Screens with incoming arrows; report gaps. Never mark user data generated to bypass it.

**For a brand-new screen**
1. Outline: find intended feeding Read Model (`connectsTo` will target Screen), usually same/previous slice; `GET /elements/:readModelId` for fields.
2. Design around those fields; POST them plus entered/generated fields. Automatic Read Model arrow replaces same-named fields with Read Model's versions.
3. No connected Read Model: define shown fields and report missing connection.

**For an existing screen**
1. Read current fields, including inherited Read Model fields.
2. **PATCH replaces whole list:** keep every existing field unless removal requested; send full list with additions.
3. For new top-level fields, apply `element-fields` Propagate unless user opts out. Existing-field changes stay local; downstream edits need separate approval.

## Step 6 — Report back

- Created/updated element id, Chapter, write success/status (200 update, 201 create).
- Reference Screen (name/Chapter), taken styling and intentionally excluded content/width.
- Persisted View names/ids; shared fields, marking generated; lineage gaps and Command fields not updated.
- Automatic board updates (pull behavior: API reference); any errors.
