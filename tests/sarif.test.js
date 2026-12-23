const { execFileSync } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const { generateSarifReport } = require('../src/utils/sarifGenerator');
const { MD5, WEAK_HASH, paths, write, run } = require('./helpers/cli');

const finding = extra => ({
  ruleId: 'X', category: 'A03:2021 - Injection', title: 'Title', description: 'Description', remediation: '',
  severity: 'high', location: 'src\\a b#1.js:3', line: 3, column: 2, snippet: 'secret', ...extra,
});
const generate = (...vulnerabilities) =>
  JSON.parse(generateSarifReport({ summary: { projectPath: paths.project }, vulnerabilities })).runs[0];

test('the command writes a report that points to the code', () => {
  write('src/a.js', '', `  ${MD5}`);
  const report = path.join(paths.root, 'report.sarif');
  expect(run('-o', 'sarif', '-f', report, '--fail-on', 'high').status).toBe(2);
  const { version, runs: [{ tool, results }] } = fs.readJsonSync(report);
  expect(version).toBe('2.1.0');
  expect(tool.driver.rules).toMatchObject([{ id: WEAK_HASH, properties: { 'security-severity': '8.0' } }]);
  expect(results).toMatchObject([{
    ruleId: WEAK_HASH,
    ruleIndex: 0,
    level: 'error',
    locations: [{ physicalLocation: { artifactLocation: { uri: 'src/a.js' }, region: { startLine: 2 } } }],
  }]);
});

test('paths start at the root of the repository', () => {
  execFileSync('git', ['init', '-q'], { cwd: paths.root });
  const { results } = generate(finding());
  expect(results[0].locations[0].physicalLocation.artifactLocation.uri).toBe('project/src/a%20b%231.js');
});

test('has no empty text and no code', () => {
  const run = generate(finding());
  expect(JSON.stringify(run)).not.toMatch(/"text":""|secret/);
});

test('the fingerprint stays the same when the line moves', () => {
  const { results } = generate(finding(), finding({ location: 'src/a b#1.js:9', line: 9 }), finding({ snippet: 'other' }));
  const [first, moved, other] = results.map(({ partialFingerprints }) => partialFingerprints['owaspScanner/v1']);
  expect(moved).toBe(first);
  expect(other).not.toBe(first);
});

test('each advisory is a rule with its own severity', () => {
  const dependency = advisory => ({ name: 'bad', advisory, url: `https://osv.dev/vulnerability/${advisory}` });
  const { tool, results } = generate(
    finding({ dependency: dependency('GHSA-1'), severity: 'critical' }), finding({ dependency: dependency('GHSA-2'), severity: 'low' }));
  expect(tool.driver.rules.map(({ id, properties }) => [id, properties['security-severity']]))
    .toEqual([['X/GHSA-1', '9.5'], ['X/GHSA-2', '2.0']]);
  expect(results.map(({ level }) => level)).toEqual(['error', 'note']);
});

test('no findings give an empty report', () => {
  expect(generate()).toMatchObject({ results: [], tool: { driver: { rules: [] } } });
});
