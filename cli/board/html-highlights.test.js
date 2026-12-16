import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';
import { createServer } from './app.js';
import { ModelStore } from './model-store.js';
import { parseBoard, serialize } from '../../event-modeling-board/src/state/io.js';
import { selectedScreenView } from './screen-views.js';

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'em-views-'));
  const server = createServer({ rootDir: root, publicDir: null });
  t.after(async () => {
    if (server.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const request = async (method, resource, body, status = 200) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/model${resource}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'If-Match': '*' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = response.headers.get('content-type').includes('json') ? await response.json() : load(await response.text());
    assert.equal(response.status, status, `${method} ${resource}: ${JSON.stringify(result)}`);
    return result;
  };
  const first = await request('POST', '/contexts', { name: 'Default' }, 201);
  const second = await request('POST', '/contexts', { name: 'Other' }, 201);
  const chapters = [];
  for (const context of [first, second]) chapters.push(await request('POST', '/chapters', { context: context.id, name: context.name }, 201));
  const position = (chapter) => ({ slice: chapter.slices[0].id, lane: chapter.lanes.find((lane) => lane.type === 'ACTOR').id });
  const original = await request('POST', '/elements', {
    ...position(chapters[0]), type: 'SCREEN', name: 'Form',
    views: [
      { id: 'default', name: 'Default', html: '<main><input id="entry"><button>Next</button></main>' },
      { id: 'popup', name: 'Popup open', html: '<dialog open><button id="close">Close</button></dialog>' },
    ],
    viewHighlights: { default: [{ id: 'entry', color: 'red' }] },
  }, 201);
  const copy = await request('POST', '/elements', { ...position(chapters[1]), copyOf: original.id }, 201);
  return { root, request, first, second, chapters, original, copy };
}

test('informational slice state persists through model and board round trips', async (t) => {
  const { request, chapters } = await setup(t);
  const chapter = chapters[0];
  const sliceId = chapter.slices[0].id;

  await request('PATCH', `/slices/${sliceId}`, { informational: true });
  const detail = await request('GET', `/chapters/${chapter.id}?slice=${sliceId}`);
  assert.equal(detail.slices[0].informational, true);
  const outline = await request('GET', '/outline');
  const outlinedSlice = outline.flatMap((context) => context.chapters)
    .find((item) => item.id === chapter.id).slices.find((item) => item.id === sliceId);
  assert.equal(outlinedSlice.informational, true);

  const exported = await request('GET', '');
  const board = parseBoard(JSON.stringify(exported));
  assert.deepEqual(serialize(board.nodes, board.edges, board.contexts), exported);

  await request('PATCH', `/slices/${sliceId}`, { informational: false });
  const cleared = await request('GET', `/chapters/${chapter.id}?slice=${sliceId}`);
  assert.equal('informational' in cleared.slices[0], false);
});

test('new Screens start with an empty Default View; copies and edits keep their existing semantics', async (t) => {
  const { request, first, chapters, original } = await setup(t);
  const position = { slice: chapters[0].slices[0].id, lane: chapters[0].lanes.find((lane) => lane.type === 'ACTOR').id };
  const ids = new Set();
  for (const content of [{}, { views: [] }, { views: null }]) {
    const screen = await request('POST', '/elements', { ...position, type: 'SCREEN', ...content }, 201);
    assert.equal(screen.views.length, 1);
    const view = screen.views[0];
    assert.deepEqual(view, { id: view.id, name: 'Default' });
    assert.match(view.id, /^[a-zA-Z0-9]{6}$/);
    assert.ok(!ids.has(view.id));
    ids.add(view.id);
    const stored = await request('GET', `/contexts/${first.id}/screens/${screen.id}`);
    assert.deepEqual(stored.views, screen.views);
    const copy = await request('POST', '/elements', { ...position, copyOf: screen.id }, 201);
    assert.equal('views' in copy, false);
    assert.deepEqual((await request('GET', `/contexts/${first.id}/screens/${copy.id}`)).views, screen.views);
    const edited = await request('PATCH', `/elements/${screen.id}`, { views: [] });
    assert.equal('views' in edited, false);
  }
  assert.deepEqual((await request('GET', `/elements/${original.id}`)).views, original.views);
});

test('named views, independent copy state, board round trips, pushes and restart', async (t) => {
  const { root, request, first, second, original, copy } = await setup(t);
  const viewHighlights = { popup: [{ id: 'close', color: 'blue' }] };
  await request('PATCH', `/elements/${copy.id}`, { selectedView: 'popup', viewHighlights });
  const shown = await request('GET', `/contexts/${second.id}/screens/${copy.id}`);
  assert.deepEqual(shown.views, original.views);
  assert.deepEqual(shown.viewHighlights, viewHighlights);
  assert.equal(shown.selectedView, 'popup');
  assert.equal(selectedScreenView(original, shown).id, 'popup');
  assert.equal(selectedScreenView(original).id, 'default');
  assert.deepEqual(await request('GET', `/elements/${original.id}`), original);
  const exported = await request('GET', '');
  const badPush = { ...first, chapters: exported.chapters.filter((chapter) => chapter.context === first.id).map((chapter) => structuredClone(chapter)) };
  badPush.chapters[0].slices[0].elements[0].html = '<p>Removed format</p>';
  await request('PUT', `/contexts/${first.id}`, badPush, 400);
  const board = parseBoard(JSON.stringify(exported));
  assert.deepEqual(serialize(board.nodes, board.edges, board.contexts), exported);
  for (const context of [first, second]) {
    await request('PUT', `/contexts/${context.id}`, {
      ...context, chapters: exported.chapters.filter((chapter) => chapter.context === context.id),
    });
  }
  assert.deepEqual(await new ModelStore(root).getScreen(second.id, copy.id), shown);
  const listing = await request('GET', `/contexts/${second.id}/screens?name=FORM`);
  assert.deepEqual(listing[0].views, original.views.map(({ id, name }) => ({
    id, name, hasHtml: true, hasUrl: false, isFigmaDesign: false,
  })));
  assert.equal(listing[0].selectedView, 'popup');
  const chapter = await request('GET', `/chapters/${exported.chapters.find((item) => item.context === first.id).id}?screenContent=false`);
  assert.ok(chapter.slices[0].elements[0].views.every((view) => !('html' in view)));
  const context = await request('GET', `/contexts/${first.id}?screenContent=false`);
  assert.ok(context.slices[0].elements[0].views.every((view) => !('html' in view)));
});

test('View Info stays separate, shared with copies and persistent through board round trips', async (t) => {
  const { root, request, first, second, original, copy } = await setup(t);
  const views = original.views.map((view) => ({ ...view, info: `# ${view.name}\n\nView notes` }));
  await request('PATCH', `/elements/${original.id}`, { info: 'Screen notes', views });
  const shown = await request('GET', `/contexts/${second.id}/screens/${copy.id}`);
  assert.deepEqual(shown.views, views);
  assert.equal((await request('GET', `/elements/${original.id}`)).info, 'Screen notes');
  await request('PATCH', `/elements/${copy.id}`, { views }, 409);
  const exported = await request('GET', '');
  const board = parseBoard(JSON.stringify(exported));
  assert.deepEqual(serialize(board.nodes, board.edges, board.contexts), exported);
  await request('PUT', `/contexts/${first.id}`, {
    ...first, chapters: exported.chapters.filter((chapter) => chapter.context === first.id),
  });
  assert.deepEqual(await new ModelStore(root).getScreen(second.id, copy.id), shown);
  await request('PUT', `/contexts/${first.id}/screens/${original.id}/views/default/html`, { html: '<main><input id="entry">Updated</main>' });
  assert.deepEqual((await request('GET', `/elements/${original.id}`)).views.map((view) => view.info), views.map((view) => view.info));
  const latest = await request('GET', `/elements/${original.id}`);
  await request('PATCH', `/elements/${original.id}`, {
    views: latest.views.map(({ info, ...view }) => view.id === 'default' ? view : { ...view, info }),
  });
  const cleared = await request('GET', `/contexts/${second.id}/screens/${copy.id}`);
  assert.equal('info' in cleared.views[0], false);
  assert.equal(cleared.views[1].info, views[1].info);
  assert.equal((await request('GET', `/elements/${original.id}`)).info, 'Screen notes');
});

test('movie-strip exclusions are independent on originals and copies and survive persistence', async (t) => {
  const { root, request, first, second, original, copy, chapters } = await setup(t);
  const views = [0, 1, 2, 3].map((i) => ({ id: `view${i}`, name: `View ${i}` }));
  const originalExclusions = { view0: true, view1: false, view2: null };
  const copyExclusions = { view0: false, view1: true, view2: null };
  await request('PATCH', `/elements/${original.id}`, { views, viewMovieStripExclusions: originalExclusions });
  assert.equal('viewMovieStripExclusions' in await request('GET', `/elements/${copy.id}`), false);
  await request('PATCH', `/elements/${copy.id}`, { viewMovieStripExclusions: copyExclusions });
  assert.deepEqual((await request('GET', `/elements/${original.id}`)).viewMovieStripExclusions, originalExclusions);
  const anotherCopy = await request('POST', '/elements', {
    slice: chapters[1].slices[0].id, lane: chapters[1].lanes.find((lane) => lane.type === 'ACTOR').id,
    copyOf: original.id, viewMovieStripExclusions: { view3: true },
  }, 201);
  assert.deepEqual(anotherCopy.viewMovieStripExclusions, { view3: true });
  const shown = await request('GET', `/contexts/${second.id}/screens/${copy.id}`);
  assert.deepEqual(shown.views, views);
  assert.deepEqual(shown.viewMovieStripExclusions, copyExclusions);
  const listing = await request('GET', `/contexts/${second.id}/screens`);
  assert.deepEqual(listing.find((item) => item.id === copy.id).viewMovieStripExclusions, copyExclusions);
  assert.deepEqual(await request('GET', `/elements/${copy.id}?only=viewMovieStripExclusions`), {
    id: copy.id, type: 'SCREEN', viewMovieStripExclusions: copyExclusions,
  });
  const exported = await request('GET', '');
  const board = parseBoard(JSON.stringify(exported));
  assert.deepEqual(serialize(board.nodes, board.edges, board.contexts), exported);
  for (const context of [first, second]) {
    await request('PUT', `/contexts/${context.id}`, {
      ...context, chapters: exported.chapters.filter((chapter) => chapter.context === context.id),
    });
  }
  assert.deepEqual(await new ModelStore(root).getScreen(second.id, copy.id), shown);
  await request('PATCH', `/elements/${original.id}`, { views: views.slice(1) });
  assert.deepEqual((await request('GET', `/elements/${original.id}`)).viewMovieStripExclusions, { view1: false, view2: null });
  assert.deepEqual((await request('GET', `/elements/${copy.id}`)).viewMovieStripExclusions, { view1: true, view2: null });
  for (const viewMovieStripExclusions of [{}, null]) {
    await request('PATCH', `/elements/${copy.id}`, { viewMovieStripExclusions });
    assert.equal('viewMovieStripExclusions' in await request('GET', `/elements/${copy.id}`), false);
  }
  await request('PATCH', `/elements/${original.id}`, { views: [] });
  assert.equal('viewMovieStripExclusions' in await request('GET', `/elements/${anotherCopy.id}`), false);
});

test('invalid movie-strip exclusion state is rejected on originals, copies and board imports', async (t) => {
  const { request, original, copy } = await setup(t);
  const invalid = ['wrong', [], { missing: true }, ...['true', 0, {}, []].map((value) => ({ default: value }))];
  for (const viewMovieStripExclusions of invalid) {
    for (const screen of [original, copy]) {
      await request('PATCH', `/elements/${screen.id}`, { viewMovieStripExclusions }, 400);
      assert.deepEqual(await request('GET', `/elements/${screen.id}`), screen);
    }
    const exported = await request('GET', '');
    const screen = exported.chapters.flatMap((chapter) => chapter.slices).flatMap((slice) => slice.elements).find((element) => element.id === copy.id);
    screen.viewMovieStripExclusions = viewMovieStripExclusions;
    assert.throws(() => parseBoard(JSON.stringify(exported)), /viewMovieStripExclusions/);
  }
});

test('view validation and copy restrictions reject invalid writes atomically', async (t) => {
  const { request, original, copy } = await setup(t);
  const resource = `/elements/${original.id}`;
  const invalid = [
    { html: '<p>Old format</p>' }, { url: 'https://example.com' }, { highlights: [] },
    { views: 'wrong' }, { views: [{ id: '', name: 'Empty' }] },
    { views: [original.views[0], original.views[0]] },
    { views: [{ id: 'one', name: 'Same' }, { id: 'two', name: ' same ' }] },
    { views: [{ id: 'one', name: 'One', url: 'javascript:alert(1)' }] },
    { views: [{ id: 'one', name: 'One', isFigmaDesign: 'true' }] },
    ...[42, null, '', '   '].map((info) => ({ views: [{ id: 'one', name: 'One', info }] })),
    { selectedView: 'missing' },
    { viewHighlights: { missing: [{ id: 'close', color: 'blue' }] } },
    { viewHighlights: { popup: [{ id: 'missing', color: 'blue' }] } },
    { viewHighlights: { popup: [{ id: 'close', color: 'none' }] } },
    { viewHighlights: { popup: [] } },
  ];
  for (const body of invalid) {
    await request('PATCH', resource, body, 400);
    assert.deepEqual(await request('GET', resource), original);
  }
  const htmlWithFallback = { id: 'one', name: 'One', html: '<p>Hello</p>', url: 'https://example.com', isFigmaDesign: true };
  await request('PATCH', resource, { views: [htmlWithFallback] });
  assert.deepEqual((await request('GET', resource)).views, [
    { ...htmlWithFallback, html: '<html><head></head><body><p>Hello</p></body></html>' },
  ]);
  await request('PATCH', `/elements/${copy.id}`, { views: [] }, 409);
  await request('PATCH', `/elements/${copy.id}`, { info: 'Forbidden' }, 409);
  const exported = await request('GET', '');
  const screen = exported.chapters.flatMap((chapter) => chapter.slices).flatMap((slice) => slice.elements).find((element) => element.id === original.id);
  screen.selectedView = 'missing';
  assert.throws(() => parseBoard(JSON.stringify(exported)), /existing view/);
  for (const selectedView of ['', null]) {
    screen.selectedView = selectedView;
    assert.throws(() => parseBoard(JSON.stringify(exported)), /existing view/);
  }
  delete screen.selectedView;
  screen.viewHighlights = null;
  assert.throws(() => parseBoard(JSON.stringify(exported)), /non-empty object/);
  screen.viewHighlights = original.viewHighlights;
  screen.html = '<p>Old</p>';
  assert.throws(() => parseBoard(JSON.stringify(exported)), /is not allowed/);
});

test('HTML edits clear only changed-view targets across Contexts and preserve stable IDs', async (t) => {
  const { request, first, original, copy } = await setup(t);
  const sourcePath = `/elements/${original.id}`;
  const copyPath = `/elements/${copy.id}`;
  const popup = [{ id: 'close', color: 'green' }];
  await request('PATCH', copyPath, { selectedView: 'popup', viewHighlights: {
    default: [{ id: 'entry', color: 'blue' }, { path: 'body/main[1]/button[1]', color: 'yellow' }], popup,
  } });
  const views = [ { ...original.views[0], html: '<section><input id="entry"></section>', url: 'https://example.com' }, original.views[1] ];
  const changed = await request('PATCH', sourcePath, { views });
  assert.deepEqual(changed.clearedHighlights, [copy.id]);
  assert.deepEqual(changed.viewHighlights, original.viewHighlights);
  assert.deepEqual((await request('GET', copyPath)).viewHighlights, { default: [{ id: 'entry', color: 'blue' }], popup });
  const saved = await request('PUT', `/contexts/${first.id}/screens/${original.id}/views/default/html`, { html: '<article><input id="entry"></article>' });
  assert.equal('clearedHighlights' in saved, false);
  assert.equal((await request('GET', sourcePath)).views[0].url, 'https://example.com');
  const url = await request('PATCH', sourcePath, { views: [{ id: 'default', name: 'Default', url: 'https://example.com' }, original.views[1]] });
  assert.deepEqual(new Set(url.clearedHighlights), new Set([original.id, copy.id]));
  assert.deepEqual((await request('GET', copyPath)).viewHighlights, { popup });
  const removed = await request('PATCH', sourcePath, { views: [{ id: 'default', name: 'Default' }] });
  assert.deepEqual(removed.clearedHighlights, [copy.id]);
  const final = await request('GET', copyPath);
  assert.equal('selectedView' in final, false);
  assert.equal('viewHighlights' in final, false);
  await request('PUT', `/contexts/${first.id}/screens/${original.id}/views/missing/html`, { html: '<p>No</p>' }, 404);
  await request('PUT', `/contexts/${first.id}/screens/${original.id}/html`, { html: '<p>Old</p>' }, 404);
});

test('reordering, explicit replacement highlights, compact writes and batch summaries', async (t) => {
  const { request, original, copy } = await setup(t);
  await request('PATCH', `/elements/${copy.id}`, { selectedView: 'popup', viewHighlights: { default: [{ id: 'entry', color: 'blue' }] } });
  const reordered = await request('PATCH', `/elements/${original.id}`, { views: [...original.views].reverse() });
  assert.equal(selectedScreenView(reordered).id, 'popup');
  assert.equal((await request('GET', `/elements/${copy.id}`)).selectedView, 'popup');
  const changed = await request('PATCH', `/elements/${original.id}`, {
    views: [{ ...original.views[0], html: '<section><input id="new"></section>' }, original.views[1]],
    viewHighlights: { default: [{ id: 'new', color: 'pink' }] },
  });
  assert.deepEqual(new Set(changed.clearedHighlights), new Set([original.id, copy.id]));
  assert.deepEqual(changed.viewHighlights, { default: [{ id: 'new', color: 'pink' }] });
  const batch = await request('POST', '/ops', { compact: true, verify: [], ops: [
    { method: 'PATCH', path: `/elements/${original.id}`, body: { views: [] } },
  ] });
  assert.deepEqual(batch.results[0].body, { id: original.id, clearedHighlights: [original.id] });
  const empty = await request('GET', `/elements/${original.id}`);
  assert.equal('views' in empty, false);
  assert.equal(selectedScreenView(empty), undefined);
});
