# Event Modeling — Skills Requirements

Requirements and learnings for skills and agent workflows, not board or server behavior.

## 1. External-event translation

- **A1.1** `eventmodeling-core-rules` defines the Translation Chain. Board conventions: [R5b.3/R5b.4](./MODELING_BOARD.md#5b-slice-types).
- **A1.2** `translating-external-events` discovers external-event contracts and builds translation flows through existing API skills.
  - Ask only for missing source, payload, mapping, correlation, delivery and failure decisions; confirm location/scope before writes.
  - Capture field sources/conversions, correlation timing, atomic deduplication/evidence, ordering, enrichment, validation, timestamps and personal-data handling.
  - Keep external schemas in Integration lanes; internal primary identity stays domain-owned. Agreed correlation/delivery metadata may be `technical`.
  - Never invent defaults, guarantees or business rules; never hide lineage gaps with `generated`.
  - Save contracts/adapter policies in `info` or Notes; Command outcomes in GWT. Document pre-Command behavior and successful no-ops outside GWT.
  - Reuse `slice-modeler`, `element-fields` and `scenarios`; downstream capabilities need separate scope approval.
  - Verify stored model; report gaps and runtime work not implemented. Board checks never prove integration correctness.
- **A1.3** Prototype export excludes translation Processors' outputs from closing Events and missing-closing-arrow warnings.
  - **Learning (implementation):** use derived slice type (R5b.1); linked Processors use original's slice.
- **A1.4** Generated implementation skills state that Integration-lane Events and Read Models belong to an external system, not the current Context; follow core rules for translation and internal Read Model inputs.

## 2. Field editing

- **A2.1** Skills follow Propagate's default (R9.4) through editing API S4.17/S4.20.
- **A2.2** Source changes to any property of tracked fields, including nested fields, update inherited copies; removals and source-element deletion remove them. Untracked downstream fields stay.
- **A2.3** API field copies preserve stable field ids and set `inheritedFrom` on every copied field, including nested fields. New top-level fields use Propagate (R9.4).
- **A2.4** Skills preserve valid provenance, explain that Unlink removes the target field, retain tracked fields after arrow removal, warn about same-name parents and show the later UI winner; use outline order when API arrow order is unavailable.

## 3. Model validation

- **A3.1** `model-validation-checklist` complements `model-check` with a read-only semantic review of completed models; it reports evidence and never edits the board.
- **A3.2** `model-validation-checklist`, `prototype`, `slice-implementation-skill-builder`, `to-event-model`, `stressor-analysis` and `wdyt` are slash-command only; they do not auto-activate.
- **A3.3** Keep skills and shared API docs concise and token-efficient; preserve intent, scope, triggers, constraints and API contracts.
- **A3.4** Orchestrator skills delegate owned procedures to task-specific skills instead of restating them.
- **A3.5** Every skill edit requires a token-efficiency review before completion: remove repetition/filler, reuse shared procedures/defaults and preserve full intent, scope, triggers and constraints. Fix in the same edit without waiting for user feedback.
- **A3.6** Generated slice-implementation skills read the requested definition from `.em/slices/<sliceId>.json` (S2.43), not by fetching the definition from the server.

## 4. Walkthrough

- **A4.1** `walkthrough` gives read-only explain/impact reports, one step per slice; impact sketches never write to the model.
- **A4.2** Report Context, Chapter and slice names; do not promise canvas deep links.

## 5. Read Model list hints

- **A5.1** Modeling skills set `isList` for list queries, including automation/translation todo lists (R3.25); ask when cardinality is unclear. Field edits preserve it and never propagate it.
- **A5.2** Navigation, review and implementation skills read `isList` from element/Chapter content, following `copyOf`; outline/search omit it. Report conflicts with documented query behavior; read-only skills never fix flags.
- **A5.3** Generated implementation skills map `isList` through confirmed stack decisions; item fields stay separate (R9.9). Conflicts block implementation.
- **A5.4** Prototype export includes each Read Model's original `isList` as a boolean, default `false`.
- **A5.5** Prototype `execute()` rejects missing required Command fields before writing Events; `optional: true` and `generated: true` fields are exempt. Screen, Automation and scenario paths share the check.
- **A5.6** With user confirmation, prototype may bind Read Model table columns by header labels when Screen HTML has no id/class hooks; it does not edit board HTML.
- **A5.7** Prototype applies explicit, unambiguous scenario-description rules to outcomes; conflicting or missing rules remain gaps, never invented.
- **A5.8** Prototype tabs stay horizontal and content-sized; render view content only in panes and scope pane lookup away from tab buttons.

## 6. Scenario-driven tests

- **A6.1** Test-implementation skills read scenario `description` alongside name, GWT/error and example data; apply stated requirements to setup, actions and assertions, not only labels/comments.
- **A6.2** Generated implementation skills stop before code changes on unresolved ambiguous descriptions, conflicts with GWT/example data, or conflicts between scenarios for the same conditions; resolve implementation details by A20.1 first. Never invent requirements or silently choose one source.
- **A6.3** Report description requirements covered by tests. Prototype checks report requirements they cannot exercise as coverage gaps; GWT matches alone do not prove full coverage.
- **A6.4** Generated State Read skills use Query `when.example` as input and the matching Read Model's `then.example` as expected output in scenario tests; an `isList` Read Model's expected output is an array of result items.
- **A6.5** State Read scenario skills allow Given to reference any Event in the Chapter, including linked copies; use the copy id and the original's definition.
- **A6.6** Model checks validate example field names in each item of an `isList` Query result.

## 7. Automation feedback

- **A7.1** Skills allow a back arrow within an Automation slice from its Command's output Event to the TODO Read Model used by its Processor. Cross-slice forward-only and Translation TODO rules stay unchanged.
- **A7.2** Automation and Translation slices describe system behavior, not current wiring.
- **A7.3** In Automation and Translation slices, represent information read from the system with a Read Model (green sticky; R3.1).

## 8. Alternative business-failure flows

- **A8.1** A Command may record a business-failure Event (e.g. `Payment Capture Failed`) when an alternative flow follows.
- **A8.2** The alternative flow may start a new Chapter with a linked copy of that Event; the original Command remains its producer.
- **A8.3** Recorded business failure: Then Event with `error: null`. Precondition rejection: no Event, `then: []` and `error`.
- **A8.4** An intentional copied-fact-only entry slice may have no derived type; do not add unrelated elements merely to force a type.

## 9. Optional distant-copy arrows

- **A9.1** Event → Read Model arrow may be omitted only for a linked Read Model copy in a later slice of the same Chapter, with at least three slices strictly between endpoints (index difference ≥4; e.g. slices 1 → 5).
- **A9.2** Omission reduces arrow clutter, not the Event dependency. It never applies to originals, nearer copies or other arrow types; never remove existing arrows unasked.
- **A9.3** Skills permit eligible omissions. Reviews do not flag omission alone as a gap; arrow-based dependency reports state that omitted dependencies are absent.

## 10. Review findings as Tasks

- **A10.1** `wdyt`, `model-check`, `model-validation-checklist`, `language-check`, `pii-audit` and `stressor-analysis` offer selected findings as Tasks after reporting; skip when none.
- **A10.2** Confirm findings, titles and Context/Chapter assignment before Task writes. Never create Tasks automatically; Task approval does not authorize model fixes.
- **A10.3** Shared API reference owns Task capture: business-language titles, question/evidence descriptions, default `Open` status, API writes and read-back; report saved count/titles and failures.
- **A10.4** Approved Task capture is the only write exception during read-only reviews.
- **A10.5** Uncertain findings stay questions in Tasks, not confirmed fixes.

## 11. API efficiency

- **A11.1** Batch ready writes with compact responses (S4.20/S4.24); retain required approvals, creation order and verification. Shared API reference owns response shape and mode choice.
- **A11.2** Navigation uses resolved Screen metadata (S3.13) to check linked-copy mockup presence without fetching HTML.
- **A11.3** Discover Contexts/Chapters with S4.25 when no structure is needed. Use S4.26 to build inside new Chapters in the same batch. Include ready HTML and scenarios; verify changed slices with S4.27. Read only missing evidence; use Chapter reads for multiple elements. Group unresolved requirements and approvals when possible.

- **A11.4** All skills, including generated skills, use shared curl-first API rules (`curl.exe` in Windows PowerShell).
- **A11.5** Use another HTTP client only when curl is unavailable or insufficient; state why.
- **A11.6** Never switch clients to bypass approval refusal.
- **A11.7** Serialize JSON safely; send `Content-Type: application/json`.
- **A11.8** Complex bodies: `--data-binary @<payload-file>`, UTF-8, outside `.em/model/`; temporary-file rules: A11.11.
- **A11.9** Check HTTP status and error body.
- **A11.10** Scripts may prepare/filter data, not replace curl when sufficient. Keep prescribed bundled analysis/export scripts.
- **A11.11** All skills use `<cwd>/.em/.tmp/` for temporary files/folders; create as needed. Delete own temporary files after use; report leftovers if cleanup needs approval. Shared API docs own this rule.
- **A11.12** All skills NEVER delete files/folders outside task working directory; resolve targets and reject `..`/symlink/junction escapes. Never change directories to evade this limit. Shared API docs own the rule.
- **A11.13** Temporary-file cleanup: Bash `rm [-f|-rf] .em/.tmp/<file>`; Windows PowerShell `Remove-Item -LiteralPath .em\.tmp\<file>`. Inspected, task-owned files only; no extra targets outside `.em/.tmp/`.
- **A11.14** Skills prefer relative paths over absolute ones in commands. Shared API docs own the rule.

## 12. Stressor analysis

- **A12.1** `stressor-analysis` reviews one Chapter through Markdown tables and structured user decisions; read-only until explicit redesign approval. Task capture follows section 10.
- **A12.2** Start with about 15 wide stressors, at least 5 external; alternate external/business stressors. More adds about 10, retaining previous rows/IDs. Residues describe surviving/lost behavior, not fixes.
- **A12.3** Submitted unacceptable residues lead directly to an incidence matrix of all affected business elements. Shared hits suggest coupling; unknown behavior stays explicit.
- **A12.4** Retain baseline, selections, approvals and judgments across turns. Reassess changed evidence before writes; use revision guards. Apply only approved additions via `slice-modeler`, including its HTML/scenario checks.
- **A12.5** Compare the same fresh stressors before/after using separate user judgments. Report acceptable/assessed and unknown counts; no runtime-resilience claim from model changes. No-new-element hits is a stopping heuristic, not proof.

## 13. Screen HTML ids

- **A13.1** `html-screen` adds unique, semantic `id` attributes to relevant field controls and highlightable targets when applicable; omit decorative wrappers.
- **A13.2** Screen highlights prefer unique, non-empty HTML ids; structural paths are fallback.
- **A13.3** `html-screen` puts the page background on the outermost element and never forces page height (`min-height:768px`, `100vh`). The board fills the preview with that colour (R3.8a).
- **A13.4** In state-change slices, `html-screen` highlights the Command-executing button red via occurrence-local `viewHighlights`, not CSS; `slice-modeler` references this guidance. Use stable button id and preserve unrelated highlights/Views. Copies keep their own highlights; edit shared HTML on original. Ask when button/View is unclear; report missing or URL-only targets.
- **A13.5** For repeated Command buttons in a table representing a list, A13.4 highlights only the first data row's button, never later rows.

## 14. Slice-scoped lane changes

- **A14.1** In slice-scoped Agent Tasks, `chapter-setup` permits requested lane additions and edits to lane name, info or color; never remove lanes or change lane type.

## 15. Consecutive state-read reuse

- **A15.1** For a new state-read slice's Screen, inspect the uninterrupted state-read run immediately before it in the same Chapter. Direct reuse requires a Read Model occurrence in that run. All slices must use the required Read Model, comparing originals via `copyOf`; Screen-only slices use their incoming Read Model arrows.
- **A15.2** If A15.1 holds, link the Screen directly to the Read Model occurrence in the closest preceding slice containing one, whether original or copy. Do not create another Read Model or redirect to a farther original.
- **A15.3** Never skip a non-state-read slice to find a source. A different Read Model within the run prevents direct reuse. Otherwise use normal reuse rules; never duplicate definitions or wire backward. Screen reuse is independent.
- **A15.4** A Screen-only slice is `STATE_READ` (R5b.1), not a gap merely for lacking a local Read Model. This rule does not extend Query scenario references beyond their slice.

## 16. Screen Views

- **A16.1** `html-screen` models popup-open and other visual states as named Views on one Screen; separate business steps may need separate Screens. Confirm scope and ambiguous target/reference Views.
- **A16.2** Each View has standalone HTML; preserve unrequested Views, ids, order, URL, `isFigmaDesign` and View info on whole-list PATCH. Fields, Screen info and arrows stay Screen-level.
- **A16.3** Skills use S3.13's per-View metadata and S3.15's View-specific HTML route; never send removed top-level `html`, `url` or `highlights`.
- **A16.4** `screen-restyle` fingerprints/counts Views, requires `--base-view` for multiple base Views and excludes all base Screen Views. Restyle HTML Views only; preserve other Views and shared fields.
- **A16.5** Copies share Views but own `selectedView` and `viewHighlights`; no interaction links or implicit model migration.
- **A16.6** `html-screen` uses available Figma MCP design output only for `isFigmaDesign: true` Views with a URL; otherwise, keep the current workflow. It calls interaction/prototype tools only when prototype behaviour is requested.
- **A16.7** `html-screen` writes HTML changes with the HTML-only `PUT` by default; `PATCH` (with `?compact=true`) only for View metadata, adding/removing Views or fields. HTML-only rebuilds read `?only=views.meta` (includes View `url`), skip fields work and load no extra modeling skills; independent calls (read, Figma skill/session) start in the same turn.
- **A16.8** `html-screen` puts repeated component styles in one small `<style>` block with classes and keeps decorative icons simple, to cut generation time. It never reads back after a successful write unless rendering needs checking.

## 17. Mobile Screen Layout

- **A17.1** `html-screen` detects mobile intent from the request, Screen name/content, existing HTML or source-frame dimensions; ask if unclear.
- **A17.2** Preserve known mobile source dimensions/aspect; otherwise, center a portrait layout capped at 390px. Never stretch it across the board canvas.

## 18. UI implementation skills

- **A18.1** `slice-implementation-skill-builder` offers an optional UI implementation skill, default name `implement-ui-slice` (user may rename). It is slice-type independent and implements only Screens/Views in the requested slice.
- **A18.2** Before writing, the builder interviews and confirms UI technologies, patterns, skills/tools, project structure, data/API conventions, tests and commands, plus existing-code conventions and permissions.
- **A18.3** Each Screen's ordered Views are visual states of that Screen. For `isFigmaDesign: true`, the generated skill uses that View's URL through the confirmed Figma-capable skill/tool; missing URL/tool blocks implementation.
- **A18.4** For other Views, use the URL when present; use HTML only when the URL is absent.
- **A18.5** First ask and confirm which implementation skills to generate: UI-only, backend-only or any mix. No skill is mandatory. Read references, interview and generate only for selected skills; UI-only needs no backend stack or implementation.
- **A18.6** When generating a UI skill, ask how the app represents each Screen's Views. Suggest distinct aspects/states of one screen (e.g. before/after a selection), but confirm the convention; the generated skill follows it.
- **A18.7** If a Screen's title clearly matches an existing UI implementation, generated UI skills update/extend it from the current slice's Screen content instead of replacing or duplicating it. Never inspect other slices to find matches; unclear identity blocks implementation.

## 19. Specifications business rules

- **A19.1** `eventmodeling-core-rules` defines optional Specifications `businessRules` as Markdown separate from scenarios. Read from element/Chapter content or supplied slice definitions; outline/search omit it.
- **A19.2** Modeling, review and implementation use explicit rules alongside scenario descriptions/GWT. Report ambiguity/conflicts; never invent rules or silently choose a source. A20.1 governs implementation-detail conflicts for its named skills. Missing rules alone are not a gap; preserve text unless edits/removal are requested.
- **A19.3** `em-edit-and-delete` owns field edits through element PATCH; shared API reference owns type/value/removal contracts. Keep scenarios unchanged.
- **A19.4** `scenarios` reads rules before designing coverage. `slice-modeler` captures explicitly supplied rules when requested and passes them to `scenarios`; rules do not replace required GWT.
- **A19.5** Generated backend/UI skills read supplied Specifications rules and apply relevant requirements to code/tests, including without scenarios. Report conflicts before code writes and test coverage on completion; UI scope stays Screen-only.

## 20. Implementation-detail precedence

- **A20.1** Generated backend/UI implementation skills and `wdyt` read applicable sources, lowest to highest: global info, Context info, Chapter info, lane info, slice info, Specifications (`scenarios`, `businessRules`), Notes `markdown`, element info.
- **A20.2** Higher-priority implementation details override conflicting lower-priority details; retain nonconflicting details and report overrides. Report unresolved same-priority conflicts/ambiguity; generated skills stop before code writes. Precedence-resolved conflicts are not blockers or review gaps. Never waive model validity or scope.
- **A20.3** Builder copies precedence into generated skills. Supplied slice definitions provide `globalInfo` and scoped content; linked copies use original content.
- **A20.4** `wdyt` uses resolved information in all review categories and skips answered questions, including when scenarios are absent.
- **A20.5** Builder templates: `reference/backend-slice.md` holds shared backend steps; `reference/ui-slice.md` holds UI steps.

## 21. Textual scenario descriptions

- **A21.1** `eventmodeling-core-rules` defines scenario `description` as Markdown that may hold textual Given/When/Then with example tables. Read steps/values alongside structured `given`/`when`/`then`/`error`; empty structured fields alone do not prove missing behavior.
- **A21.2** Preserve description text/tables unless edits are requested; no required automatic conversion. Report ambiguity/conflicts between forms; never silently choose one. Structured API entries retain their validation rules.
- **A21.3** `scenarios` uses A21.1 when designing coverage. Builder copies backend/UI guidance into generated skills: map relevant textual steps/values to implementation and test setup, actions and assertions. UI scope stays Screen-only; unresolved ambiguity/conflicts block code writes.
- **A21.4** `wdyt` uses both forms as evidence and skips answered questions; report unresolved conflicts in business language.
- **A21.5** Modeling skills prefer structured GWT/examples when creating or editing scenarios if the API can express the behavior. Use `description` for context or unrepresentable details, not redundant GWT. This authoring preference does not set conflict precedence or waive A21.2.

## 22. Scenario example data

- **A22.1** `scenarios` includes only fields relevant to each scenario example, not every available field.

Board rules: [Fields](./MODELING_BOARD.md#9-fields). API rules: [Editing API](./SERVER.md#4-editing-api).
