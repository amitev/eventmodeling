import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseBuildResponse, runAgent } from './agent.js';
import { allowClaudePermissions, claude } from './harnesses/claude.js';

test('Claude settings preapprove Figma MCP tools without replacing existing permissions', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'em-claude-permissions-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const settingsPath = path.join(root, '.claude', 'settings.json');
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.writeFile(settingsPath, JSON.stringify({
    otherSetting: true,
    permissions: { allow: ['ExistingRule'] },
  }));

  assert.match(allowClaudePermissions(root), /Patched/);
  const settings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
  assert.equal(settings.otherSetting, true);
  assert.ok(settings.permissions.allow.includes('ExistingRule'));
  assert.ok(settings.permissions.allow.includes('mcp__plugin_figma_figma__*'));
  assert.equal(allowClaudePermissions(root), null);
});

test('Claude task sessions use task UUIDs and resume existing transcripts', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'em-claude-session-'));
  const originalConfig = process.env.CLAUDE_CONFIG_DIR;
  t.after(async () => {
    if (originalConfig === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = originalConfig;
    await fs.rm(root, { recursive: true, force: true });
  });
  process.env.CLAUDE_CONFIG_DIR = root;
  const taskId = 'c0f8f807-96c6-4f0a-bcc5-ad8513983769';
  const baseArgs = ['-p', 'Review', '--model', 'test-model', '--output-format', 'json', '--strict-mcp-config'];
  assert.deepEqual(await claude.args('test-model', 'Review', taskId, false, undefined, true), [...baseArgs.slice(0, -1), '--session-id', taskId]);
  assert.deepEqual(await claude.args('test-model', 'Review', taskId), [...baseArgs, '--session-id', taskId]);
  await assert.rejects(claude.args('test-model', 'Review', taskId, true), /missing.*context/);
  const directory = path.join(root, 'projects', 'stored-project');
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, `${taskId}.jsonl`), '');
  assert.deepEqual(await claude.args('test-model', 'Review', taskId), [...baseArgs, '--resume', taskId]);
  assert.deepEqual(await claude.args('test-model', 'Review', taskId, true), [...baseArgs, '--resume', taskId]);
  assert.deepEqual(await claude.args('test-model', 'Review'), baseArgs);
  const otherId = '9952a499-20c7-4619-966e-b33b5489d1de';
  assert.deepEqual(await claude.args('test-model', 'Review', otherId), [...baseArgs, '--session-id', otherId]);
  await assert.rejects(claude.args('test-model', 'Review', '../invalid'), /must be a UUID/);
});

test('Claude session lookup errors are surfaced instead of starting a new conversation', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'em-claude-session-error-'));
  const originalConfig = process.env.CLAUDE_CONFIG_DIR;
  t.after(async () => {
    if (originalConfig === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = originalConfig;
    await fs.rm(root, { recursive: true, force: true });
  });
  process.env.CLAUDE_CONFIG_DIR = root;
  await fs.writeFile(path.join(root, 'projects'), 'not a directory');
  await assert.rejects(
    claude.args('test-model', 'Review', 'c0f8f807-96c6-4f0a-bcc5-ad8513983769'),
    { code: 'ENOTDIR' },
  );
});

