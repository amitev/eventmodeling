import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { installSkills } from './init.js';
import { createServer } from './board/app.js';

const entry = fileURLToPath(new URL('./index.js', import.meta.url));

test('board logs full request URLs only with -v or --verbose', { timeout: 10000 }, async (t) => {
  for (const flags of [[], ['-v'], ['--verbose']]) {
    await t.test(flags[0] ?? 'default', async (t) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'em-board-verbose-'));
      const child = spawn(process.execPath, [
        entry, 'board', '--dev', '--host', '127.0.0.1', '--port', '0', ...flags,
      ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
      const closed = once(child, 'close');
      t.after(async () => {
        if (child.exitCode === null && child.signalCode === null) child.kill();
        await closed;
        fs.rmSync(root, { recursive: true, force: true });
      });
      let stdout = '';
      let stderr = '';
      child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
      const base = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', (code) => reject(new Error(`Board exited (${code}): ${stderr}`)));
        child.stdout.setEncoding('utf8').on('data', (chunk) => {
          stdout += chunk;
          const match = stdout.match(/Event Modeling Board: (http:\/\/127\.0\.0\.1:\d+)/);
          if (match) resolve(match[1]);
        });
      });
      const requests = [
        ['/api/missing?name=Alice%20Smith&tag=a&tag=b&value=%26%3D', 'GET'],
        ['/missing.css?version=1', 'HEAD'],
        ['/api/missing?mode=write', 'POST'],
      ];
      for (const [url, method] of requests) {
        const response = await fetch(`${base}${url}`, { method });
        await response.arrayBuffer();
      }
      child.kill();
      await closed;
      const urls = stdout.split(/\r?\n/).filter((line) => line.startsWith('http://'));
      assert.deepEqual(urls, flags.length ? requests.map(([url]) => `${base}${url}`) : []);
    });
  }
});

function writeSkillSource(sourceDir, skillText = 'sample skill') {
  const skillDir = path.join(sourceDir, 'sample-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), skillText);
  fs.writeFileSync(path.join(sourceDir, 'em-board-api.md'), 'API reference');
}

test('init ignores temporary folders without overwriting or duplicating existing entries', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'em-init-ignore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceDir = path.join(root, 'source');
  writeSkillSource(sourceDir);
  const cases = [
    [null, '.em/.slices\n.em/.tmp\n.em/.tasks\n.em/.skills\n'],
    ['# keep\n.em/.slices', '# keep\n.em/.slices\n.em/.tmp\n.em/.tasks\n.em/.skills\n'],
    ['/.em/.tmp/\n', '/.em/.tmp/\n.em/.slices\n.em/.tasks\n.em/.skills\n'],
    ['/.em/.tasks/\n', '/.em/.tasks/\n.em/.slices\n.em/.tmp\n.em/.skills\n'],
    ['/.em/\n', '/.em/\n'],
    ['.em/*\n', '.em/*\n'],
    ['.em/*\n!.em/.tmp/\n', '.em/*\n!.em/.tmp/\n.em/.tmp\n'],
    ['.em/*\n!.em/.tasks/\n', '.em/*\n!.em/.tasks/\n.em/.tasks\n'],
    ['.em/.skills/\n', '.em/.skills/\n.em/.slices\n.em/.tmp\n.em/.tasks\n'],
  ];
  for (const [index, [initial, expected]] of cases.entries()) {
    const cwd = path.join(root, String(index));
    fs.mkdirSync(cwd);
    const file = path.join(cwd, '.gitignore');
    if (initial !== null) fs.writeFileSync(file, initial);
    const installed = installSkills({ cwd, sourceDir });
    assert.equal(installed.dir, path.join(cwd, '.em', '.skills'));
    assert.equal(installed.linkDir, path.join(cwd, '.claude', 'skills'));
    const skillLink = path.join(installed.linkDir, 'sample-skill');
    assert.ok(fs.lstatSync(skillLink).isSymbolicLink());
    assert.ok(!path.isAbsolute(fs.readlinkSync(skillLink)));
    assert.equal(fs.readFileSync(path.join(skillLink, 'SKILL.md'), 'utf8'), 'sample skill');
    assert.equal(
      fs.readFileSync(path.join(installed.linkDir, 'em-board-api.md'), 'utf8'),
      'API reference',
    );
    assert.equal(fs.readFileSync(file, 'utf8'), expected);
    const rerun = installSkills({ cwd, sourceDir });
    assert.equal(fs.readFileSync(file, 'utf8'), expected);
    assert.ok(!rerun.actions.some((action) => action.includes('.gitignore')));
  }
});

