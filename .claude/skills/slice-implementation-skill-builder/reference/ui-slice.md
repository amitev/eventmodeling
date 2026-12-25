# UI slice — Screens and Views

Technology-neutral template for the optional, slice-type-independent UI skill.

## Generated skill

- Name: user's choice (`implement-ui-slice` default). Describe any-slice Screen/View implementation; exclude backend behavior and board edits.
- Start with: ``Read `eventmodeling-core-rules` and `model-navigation`. Follow [HTTP request rules](../em-board-api.md#http-requests). API: [reference](../em-board-api.md), base `http://localhost:3300`. Read-only: never change the model.`` Link shared UI decisions if chosen.
- Read supplied `.em/slices/<sliceId>.json` only; never fetch the definition or write model files.

## Scope and steps

**Scope:** implement only Screens in the requested slice, regardless of type. No backend behavior, board edits, other-slice code changes or unrelated refactors. Use confirmed shared code.

### 1. Find the slice

Use `model-navigation`; do not type-gate. Report missing/ambiguous slices. If none of its elements is a Screen, report no UI work.

### 2. Read the model

Read supplied `globalInfo`, Context/Chapter/lane/slice `info`, Specifications `scenarios`/`businessRules`, Notes `markdown`, and every supported element's `info`.

Interpret scenario `description`, including textual GWT and example tables, alongside structured entries per `eventmodeling-core-rules`. Apply Screen-relevant steps/values to interactions and tests; unresolved ambiguity or conflicts block code writes.

**Implementation details, lowest → highest precedence:** global info < Context info < Chapter info < lane info < slice info < Specifications (`scenarios`, `businessRules`) < Notes `markdown` < element info. Read all applicable sources; higher overrides lower only for conflicting details, preserving nonconflicting details. Report overrides; unresolved same-priority conflicts or ambiguity block code writes, precedence-resolved conflicts do not. This order does not waive model validity or Screen-only scope.

For each Screen, read name, fields, ordered `views` and `selectedView`; each View has id, name, optional `info`, HTML, URL and `isFigmaDesign`. For a linked copy, read its original via `GET /api/model/elements/<copyOf>`, preserving target identity and scope.

### 3. Analyze

- Include every Screen and apply the confirmed app mapping for its ordered Views. Suggest distinct aspects/states of one screen (e.g. before/after a selection), but confirm the convention; do not assume one route/component per View. Preserve View ids/order in app mappings.
- Check approved project UI code for an existing implementation with a similar title (e.g. "Planned vacations" and "Planned vacations - add vacation period"). If it clearly represents the same Screen, update/extend it using the current Screen's modeled content instead of creating a duplicate. Use only the supplied slice to identify the Screen; never inspect other slices. If identity is unclear, report a blocker and make no code changes.
- `isFigmaDesign: true`: use that View's exact URL via the confirmed Figma-capable skill/tool, even if HTML exists. Missing URL/tool blocks; never fall back to HTML or another View.
- Other Views: URL takes precedence; use HTML only when URL is absent. If both are absent, report the missing design source.
- Use `info`, fields, arrows and relevant scenarios for presentation/interactions; never invent business rules. Missing scenarios/`info` alone is not a blocker; report any necessary unresolved requirement.

Resolve gaps and confirm stack decisions before writing. Missing required design sources, facts or dependencies: report and make no code changes.

### 4. Implement

Use confirmed technologies, structure, patterns, skills, libraries and data/API contracts; follow confirmed accessibility, responsive, routing, state, localization and loading/error conventions. Never create backend behavior or edit board Screen HTML/URLs.

### 5. Verify and report

Run only confirmed UI checks. Test business rules and scenario requirements relevant to Screens, not unrelated Command behavior. Report slice id/name/type, Screens/Views, files, rule coverage, checks/results, design sources, precedence overrides and blockers.
