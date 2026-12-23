const fs = require('fs-extra');
const path = require('path');
const { MD5, WEAK_HASH, paths, write, run } = require('./helpers/cli');

describe('baseline', () => {
  let baseline;
  beforeEach(() => { baseline = path.join(paths.root, 'baseline.json'); });

  test('reports only new findings, wherever the accepted ones move', () => {
    write('src/a.js', MD5);
    expect(run('--baseline', baseline, '--update-baseline', '--fail-on', 'info')).toMatchObject({ status: 0, found: [] });

    write('src/a.js', '', '', `  ${MD5}`);
    expect(run('--baseline', baseline)).toMatchObject({ found: [], summary: { inBaseline: 1 } });

    write('src/b.js', MD5);
    const { findings } = run('--baseline', baseline);
    expect(findings.map(vuln => vuln.location)).toEqual([path.join('src', 'b.js:1')]);
  });

  test('reports an extra copy of an accepted line', () => {
    write('a.js', MD5);
    run('--baseline', baseline, '--update-baseline');
    write('a.js', MD5, MD5);
    expect(run('--baseline', baseline).found).toEqual([`${WEAK_HASH} high 2`]);
  });

  test('an update drops fixed findings', () => {
    write('a.js', MD5);
    run('--baseline', baseline, '--update-baseline');
    write('a.js', '');
    run('--baseline', baseline, '--update-baseline');
    expect(fs.readJsonSync(baseline).findings).toEqual([]);
  });

  test('works on any system, stores no code and is not scanned itself', () => {
    baseline = path.join(paths.project, 'baseline.json');
    write('src/a.js', MD5);
    run('--baseline', baseline, '--update-baseline');
    const text = fs.readFileSync(baseline, 'utf8');
    expect(text).toContain('"src/a.js"');
    expect(text).not.toContain('md5');
    expect(run('--baseline', baseline).summary.filesScanned).toBe(1);
  });

  test('stops with an error when the baseline cannot be used', () => {
    expect(run('--baseline', baseline)).toMatchObject({ status: 1, stderr: expect.stringContaining('does not exist') });
    expect(run('--update-baseline')).toMatchObject({ status: 1, stderr: expect.stringContaining('needs --baseline') });

    write('package.json', '{"name":"x"}');
    const other = path.join(paths.project, 'package.json');
    expect(run('--baseline', other, '--update-baseline').status).toBe(1);
    expect(fs.readFileSync(other, 'utf8')).toBe('{"name":"x"}');
  });
});