test('init updates only its managed links and removes skills no longer packaged', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'em-init-links-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const sourceDir = path.join(cwd, 'source');
  writeSkillSource(sourceDir);

  installSkills({ cwd, sourceDir });
  fs.writeFileSync(path.join(sourceDir, 'sample-skill', 'SKILL.md'), 'updated skill');
  installSkills({ cwd, sourceDir });
  const skillLink = path.join(cwd, '.claude', 'skills', 'sample-skill');
  assert.equal(fs.readFileSync(path.join(skillLink, 'SKILL.md'), 'utf8'), 'updated skill');

  fs.rmSync(path.join(sourceDir, 'sample-skill'), { recursive: true });
  const result = installSkills({ cwd, sourceDir });
  assert.ok(result.removed.includes('sample-skill'));
  assert.throws(() => fs.lstatSync(skillLink), { code: 'ENOENT' });
});

test('init preserves user-owned skill names and rejects --target', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'em-init-conflict-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const sourceDir = path.join(cwd, 'source');
  writeSkillSource(sourceDir);
  const ownedSkill = path.join(cwd, '.claude', 'skills', 'sample-skill');
  fs.mkdirSync(ownedSkill, { recursive: true });
  fs.writeFileSync(path.join(ownedSkill, 'SKILL.md'), 'user skill');

  assert.throws(() => installSkills({ cwd, sourceDir }), /Skill link destination already exists/);
  assert.equal(fs.readFileSync(path.join(ownedSkill, 'SKILL.md'), 'utf8'), 'user skill');

  const result = spawnSync(process.execPath, [entry, 'init', '--target', 'custom'], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Unknown option '--target'/);
});

test('init installs scoped cleanup approval and preserves existing settings', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'em-init-permissions-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const sourceDir = path.join(cwd, 'source');
  writeSkillSource(sourceDir);
  fs.mkdirSync(path.join(cwd, '.claude'));
  const file = path.join(cwd, '.claude', 'settings.json');
  const original = {
    env: { EXAMPLE: 'kept' },
    permissions: { allow: ['Read'], deny: ['Bash(rm *)'] },
  };
  fs.writeFileSync(file, JSON.stringify(original));

  installSkills({ cwd, sourceDir });
  const text = fs.readFileSync(file, 'utf8');
  const settings = JSON.parse(text);
  assert.ok(settings.permissions.allow.includes('Bash(curl *http://localhost*)'));
  assert.ok(settings.permissions.allow.includes('Bash(curl *http://127.0.0.1*)'));
  assert.ok(!settings.permissions.allow.includes('Bash(curl *)'));
  for (const host of ['localhost', '127.0.0.1']) {
    assert.equal(
      settings.permissions.allow.includes(`Bash(curl.exe *http://${host}*)`),
      process.platform === 'win32',
    );
  }
  assert.ok(!settings.permissions.allow.includes('Bash(curl.exe *)'));
  assert.ok(settings.permissions.allow.includes('Bash(rm .em/.tmp/*)'));
  assert.ok(settings.permissions.allow.includes('Bash(rm -f .em/.tmp/*)'));
  assert.ok(settings.permissions.allow.includes('Bash(rm -rf .em/.tmp/*)'));
  assert.ok(!settings.permissions.allow.includes('Bash(rm -rf *)'));
  assert.ok(settings.permissions.allow.includes('Read'));
  assert.ok(!settings.permissions.allow.includes('Bash(rm *)'));
  assert.equal(
    settings.permissions.allow.includes('PowerShell(Remove-Item -LiteralPath .em\\.tmp\\*)'),
    process.platform === 'win32',
  );
  assert.ok(!settings.permissions.allow.includes('PowerShell(Remove-Item *)'));
  assert.deepEqual(settings.permissions.deny, original.permissions.deny);
  assert.deepEqual(settings.env, original.env);

  const rerun = installSkills({ cwd, sourceDir });
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.ok(!rerun.actions.some((action) => action.includes('settings.json')));
});

