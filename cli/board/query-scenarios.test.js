import assert from 'node:assert/strict';
import test from 'node:test';
import { canonical, sliceType as serverSliceType, validateModel } from './model-rules.js';
import { execute, findRoute } from './model-edit.js';
import { parseBoard, serialize } from '../../event-modeling-board/src/state/io.js';
import { exampleLines } from '../../event-modeling-board/src/model/examples.js';
import { sliceType as boardSliceType } from '../../event-modeling-board/src/model/model.js';

const query = {
  type: 'query',
  name: 'Find order',
  readModel: 'rm0001',
  example: { orderId: 'A-1' },
};

const board = () => ({
  format: 'event-model',
  contexts: [{ id: 'ctx001', name: 'Default' }],
  chapters: [{
    id: 'chp001',
    name: 'Orders',
    context: 'ctx001',
    x: 0,
    y: 0,
    connectsTo: [],
    lanes: [
      { id: 'lan001', name: 'Actor', type: 'ACTOR', color: 'none' },
      { id: 'lan002', name: 'Interaction', type: 'INTERACTION', color: 'none' },
      { id: 'lan003', name: 'Event', type: 'EVENT', color: 'none' },
      { id: 'lan004', name: 'Spec', type: 'SPEC', color: 'none' },
    ],
    slices: [{
      id: 'slc001',
      name: 'Find order',
      type: 'STATE_READ',
      width: 600,
      connectsTo: [],
      elements: [
        {
          id: 'rm0001',
          type: 'READ_MODEL',
          lane: 'lan002',
          name: 'Order details',
          fields: [
            { name: 'orderId', type: 'string', list: false, identifier: false, optional: false, generated: false, pii: false, technical: false },
            { name: 'status', type: 'string', list: false, identifier: false, optional: false, generated: false, pii: false, technical: false },
          ],
          x: 40,
          connectsTo: [],
        },
        {
          id: 'scn001',
          type: 'SPECIFICATIONS',
          lane: 'lan004',
          name: 'Scenarios',
          scenarios: [{
            id: 'case01',
            name: 'Find an order',
            description: '',
            given: [],
            when: structuredClone(query),
            then: [{ element: 'rm0001', example: { orderId: 'A-1', status: 'Ready' } }],
            error: null,
          }],
          x: 260,
          connectsTo: [],
        },
      ],
    }],
  }],
});

const boardWithEventCopy = () => {
  const input = board();
  input.chapters[0].slices.push({
    id: 'slc002',
    name: 'Earlier Events',
    type: null,
    width: 600,
    connectsTo: [],
    elements: [
      { id: 'evt001', type: 'EVENT', lane: 'lan003', name: 'Order Placed', x: 40, connectsTo: [] },
      { id: 'evtcpy', type: 'EVENT', lane: 'lan003', copyOf: 'evt001', x: 240, connectsTo: [] },
    ],
  });
  input.chapters[0].slices[0].elements[1].scenarios[0].given = [
    { element: 'evtcpy', example: { orderId: 'A-1' } },
  ];
  return input;
};

const stateChangeBoardWithEventCopy = () => {
  const input = board();
  const chapter = input.chapters[0];
  chapter.slices[0] = {
    ...chapter.slices[0],
    type: 'STATE_CHANGE',
    elements: [
      { id: 'cmd001', type: 'COMMAND', lane: 'lan002', name: 'Place order', x: 40, connectsTo: ['evt001'] },
      { id: 'evt001', type: 'EVENT', lane: 'lan003', name: 'Order Placed', x: 240, connectsTo: [] },
      {
        id: 'scn001',
        type: 'SPECIFICATIONS',
        lane: 'lan004',
        name: 'Scenarios',
        scenarios: [{
          id: 'case01',
          name: 'Place order',
          description: '',
          given: [{ element: 'evtcpy', example: { orderId: 'A-1' } }],
          when: { element: 'cmd001', example: {} },
          then: [{ element: 'evt001', example: { orderId: 'A-1' } }],
          error: null,
        }],
        x: 260,
        connectsTo: [],
      },
    ],
  };
  chapter.slices.push({
    id: 'slc002',
    name: 'Copied Event',
    type: null,
    width: 600,
    connectsTo: [],
    elements: [{ id: 'evtcpy', type: 'EVENT', lane: 'lan003', copyOf: 'evt001', x: 40, connectsTo: [] }],
  });
  return input;
};

