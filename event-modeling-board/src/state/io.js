import { LANE_WIDTH, LANE_HEIGHT, SLICE_MIN_WIDTH, SLICE_TYPES, sliceType, KINDS, DEFAULT_PROCESSOR_ICON, PROCESSOR_ICONS, kindW, padOf, LANE_COLORS, NOTE_COLORS, LANE_TYPES, LANE_TYPE_ORDER, REQUIRED_LANE_TYPES, SLICE_MIN_X, stickyW, stickyH, slices, lanesOf, chaptersOf, sliceOf, normalize, makeChapter, makeSlice, makeLane, makeEdge } from '../model/model.js';

import { FIELD_FLAGS, FIELD_TYPES, OBJECT, hasFields, serializeFields } from '../model/fields.js';
import { isExampleValue } from '../model/examples.js';
import { validateViews, validateViewState } from '../../../cli/board/screen-views.js';

export const compareIds = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const serializeScenario = (s) => {
  const entry = (e) => ({ element: e.element, example: structuredClone(e.example) });
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    given: s.given.map(entry),
    when: s.when
      ? s.when.type === 'query'
        ? { type: 'query', name: s.when.name, readModel: s.when.readModel, example: structuredClone(s.when.example) }
        : entry(s.when)
      : null,
    then: s.then.map(entry),
    error: s.error,
  };
};

const serializedChapters = new Map();
const chapterTexts = new WeakMap();
const sameInputs = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

