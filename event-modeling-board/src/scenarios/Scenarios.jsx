import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReactFlow } from '@xyflow/react';
import { useBackdropClose, useModalFocus } from '../dialogs/popup.js';
import { CloseButton } from '../dialogs/CloseButton.jsx';
import { MarkdownEditor } from '../dialogs/InfoDialog.jsx';
import { ExampleList, ExampleTree, FreeEntries } from './ExampleTree.jsx';
import { exampleLines, fitExample, previewOfRows, rowsOf, valueOfRows } from '../model/examples.js';
import { KINDS, membersOf, sliceOf, slices } from '../model/model.js';
import { useDelayedHover, useScrollbarWheel } from '../nodes/parts.jsx';

const Icon = ({ children }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
    {children}
  </svg>
);

// A Query is inline, but refers to the Read Model whose fields shape its example data.
export const entriesOf = (s) => [
  ...s.given,
  ...(s.when ? [s.when.type === 'query' ? { element: s.when.readModel } : s.when] : []),
  ...s.then,
];

// Invalid element references and Queries whose Read Model left its State Read slice are deleted.
// Returns { nodes, removed: [titles] }, or null when nothing changes.
export function pruneScenarios(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const memberMap = membersOf(nodes);
  const removed = [];
  const next = nodes.map((n) => {
    if (n.type !== 'sticky' || n.data.kind !== 'specifications') return n;
    const slice = sliceOf(slices(nodes, n.parentId), n);
    const members = slice ? memberMap.get(slice.id) ?? [] : [];
    const stateRead =
      members.some((member) => member.data.kind === 'read_model') &&
      members.every((member) => ['read_model', 'screen', 'specifications', 'notes'].includes(member.data.kind));
    const kept = n.data.scenarios.filter((s) => {
      const querySource = s.when?.type === 'query' ? byId.get(s.when.readModel) : null;
      const queryOk =
        s.when?.type !== 'query' ||
        (stateRead && querySource?.parentId === n.parentId && querySource.data.kind === 'read_model' &&
          sliceOf(slices(nodes, n.parentId), querySource)?.id === slice?.id);
      const ok = queryOk && entriesOf(s).every((e) => byId.get(e.element)?.parentId === n.parentId);
      if (!ok) removed.push(s.name || 'Untitled');
      return ok;
    });
    return kept.length === n.data.scenarios.length ? n : { ...n, data: { ...n.data, scenarios: kept } };
  });
  return removed.length ? { nodes: next, removed } : null;
}