test('modeling task temp directories are prepared and cleaned before reporting success or failure', { timeout: 15000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'em-agent-temp-'));
  const originalCwd = process.cwd();
  const originalCommand = claude.command;
  t.after(async () => {
    claude.command = originalCommand;
    process.chdir(originalCwd);
    await fs.rm(root, { recursive: true, force: true });
  });
  process.chdir(root);
  claude.command = process.execPath;
  const tempRoot = path.join('.em', '.tmp');
  await fs.mkdir(tempRoot, { recursive: true });
  await fs.writeFile(path.join(tempRoot, 'keep.txt'), 'unrelated');
  const directories = new Set();
  for (const [name, result, expectedStatus] of [
    ['success', '<result><outcome>success</outcome><response>Reviewed.</response></result>', 'done'],
    ['failure', '<result><outcome>failed</outcome><response>Could not finish the review.</response></result>', 'failed'],
    ['needs information', '<result><outcome>needs-information</outcome><response>Which date range should I use?</response></result>', 'needs-information'],
    ['decision required', '<result><outcome>decision-required</outcome><response>Choose the monthly or quarterly report.</response></result>', 'decision-required'],
    ['invalid response', 'invalid', 'failed'],
    ['follow-up', '<result><outcome>success</outcome><response>Reviewed.</response></result>', 'done'],
  ]) {
    await t.test(name, async (t) => {
      let stream;
      let report;
      let remainingAtReport;
      const errors = [];
      t.mock.method(console, 'error', (...args) => errors.push(args.join(' ')));
      const task = {
        id: 'task', label: 'Sales', prompt: 'Review',
        turnId: name === 'follow-up' ? 'second-turn' : 'task',
        turns: name === 'follow-up' ? [{ id: 'task' }, { id: 'second-turn' }] : [{ id: 'task' }],
      };
      const encoder = new TextEncoder();
      t.mock.method(globalThis, 'fetch', async (url, options) => {
        const resource = new URL(url).pathname;
        if (resource === '/api/agent/events') {
          return new Response(new ReadableStream({
            start(controller) {
              stream = controller;
              controller.enqueue(encoder.encode(
                'event: welcome\ndata: {"id":"session","name":"Mozart"}\n\n' +
                `event: modeling-task\ndata: ${JSON.stringify(task)}\n\n`
              ));
            },
          }), { headers: { 'Content-Type': 'text/event-stream' } });
        }
        if (resource.endsWith('/scope')) {
          assert.equal(new URL(url).searchParams.get('turnId'), task.turnId);
          return Response.json({ scope: { type: 'context', contextId: 'ctx' }, followUp: name === 'follow-up' });
        }
        if (/\/(?:done|failed|needs-information|decision-required)$/.test(resource)) {
          report = { status: resource.split('/').pop(), ...JSON.parse(options.body) };
          remainingAtReport = await fs.readdir(tempRoot);
          stream.enqueue(encoder.encode('event: stop\ndata: {}\n\n'));
          stream.close();
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${resource}`);
      });
      t.mock.method(claude, 'args', (_model, prompt, taskId, requireResume, systemPrompt) => {
        assert.equal(taskId, 'task');
        assert.equal(requireResume, name === 'follow-up');
        assert.equal(prompt, 'Review');
        const tempDir = systemPrompt.match(/Temp files only in `([^`]+)`/)?.[1];
        assert.ok(tempDir);
        assert.equal(path.dirname(tempDir), tempRoot);
        assert.ok(!directories.has(tempDir));
        directories.add(tempDir);
        return ['-e', `
          const fs = require('node:fs');
          const path = require('node:path');
          const directory = process.argv[1];
          if (!fs.statSync(directory).isDirectory()) throw new Error('Missing task directory');
          fs.mkdirSync(path.join(directory, 'nested'));
          fs.writeFileSync(path.join(directory, 'nested', 'response.json'), '{}');
          console.log(process.argv[2]);
        `, tempDir, JSON.stringify({ result })];
      });
      await runAgent({ port: 3300, name: 'Mozart', model: 'test', agentType: 'modeler' });
      assert.equal(report.status, expectedStatus);
      assert.equal(report.turnId, task.turnId);
      if (expectedStatus === 'failed') {
        assert.ok(errors.some((line) => line.includes('Claude response:\n')));
      }
      if (name === 'invalid response') {
        assert.equal(report.response, null);
        assert.match(report.error, /Invalid modeling task response/);
        assert.ok(errors.some((line) => line.includes('Claude response:\ninvalid')));
      } else {
        const responses = {
          failure: 'Could not finish the review.',
          'needs information': 'Which date range should I use?',
          'decision required': 'Choose the monthly or quarterly report.',
        };
        assert.equal(report.response, responses[name] ?? 'Reviewed.');
        assert.equal(report.error, undefined);
      }
      assert.deepEqual(remainingAtReport, ['keep.txt']);
      assert.equal(await fs.readFile(path.join(tempRoot, 'keep.txt'), 'utf8'), 'unrelated');
    });
  }
  assert.equal(directories.size, 6);
});

test('build response maps success and failure to queue outcomes', () => {
  const success = '<result><success>true</success><response>Slice implemented.</response></result>';
  const failure = '<result><success>false</success><response>Missing a required decision.</response></result>';

  const done = parseBuildResponse(claude, JSON.stringify({ result: success }));
  assert.equal(done.status, 'done');
  assert.equal(done.response, 'Slice implemented.');
  assert.equal(done.error, undefined);
  const failed = parseBuildResponse(claude, JSON.stringify({ result: failure }));
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error, 'Missing a required decision.');
});

test('agent rejects unsupported harnesses before connecting', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unsupported harness must not connect'));
  for (const harness of ['copilot', 'invalid']) {
    await assert.rejects(runAgent({ harness }), /Harness must be claude/);
  }
});

test('invalid build response is rejected instead of reported done', () => {
  assert.throws(
    () => parseBuildResponse(claude, JSON.stringify({ result: '{"success":true,"response":"Done"}' })),
    /expected <result>/,
  );
  assert.throws(
    () => parseBuildResponse(claude, JSON.stringify({ result: '<result><success>yes</success><response>Done</response></result>' })),
    /<success> must be "true" or "false"/,
  );
});