// The export file (section 6): the one complete description of the board. Values that follow
// from the layout rules are left out. Field order is fixed so the same board always gives
// the same text.
export function serialize(nodes, edges, contexts, info = '') {
  const kindOf = new Map(nodes.map((n) => [n.id, n.type]));
  const targetsOf = new Map();
  for (const e of edges) {
    const kind = kindOf.get(e.source);
    const targetKind = kindOf.get(e.target);
    if (e.source === e.target) continue;
    if (kind === 'slice' ? targetKind !== 'chapter' : kind !== targetKind) continue;
    if (kind !== 'chapter' && kind !== 'slice' && kind !== 'sticky') continue;
    if (!targetsOf.has(e.source)) targetsOf.set(e.source, new Set());
    targetsOf.get(e.source).add(e.target);
  }

  const children = new Map();
  for (const n of nodes) {
    if (!children.has(n.parentId)) children.set(n.parentId, []);
    children.get(n.parentId).push(n);
  }
  const chapterIds = new Set(chaptersOf(nodes).map((ch) => ch.id));
  for (const id of serializedChapters.keys()) if (!chapterIds.has(id)) serializedChapters.delete(id);
  const order = new Map(); // id -> position in the file, which orders every connectsTo
  const bases = chaptersOf(nodes)
    .sort(
      (a, b) => a.position.x - b.position.x || a.position.y - b.position.y || compareIds(a.id, b.id)
    )
    .map((ch) => {
      const local = children.get(ch.id) ?? [];
      const context = contexts.some((c) => c.id === ch.data.context) ? ch.data.context : contexts[0].id;
      // Ignore UI bookkeeping, but retain measured sizes used for slice and lane membership.
      const inputs = [context, ...[ch, ...local].flatMap((n) => [
        n.id, n.type, n.parentId, n.position.x, n.position.y, n.data,
        n.type === 'sticky' ? stickyH(n) : 0, n.type === 'sticky' ? stickyW(n) : 0,
      ])];
      const cached = serializedChapters.get(ch.id);
      if (cached && sameInputs(cached.inputs, inputs)) return cached.base;
      const lanes = lanesOf(local, ch.id);
      const laneIndex = new Map(lanes.map((l, i) => [l.id, i]));
      const laneOf = (n) => {
        const cy = n.position.y + stickyH(n) / 2;
        let found = lanes[0];
        for (const l of lanes) if (cy >= l.position.y) found = l;
        return found;
      };
      const chapterSlices = slices(local, ch.id);
      const bySlice = new Map(chapterSlices.map((s) => [s.id, []]));
      for (const n of local) {
        if (n.type !== 'sticky' || n.parentId !== ch.id) continue;
        const sl = sliceOf(chapterSlices, n);
        if (sl) bySlice.get(sl.id).push({ n, lane: laneOf(n) });
      }
      const base = {
        id: ch.id,
        name: ch.data.name,
        ...(ch.data.info ? { info: ch.data.info } : {}),
        context,
        x: ch.position.x,
        y: ch.position.y,
        connectsTo: [],
        lanes: lanes.map((l) => ({
          id: l.id,
          name: l.data.label,
          type: l.data.type.toUpperCase(),
          ...(l.data.info ? { info: l.data.info } : {}),
          color: l.data.color,
        })),
        slices: chapterSlices.map((sl) => ({
          id: sl.id,
          name: sl.data.name,
          ...(sl.data.updatedAt === undefined ? {} : { updatedAt: sl.data.updatedAt }),
          ...(sl.data.info ? { info: sl.data.info } : {}),
          ...(sl.data.flowEnd ? { flowEnd: true } : {}),
          ...(sl.data.informational ? { informational: true } : {}),
          type: sliceType(bySlice.get(sl.id).map(({ n, lane }) => ({ kind: n.data.kind, lane: lane.data.type }))),
          width: sl.data.width,
          connectsTo: [],
          elements: bySlice
            .get(sl.id)
            .sort(
              (a, b) =>
                a.n.position.x - b.n.position.x ||
                laneIndex.get(a.lane.id) - laneIndex.get(b.lane.id) ||
                compareIds(a.n.id, b.n.id)
            )
            .map(({ n, lane }) => {
              const links = [];
              // A linked copy has no content of its own: it names its original (R3.22).
              if (n.data.copyOf) {
                return {
                  id: n.id,
                  type: n.data.kind.toUpperCase(),
                  lane: lane.id,
                  copyOf: n.data.copyOf,
                  ...(n.data.kind === 'screen' && n.data.selectedView ? { selectedView: n.data.selectedView } : {}),
                  ...(n.data.kind === 'screen' && n.data.viewHighlights ? { viewHighlights: n.data.viewHighlights } : {}),
                  ...(n.data.kind === 'screen' && n.data.viewMovieStripExclusions ? { viewMovieStripExclusions: n.data.viewMovieStripExclusions } : {}),
                  x: n.position.x - sl.position.x,
                  connectsTo: links,
                };
              }
              return {
                id: n.id,
                type: n.data.kind.toUpperCase(),
                lane: lane.id,
                name: n.data.name ?? '',
                ...(n.data.info && n.data.kind !== 'specifications' ? { info: n.data.info } : {}),
                ...(n.data.kind === 'processor' ? { icon: n.data.icon ?? DEFAULT_PROCESSOR_ICON } : {}),
                ...(n.data.kind === 'read_model' && n.data.isList ? { isList: true } : {}),
                ...(n.data.kind === 'specifications' ? { scenarios: n.data.scenarios.map(serializeScenario) } : {}),
                ...(n.data.kind === 'notes' && n.data.markdown ? { markdown: n.data.markdown } : {}),
                ...(n.data.kind === 'notes' && n.data.color ? { color: n.data.color } : {}),
                ...(n.data.kind === 'screen' && n.data.views?.length ? { views: n.data.views } : {}),
                ...(n.data.kind === 'screen' && n.data.selectedView ? { selectedView: n.data.selectedView } : {}),
                ...(n.data.kind === 'screen' && n.data.viewHighlights ? { viewHighlights: n.data.viewHighlights } : {}),
                ...(n.data.kind === 'screen' && n.data.viewMovieStripExclusions ? { viewMovieStripExclusions: n.data.viewMovieStripExclusions } : {}),
                ...(n.data.fields?.length ? { fields: serializeFields(n.data.fields) } : {}),
                x: n.position.x - sl.position.x,
                connectsTo: links,
                ...(n.data.kind === 'specifications' && n.data.businessRules ? { businessRules: n.data.businessRules } : {}),
              };
            }),
        })),
      };
      serializedChapters.set(ch.id, { inputs, base });
      return base;
    });

  const elementsOf = (chapter) => chapter.slices.flatMap((sl) => sl.elements);
  for (const ch of bases) {
    order.set(ch.id, order.size);
    for (const el of elementsOf(ch)) order.set(el.id, order.size);
  }
  const chapters = bases.map((ch) => {
    const links = new Map([ch, ...ch.slices, ...elementsOf(ch)].map(({ id }) => [
      id,
      [...(targetsOf.get(id) ?? [])]
        .filter((t) => order.has(t))
        .sort((a, b) => order.get(a) - order.get(b)),
    ]));
    const linkKey = JSON.stringify([...links.values()]);
    const cached = serializedChapters.get(ch.id);
    if (cached.linkKey === linkKey) return cached.linked;
    cached.linkKey = linkKey;
    cached.linked = {
      ...ch,
      connectsTo: links.get(ch.id),
      slices: ch.slices.map((sl) => ({
        ...sl,
        connectsTo: links.get(sl.id),
        elements: sl.elements.map((el) => ({ ...el, connectsTo: links.get(el.id) })),
      })),
    };
    return cached.linked;
  });
  return {
    format: 'event-model',
    ...(info ? { info } : {}),
    contexts: contexts.map((c) => ({
      id: c.id, name: c.name, ...(c.info ? { info: c.info } : {}),
      ...(c.tasks?.length ? { tasks: c.tasks.map(({ id, title, description, status, chapter }) => ({ id, title, description, status, chapter })) } : {}),
    })),
    chapters,
  };
}