// The Specifications card: a list of scenarios.
export function ScenariosCard({ id, data, selected, width, onEdit, onView, onBusinessRules, newId, lowZoom = false }) {
  const { setNodes } = useReactFlow();
  const { hovered, ...hoverHandlers } = useDelayedHover();
  const scenarios = data.scenarios;
  const [drag, setDrag] = useState(null); // { from, over }: indexes while a scenario is dragged

  const save = (list) =>
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, scenarios: list } } : n)));
  const move = (from, to) => {
    if (from === to) return;
    const list = [...scenarios];
    list.splice(to, 0, ...list.splice(from, 1));
    save(list);
  };
  const copy = (i) => {
    const list = [...scenarios];
    list.splice(i + 1, 0, { ...structuredClone(scenarios[i]), id: newId() });
    save(list);
  };
  const remove = (i) => {
    if (window.confirm(`Delete the scenario "${scenarios[i].name || 'Untitled'}"?`)) {
      save(scenarios.filter((_, j) => j !== i));
    }
  };
  const stop = (e) => e.stopPropagation();

  const listRef = useScrollbarWheel();

  return (
    <div className={`sticky scenarios ${selected ? 'selected' : ''}${hovered ? ' hovered' : ''}${lowZoom ? ' low-zoom' : ''}`} style={{ width }} {...hoverHandlers}>
      <div className="scenarios-head">
        <span>Specifications</span>
        <button
          className="scenario-btn nodrag"
          title="Add a scenario (A)"
          aria-label="Add a scenario"
          onDoubleClick={stop}
          onClick={() => onEdit(id, null)}
        >
          +
        </button>
        <button
          className="scenario-btn nodrag"
          title="Business rules"
          aria-label="Business rules"
          onDoubleClick={stop}
          onClick={() => onBusinessRules(id)}
        >
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.2">
            <path d="M2.5 1.5h5l4 4v7h-9zM7.5 1.5v4h4M4.5 7.5h5M4.5 9.5h5" />
          </svg>
        </button>
        <button
          className="notes-eye nodrag"
          title="View (V)"
          aria-label="View"
          onDoubleClick={stop}
          onClick={() => onView(id)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M1 8C3 4.5 5.5 3 8 3s5 1.5 7 5c-2 3.5-4.5 5-7 5S3 11.5 1 8Z" />
            <circle cx="8" cy="8" r="2" fill="currentColor" />
          </svg>
        </button>
        <span className="scenario-count">{scenarios.length}</span>
      </div>
      <div ref={listRef} className="scenarios-list">
        {data.businessRules && (
          <button
            type="button"
            className="scenario-item business-rules nodrag"
            draggable={false}
            title="Business rules"
            onDoubleClick={(e) => {
              stop(e);
              onBusinessRules(id);
            }}
          >
            <span className="scenario-text">Business rules</span>
          </button>
        )}
        {!scenarios.length && !data.businessRules && <div className="scenarios-empty">No scenarios yet</div>}
        {scenarios.map((s, i) => (
          <div
            key={s.id}
            className={`scenario-item nodrag${s.error !== null ? ' failed' : ''}${
              drag && drag.over === i && drag.from !== i ? (drag.from < i ? ' over-after' : ' over-before') : ''
            }`}
            title={s.name || undefined}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', s.id);
              setDrag({ from: i, over: i });
            }}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              e.stopPropagation();
              setDrag({ ...drag, over: i });
            }}
            onDrop={(e) => {
              if (!drag) return;
              e.preventDefault();
              e.stopPropagation();
              move(drag.from, i);
              setDrag(null);
            }}
            onDragEnd={() => setDrag(null)}
            onDoubleClick={(e) => {
              stop(e);
              onEdit(id, s.id);
            }}
          >
            <span className={`scenario-text${s.name ? '' : ' empty'}`}>{s.name || 'Untitled'}</span>
            <button className="scenario-icon" title="Copy" aria-label="Copy" onDoubleClick={stop} onClick={() => copy(i)}>
              <Icon>
                <rect x="5" y="5" width="9" height="9" rx="1.5" />
                <path d="M11 3V2.5A1.5 1.5 0 0 0 9.5 1H3.5A1.5 1.5 0 0 0 2 2.5v6A1.5 1.5 0 0 0 3.5 10H5" />
              </Icon>
            </button>
            <button className="scenario-icon" title="Delete" aria-label="Delete" onDoubleClick={stop} onClick={() => remove(i)}>
              <Icon>
                <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
              </Icon>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// The read-only view of all scenarios of a Specifications element: Given, When and Then side by side.
// `elements` maps an element id to { name, kind }.
export function ScenariosView({ scenarios, elements, onClose }) {
  const backdrop = useBackdropClose(onClose);
  const modal = useModalFocus();
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const box = (label, entries, color, error) => {
    const filled = entries.length > 0 || !!error;
    return (
      <div className={`sv-box${filled ? ` ${error ? 'error' : color}` : ''}`}>
        <div className="sv-box-head">{label}</div>
        <div className="sv-box-body">
          {filled ? (
            <>
              {entries.map((e, i) => {
                const element = elements.get(e.element);
                return (
                  <span key={i} className={`sv-chip ${e.kind ?? element?.kind ?? ''}`}>
                    {e.name ?? element?.name ?? 'Untitled'}
                    {!e.name && element?.isList && ' []'}
                  </span>
                );
              })}
              {error && <span className="sv-error">{error}</span>}
            </>
          ) : (
            <span className="sv-none">—</span>
          )}
        </div>
      </div>
    );
  };

  return createPortal(
    <div className="info-backdrop" {...backdrop}>
      <div ref={modal} tabIndex={-1} className="scenarios-view" role="dialog" aria-modal="true" aria-label="Scenarios">
              <div className="info-title">Scenarios<CloseButton onClose={onClose} /></div>
        <div className="sv-body">
          {scenarios.length ? (
            scenarios.map((s) => (
              <section key={s.id} className="sv-scenario">
                <h3>{s.name}</h3>
                <div className="sv-row">
                  {box('Given', s.given, 'event')}
                  <span className="sv-arrow">→</span>
                  {box(
                    'When',
                    s.when?.type === 'query'
                      ? [{ element: s.when.readModel, name: s.when.name, kind: 'query' }]
                      : s.when
                        ? [s.when]
                        : [],
                    s.when?.type === 'query' ? 'query' : 'command'
                  )}
                  <span className="sv-arrow">→</span>
                  {box('Then', s.then, s.when?.type === 'query' ? 'read_model' : 'event', s.error || null)}
                </div>
              </section>
            ))
          ) : (
            <div className="sv-none">No scenarios yet</div>
          )}
        </div>
        <div className="info-actions">
          <button onClick={onClose} title="Close (Esc)">
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

let keySeq = 0;
// A chosen element with its example data; `rows` hold the free entries of an element without fields.
const newEntry = (element, example = {}) => ({
  key: ++keySeq,
  element,
  example,
  rows: rowsOf(example),
  items: Array.isArray(example) ? example.map((value) => ({ key: ++keySeq, value, rows: rowsOf(value) })) : [],
});
const newQuery = (readModel, name = '', example = {}) => ({
  key: ++keySeq,
  type: 'query',
  name,
  readModel,
  example,
  rows: rowsOf(example),
});
const elementIdOf = (e) => (e?.type === 'query' ? e.readModel : e?.element);

const SECTIONS = {
  given: { label: 'Given', key: 'G', kind: 'event', plural: 'Events' },
  when: { label: 'When', key: 'W', kind: 'command', plural: 'Commands' },
  then: { label: 'Then', key: 'T', kind: 'event', plural: 'Events' },
};

const isTyping = (t) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

// The list to choose an Event, Command or State Read Read Model from: a filter field (name or
// slice) over boxes in the element's colour, like the search box (R1e). Arrows and Enter choose.
function ElementPicker({ options, empty, onPick }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const activeRow = useRef(null);
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () => (q ? options.filter((c) => `${c.name} ${c.where}`.toLowerCase().includes(q)) : options),
    [options, q],
  );
  const current = Math.min(active, shown.length - 1);

  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' });
  }, [current, shown]);

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === 'Enter' && shown[current]) {
      e.preventDefault();
      onPick(shown[current]);
    }
  };

  return (
    <div className="gwt-menu" role="menu">
      <input
        autoFocus
        className="gwt-filter"
        value={query}
        placeholder="Filter by name or slice"
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="gwt-options">
        {shown.length ? (
          shown.map((c, i) => (
            <button
              key={c.id}
              type="button"
              role="menuitem"
              ref={i === current ? activeRow : null}
              className={`gwt-option${i === current ? ' active' : ''}`}
              style={{ background: KINDS[c.kind].color }}
              onMouseMove={() => setActive(i)}
              onClick={() => onPick(c)}
            >
              <span className={`gwt-option-name${c.name ? '' : ' empty'}`}>
                {c.name || 'Untitled'}
                {c.isList && ' []'}
              </span>
              <small>{c.where}</small>
            </button>
          ))
        ) : (
          <div className="gwt-none">{options.length ? 'No element found' : empty}</div>
        )}
      </div>
    </div>
  );
}

