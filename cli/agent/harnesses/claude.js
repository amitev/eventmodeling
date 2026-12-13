import fs from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const SETTINGS_FILE = path.join('.claude', 'settings.json');
const CLAUDE_PERMISSIONS = [
  'Read', 'Write', 'Edit', 'Grep', 'Glob',
  'mcp__plugin_figma_figma__*',
  'Bash(curl *http://localhost*)',
  'Bash(curl *http://127.0.0.1*)',
  'Bash(rm .em/.tmp/*)',
  'Bash(rm -f .em/.tmp/*)',
  'Bash(rm -rf .em/.tmp/*)',
  'Bash(node .claude/skills*)',
  ...(process.platform === 'win32' ? [
    'PowerShell(node .claude/skills*)',
    'PowerShell(node .claude\\skills*)',
    'Bash(curl.exe *http://localhost*)',
    'Bash(curl.exe *http://127.0.0.1*)',
    'PowerShell(curl *http://localhost*)',
    'PowerShell(curl *http://127.0.0.1*)',
    'PowerShell(curl.exe *http://localhost*)',
    'PowerShell(curl.exe *http://127.0.0.1*)',
    'PowerShell(Remove-Item -LiteralPath .em\\.tmp\\*)',
  ] : []),
  'Bash(gradle:*)', 'Bash(./gradlew:*)', 'Bash(gradlew:*)', 'Bash(gradlew.bat:*)',
];

export function allowClaudePermissions(cwd) {
  const file = path.resolve(cwd, SETTINGS_FILE);
  let settings = {};
  if (fs.existsSync(file)) {
    try {
      settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw new Error(`${SETTINGS_FILE} is not valid JSON.`);
    }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error(`${SETTINGS_FILE} must be a JSON object.`);
  }
  const permissions = settings.permissions ?? {};
  const allow = permissions.allow ?? [];
  if (typeof permissions !== 'object' || Array.isArray(permissions) || !Array.isArray(allow)) {
    throw new Error(`${SETTINGS_FILE}: "permissions.allow" must be a list.`);
  }
  const missing = CLAUDE_PERMISSIONS.filter((p) => !allow.includes(p));
  if (!missing.length) return null;
  const created = !fs.existsSync(file);
  settings.permissions = { ...permissions, allow: [...allow, ...missing] };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return `${created ? 'Created' : 'Patched'} ${SETTINGS_FILE}`;
}

function parseResponse(stdout) {
  let output;
  try {
    output = JSON.parse(stdout);
  } catch {
    throw new Error('Claude output is not valid JSON');
  }
  if (typeof output?.result !== 'string') throw new Error('Claude output did not include result text');
  return {
    result: output.result,
    cost: output.total_cost_usd ?? null,
    currency: 'USD',
    durationMs: output.duration_ms ?? null,
  };
}

async function sessionArgs(taskId, requireResume) {
  if (taskId === undefined) return [];
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(taskId)) {
    throw new Error('Claude task session ID must be a UUID');
  }
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'), 'projects');
  let directories;
  try {
    directories = await fs.promises.readdir(projects, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    directories = [];
  }
  for (const directory of directories) {
    if (!directory.isDirectory()) continue;
    try {
      const transcript = await fs.promises.stat(path.join(projects, directory.name, `${taskId}.jsonl`));
      if (transcript.isFile()) return ['--resume', taskId];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (requireResume) throw new Error(`Claude conversation "${taskId}" is missing; cannot send a follow-up without its context`);
  return ['--session-id', taskId];
}

export const claude = {
  label: 'Claude',
  command: 'claude',
  parseResponse,
  args: async (model, prompt, taskId, requireResume = false, systemPrompt, figma = false) => [
    '-p', prompt, '--model', model, '--output-format', 'json',
    ...(figma ? [] : ['--strict-mcp-config']),
    ...(systemPrompt ? ['--append-system-prompt', systemPrompt] : []),
    ...await sessionArgs(taskId, requireResume),
  ],
};
