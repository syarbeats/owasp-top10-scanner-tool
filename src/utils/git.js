/**
 * Git Module
 * Reads the state of the Git repository that a project is in
 */

const { execFileSync } = require('child_process');
const path = require('path');

function git(projectPath, ...args) {
  // Hooks set variables such as GIT_DIR, which can be relative to another folder
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX'].includes(name)));
  return execFileSync('git', args, {
    cwd: projectPath,
    env,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** Run Git and return its output, or null if it fails */
function tryGit(projectPath, ...args) {
  try {
    return git(projectPath, ...args).trim();
  } catch (error) {
    return null;
  }
}

/**
 * Create a function that checks if a file is part of the current change:
 * staged, unstaged and untracked files
 * @param {string} projectPath - Path to the project
 * @param {string} [since] - Also include commits made since the branch left this branch or commit
 * @returns {function(string): boolean} Returns true for the path of a changed file
 */
function createChangeMatcher(projectPath, since) {
  if (tryGit(projectPath, 'rev-parse', '--is-inside-work-tree') !== 'true') {
    throw new Error(`Finding changed files needs Git and a Git repository: ${projectPath}`);
  }
  
  let base = tryGit(projectPath, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}');
  if (since !== undefined) {
    const commit = tryGit(projectPath, 'rev-parse', '--verify', '--quiet', '--end-of-options', `${since}^{commit}`);
    if (!commit) throw new Error(`Git does not know the branch or commit "${since}"`);
    base = base && tryGit(projectPath, 'merge-base', commit, 'HEAD');
    if (!base) throw new Error(`Git found no shared history with "${since}". A shallow clone needs to be fetched in full`);
  }
  
  // Before the first commit, every file is new
  const tracked = base
    ? git(projectPath, 'diff', '--name-only', '--no-renames', '--relative', '-z', base, '--')
    : git(projectPath, 'ls-files', '-z');
  const untracked = git(projectPath, 'ls-files', '--others', '--exclude-standard', '-z');
  
  const normalize = file => {
    const resolved = path.resolve(file);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  const changed = new Set(`${tracked}${untracked}`.split('\0').filter(Boolean)
    .map(file => normalize(path.join(projectPath, file))));
  return file => changed.has(normalize(file));
}

/**
 * Get the path of a project inside its Git repository
 * @param {string} projectPath - Path to the project
 * @returns {string} Path such as "packages/app/", or "" for the root or without Git
 */
function getRepositoryPrefix(projectPath) {
  return tryGit(projectPath, 'rev-parse', '--show-prefix') || '';
}

module.exports = { createChangeMatcher, getRepositoryPrefix };