const draftOf = (scenario, byId) => {
  const entry = (e) => {
    const candidate = byId.get(e.element);
    const example =
      candidate?.kind === 'read_model' && candidate.isList && !Array.isArray(e.example) ? [e.example] : e.example;
    return newEntry(e.element, example);
  };
  return {
    name: scenario?.name ?? '',
    description: scenario?.description ?? '',
    given: (scenario?.given ?? []).map(entry),
    when: scenario?.when
      ? scenario.when.type === 'query'
        ? newQuery(scenario.when.readModel, scenario.when.name, scenario.when.example)
        : entry(scenario.when)
      : null,
    then: (scenario?.then ?? []).map(entry),
    error: scenario?.error ?? null,
  };
};

// The popup keeps scenario drafts until Save. `candidates` are Chapter Events and Commands
// (including Event copies for State Read Given), plus current-slice original Read Models.
export function ScenarioDialog({ scenario, scenarios, candidates, businessRules = '', initialBusinessRules = false, stateRead = false, onSave, onClose }) {
  const byId = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates]);
  const [businessRulesActive, setBusinessRulesActive] = useState(initialBusinessRules);
  const [rulesText, setRulesText] = useState(businessRules);
  const [activeId, setActiveId] = useState(scenario?.id ?? null);
  const [drafts, setDrafts] = useState(() => new Map([[scenario?.id ?? null, draftOf(scenario, byId)]]));
  const changed = useRef(new Set(scenario || initialBusinessRules ? [] : [null]));
  const draft = drafts.get(activeId);
  const setDraft = (update) => {
    changed.current.add(activeId);
    setDrafts((ds) => new Map(ds).set(activeId, update(ds.get(activeId))));
  };
  const navigation = scenario || initialBusinessRules ? scenarios : [...scenarios, { id: null, name: 'New scenario' }];
  const [selected, setSelected] = useState(null); // key of the entry whose example data is shown
  const [picker, setPicker] = useState(null); // section whose list of elements is open
  const [problem, setProblem] = useState('');
  const [focusError, setFocusError] = useState(false);
  const errorInput = useRef(null);
  const titleInput = useRef(null);
  const activeNavigation = useRef(null);
  const [titleMissing, setTitleMissing] = useState(false);
  const backdrop = useBackdropClose(onClose);
  const modal = useModalFocus();
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const entries = [...draft.given, ...(draft.when ? [draft.when] : []), ...draft.then];
  const current = entries.find((e) => e.key === selected);
  const queryMode = draft.when?.type === 'query';
  const readModels = candidates.filter((candidate) => candidate.kind === 'read_model');

  const switchScenario = (id) => {
    if (id === activeId && !businessRulesActive) return;
    setBusinessRulesActive(false);
    setDrafts((ds) => ds.has(id) ? ds : new Map(ds).set(id, draftOf(scenarios.find((s) => s.id === id), byId)));
    setActiveId(id);
    setSelected(null);
    setPicker(null);
    setProblem('');
    setTitleMissing(false);
    setFocusError(false);
  };
  const switchBusinessRules = () => {
    setBusinessRulesActive(true);
    setPicker(null);
    setProblem('');
    setTitleMissing(false);
    setFocusError(false);
  };

  useEffect(() => {
    activeNavigation.current?.focus({ preventScroll: true });
  }, [activeId, businessRulesActive]);

  useEffect(() => {
    if (titleMissing) titleInput.current?.focus();
  }, [activeId, titleMissing]);

  const createQuery = (readModel) => {
    if (draft.error !== null) {
      setProblem('Remove Then Error before adding a Query.');
      return;
    }
    if (draft.then.some((entry) => byId.get(entry.element)?.kind !== 'read_model')) {
      setProblem('Remove Then Events before adding a Query.');
      return;
    }
    const query = newQuery(readModel);
    const resultExample = byId.get(readModel)?.isList ? [] : {};
    setPicker(null);
    setSelected(query.key);
    setProblem('');
    set({ when: query, then: draft.then.length ? draft.then : [newEntry(readModel, resultExample)] });
  };
  const open = (section) => {
    if (section === 'then' && (draft.error !== null || ((stateRead || queryMode) && draft.then.length))) return;
    if (section === 'when' && stateRead) {
      if (queryMode) return;
      if (draft.then.length) {
        createQuery(draft.then[0].element);
        return;
      }
      if (readModels.length === 1) {
        createQuery(readModels[0].id);
        return;
      }
    }
    setPicker((p) => (p === section ? null : section));
  };
  const pick = (section, candidate) => {
    if (section === 'when' && stateRead) {
      createQuery(draft.then[0]?.element ?? candidate.id);
      return;
    }
    if (section === 'then' && (stateRead || queryMode) && draft.then.length) return;
    const entry = newEntry(candidate.id, section === 'then' && candidate.isList ? [] : {});
    setPicker(null);
    setSelected(entry.key);
    setProblem('');
    set(section === 'when' ? { when: entry } : { [section]: [...draft[section], entry] });
  };
  const removeEntry = (section, key) => {
    if (selected === key) setSelected(null);
    if (section === 'when') {
      set({ when: null, ...(queryMode ? { then: [] } : {}) });
      return;
    }
    set({ [section]: draft[section].filter((e) => e.key !== key) });
  };
  const setEntry = (key, patch) =>
    setDraft((d) => {
      const edit = (e) => (e.key === key ? { ...e, ...patch } : e);
      return { ...d, given: d.given.map(edit), when: d.when && edit(d.when), then: d.then.map(edit) };
    });
  const openError = () => {
    if (draft.then.length || stateRead || queryMode) return;
    setPicker(null);
    if (draft.error === null) set({ error: '' });
    setFocusError(true);
  };

  useEffect(() => {
    if (!focusError) return;
    errorInput.current?.focus();
    setFocusError(false);
  }, [focusError]);

  // Arrow keys move the card selection: ←/→ within Given or Then, ↑/↓ between Given, When and Then
  // (the nearest column of the next section). Nothing selected: the first card. Stops at the edges.
  const moveSelection = (dRow, dCol) => {
    const rows = [draft.given, draft.when ? [draft.when] : [], draft.then]
      .map((row) => row.filter((e) => byId.has(elementIdOf(e))))
      .filter((row) => row.length);
    if (!rows.length) return;
    const r = rows.findIndex((row) => row.some((e) => e.key === selected));
    if (r < 0) {
      setSelected(rows[0][0].key);
    } else {
      const c = rows[r].findIndex((e) => e.key === selected);
      const nr = Math.min(Math.max(r + dRow, 0), rows.length - 1);
      const nc = dRow ? Math.min(c, rows[nr].length - 1) : Math.min(Math.max(c + dCol, 0), rows[r].length - 1);
      setSelected(rows[nr][nc].key);
    }
    setProblem('');
  };

  useEffect(() => {
    document.querySelector(`.scenario-dialog [data-entry="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  // Hotkeys (assigned on every render; the listener stays registered).
  const keys = useRef(null);
  keys.current = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (picker) setPicker(null);
      else onClose();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && /^[1-9]$/.test(e.key)) {
      e.preventDefault();
      const target = navigation[Number(e.key) - 1];
      if (target) switchScenario(target.id);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || isTyping(e.target)) return;
    if (businessRulesActive) return;
    const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (arrow) {
      if (picker) return;
      e.preventDefault();
      moveSelection(...arrow);
      return;
    }
    const k = e.key.toLowerCase();
    const section = { g: 'given', w: 'when', t: 'then' }[k];
    if (section) {
      e.preventDefault();
      open(section);
    } else if (k === 'e') {
      e.preventDefault();
      openError();
    }
  };
  useEffect(() => {
    const onKey = (e) => keys.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!picker) return;
    const close = (e) => {
      if (!e.target.closest?.('.gwt-chip-wrap')) setPicker(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [picker]);

  const isListResult = (e) => e.type !== 'query' && byId.get(elementIdOf(e))?.isList === true;
  const nameOf = (e) => {
    const name = (e.type === 'query' ? e.name : byId.get(e.element)?.name) || 'Untitled';
    return isListResult(e) ? `${name} []` : name;
  };
  const kindOf = (e) => (e.type === 'query' ? 'query' : byId.get(e.element)?.kind);
  const fieldsOf = (e) => byId.get(elementIdOf(e))?.fields ?? [];
  const listItemsOf = (e) =>
    (e.items ?? []).map((item) => ({
      ...item,
      value: fieldsOf(e).length ? fitExample(fieldsOf(e), item.value) : item.value,
    }));
  // The example data of an entry: shaped like the element's fields, or its free entries.
  const valueOf = (e) =>
    isListResult(e)
      ? listItemsOf(e).map((item) => (fieldsOf(e).length ? item.value : previewOfRows(item.rows)))
      : fieldsOf(e).length
        ? fitExample(fieldsOf(e), e.example)
        : previewOfRows(e.rows);
  const exampleOf = (e) => {
    if (!isListResult(e)) {
      return fieldsOf(e).length ? { value: valueOf(e) } : valueOfRows(e.rows);
    }
    const fields = fieldsOf(e);
    const items = listItemsOf(e);
    if (fields.length) return { value: items.map((item) => item.value) };
    const values = [];
    for (const [i, item] of items.entries()) {
      const result = valueOfRows(item.rows);
      if (result.error) return { error: `result ${i + 1}: ${result.error}` };
      values.push(result.value);
    }
    return { value: values };
  };
  const addListItem = (e) =>
    setEntry(e.key, {
      items: [...(e.items ?? []), { key: ++keySeq, value: fitExample(fieldsOf(e), {}), rows: [] }],
    });

  const save = () => {
    const saved = [];
    for (const [id, d] of drafts) {
      if (!changed.current.has(id)) continue;
      if (!d.name.trim()) {
        switchScenario(id);
        setTitleMissing(true);
        titleInput.current?.focus();
        return;
      }
      if (d.when?.type === 'query' && !d.when.name.trim()) {
        switchScenario(id);
        setSelected(d.when.key);
        setProblem('A Query needs a name.');
        return;
      }
      if (
        d.when?.type === 'query' &&
        (d.error !== null || d.then.length !== 1 || d.then[0].element !== d.when.readModel)
      ) {
        switchScenario(id);
        setSelected(d.when.key);
        setProblem('A Query needs exactly one matching Read Model in Then and no Then Error.');
        return;
      }
      const values = new Map();
      for (const e of [...d.given, ...(d.when ? [d.when] : []), ...d.then]) {
        const r = exampleOf(e);
        if (r.error) {
          switchScenario(id);
          setSelected(e.key);
          setProblem(`The example data of "${nameOf(e)}" is not valid: ${r.error}`);
          return;
        }
        values.set(e.key, r.value);
      }
      const out = (e) => ({ element: e.element, example: values.get(e.key) });
      saved.push({
        id,
        name: d.name.trim(),
        description: d.description,
        given: d.given.map(out),
        when: d.when
          ? d.when.type === 'query'
            ? { type: 'query', name: d.when.name.trim(), readModel: d.when.readModel, example: values.get(d.when.key) }
            : out(d.when)
          : null,
        then: d.then.map(out),
        error: d.error,
      });
    }
    onSave(saved, rulesText !== businessRules ? (rulesText.trim() ? rulesText : '') : undefined);
  };

  const chip = (section) => {
    const { label, key, kind, plural } = SECTIONS[section];
    const list = section === 'when' ? [] : draft[section];
    const expectedKind =
      section === 'given'
        ? 'event'
        : section === 'when'
          ? stateRead
            ? 'read_model'
            : kind
          : stateRead || queryMode
            ? 'read_model'
            : kind;
    const options = candidates.filter(
      (c) =>
        c.kind === expectedKind &&
        (section !== 'then' || !queryMode || c.id === draft.when.readModel)
    );
    const has = section === 'when' ? !!draft.when : list.length > 0;
    const disabled =
      (section === 'then' && (draft.error !== null || ((stateRead || queryMode) && list.length > 0))) ||
      (section === 'when' && stateRead && queryMode);
    return (
      <span className="gwt-chip-wrap">
        <button
          className="gwt-chip"
          title={
            section === 'when' && stateRead
              ? `Choose a Read Model for the Query (${key})`
              : `Choose ${label === 'Given' || label === 'Then' ? 'an event' : 'the command'} (${key})`
          }
          disabled={disabled}
          onClick={() => open(section)}
        >
          {label} ({key})
        </button>
        {has && !(section === 'when' && stateRead && queryMode) && (
          <button
            className="gwt-more"
            disabled={disabled}
            aria-label={`Choose ${label} element`}
            onClick={() => open(section)}
          >
            ▾
          </button>
        )}
        {picker === section && (
          <ElementPicker
            options={options}
            empty={
              (section === 'when' || section === 'then') && (stateRead || queryMode)
                ? 'No Read Models in this slice'
                : `No ${plural} in this Chapter`
            }
            onPick={(c) => pick(section, c)}
          />
        )}
      </span>
    );
  };

  const card = (section, e) => {
    const c = byId.get(elementIdOf(e));
    if (!c) return null;
    return (
      <div
        key={e.key}
        data-entry={e.key}
        className={`gwt-card ${kindOf(e)}${selected === e.key ? ' selected' : ''}`}
        onClick={() => {
          setSelected(e.key);
          setProblem('');
        }}
      >
        <div className="gwt-card-head">
          {e.type === 'query' ? (
            <input
              className="gwt-card-title-input"
              aria-label="Query name"
              placeholder="Query name"
              value={e.name}
              onFocus={() => setSelected(e.key)}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => {
                setEntry(e.key, { name: event.target.value });
                setProblem('');
              }}
            />
          ) : (
            <span className="gwt-card-title">{nameOf(e)}</span>
          )}
          <button
            aria-label="Remove"
            title="Remove"
            onClick={(ev) => {
              ev.stopPropagation();
              removeEntry(section, e.key);
            }}
          >
            ×
          </button>
        </div>
        <div className="gwt-card-body">
          {e.type === 'query' && (
            <div className="gwt-query-source">
              Read Model: {byId.get(e.readModel)?.name || 'Untitled'}
              {byId.get(e.readModel)?.isList && ' []'}
            </div>
          )}
          {exampleLines(valueOf(e)).map((l, i) => (
            <div key={i} style={{ paddingLeft: l.depth * 8 }}>
              {l.text}
            </div>
          ))}
        </div>
      </div>
    );
  };

  return createPortal(
    <div className="info-backdrop" {...backdrop}>
      <div ref={modal} tabIndex={-1} className={`scenario-dialog${businessRulesActive ? ' business-rules-active' : ''}`} role="dialog" aria-modal="true" aria-label={businessRulesActive ? 'Business rules' : 'Scenario'}>
        <button className="scenario-close" title="Close without saving (Esc)" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <div className="scenario-form">
          <nav className="scenario-nav" aria-label="Scenarios in this card">
            <button
              className="business-rules-selector"
              ref={businessRulesActive ? activeNavigation : null}
              type="button"
              title="Business rules"
              aria-label="Business rules"
              aria-current={businessRulesActive ? 'true' : undefined}
              onClick={switchBusinessRules}
            />
            {navigation.map((s, i) => {
              const name = drafts.get(s.id)?.name || s.name || 'Untitled';
              return (
                <button
                  key={s.id ?? 'new'}
                  ref={!businessRulesActive && s.id === activeId ? activeNavigation : null}
                  type="button"
                  title={i < 9 ? `${name} (Ctrl+${i + 1})` : name}
                  aria-label={`Scenario ${i + 1}: ${name}`}
                  aria-current={!businessRulesActive && s.id === activeId ? 'true' : undefined}
                  onClick={() => switchScenario(s.id)}
                />
              );
            })}
          </nav>
          {businessRulesActive ? (
            <>
              <div className="scenario-field">Business rules</div>
              <div className="scenario-business-rules-editor">
                <MarkdownEditor text={rulesText} onChange={setRulesText} label="Business rules" />
              </div>
            </>
          ) : (
            <>
          <label className="scenario-field">
            Name
            <input
              ref={titleInput}
              spellCheck={false}
              className={titleMissing ? 'invalid' : undefined}
              aria-required="true"
              aria-invalid={titleMissing}
              value={draft.name}
              onChange={(e) => {
                set({ name: e.target.value });
                setProblem('');
                setTitleMissing(false);
              }}
            />
          </label>
          <div className="scenario-field">
            Description
            <div className="scenario-description-editor">
              <MarkdownEditor
                key={activeId ?? 'new'}
                text={draft.description}
                onChange={(description) => set({ description })}
                label="Scenario description"
                autoFocus={false}
              />
            </div>
          </div>
          <div className="gwt-section">
            {chip('given')}
            {draft.given.length > 0 && <div className="gwt-cards">{draft.given.map((e) => card('given', e))}</div>}
          </div>
          <div className="gwt-section">
            {chip('when')}
            {draft.when && card('when', draft.when)}
          </div>
          <div className="gwt-section">
            <div className="gwt-chips">
              {chip('then')}
              <button
                className="gwt-chip gwt-error-chip"
                title="Expect an error instead of events (E)"
                disabled={draft.then.length > 0 || stateRead || queryMode}
                onClick={openError}
              >
                Then Error (E)
              </button>
            </div>
            {draft.then.length > 0 && <div className="gwt-cards">{draft.then.map((e) => card('then', e))}</div>}
            {draft.error !== null && (
              <div className="gwt-error">
                <div className="gwt-error-label">
                  In case you expect an error
                  <button aria-label="Remove the error" title="Remove" onClick={() => set({ error: null })}>
                    ×
                  </button>
                </div>
                <input
                  ref={errorInput}
                  value={draft.error}
                  onChange={(e) => set({ error: e.target.value })}
                />
              </div>
            )}
          </div>
            </>
          )}
          <div className="scenario-actions">
            {problem && <span className="scenario-problem">{problem}</span>}
            <button className="primary" title="Save (Ctrl+S)" onClick={save}>
              Save
            </button>
            <button title="Cancel (Esc)" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
        {!businessRulesActive && <div className="scenario-example">
          {current ? (
            <>
              <div className={`scenario-example-head ${kindOf(current)}`}>
                {current.type === 'query' ? (
                  <input
                    className="scenario-example-title scenario-example-title-input"
                    aria-label="Query name"
                    placeholder="Query name"
                    value={current.name}
                    onChange={(event) => {
                      setEntry(current.key, { name: event.target.value });
                      setProblem('');
                    }}
                  />
                ) : (
                  <div className="scenario-example-title">{nameOf(current)}</div>
                )}
                <div className="scenario-example-sub">Example data</div>
              </div>
              {isListResult(current) ? (
                <ExampleList
                  fields={fieldsOf(current)}
                  items={listItemsOf(current)}
                  onChange={(items) => setEntry(current.key, { items })}
                  onAdd={() => addListItem(current)}
                />
              ) : fieldsOf(current).length ? (
                <ExampleTree
                  key={current.key}
                  fields={fieldsOf(current)}
                  value={valueOf(current)}
                  onChange={(example) => setEntry(current.key, { example })}
                />
              ) : (
                <FreeEntries key={current.key} rows={current.rows} onChange={(rows) => setEntry(current.key, { rows })} />
              )}
            </>
          ) : (
            <div className="scenario-example-none">Select an Event, Command, Read Model or Query to edit its example data.</div>
          )}
        </div>}
      </div>
    </div>,
    document.body
  );
}
