import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canCopyToLane, isCopyableKind } from './model.js';

test('only Screens, Events and Read Models can be copied', () => {
  for (const kind of ['screen', 'event', 'read_model']) {
    assert.equal(isCopyableKind(kind), true);
  }
  for (const kind of ['command', 'processor', 'notes', 'specifications']) {
    assert.equal(isCopyableKind(kind), false);
  }
});

const lane = (type) => ({ type: 'lane', parentId: 'chapter', data: { type } });
const element = (kind, parentId = 'chapter') => ({ type: 'sticky', parentId, data: { kind } });

test('copy picker limits Screens and Read Models to compatible lanes in their Chapter', () => {
  assert.equal(canCopyToLane(element('screen'), lane('actor')), true);
  assert.equal(canCopyToLane(element('screen', 'other'), lane('actor')), false);
  assert.equal(canCopyToLane(element('read_model'), lane('interaction')), true);
  assert.equal(canCopyToLane(element('read_model'), lane('integration')), true);
  assert.equal(canCopyToLane(element('read_model', 'other'), lane('integration')), false);
  assert.equal(canCopyToLane(element('screen'), lane('interaction')), false);
  assert.equal(canCopyToLane(element('read_model'), lane('actor')), false);
});

test('copy picker offers Events across Chapters in the destination Context only', () => {
  const chapterContexts = new Map([['chapter', 'context'], ['other', 'context'], ['outside', 'anotherContext']]);
  for (const chapter of ['chapter', 'other']) {
    assert.equal(canCopyToLane(element('event', chapter), lane('event'), chapterContexts), true);
    assert.equal(canCopyToLane(element('event', chapter), lane('integration'), chapterContexts), true);
    assert.equal(canCopyToLane(element('event', chapter), lane('interaction'), chapterContexts), false);
  }
  for (const type of ['event', 'integration']) {
    assert.equal(canCopyToLane(element('event', 'outside'), lane(type), chapterContexts), false);
    assert.equal(canCopyToLane(element('event', 'missing'), lane(type), chapterContexts), false);
  }
});

test('copy picker excludes noncopyable kinds and handles missing destination lanes', () => {
  for (const kind of ['command', 'processor', 'notes', 'specifications']) {
    for (const type of ['actor', 'interaction', 'event', 'integration', 'spec']) {
      assert.equal(canCopyToLane(element(kind), lane(type)), false);
    }
  }
  assert.equal(canCopyToLane(element('event'), undefined), false);
});
