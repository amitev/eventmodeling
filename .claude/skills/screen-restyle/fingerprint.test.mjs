import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const fingerprint = fileURLToPath(new URL('./fingerprint.mjs', import.meta.url));
function run(args) {
  const responses = {
    '/api/model/outline': [{ id: 'context', name: 'Orders', chapters: [{ id: 'chapter' }] }],
    '/api/model/chapters/chapter': {
      id: 'chapter', name: 'Checkout', slices: [{ name: 'Place Order', elements: [
        { id: 'base', type: 'SCREEN', name: 'Base', views: [
          { id: 'default', name: 'Default', html: '<main style="font-family: sans-serif; color: #123456">Base</main>' },
          { id: 'popup', name: 'Popup', html: '<section>Popup</section>' },
        ] },
        { id: 'target', type: 'SCREEN', name: 'Target', views: [
          { id: 'default', name: 'Default', html: '<main style="font-family: sans-serif; color: #123456">Target</main>' },
          { id: 'remote', name: 'Remote', url: 'https://example.com' },
        ] },
      ] }] },
  };
  const preload = `data:text/javascript,${encodeURIComponent(`
    const responses = ${JSON.stringify(responses)};
    globalThis.fetch = async (url) => {
      const path = new URL(url).pathname;
      if (!Object.hasOwn(responses, path)) throw new Error('Unexpected request: ' + path);
      return Response.json(responses[path]);
    };
  `)}`;
  const result = spawnSync(process.execPath, ['--import', preload, fingerprint, '--context', 'context', '--base-screen', 'base', ...args],
    { encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error);
  return result;
}

test('fingerprints each target View and excludes all base Views', () => {
  const result = run(['--base-view', 'default']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Target \/ Default.*view default.*same fonts: yes/);
  assert.match(result.stdout, /Target \/ Remote.*shows a web page/);
  assert.doesNotMatch(result.stdout, /Base \/ Popup/);
});

test('multiple base Views require explicit choice', () => {
  const result = run([]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Ambiguous base.*--base-view/);
});
