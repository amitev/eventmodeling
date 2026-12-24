# State Read slice — Event(s) → Read Model → Screen

- **Slice type:** `STATE_READ`. **Find by:** `READ_MODEL`.
- **Description seed:** Implement one STATE_READ slice (Event(s) → Read Model → Screen): the read model (projection of the Events) and the query, from the slice's fields. Use for "implement the slice X", "build the order list read model", "code this read model". Not for Commands, Processors or translations.

## Step 3 — Read the slice

| Where | What it gives |
|---|---|
| `READ_MODEL` element | name (noun phrase), one result item's `fields`, `isList` (`true` means list results; omitted = `false`), and `info` implementation constraints; copies use original content |
| `EVENT` elements with an arrow to the Read Model (also copies) | what the projection listens to; each Event's `fields` are what it can copy into the read model, and its `info` gives implementation constraints |
| `SCREEN` element (arrow Read Model → Screen) | context only: who consumes the Read Model; its `info` gives relevant implementation constraints. No UI is built |
| `SPECIFICATIONS` element in the Spec lane, if present | Query scenarios: `name`, `description`, `given` Events, `when` Query and its input example, `then` matching Read Model and its expected example (a list of item examples when `isList`, possibly empty); description supplies test requirements too |

Given may use any Event in the Chapter, including linked copies. Keep copy ids; use the original's name and fields. A copied Event in this slice's Chapter stands for an Event of another Chapter: the projection handles the original. Read its `info`. Events that feed the Read Model change it; others are ignored.

## Step 4 — Implement (neutral part)

1. **Projection**: for every feeding Event, how the read model changes (insert, update, remove a row). If the fields do not say which Event removes a row or how a key is matched, stop and report the missing rule. Do not guess or ask.
2. **Query**: use `isList` and confirmed stack mapping for list/single results; each item's shape matches the Read Model's fields. No outer list field for multiple results. Conflicting documented cardinality: stop and report, never guess or change the model.
3. **Tests**: feed example Events and check result fields/cardinality. For each Query scenario, use its `when.example` as the query input and `then[0].example` as the expected result; apply the common scenario-test rule.

## Gaps to report

Read Model fields no Event supplies, Events with unclear effect.