test('board and server classify Screen-only slices as state read without classifying empty or mixed slices', () => {
  for (const [types, expected] of [
    [['SCREEN'], 'STATE_READ'],
    [['SCREEN', 'SCREEN', 'NOTES', 'SPECIFICATIONS'], 'STATE_READ'],
    [['READ_MODEL'], 'STATE_READ'],
    [['READ_MODEL', 'SCREEN'], 'STATE_READ'],
    [[], null],
    [['NOTES', 'SPECIFICATIONS'], null],
    [['SCREEN', 'EVENT'], null],
    [['SCREEN', 'COMMAND', 'EVENT'], 'STATE_CHANGE'],
  ]) {
    assert.equal(serverSliceType(types.map((type) => ({ type }))), expected, types.join(', '));
    assert.equal(boardSliceType(types.map((type) => ({ kind: type.toLowerCase() }))), expected, types.join(', '));
  }
});

for (const copy of [false, true]) {
  test(`Screen-only state read round-trips with a direct arrow from an earlier ${copy ? 'copied' : 'original'} Read Model`, () => {
    const input = board();
    const chapter = input.chapters[0];
    if (copy) {
      chapter.slices.push({
        id: 'slc002', name: 'Order details', type: 'STATE_READ', width: 600, connectsTo: [],
        elements: [{ id: 'rmcopy', type: 'READ_MODEL', lane: 'lan002', copyOf: 'rm0001', x: 40, connectsTo: [] }],
      });
    }
    const source = copy ? chapter.slices[1].elements[0] : chapter.slices[0].elements[0];
    source.connectsTo.push('scr001');
    chapter.slices.push({
      id: 'slc003', name: 'Order preview', type: null, width: 600, connectsTo: [],
      elements: [{ id: 'scr001', type: 'SCREEN', lane: 'lan001', name: 'Order preview', x: 40, connectsTo: [] }],
    });

    validateModel(input);
    const parsed = parseBoard(JSON.stringify(input));
    const output = serialize(parsed.nodes, parsed.edges, parsed.contexts);
    canonical(input);
    validateModel(output);

    for (const model of [input, output]) {
      const slices = model.chapters[0].slices;
      assert.equal(slices.at(-1).type, 'STATE_READ');
      assert.deepEqual(slices.at(-1).elements.map((element) => element.type), ['SCREEN']);
      assert.deepEqual(slices.flatMap((slice) => slice.elements).find((element) => element.id === source.id).connectsTo, ['scr001']);
    }
  });
}

test('Query scenarios round-trip and pass server model validation', () => {
  const input = board();
  validateModel(input);

  const parsed = parseBoard(JSON.stringify(input));
  const output = serialize(parsed.nodes, parsed.edges, parsed.contexts);
  const storedScenario = output.chapters[0].slices[0].elements.find((element) => element.type === 'SPECIFICATIONS').scenarios[0];

  assert.deepEqual(storedScenario.when, query);
  assert.deepEqual(storedScenario.then, input.chapters[0].slices[0].elements[1].scenarios[0].then);
});

test('Specifications business rules round-trip and reject other element types', () => {
  const input = board();
  const specifications = input.chapters[0].slices[0].elements[1];
  specifications.businessRules = '# Business rules\n\nRules text.';
  validateModel(input);

  const parsed = parseBoard(JSON.stringify(input));
  const output = serialize(parsed.nodes, parsed.edges, parsed.contexts);
  const saved = output.chapters[0].slices[0].elements.find((element) => element.type === 'SPECIFICATIONS');
  assert.equal(saved.businessRules, specifications.businessRules);

  const apiModel = board();
  const patch = findRoute('PATCH', '/elements/scn001');
  const updated = execute(apiModel, patch, {}, { businessRules: 'Saved rules' });
  assert.equal(updated.body.businessRules, 'Saved rules');
  const cleared = execute(apiModel, patch, {}, { businessRules: null });
  assert.equal('businessRules' in cleared.body, false);

  input.chapters[0].slices[0].elements[0].businessRules = 'Not allowed';
  assert.throws(() => validateModel(input), /only a specifications element/);
  assert.throws(() => parseBoard(JSON.stringify(input)), /only a specifications element/);
});

test('scenario editing accepts Query When and matching Read Model Then', () => {
  const input = board();
  input.chapters[0].slices[0].elements[1].scenarios = [];
  const request = findRoute('POST', '/elements/scn001/scenarios');
  const result = execute(input, request, {}, {
    name: 'Find an order',
    description: '',
    given: [],
    when: query,
    then: [{ element: 'rm0001', example: { orderId: 'A-1', status: 'Ready' } }],
    error: null,
  });

  assert.equal(result.status, 201);
  assert.deepEqual(result.body.when, query);
  assert.deepEqual(result.body.then, [{ element: 'rm0001', example: { orderId: 'A-1', status: 'Ready' } }]);
});

test('Query scenarios require the matching Read Model in Then', () => {
  const input = board();
  input.chapters[0].slices[0].elements[1].scenarios[0].then[0].element = 'other1';

  assert.throws(() => validateModel(input), /must use the Query Read Model/);
  assert.throws(() => parseBoard(JSON.stringify(input)), /must use the Query Read Model/);
});