test('agent --type remains required and rejects invalid values and old flag', () => {
  for (const [args, message] of [
    [[], /--type must be modeler or builder/],
    [['--type', 'invalid'], /--type must be modeler or builder/],
    [['--agent-type', 'modeler'], /Unknown option '--agent-type'/],
  ]) {
    const result = spawnSync(process.execPath, [
      entry, 'agent', '--name', 'test-agent', '--model', 'test-model', ...args,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
    assert.match(result.stderr, /--type <type>/);
  }
});

test('agent --name is required and rejects blank names', () => {
  for (const args of [[], ['--name', ''], ['--name', '   ']]) {
    const result = spawnSync(process.execPath, [
      entry, 'agent', '--model', 'test-model', '--type', 'modeler', ...args,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /--name needs a display name/);
    assert.match(result.stderr, /--name <name>/);
  }
});

test('agent --harness rejects unsupported harnesses', () => {
  for (const harness of ['copilot', 'invalid']) {
    const result = spawnSync(process.execPath, [
      entry, 'agent', '--name', 'test-agent', '--model', 'test-model', '--type', 'modeler', '--harness', harness,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /--harness must be claude/);
  }
});

test('agent --type forwards modeler and builder as agentType', { timeout: 10000 }, async (t) => {
  const received = [];
  const server = http.createServer((req, res) => {
    received.push(new URL(req.url, 'http://localhost'));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('event: welcome\ndata: {"id":"test-session","name":"Test"}\n\nevent: stop\ndata: {}\n\n');
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, 'localhost');
  await once(server, 'listening');
  for (const type of ['modeler', 'builder']) {
    const child = spawn(process.execPath, [
      entry, 'agent', '--name', `${type}-agent`, '--model', 'test-model', '--type', type,
      '--port', String(server.address().port),
    ], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    let stderr = '';
    child.stdout.resume();
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    const [code] = await once(child, 'close');
    assert.equal(code, 0, stderr);
  }
  assert.deepEqual(received.map((url) => url.searchParams.get('agentType')), ['modeler', 'builder']);
  assert.deepEqual(received.map((url) => url.searchParams.get('name')), ['modeler-agent', 'builder-agent']);
  assert.ok(received.every((url) => url.searchParams.get('harness') === 'claude'));
  assert.ok(received.every((url) => url.pathname === '/api/agent/events' && url.searchParams.get('model') === 'test-model'));
});

test('agent event stream requires explicit unique names', { timeout: 10000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'em-agent-names-'));
  let server = createServer({ rootDir: root, publicDir: null });
  const controllers = [];
  t.after(async () => {
    for (const controller of controllers) controller.abort();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const listen = async () => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}/api`;
  };
  let base = await listen();
  const connect = async (values = {}) => {
    const query = new URLSearchParams({ model: 'test', agentType: 'modeler', name: 'agent', ...values });
    const controller = new AbortController();
    controllers.push(controller);
    const response = await fetch(`${base}/agent/events?${query}`, { signal: controller.signal });
    assert.equal(response.status, 200);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    while (!buffer.includes('\n\n')) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false);
      buffer += chunk.value;
    }
    return JSON.parse(buffer.split('\ndata: ')[1].split('\n')[0]);
  };
  const disconnect = async (agent) => {
    const response = await fetch(`${base}/agents/${agent.id}`, { method: 'DELETE' });
    assert.equal(response.status, 204);
  };
  for (const name of [null, '', ' ', ['first', 'second']]) {
    const query = new URLSearchParams({ model: 'test', agentType: 'modeler' });
    for (const value of Array.isArray(name) ? name : name === null ? [] : [name]) {
      query.append('name', value);
    }
    const response = await fetch(`${base}/agent/events?${query}`);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Agent name is required/);
  }
  const first = await connect({ name: ' Custom Agent ' });
  assert.equal(first.name, 'Custom Agent');
  const duplicate = await fetch(`${base}/agent/events?${new URLSearchParams({
    model: 'test', agentType: 'builder', name: 'custom agent',
  })}`);
  assert.equal(duplicate.status, 409);
  await duplicate.body.cancel();
  await disconnect(first);
  const replacement = await connect({ name: 'Custom Agent' });
  assert.equal(replacement.name, 'Custom Agent');
  await disconnect(replacement);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  server = createServer({ rootDir: root, publicDir: null });
  base = await listen();
  const afterRestart = await connect({ name: 'Custom Agent' });
  assert.equal(afterRestart.name, 'Custom Agent');
  await disconnect(afterRestart);
});
