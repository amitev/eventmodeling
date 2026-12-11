import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './board/model-store.js';
import { allowClaudePermissions } from './agent/harnesses/claude.js';

export const SKILLS_DIR = fileURLToPath(new URL('../.claude/skills', import.meta.url));
export const MANIFEST = '.em-cli.json';
export const SKILLS_STORAGE_DIR = path.join('.em', '.skills');
export const SKILLS_LINK_DIR = path.join('.claude', 'skills');
const API_REFERENCE = 'em-board-api.md';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const isEntryName = (n) => typeof n === 'string' && n !== '' && n !== '.' && n !== '..' && !/[\\/]/.test(n);

function readManifest(file) {
  try {
    const { entries, skills } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      entries: Array.isArray(entries) ? entries.filter(isEntryName) : [],
      skills: Array.isArray(skills) ? skills.filter(isEntryName) : [],
    };
  } catch {
    return { entries: [], skills: [] };
  }
}

const IGNORED_FOLDERS = ['.em/.slices', '.em/.tmp', '.em/.tasks', '.em/.skills'];

function ignoreFolders(cwd) {
  const file = path.join(cwd, '.gitignore');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const patterns = text.split(/\r?\n/).map((line) => line.trim().replace(/^\//, '').replace(/\/$/, ''));
  const missing = IGNORED_FOLDERS.filter((folder) => {
    let ignored = false;
    for (const pattern of patterns) {
      const name = pattern.replace(/^!/, '').replace(/^\//, '');
      if (
        name === folder
        || (folder.startsWith('.em/') && (name === '.em' || name === '.em/*'))
      ) {
        ignored = !pattern.startsWith('!');
      }
    }
    return !ignored;
  });
  if (!missing.length) return null;
  fs.writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`);
  return `Added ${missing.join(', ')} to .gitignore`;
}

function pathExists(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function isManagedLink(link, target) {
  if (!pathExists(link) || !fs.lstatSync(link).isSymbolicLink()) return false;
  return path.resolve(path.dirname(link), fs.readlinkSync(link)) === target;
}

function conflict(message, file) {
  return new Error(`${message}: ${file}`);
}

// Stores packaged entries under .em/.skills and links skill folders into .claude/skills.
export function installSkills({ cwd = process.cwd(), sourceDir = SKILLS_DIR } = {}) {
  if (!fs.existsSync(sourceDir)) throw new Error('Packaged skills not found.');
  const dir = path.resolve(cwd, SKILLS_STORAGE_DIR);
  const linkDir = path.resolve(cwd, SKILLS_LINK_DIR);
  if (dir === path.resolve(sourceDir)) throw new Error('Storage folder is the packaged skills folder.');
  const manifestFile = path.join(dir, MANIFEST);
  const entries = fs.readdirSync(sourceDir).filter(isEntryName).sort();
  if (!entries.includes(API_REFERENCE)) throw new Error(`Packaged API reference not found: ${API_REFERENCE}`);
  const skills = entries.filter((name) => {
    const skillFile = path.join(sourceDir, name, 'SKILL.md');
    return fs.existsSync(skillFile) && fs.statSync(skillFile).isFile();
  });
  const previous = readManifest(manifestFile);
  const previousEntries = new Set(previous.entries);
  const previousSkills = new Set(previous.skills);
  const removed = previous.entries.filter((name) => !entries.includes(name));

  for (const name of entries) {
    const stored = path.join(dir, name);
    if (pathExists(stored) && !previousEntries.has(name)) {
      throw conflict('Packaged skill entry already exists', stored);
    }
  }
  for (const name of skills) {
    const link = path.join(linkDir, name);
    const stored = path.join(dir, name);
    if (pathExists(link) && !(previousSkills.has(name) && isManagedLink(link, stored))) {
      throw conflict('Skill link destination already exists', link);
    }
  }
  const apiDestination = path.join(linkDir, API_REFERENCE);
  if (pathExists(apiDestination)) {
    const stat = fs.lstatSync(apiDestination);
    if (!previousEntries.has(API_REFERENCE) || !stat.isFile() || stat.isSymbolicLink()) {
      throw conflict('API reference destination already exists', apiDestination);
    }
  }

  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(linkDir, { recursive: true });
  fs.mkdirSync(path.resolve(cwd, DATA_DIR), { recursive: true });
  const actions = [ignoreFolders(cwd), allowClaudePermissions(cwd)].filter(Boolean);

  for (const name of previous.skills) {
    const link = path.join(linkDir, name);
    if (isManagedLink(link, path.join(dir, name))) fs.unlinkSync(link);
  }
  for (const name of previous.entries) {
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }
  for (const name of entries) {
    fs.cpSync(path.join(sourceDir, name), path.join(dir, name), { recursive: true });
  }
  fs.writeFileSync(manifestFile, `${JSON.stringify({ version: VERSION, entries, skills }, null, 2)}\n`);

  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  for (const name of skills) {
    const link = path.join(linkDir, name);
    const target = process.platform === 'win32'
      ? path.join(dir, name)
      : path.relative(linkDir, path.join(dir, name));
    fs.symlinkSync(target, link, linkType);
  }
  fs.copyFileSync(path.join(dir, API_REFERENCE), apiDestination);

  return { dir, linkDir, version: VERSION, installed: entries, linked: skills, removed, actions };
}
