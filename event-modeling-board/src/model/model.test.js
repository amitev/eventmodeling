import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCopyableKind } from './model.js';

test('only Screens, Events and Read Models can be copied', () => {
  for (const kind of ['screen', 'event', 'read_model']) {
    assert.equal(isCopyableKind(kind), true);
  }
  for (const kind of ['command', 'processor', 'notes', 'scenarios']) {
    assert.equal(isCopyableKind(kind), false);
  }
});
