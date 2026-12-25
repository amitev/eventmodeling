# Backend slice implementation

Technology-neutral backend base. Backend skills use Steps 1, 2 and 5 from here; Step 3 and the neutral part of Step 4 come from the per-type file; Step 4 is then made concrete with confirmed decisions. The optional UI skill uses `ui-slice.md` instead; do not apply backend-only rules to it.

## Frontmatter of a generated skill

- `name`: as the user chose, but do not include a technology name (for example, use `implement-state-change`, not `implement-state-change-springboot`). `description`: technology-neutral; describe what it implements, based on the type file's "Description seed", and match broad requests such as "Build slice X" or "Build the slice in Chapter Y". Tell the skill to identify the requested slice and its type from the model. Include "Use for ..." prompt examples and "Not for ..." with excluded slice types, but do not name sibling skills. Technology decisions belong in the skill body or shared decisions file, not its name or description.
- First line of the body: ``Read `eventmodeling-core-rules` first. Follow [HTTP request rules](../em-board-api.md#http-requests). Endpoints: [API reference](../em-board-api.md) (base URL http://localhost:3300). Reads only: this skill never changes the model.`` Then, if a shared decisions file exists, a link to it.
- Second line: ``**Model access:** find slices through the API ([../em-board-api.md](../em-board-api.md)); read the requested slice definition from `.em/slices/<sliceId>.json`. Never fetch that definition from the server or write model files.``

These generated skills are **backend only**: no UI code, no Screen mockup use. The optional UI skill follows `ui-slice.md`.

Put this rule in every generated skill, as its own section before Step 1:

> **Scope:** implement only the requested slice. No other slice may be affected: do not change, move or delete code of other slices, and do not create what another slice owns (e.g. a database table, a queue, a shared type, another slice's Event or Read Model). Shared code the decisions name is used, not changed. If something the slice depends on is missing (a table, a queue, an Event type, a configuration, a library), **stop with an error** that names what is missing and which slice should provide it. Write nothing, do not create it, do not work around it. Missing or unclear model information (a required behavior with no specified outcome, a red Note, unclear `info`) also blocks implementation: stop and list the missing information. An absent `SPECIFICATIONS` element or empty scenario set is not, by itself, a blocker. Implement behavior clear from the model structure, fields and connections; do not invent business rules. Stop only when you can identify a required behavior that cannot be determined from the model, and report that behavior rather than merely noting that scenarios are absent. Never ask the user for clarification. Complete all discovery and gap analysis before the first code write; if any required information is missing or ambiguous, make no code changes.

## Step 1 — Preflight (no questions)

1. Find the slice: `GET /api/model/outline` (see `model-navigation`) or `GET /api/model/search?q=<name>&type=<TYPE>` (`chapterId`, `sliceId`); `<TYPE>` is in the type file ("Find by"). No match or several matches: stop and report the missing or ambiguous target, including candidate IDs.
2. Check the outline's slice `type` is the one of the type file. Another type: stop and name the right sibling skill. `null`: stop and report that the slice is incomplete.
3. Use the stack fixed by the builder's decisions. If a required implementation detail is not covered, stop and name it as missing information.
4. Check the dependencies the slice needs exist (see Scope above) before writing any file. Missing: stop with the error.
5. Proceed only when the target, model information, stack decisions and dependencies are sufficient. Read and analyze the slice definition before writing any code. If a gap is found at any point, stop without code changes and report the missing information.

## Step 2 — Read the slice definition

Read `.em/slices/<sliceId>.json`, supplied by the agent before the build. Do not fetch the slice definition from the server.

Read global info from `globalInfo`, Context metadata from `context`, Chapter metadata/lanes from `chapter`, and the requested slice from `slices[0]`. Print a projection, not the whole definition (`model-navigation`).

**Implementation details, lowest → highest precedence:** global info < Context info < Chapter info < lane info < slice info < Specifications (`scenarios`, `businessRules`) < Notes `markdown` < element info. Read all applicable sources, including `info` on every supported element type. Higher overrides lower only for conflicting details; keep nonconflicting details. Report overrides. Unresolved same-priority conflicts or ambiguity block code writes; precedence-resolved conflicts do not. This order does not waive model validity or scope rules.

- Ignore Screen HTML in the definition: the skills are backend only and never use it.
- Linked copies (`copyOf`) hold no content: read the original with `GET /api/model/elements/<copyOf>`.
- Apply resolved Specifications rules to implementation/tests even without scenarios. A red Note is unresolved information: stop and report it; do not guess or ask.

Every field has `name`, `type`, flags (`list`, `generated`, `pii`, ...) and, for `object`, children. Field names are kept exactly. `connectsTo` lists the arrows out of an element; parents are the elements whose `connectsTo` holds its id.

## Scenario-driven tests and fallback tests (copy into every generated skill)

Read each scenario's `name`, `description`, `given`, `when`, `then`, `error` and example data before implementing tests. Interpret textual GWT and example tables in `description` per `eventmodeling-core-rules`; apply their steps/values to test setup, actions and assertions, not just labels/comments. Resolve implementation details using Step 2 precedence; do not invent unstated requirements. Remaining ambiguous descriptions or conflicts with structured GWT/example data block implementation: stop and report before code changes.

When scenarios are absent, do not stop for that reason alone. Add focused tests for behavior directly specified by the model, using synthetic, type-correct fixture values; do not present these as modeled scenarios or make them imply business rules. If a necessary expected outcome is not specified by the model, report that specific gap only when it prevents implementation.

## Step 5 — Report

The slice (id, name, type, Chapter), the files written, the tests and what they cover (including business rules and description requirements), the commands run and their result, precedence overrides, and any missing information that blocked implementation or model rules/`info` that could not be applied. Do not ask follow-up questions.
