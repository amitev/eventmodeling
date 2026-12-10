import assert from 'node:assert/strict';
import test from 'node:test';
import { createRevisionSync, pullBoard, pullRevision } from './sync.js';

test('a server without a model starts with a Default Context and no Chapter', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    if (url === '/api/model') return Response.json({ error: 'No model' }, { status: 404 });
    assert.equal(url, '/api/model/revision');
    return Response.json({ revision: 'empty' });
  });

  const { board, revision } = await pullBoard();
  assert.deepEqual(board.nodes, []);
  assert.deepEqual(board.edges, []);
  assert.equal(board.contexts.length, 1);
  assert.equal(board.contexts[0].name, 'Default');
  assert.ok(board.contexts[0].id);
  assert.equal(revision, 'empty');
  assert.deepEqual(requests, ['/api/model', '/api/model/revision']);
});

test('a completion revision check recovers a missed event without pulling unchanged data', async (t) => {
  let serverRevision = 'initial';
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/model/revision');
    assert.equal(options.method, 'GET');
    assert.equal(options.signal, controller.signal);
    return Response.json({ revision: serverRevision });
  });
  let known = 'initial';
  let pulls = 0;
  const sync = createRevisionSync((revision) => revision === known, async () => {
    pulls += 1;
    known = serverRevision;
  });
  await sync.notify(await pullRevision(controller.signal));
  assert.equal(pulls, 0);
  serverRevision = 'edited';
  await sync.notify(await pullRevision(controller.signal));
  assert.equal(pulls, 1);
  assert.equal(known, 'edited');
});

test('a completion revision check surfaces server errors', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Model unavailable' }, { status: 503 }));
  await assert.rejects(pullRevision(), /Model unavailable/);
});

test('a change during a pull triggers a follow-up pull without a new notification', async () => {
  let known;
  let pulls = 0;
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const sync = createRevisionSync((revision) => revision === known, async () => {
    pulls += 1;
    if (pulls === 1) known = await first.promise;
    else {
      known = 'updated';
      second.resolve();
    }
  });

  const opening = sync.notify('initial');
  sync.notify('updated');
  assert.equal(pulls, 1);
  first.resolve('initial');
  await opening;
  await second.promise;
  assert.equal(known, 'updated');
});

test('a push ignores its own queued revision but pulls for a newer external one', async () => {
  const owned = new Set();
  let pulls = 0;
  const sync = createRevisionSync((revision) => owned.has(revision), () => { pulls += 1; });

  await sync.run(async () => {
    sync.notify('own-first');
    owned.add('own-first');
  });
  assert.equal(pulls, 0);

  await sync.run(async () => {
    sync.notify('own-second');
    sync.notify('external');
    owned.add('own-second');
  });
  assert.equal(pulls, 1);
});
