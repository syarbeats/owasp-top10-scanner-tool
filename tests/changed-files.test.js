const { execFileSync } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const { MD5, paths, write, run } = require('./helpers/cli');

const git = (...args) => execFileSync('git',
  ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args],
  { cwd: paths.project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const commit = () => {
  git('add', '-A');
  git('commit', '-qm', 'change', '--no-verify');
};
const files = ({ findings }) => findings.map(({ location }) => location.replace(/:\d+$/, '').replace(/\\/g, '/')).sort();

describe('changed files', () => {
  beforeEach(() => {
    git('init', '-q', '-b', 'main');
    write('.gitignore', 'ignored.js');
    ['old.js', 'edited.js', 'staged.js', 'removed.js', 'lib/old.js'].forEach(name => write(name, MD5));
    commit();
  });

  test('scans staged, unstaged and new files, but not ignored or removed ones', () => {
    ['edited.js', 'staged.js', 'new file é.js', 'ignored.js', 'lib/new.js'].forEach(name => write(name, '', MD5));
    fs.removeSync(path.join(paths.project, 'removed.js'));
    git('add', 'staged.js');
    const result = run('--changed');
    expect(files(result)).toEqual(['edited.js', 'lib/new.js', 'new file é.js', 'staged.js']);
    expect(result.summary).toMatchObject({ changedOnly: true, filesScanned: 4 });
  });

  test('works for a folder inside the repository, also in a Git hook', () => {
    write('edited.js', '', MD5);
    write('lib/new.js', MD5);
    const { project } = paths;
    paths.project = path.join(project, 'lib');
    process.env.GIT_DIR = '.git';
    process.env.GIT_INDEX_FILE = '.git/index';
    try {
      expect(files(run('--changed'))).toEqual(['new.js']);
    } finally {
      delete process.env.GIT_DIR;
      delete process.env.GIT_INDEX_FILE;
      paths.project = project;
    }
  });

  test('finds nothing without changes', () => {
    expect(run('--changed', '--fail-on', 'info')).toMatchObject({ status: 0, found: [] });
  });

  test('--changed-since adds the commits of the branch, but not later ones on main', () => {
    git('checkout', '-qb', 'feature');
    write('feature.js', MD5);
    commit();
    git('checkout', '-q', 'main');
    write('main.js', MD5);
    commit();
    git('checkout', '-q', 'feature');
    write('edited.js', '', MD5);
    expect(files(run('--changed-since', 'main'))).toEqual(['edited.js', 'feature.js']);
  });

  test('stops when it cannot tell what changed', () => {
    expect(run('--changed-since', 'nope')).toMatchObject({ status: 1, stderr: expect.stringContaining('"nope"') });
    expect(run('--changed-since', '--help').status).toBe(1);
    const baseline = path.join(paths.root, 'baseline.json');
    expect(run('--changed', '--baseline', baseline, '--update-baseline')).toMatchObject({
      status: 1, stderr: expect.stringContaining('full scan'),
    });
  });

  test('checks the lock file when only package.json changed', () => {
    const { selectManifests } = require('../src/dependencies');
    write('package.json', '{}');
    write('package-lock.json', '{}');
    write('other/package.json', '{}');
    const all = ['package.json', 'package-lock.json', 'other/package.json'].map(name => path.join(paths.project, name));
    expect(selectManifests(all, file => file === all[0])).toEqual([all[1]]);
  });
});

test('every file is new before the first commit', () => {
  git('init', '-q');
  write('a.js', MD5);
  write('b.js', MD5);
  git('add', 'a.js');
  expect(files(run('--changed'))).toEqual(['a.js', 'b.js']);
});

test('--changed needs a Git repository', () => {
  expect(run('--changed')).toMatchObject({ status: 1, stderr: expect.stringContaining('Git repository') });
});
