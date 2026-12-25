---
name: slice-implementation-skill-builder
description: Ask which implementation skills are wanted, then interview and confirm technology decisions. Generate UI-only, backend-only or mixed skills. Use to set up/revise skills, not implement slices. Never assume; confirm answers and writes.
disable-model-invocation: true
---

# Slice Implementation Skill Builder

Follow [HTTP request rules](../em-board-api.md#http-requests).

**Builder model access:** API only ([../em-board-api.md](../em-board-api.md)); never read or write local model files. Generated skills read the requested slice definition from `.em/slices/<sliceId>.json`, supplied by the agent, and never write model files.

Generate only user-selected skills: state change, state read, automation (includes translation), UI. **UI-only, backend-only and mixed repos are supported; no skill is mandatory.** UI handles Screens/Views regardless of slice type; backend skills exclude UI. References define neutral scope; add confirmed technology.

| File | Holds |
|---|---|
| [reference/backend-slice.md](reference/backend-slice.md) | backend skill frontmatter, find/read slice definition, report |
| [reference/state-change.md](reference/state-change.md) | Screen → Command → Event: what to read, what to implement |
| [reference/state-read.md](reference/state-read.md) | Event(s) → Read Model → Screen: what to read, what to implement |
| [reference/automation.md](reference/automation.md) | Event → Read Model → Processor → Command → Event, and translation |
| [reference/ui-slice.md](reference/ui-slice.md) | any slice type: Screens and their Views |

## Rules (no exceptions)

1. **Never assume** technology/version/library/folder/name/command/convention—not usual choices, unrelated prior answers or discovered code. Not user-confirmed → ask.
2. **Confirm every answer:** repeat one line, ask yes/no/change; record only confirmed decisions. Silence/empty/declined reply is **not confirmation**; ask again or leave open.
3. **One topic at a time**, short questions, options labelled suggestions. Use ask tool if available, otherwise plain questions. "I don't know": explain options/consequences; **user chooses**.
4. Continue until **every topic confirmed or explicitly "not needed"**; never stop at enough to start.
5. **Confirm outside facts:** fetch official API/command docs, show relied-on facts, ask confirmation. Existing code: **ask reading permission**, show findings, confirm convention.
6. **No writes before final-plan approval** (Step 4). **Ask before overwriting any file.**

## Step 1 — Select skills and read the base

First ask which skills the user wants; confirm selection before stack questions or reference/API reads. Then read `eventmodeling-core-rules` and only selected references: backend skills use `reference/backend-slice.md` plus their type files; UI uses `reference/ui-slice.md`. Only backend generation needs `GET /api/model/rules` for `fieldTypes`/`fieldFlags`. Look for existing `.claude/skills/implement-*`, `stack-*.md`; ask permission before reading project code, show relevant findings, and ask replace/extend/keep. **Change nothing yet.**

## Step 2 — Interview

Cover every applicable topic for selected skills; get concrete names/versions/commands/paths. Skip unselected skills' topics and dependencies: UI-only never requires backend skills, stack decisions or implementation.

| # | Topic | Find out |
|---|---|---|
| 1 | **Scope** | Technology name; shared or separate stacks for selected skills |
| 2 | **Language and runtime** | Language, version, runtime, package manager, build tool |
| 3 | **Frameworks** | Web/application framework, DI, serialization, wanted/forbidden frameworks |
| 4 | **Event store** (backend only) | Store/library; Event names/serialization/versioning; stream identity; optimistic concurrency; model Event → code type mapping |
| 5 | **Command handling** (backend only) | Style (function/aggregate/decider/handler); entry (HTTP/message/other); validation; refusal format mapping to `error` scenarios; idempotency; generated time/user/ids |
| 6 | **Read models** (backend only) | Storage; inline/async/catch-up/rebuild projections; exposure; keys; map element `isList` (default `false`) to list/single query results, separate from item fields; confirm conflicts with documented query behavior |
| 7 | **Automation and translation** (backend only) | Processor trigger (subscription/polling/schedule/bus); retry/idempotency; todo-list storage; external arrival (webhook/queue/polling/other); external → internal mapping location |
| 8 | **Project layout** | Existing/new project, root; backend layout as applicable; UI component/screen/view roots when generating UI; file names/casing, model → code names/suffixes, shared-code and asset locations; user confirms/changes |
| 9 | **Field types** (backend only) | Exact stack mapping/handling for **every** model type/flag (`list` for collection-valued attributes, `generated`, `pii`, `object`, ...), including PII treatment |
| 10 | **Tests** | Framework, scenario description + GWT → test mapping when scenarios exist; fallback tests for slices without scenarios; unit/integration levels, location, example test data |
| 11 | **Commands to run** | Exact build/test/lint/run verification commands, or none |
| 12 | **Cross-cutting** | Logging, configuration, authn/authz, time source, other shared rules |
| 13 | **Existing code** (existing project only) | Path, read permission, conventions to follow (**user confirms findings**) |
| 14 | **UI stack** (UI skill only) | UI language/runtime/version, framework, component and design-system libraries, styling method, routing, state/data binding, browser support |
| 15 | **UI patterns** (UI skill only) | Component and page structure, naming, reusable components, assets, forms, navigation, responsive layout, accessibility, localization, interaction conventions, and skills/tools to use or avoid |
| 16 | **Screen Views** (UI skill only) | How the app should represent each Screen's Views; suggest distinct aspects/states of one screen (e.g. before/after a selection), but ask and confirm. Don't assume one route/component per View. How to use View info, HTML and URLs; how to identify interaction behavior without inventing requirements |
| 17 | **Design inspection** (UI skill only) | Figma-capable skill/tool to use for Views with `isFigmaDesign: true`; confirm it must inspect that View's URL and missing URL/tool blocks implementation |
| 18 | **UI integration** (UI skill only) | Existing API/data contracts, loading/error/empty states, auth, shared UI boundaries, and which model facts/scenarios define behavior |
| 19 | **Output** | Names for selected skills (suggest `implement-state-change`, `implement-state-read`, `implement-automation`, `implement-ui-slice`; user may rename, no technology in names), location (suggest `.claude/skills/`), replacements, shared decisions file or not (suggest `.claude/skills/stack-<tech>.md`, link `../stack-<tech>.md`) |

Answer opens dependency (e.g. library needs database): add topic, ask. **Order flexible, coverage mandatory.**

## Step 3 — Decision record

Show confirmed answers by topic, "not needed" and open topics. Ask approval/corrections of **whole record**; repeat until confirmed. **Any open topic blocks Step 4.**

## Step 4 — Plan and confirm

Each generated skill has **five steps**. Present per-skill plan, **confirm before writing**:
- Full paths of files created/replaced.
- Backend Steps 1/2/3/5 from `reference/backend-slice.md` + type file; **Step 1.3 names confirmed stack**. UI Steps 1/2/3/5 follow `reference/ui-slice.md`; do not impose a backend slice-type check.
- Step 4 "Implement": concrete files/locations/names/contents, short templates/examples from confirmed decisions only, commands.

## Step 5 — Write

Generate selected skills/shared decisions if chosen from `reference/`; backend skills follow `reference/backend-slice.md` frontmatter. For the UI skill, use the user-chosen name (default `implement-ui-slice`) and copy its scope, confirmed View handling, and Figma rules from `reference/ui-slice.md`. Skill names must not include a technology name. **Copy needed content; never link generated skill to builder's references.**
- Technology statements trace to confirmed answers/docs; no invented API/option/command. Unknown at implementation time → skill stops with an error naming the missing information; it does not ask the user.
- Backend generated skills must say explicitly that `INTEGRATION`-lane Events and Read Models belong to an external system, not the current Context. Follow `eventmodeling-core-rules` for translation and internal Read Model inputs.
- Copy the implementation-detail precedence from each selected reference into generated skills: global info < Context info < Chapter info < lane info < slice info < Specifications (`scenarios`, `businessRules`) < Notes Markdown < element info. Read all applicable sources; higher overrides lower only for conflicting details, preserving nonconflicting details. Report overrides and unresolved same-priority conflicts; never treat a precedence-resolved conflict as a blocker.
- Specifications `businessRules`, scenarios and `info` are optional inputs, not implementation prerequisites. Generated skills read them from the supplied slice definition and apply them when present; never stop solely because one is absent. Otherwise implement behavior supported by structure, fields, connections and confirmed stack conventions, without inventing rules. If a necessary decision cannot be derived, report that specific gap and continue with independent implementable behavior.
- Copy the backend scenario-test rule or UI scenario-reading rule from the selected reference, including textual GWT/example tables in `description` and shared core interpretation. UI tests use only Screen-relevant requirements; never infer business behavior from unrelated scenarios.
- Business rules come only from explicit model facts, including Specifications `businessRules`, fields, connections, `info` and scenarios; stack decides how, never what. Resolve implementation details by the precedence above; apply core conflict rules to remaining ambiguity before code writes and report rule coverage in tests.
- Neutral examples (Place Order), user's naming, **never real project data**.
- Backend skills: **no UI or Screen HTML/URL use**; Screen only supplies fields entering Command/leaving Read Model.
- Short skills; shared facts once in decisions file, referenced by each.

## Step 6 — Verify and report

1. Re-read files: valid frontmatter/resolving links, no placeholders/unsourced statements.
2. Show **every technology decision + skill using it**; ask corrections.
3. **Offer only** trial implementation of existing slice. If accepted, use generated skill's fetch step; keep user informed.
4. Report files, decisions, "not needed" topics, open questions.