export function boardText(nodes, edges, contexts, info = '') {
  const { chapters, ...header } = serialize(nodes, edges, contexts, info);
  const texts = chapters.map((ch) => {
    if (!chapterTexts.has(ch)) chapterTexts.set(ch, JSON.stringify(ch));
    return chapterTexts.get(ch);
  });
  return `${JSON.stringify(header).slice(0, -1)},"chapters":[${texts.join(',')}]}`;
}

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const hasKey = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Reads the export file (section 7). The whole file is checked before anything is built; the
// first problem throws an Error that names where it is. Returns { nodes, edges }.
export function parseBoard(text) {
  const fail = (path, message) => {
    throw new Error(`${path || 'file'}: ${message}`);
  };
  const at = (path, key) => (path ? `${path}.${key}` : key);
  const object = (v, keys, path, optional = []) => {
    if (!isObject(v)) fail(path, 'must be an object');
    for (const k of keys) if (!hasKey(v, k)) fail(at(path, k), 'is missing');
    for (const k of Object.keys(v)) {
      if (!keys.includes(k) && !optional.includes(k)) fail(at(path, k), 'is not allowed');
    }
  };
  const list = (v, path, nonEmpty) => {
    if (!Array.isArray(v)) fail(path, 'must be a list');
    if (nonEmpty && !v.length) fail(path, 'must not be empty');
  };
  const string = (v, path) => {
    if (typeof v !== 'string') fail(path, 'must be a text');
  };
  const name = (v, path) => {
    string(v, path);
    if (!v.trim()) fail(path, 'must not be empty');
  };
  const number = (v, path) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a finite number');
  };

  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`file: not valid JSON (${err.message})`);
  }
  if (isObject(data) && !hasKey(data, 'format')) {
    fail('format', 'is missing');
  }
  object(data, ['format', 'contexts', 'chapters'], '', ['info']);
  if (data.format !== 'event-model') fail('format', 'must be "event-model"');
  if (hasKey(data, 'info')) {
    string(data.info, 'info');
    if (data.info === '') fail('info', 'must be left out when empty');
  }
  list(data.contexts, 'contexts', true);
  list(data.chapters, 'chapters');

  const kindOf = new Map(); // id -> context | chapter | lane | slice | element
  const claim = (id, kind, path) => {
    if (typeof id !== 'string' || !id) fail(path, 'must be a non-empty text');
    if (kindOf.has(id)) fail(path, `duplicate id "${id}"`);
    kindOf.set(id, kind);
  };
  const links = []; // connectsTo lists to check once every id is known
  const unconnectable = new Set(); // ids of Specifications and Notes elements
  const elements = new Map(); // element id -> { chapter, type, copy }
  const copies = []; // linked copies' copyOf ids, checked once every element is known
  const references = []; // scenario entries' element ids, checked once every element is known
  const exampleData = (v, path, allowList = false) => {
    const listOfObjects = allowList && Array.isArray(v) && v.every(isObject);
    if (!isObject(v) && !listOfObjects) fail(path, 'must be an object or a list of result objects');
    if (!isExampleValue(v)) fail(path, 'values must be text, true/false, lists or objects of these');
    return structuredClone(v);
  };
  const scenarioEntry = (v, path, chapter, type, options = {}) => {
    object(v, ['element', 'example'], path);
    string(v.element, at(path, 'element'));
    const example = exampleData(v.example, at(path, 'example'), options.listResult);
    references.push({
      path: at(path, 'element'),
      examplePath: at(path, 'example'),
      example,
      id: v.element,
      chapter,
      type,
      ...options,
    });
    return { element: v.element, example };
  };
  const scenarioQuery = (v, path, chapter, slice, stateRead) => {
    object(v, ['type', 'name', 'readModel', 'example'], path);
    if (v.type !== 'query') fail(at(path, 'type'), 'must be "query"');
    if (!stateRead) fail(path, 'a Query is only valid in a STATE_READ slice');
    name(v.name, at(path, 'name'));
    string(v.readModel, at(path, 'readModel'));
    references.push({ path: at(path, 'readModel'), id: v.readModel, chapter, type: 'read_model', slice, sameSlice: true });
    return {
      type: 'query',
      name: v.name,
      readModel: v.readModel,
      example: exampleData(v.example, at(path, 'example')),
    };
  };
  const scenarioList = (v, path, chapter, slice, stateRead) => {
    list(v, path);
    return v.map((s, si) => {
      const sp = `${path}[${si}]`;
      object(s, ['id', 'name', 'description', 'given', 'when', 'then', 'error'], sp);
      claim(s.id, 'scenario', at(sp, 'id'));
      name(s.name, at(sp, 'name'));
      string(s.description, at(sp, 'description'));
      list(s.given, at(sp, 'given'));
      const given = s.given.map((e, i) =>
        scenarioEntry(e, `${at(sp, 'given')}[${i}]`, chapter, 'event', { allowCopy: stateRead })
      );
      const when =
        s.when === null
          ? null
          : isObject(s.when) && s.when.type === 'query'
            ? scenarioQuery(s.when, at(sp, 'when'), chapter, slice, stateRead)
            : scenarioEntry(s.when, at(sp, 'when'), chapter, 'command');
      list(s.then, at(sp, 'then'));
      const resultType = when?.type === 'query' ? 'read_model' : 'event';
      const then = s.then.map((e, i) =>
        scenarioEntry(
          e,
          `${at(sp, 'then')}[${i}]`,
          chapter,
          resultType,
          when?.type === 'query' ? { slice, sameSlice: true, listResult: true } : {}
        )
      );
      if (s.error !== null) {
        string(s.error, at(sp, 'error'));
        if (then.length) fail(at(sp, 'error'), 'must be null when "then" is not empty');
      }
      if (when?.type === 'query') {
        if (then.length !== 1) fail(at(sp, 'then'), 'a Query needs exactly one Read Model');
        if (then[0].element !== when.readModel) fail(at(sp, 'then'), 'must use the Query Read Model');
        if (s.error !== null) fail(at(sp, 'error'), 'must be null for a Query');
      }
      return { id: s.id, name: s.name, description: s.description, given, when, then, error: s.error };
    });
  };
  // A list of fields (R9.6); `object` fields hold their own list. Names are unique per list.
  const fieldList = (v, path, ids = new Set()) => {
    list(v, path);
    const names = new Set();
    return v.map((f, i) => {
      const fp = `${path}[${i}]`;
      const isObj = isObject(f) && f.type === OBJECT;
      object(f, ['name', 'type', 'list', ...FIELD_FLAGS.map((x) => x.key), ...(isObj ? ['fields'] : [])], fp, ['id', 'inheritedFrom']);
      name(f.name, at(fp, 'name'));
      if (names.has(f.name)) fail(at(fp, 'name'), `field name "${f.name}" is used twice`);
      names.add(f.name);
      if (!FIELD_TYPES.includes(f.type)) fail(at(fp, 'type'), `must be one of ${FIELD_TYPES.join(', ')}`);
      for (const k of ['list', ...FIELD_FLAGS.map((x) => x.key)]) {
        if (typeof f[k] !== 'boolean') fail(at(fp, k), 'must be true or false');
      }
      let id;
      if (f.id !== undefined) {
        name(f.id, at(fp, 'id'));
        if (ids.has(f.id)) fail(at(fp, 'id'), `duplicate field id "${f.id}"`);
        ids.add(f.id);
        id = f.id;
      }
      let inheritedFrom;
      if (f.inheritedFrom !== undefined) {
        object(f.inheritedFrom, ['elementId', 'id', 'fieldPath'], at(fp, 'inheritedFrom'));
        name(f.inheritedFrom.elementId, at(at(fp, 'inheritedFrom'), 'elementId'));
        name(f.inheritedFrom.id, at(at(fp, 'inheritedFrom'), 'id'));
        if (id !== f.inheritedFrom.id) {
          fail(at(at(fp, 'inheritedFrom'), 'id'), 'must match the field id');
        }
        list(f.inheritedFrom.fieldPath, at(at(fp, 'inheritedFrom'), 'fieldPath'));
        if (!f.inheritedFrom.fieldPath.length) fail(at(at(fp, 'inheritedFrom'), 'fieldPath'), 'must not be empty');
        f.inheritedFrom.fieldPath.forEach((part, j) => name(part, at(at(at(fp, 'inheritedFrom'), 'fieldPath'), j)));
        inheritedFrom = structuredClone(f.inheritedFrom);
      }
      const { name: n, type, list: isList } = f;
      return {
        name: n,
        type,
        list: isList,
        ...Object.fromEntries(FIELD_FLAGS.map(({ key }) => [key, f[key]])),
        ...(id ? { id } : {}),
        ...(inheritedFrom ? { inheritedFrom } : {}),
        ...(isObj ? { fields: fieldList(f.fields, at(fp, 'fields'), ids) } : {}),
      };
    });
  };
  // Types are written in upper case (R6.4, R6.5). The code works with lower case, so an element
  // or lane `type` is converted here; a value not in upper case is left as it is and fails the
  // checks that follow.
  const upper = (names) => names.map((x) => x.toUpperCase()).join(', ');
  const exportType = (item, path, allowed) => {
    if (!isObject(item) || typeof item.type !== 'string') return;
    if (item.type !== item.type.toUpperCase()) fail(at(path, 'type'), `must be one of ${upper(allowed)}`);
    item.type = item.type.toLowerCase();
  };
  const optionalInfo = (item, path) => {
    if (!hasKey(item, 'info')) return;
    string(item.info, at(path, 'info'));
    if (item.info === '') fail(at(path, 'info'), 'must be left out when empty');
  };
  const nodes = [];
  const contexts = [];

  data.contexts.forEach((x, xi) => {
    const xp = `contexts[${xi}]`;
    object(x, ['id', 'name'], xp, ['info', 'tasks']);
    claim(x.id, 'context', at(xp, 'id'));
    name(x.name, at(xp, 'name'));
    optionalInfo(x, xp);
    const tasks = [];
    if (hasKey(x, 'tasks')) {
      list(x.tasks, at(xp, 'tasks'));
      x.tasks.forEach((task, ti) => {
        const tp = `${xp}.tasks[${ti}]`;
        object(task, ['id', 'title', 'description', 'status', 'chapter'], tp);
        claim(task.id, 'task', at(tp, 'id'));
        name(task.title, at(tp, 'title'));
        string(task.description, at(tp, 'description'));
        if (!['Open', 'Done'].includes(task.status)) fail(at(tp, 'status'), 'must be Open or Done');
        if (task.chapter !== null && !data.chapters.some((c) => isObject(c) && c.id === task.chapter && c.context === x.id)) {
          fail(at(tp, 'chapter'), 'must be null or a Chapter id of this Context');
        }
        tasks.push({ id: task.id, title: task.title, description: task.description, status: task.status, chapter: task.chapter });
      });
    }
    contexts.push({ id: x.id, name: x.name, ...(x.info ? { info: x.info } : {}), ...(tasks.length ? { tasks } : {}) });
  });

  data.chapters.forEach((c, ci) => {
    const cp = `chapters[${ci}]`;
    object(c, ['id', 'name', 'context', 'x', 'y', 'connectsTo', 'lanes', 'slices'], cp, ['info']);
    claim(c.id, 'chapter', at(cp, 'id'));
    name(c.name, at(cp, 'name'));
    optionalInfo(c, cp);
    string(c.context, at(cp, 'context'));
    if (!contexts.some((x) => x.id === c.context)) {
      fail(at(cp, 'context'), `no context with id "${c.context}"`);
    }
    number(c.x, at(cp, 'x'));
    number(c.y, at(cp, 'y'));
    list(c.connectsTo, at(cp, 'connectsTo'));
    links.push({ owner: c.id, kind: 'chapter', path: at(cp, 'connectsTo'), ids: c.connectsTo });
    list(c.lanes, at(cp, 'lanes'), true);
    list(c.slices, at(cp, 'slices'), true);
    nodes.push(makeChapter(c.id, c.x, c.y, c.name, c.context, c.info));

    const laneY = new Map();
    const laneType = new Map();
    c.lanes.forEach((l, li) => {
      const lp = `${cp}.lanes[${li}]`;
      exportType(l, lp, LANE_TYPE_ORDER);
      object(l, ['id', 'name', 'type', 'color'], lp, ['info']);
      claim(l.id, 'lane', at(lp, 'id'));
      name(l.name, at(lp, 'name'));
      if (typeof l.type !== 'string' || !hasKey(LANE_TYPES, l.type)) {
        fail(at(lp, 'type'), `must be one of ${upper(LANE_TYPE_ORDER)}`);
      }
      if (li > 0 && LANE_TYPE_ORDER.indexOf(l.type) < LANE_TYPE_ORDER.indexOf(c.lanes[li - 1].type)) {
        fail(at(lp, 'type'), `lanes must be in the order ${upper(LANE_TYPE_ORDER)}`);
      }
      optionalInfo(l, lp);
      if (!LANE_COLORS.includes(l.color)) {
        fail(at(lp, 'color'), `must be one of ${LANE_COLORS.join(', ')}`);
      }
      laneY.set(l.id, li * LANE_HEIGHT);
      laneType.set(l.id, l.type);
      nodes.push(makeLane(l.id, c.id, l.type, l.name, li * LANE_HEIGHT, l.color, LANE_WIDTH, l.info));
    });
    for (const t of REQUIRED_LANE_TYPES) {
      if (!c.lanes.some((l) => l.type === t)) {
        fail(at(cp, 'lanes'), `needs at least one lane of type ${t}`);
      }
    }

    let cursor = SLICE_MIN_X;
    c.slices.forEach((sl, si) => {
      const sp = `${cp}.slices[${si}]`;
      object(sl, ['id', 'name', 'type', 'width', 'connectsTo', 'elements'], sp, ['info', 'flowEnd', 'informational', 'updatedAt']);
      claim(sl.id, 'slice', at(sp, 'id'));
      name(sl.name, at(sp, 'name'));
      if (hasKey(sl, 'updatedAt') && (!Number.isSafeInteger(sl.updatedAt) || sl.updatedAt < 0)) {
        fail(at(sp, 'updatedAt'), 'must be a non-negative safe integer');
      }
      // The type is worked out from the elements (R5b): the stored value is only checked to be valid.
      if (sl.type !== null && !SLICE_TYPES.includes(sl.type)) {
        fail(at(sp, 'type'), `must be null or one of ${SLICE_TYPES.join(', ')}`);
      }
      optionalInfo(sl, sp);
      if (hasKey(sl, 'flowEnd') && sl.flowEnd !== true) {
        fail(at(sp, 'flowEnd'), 'must be true, or left out when the slice is not a flow end');
      }
      if (hasKey(sl, 'informational') && sl.informational !== true) {
        fail(at(sp, 'informational'), 'must be true, or left out when the slice is not informational');
      }
      number(sl.width, at(sp, 'width'));
      if (sl.width < SLICE_MIN_WIDTH) fail(at(sp, 'width'), `must be at least ${SLICE_MIN_WIDTH}`);
      list(sl.connectsTo, at(sp, 'connectsTo'));
      links.push({ owner: sl.id, chapter: c.id, kind: 'chapter', path: at(sp, 'connectsTo'), ids: sl.connectsTo });
      list(sl.elements, at(sp, 'elements'));
      const width = sl.width;
      const sliceNode = makeSlice(sl.id, cursor, width, sl.name, c.id, sl.info, sl.flowEnd, sl.informational);
      if (hasKey(sl, 'updatedAt')) sliceNode.data.updatedAt = sl.updatedAt;
      nodes.push(sliceNode);
      const stateRead =
        sl.elements.every((item) => isObject(item) && typeof item.type === 'string' && typeof item.lane === 'string' && laneType.has(item.lane)) &&
        sliceType(sl.elements.map((item) => ({ kind: item.type.toLowerCase(), lane: laneType.get(item.lane) }))) === 'STATE_READ';

      const specCells = new Set(); // Spec lanes already holding an element in this slice
      sl.elements.forEach((el, ei) => {
        const ep = `${sp}.elements[${ei}]`;
        exportType(el, ep, Object.keys(KINDS));
        const isSpecifications = isObject(el) && el.type === 'specifications';
        const isCopy = isObject(el) && hasKey(el, 'copyOf');
        object(
          el,
          ['id', 'type', 'lane', isCopy ? 'copyOf' : 'name', 'x', 'connectsTo', ...(isSpecifications ? ['scenarios'] : [])],
          ep,
          isCopy ? ['selectedView', 'viewHighlights', 'viewMovieStripExclusions'] : ['views', 'selectedView', 'viewHighlights', 'viewMovieStripExclusions', 'markdown', 'color', 'info', 'icon', 'isList', 'fields', 'businessRules']
        );
        claim(el.id, 'element', at(ep, 'id'));
        if (typeof el.type !== 'string' || !hasKey(KINDS, el.type)) {
          fail(at(ep, 'type'), `must be one of ${upper(Object.keys(KINDS))}`);
        }
        string(el.lane, at(ep, 'lane'));
        if (!laneY.has(el.lane)) {
          fail(at(ep, 'lane'), `no lane with id "${el.lane}" in this chapter`);
        }
        if (!LANE_TYPES[laneType.get(el.lane)].kinds.includes(el.type)) {
          fail(at(ep, 'lane'), `a ${laneType.get(el.lane)} lane does not take ${el.type} elements`);
        }
        if (laneType.get(el.lane) === 'spec') {
          if (specCells.has(el.lane)) fail(at(ep, 'lane'), 'a spec lane holds one element per slice');
          specCells.add(el.lane);
        }
        if (isCopy) {
          string(el.copyOf, at(ep, 'copyOf'));
          if (el.type === 'specifications' || el.type === 'notes') fail(at(ep, 'copyOf'), `a ${el.type} element cannot be a copy`);
          copies.push({ path: at(ep, 'copyOf'), id: el.copyOf, type: el.type });
        } else {
          string(el.name, at(ep, 'name'));
        }
        optionalInfo(el, ep);
        if (hasKey(el, 'info') && (el.type === 'notes' || el.type === 'specifications')) fail(at(ep, 'info'), `a ${el.type} element has no info`);
        if (hasKey(el, 'icon') && (el.type !== 'processor' || !PROCESSOR_ICONS.some((icon) => icon.name === el.icon))) {
          fail(at(ep, 'icon'), 'must be a supported icon name for a processor');
        }
        if (hasKey(el, 'isList') && (el.type !== 'read_model' || el.isList !== true)) {
          fail(at(ep, 'isList'), 'must be true for a read model, or left out');
        }
        for (const key of ['views', 'selectedView', 'viewHighlights', 'viewMovieStripExclusions']) {
          if (hasKey(el, key) && el.type !== 'screen') fail(at(ep, key), 'only a Screen has views');
        }
        if (hasKey(el, 'views')) validateViews(el.views, fail, at(ep, 'views'));
        if (hasKey(el, 'markdown')) {
          string(el.markdown, at(ep, 'markdown'));
          if (el.markdown === '') fail(at(ep, 'markdown'), 'must be left out when empty');
          if (el.type !== 'notes') fail(at(ep, 'markdown'), 'only a notes element can have markdown');
        }
        if (hasKey(el, 'businessRules')) {
          string(el.businessRules, at(ep, 'businessRules'));
          if (!el.businessRules.trim()) fail(at(ep, 'businessRules'), 'must be left out when empty');
          if (el.type !== 'specifications') fail(at(ep, 'businessRules'), 'only a specifications element can have businessRules');
        }
        if (hasKey(el, 'color')) {
          if (el.type !== 'notes') fail(at(ep, 'color'), 'only a notes element can have a color');
          if (!NOTE_COLORS.includes(el.color)) fail(at(ep, 'color'), `must be one of ${NOTE_COLORS.join(', ')}, or left out for white`);
        }
        let fields = null;
        if (hasKey(el, 'fields')) {
          if (!hasFields(el.type)) fail(at(ep, 'fields'), `a ${el.type} element has no fields`);
          fields = fieldList(el.fields, at(ep, 'fields'));
          if (!fields.length) fail(at(ep, 'fields'), 'must be left out when empty');
        }
        number(el.x, at(ep, 'x'));
        const pad = padOf(el.type);
        if (el.x < pad) fail(at(ep, 'x'), `must be at least ${pad}`);
        const w = kindW(el.type);
        if (el.x + w + pad > sl.width) {
          fail(
            at(ep, 'x'),
            `the element (x ${el.x}, width ${w}) does not fit in the slice with ${pad}px margins (width ${sl.width})`
          );
        }
        list(el.connectsTo, at(ep, 'connectsTo'));
        if (isSpecifications || el.type === 'notes') unconnectable.add(el.id);
        elements.set(el.id, { chapter: c.id, slice: sl.id, type: el.type, copy: isCopy, isList: el.isList === true, path: ep });
        const scenarios = isSpecifications ? scenarioList(el.scenarios, at(ep, 'scenarios'), c.id, sl.id, stateRead) : null;
        links.push({ owner: el.id, kind: 'element', path: at(ep, 'connectsTo'), ids: el.connectsTo });
        nodes.push({
          id: el.id,
          type: 'sticky',
          parentId: c.id,
          position: { x: cursor + el.x, y: laneY.get(el.lane) + 40 },
          data: {
            kind: el.type,
            name: isCopy ? '' : el.name,
            ...(isCopy ? { copyOf: el.copyOf } : {}),
            ...(el.views?.length ? { views: el.views } : {}),
            ...(hasKey(el, 'selectedView') ? { selectedView: el.selectedView } : {}),
            ...(hasKey(el, 'viewHighlights') ? { viewHighlights: el.viewHighlights } : {}),
            ...(hasKey(el, 'viewMovieStripExclusions') ? { viewMovieStripExclusions: el.viewMovieStripExclusions } : {}),
            ...(el.markdown ? { markdown: el.markdown } : {}),
            ...(el.businessRules ? { businessRules: el.businessRules } : {}),
            ...(el.color ? { color: el.color } : {}),
            ...(el.info ? { info: el.info } : {}),
            ...(el.type === 'processor' && !isCopy ? { icon: el.icon ?? DEFAULT_PROCESSOR_ICON } : {}),
            ...(el.isList ? { isList: true } : {}),
            ...(fields ? { fields } : {}),
            ...(scenarios ? { scenarios } : {}),
          },
        });
      });
      cursor += width;
    });
  });

  for (const { path, examplePath, example, id, chapter, type, slice, sameSlice, allowCopy, listResult } of references) {
    const target = elements.get(id);
    if (!target) fail(path, `no element with id "${id}"`);
    if (target.chapter !== chapter) fail(path, `"${id}" is not an element of the same chapter`);
    if (sameSlice && target.slice !== slice) fail(path, `"${id}" is not an element of the same slice`);
    if (target.copy && !allowCopy) fail(path, `"${id}" is a linked copy`);
    if (target.type !== type) {
      const label = { event: 'an event', command: 'a command', read_model: 'a Read Model' }[type];
      fail(path, `"${id}" must be ${label}`);
    }
    if (listResult && target.isList !== Array.isArray(example)) {
      fail(examplePath, target.isList ? 'must be a list of result objects' : 'must be an object for a non-list Read Model');
    }
  }

  for (const { path, id, type } of copies) {
    const original = elements.get(id);
    if (!original) fail(path, `no element with id "${id}"`);
    if (original.copy) fail(path, `"${id}" is itself a copy`);
    if (original.type !== type) fail(path, `"${id}" must be a ${type} element`);
  }
  const screenNodes = new Map(nodes.filter((n) => n.type === 'sticky').map((n) => [n.id, n]));
  for (const node of screenNodes.values()) {
    if (node.data.kind !== 'screen') continue;
    const source = node.data.copyOf ? screenNodes.get(node.data.copyOf) : node;
    validateViewState(node.data, source.data, fail, elements.get(node.id).path);
  }

  const edges = [];
  for (const { owner, chapter, kind, path, ids } of links) {
    const seen = new Set();
    ids.forEach((t, i) => {
      const p = `${path}[${i}]`;
      string(t, p);
      if (t === owner) fail(p, 'an item cannot connect to itself');
      if (t === chapter) fail(p, 'a slice cannot connect to its own chapter');
      if (!kindOf.has(t)) fail(p, `no item with id "${t}"`);
      if (kindOf.get(t) !== kind) {
        fail(p, `"${t}" must be the id of ${kind === 'chapter' ? 'a chapter' : 'an element'}`);
      }
      if (unconnectable.has(owner) || unconnectable.has(t)) fail(p, 'a specifications or notes element cannot be connected');
      if (seen.has(t)) fail(p, `id "${t}" is listed twice`);
      seen.add(t);
      edges.push(makeEdge(owner, t, kind === 'chapter'));
    });
  }
  return { nodes: normalize(nodes), edges, contexts, info: data.info ?? '' };
}