test('Query scenarios are limited to STATE_READ slices', () => {
  const input = board();
  const slice = input.chapters[0].slices[0];
  slice.elements.shift();
  slice.elements.unshift(
    { id: 'cmd001', type: 'COMMAND', lane: 'lan002', name: 'Find order', x: 40, connectsTo: ['evt001'] },
    { id: 'evt001', type: 'EVENT', lane: 'lan003', name: 'Order Found', x: 240, connectsTo: [] },
  );

  assert.throws(() => validateModel(input), /a Query is only valid in a STATE_READ slice/);
  assert.throws(() => parseBoard(JSON.stringify(input)), /a Query is only valid in a STATE_READ slice/);
});

test('STATE_READ Given accepts same-Chapter Event copies through import and API editing', () => {
  const input = boardWithEventCopy();
  validateModel(input);

  const parsed = parseBoard(JSON.stringify(input));
  const output = serialize(parsed.nodes, parsed.edges, parsed.contexts);
  const saved = output.chapters[0].slices[0].elements.find((element) => element.type === 'SPECIFICATIONS').scenarios[0];
  assert.equal(saved.given[0].element, 'evtcpy');

  const create = findRoute('POST', '/elements/scn001/scenarios');
  const result = execute(input, create, {}, {
    name: 'Find an order after placement',
    description: '',
    given: [{ element: 'evtcpy', example: { orderId: 'A-1' } }],
    when: query,
    then: [{ element: 'rm0001', example: { orderId: 'A-1', status: 'Ready' } }],
    error: null,
  });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.given, [{ element: 'evtcpy', example: { orderId: 'A-1' } }]);
});

test('State Change Given still rejects linked Event copies', () => {
  const input = stateChangeBoardWithEventCopy();
  assert.throws(() => validateModel(input), /is a linked copy/);
  assert.throws(() => parseBoard(JSON.stringify(input)), /is a linked copy/);

  const create = findRoute('POST', '/elements/scn001/scenarios');
  assert.throws(() => execute(input, create, {}, {
    name: 'Place order',
    description: '',
    given: [{ element: 'evtcpy', example: { orderId: 'A-1' } }],
    when: { element: 'cmd001', example: {} },
    then: [{ element: 'evt001', example: { orderId: 'A-1' } }],
    error: null,
  }), /is a linked copy/);
});

test('list Read Model Query Then uses result-row examples and allows empty results', () => {
  const input = board();
  input.chapters[0].slices[0].elements[0].isList = true;
  const scenario = input.chapters[0].slices[0].elements[1].scenarios[0];
  scenario.then[0].example = [
    { orderId: 'A-1', status: 'Ready' },
    { orderId: 'A-2', status: 'Packed' },
  ];
  validateModel(input);

  const parsed = parseBoard(JSON.stringify(input));
  const output = serialize(parsed.nodes, parsed.edges, parsed.contexts);
  const saved = output.chapters[0].slices[0].elements.find((element) => element.type === 'SPECIFICATIONS').scenarios[0];
  assert.deepEqual(saved.then[0].example, scenario.then[0].example);

  const empty = structuredClone(input);
  empty.chapters[0].slices[0].elements[1].scenarios[0].then[0].example = [];
  validateModel(empty);
  parseBoard(JSON.stringify(empty));

  const create = findRoute('POST', '/elements/scn001/scenarios');
  const result = execute(input, create, {}, {
    name: 'Find matching orders',
    description: '',
    given: [],
    when: query,
    then: [{ element: 'rm0001', example: [{ orderId: 'A-1', status: 'Ready' }] }],
    error: null,
  });
  assert.deepEqual(result.body.then[0].example, [{ orderId: 'A-1', status: 'Ready' }]);
  assert.deepEqual(exampleLines(result.body.then[0].example), [
    { depth: 0, text: 'Result 1' },
    { depth: 1, text: 'orderId: A-1' },
    { depth: 1, text: 'status: Ready' },
  ]);
  assert.deepEqual(exampleLines([]), [{ depth: 0, text: 'No results' }]);
});

test('Query Then requires its Read Model list shape', () => {
  const input = board();
  input.chapters[0].slices[0].elements[1].scenarios[0].then[0].example = [{ orderId: 'A-1' }];
  assert.throws(() => validateModel(input), /must be an object for a non-list Read Model/);
  assert.throws(() => parseBoard(JSON.stringify(input)), /must be an object for a non-list Read Model/);

  const listInput = board();
  listInput.chapters[0].slices[0].elements[0].isList = true;
  assert.throws(() => validateModel(listInput), /must be a list of result objects/);
  assert.throws(() => parseBoard(JSON.stringify(listInput)), /must be a list of result objects/);
});
