const fs = require('fs-extra');
const os = require('os');
const path = require('path');

jest.mock('ora', () => ({
  default: () => {
    const spinner = { start: () => spinner, succeed: () => spinner, fail: () => spinner };
    return spinner;
  },
}));
jest.mock('axios');

const axios = require('axios');
const { scan } = require('../src/scanner');
const { groupByAlias, getSeverity, getFixedVersion } = require('../src/dependencies/advisory');
const { runWithRules, run, write } = require('./helpers/cli');

const DEPENDENCY_RULE = 'A06:2021-001';
const fixedIn = (ecosystem, name, ...versions) =>
  [{ package: { ecosystem, name }, ranges: [{ type: 'SEMVER', events: versions.map(fixed => ({ fixed })) }] }];
const RECORDS = {
  'GHSA-1': {
    id: 'GHSA-1', aliases: ['CVE-2020-1'], summary: 'Bad\nthing', database_specific: { severity: 'MODERATE' },
    affected: fixedIn('npm', 'bad', '1.9.0', '2.4.0', '3.1.0'),
  },
  'GHSA-2': { id: 'GHSA-2', database_specific: { severity: 'CRITICAL' } },
  'PYSEC-1': { id: 'PYSEC-1', aliases: ['CVE-2020-1', 'GHSA-1'] },
};

let project;
let root;
let vulnerable;
let queried;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'owasp-deps-'));
  project = path.join(root, 'project');
  vulnerable = { 'bad 2.0.0': ['GHSA-1'] };
  queried = [];
  jest.spyOn(os, 'homedir').mockReturnValue(root);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  axios.mockReset();
  axios.mockImplementation(async ({ url, data }) => {
    if (!url.endsWith('/querybatch')) return { data: RECORDS[url.split('/').pop()] };
    return {
      data: {
        results: data.queries.map(({ package: { name }, version, page_token: token }) => {
          queried.push(`${name} ${version}`);
          const [id, ...more] = (vulnerable[`${name} ${version}`] || []).slice(Number(token || 0));
          return id ? { vulns: [{ id }], ...(more.length ? { next_page_token: String(Number(token || 0) + 1) } : {}) } : {};
        }),
      },
    };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.removeSync(root);
});

const add = (name, content) => fs.outputFileSync(path.join(project, name),
  typeof content === 'string' ? content : JSON.stringify(content, null, 2));
const lock = version => ({ packages: { '': {}, 'node_modules/bad': { version } } });

test('reports a vulnerable dependency with its line, severity and fix', async () => {
  add('package.json', { dependencies: { good: '1.0.0', bad: '^2.0.0' } });
  const { vulnerabilities, summary } = await scan(project);
  expect(vulnerabilities).toHaveLength(1);
  expect(vulnerabilities[0]).toMatchObject({
    ruleId: DEPENDENCY_RULE,
    title: 'Vulnerable dependency: bad 2.0.0 (CVE-2020-1)',
    severity: 'medium',
    location: 'package.json:4',
    remediation: 'Update bad to 2.4.0 or later.',
  });
  expect(vulnerabilities[0].description).toMatch(/^Bad thing\. Checked 2\.0\.0, the lowest/);
  expect(summary.dependencies).toEqual({ status: 'checked', checked: 2, unpinned: 0 });
});

test('uses the lock file instead of package.json, also for workspaces', async () => {
  add('package.json', { dependencies: { bad: '^2.0.0' } });
  add('packages/web/package.json', { dependencies: { bad: '^2.0.0' } });
  add('other/package.json', { dependencies: { good: '1.0.0' } });
  add('package-lock.json', { packages: { ...lock('2.5.0').packages, 'packages/web': {} } });
  expect((await scan(project)).vulnerabilities).toEqual([]);
  expect(queried.sort()).toEqual(['bad 2.5.0', 'good 1.0.0']);
});

test('reads every page of results and joins records of the same vulnerability', async () => {
  vulnerable['bad 2.0.0'] = ['PYSEC-1', 'GHSA-2', 'GHSA-1'];
  add('package-lock.json', lock('2.0.0'));
  const { vulnerabilities } = await scan(project);
  expect(vulnerabilities.map(({ dependency }) => dependency.advisory).sort()).toEqual(['GHSA-1', 'GHSA-2']);
});

test('--offline and a rule that is off send nothing', async () => {
  add('requirements.txt', 'bad==2.0.0');
  expect((await scan(project, { offline: true })).summary.dependencies.status).toBe('offline');
  const config = path.join(root, 'config.json');
  fs.writeJsonSync(config, { rules: { [DEPENDENCY_RULE]: 'off' } });
  expect((await scan(project, { config })).summary.dependencies).toBeUndefined();
  expect(axios).not.toHaveBeenCalled();
});

test('sends only package names and versions', async () => {
  add('requirements.txt', 'bad==2.0.0');
  await scan(project);
  expect(axios.mock.calls[0][0].data).toEqual({
    queries: [{ package: { ecosystem: 'PyPI', name: 'bad' }, version: '2.0.0' }],
  });
});

test('ignore comments and the severity setting apply', async () => {
  add('requirements.txt', `# owasp-ignore-next-line ${DEPENDENCY_RULE} -- not reachable\nbad==2.0.0`);
  expect((await scan(project)).summary).toMatchObject({ vulnerabilitiesFound: 0, ignoredByComment: 1 });

  add('requirements.txt', 'bad==2.0.0');
  const config = path.join(root, 'config.json');
  fs.writeJsonSync(config, { rules: { [DEPENDENCY_RULE]: 'low' } });
  expect((await scan(project, { config })).vulnerabilities[0].severity).toBe('low');
});

test('a baseline accepts one advisory, and an unchecked scan keeps it', async () => {
  const baseline = path.join(root, 'baseline.json');
  add('requirements.txt', 'bad==2.0.0');
  await scan(project, { baseline, updateBaseline: true });
  const accepted = fs.readFileSync(baseline, 'utf8');

  await scan(project, { baseline, updateBaseline: true, offline: true });
  expect(fs.readFileSync(baseline, 'utf8')).toBe(accepted);

  vulnerable['bad 2.0.0'].push('GHSA-2');
  const { vulnerabilities } = await scan(project, { baseline });
  expect(vulnerabilities.map(({ dependency }) => dependency.advisory)).toEqual(['GHSA-2']);

  delete vulnerable['bad 2.0.0'];
  await scan(project, { baseline, updateBaseline: true });
  expect(fs.readJsonSync(baseline).findings).toEqual([]);
});

test('retries once, then keeps the other findings and reports the failure', async () => {
  axios.mockReset();
  axios.mockRejectedValue(new Error('no network'));
  add('package.json', { dependencies: { bad: '2.0.0' } });
  add('a.js', 'md5(file);');
  const { vulnerabilities, summary } = await scan(project);
  expect(vulnerabilities).toHaveLength(1);
  expect(summary.dependencies.status).toBe('failed');
  expect(axios).toHaveBeenCalledTimes(2);
});

test('a broken lock file is reported, and package.json is checked instead', async () => {
  add('package-lock.json', '{');
  add('package.json', { dependencies: { bad: '2.0.0' } });
  const { vulnerabilities, summary } = await scan(project);
  expect(vulnerabilities.map(({ location }) => location)).toEqual(['package.json:3']);
  expect(summary.dependencies.status).toBe('failed');
});

test('--fail-on does not pass when the check could not finish', () => {
  // An unreadable lock file fails without using the network
  write('package-lock.json', '{');
  expect(runWithRules({}, '--fail-on', 'high').status).toBe(0);
  const args = ['--fail-on', 'high'];
  expect(run.online(...args).status).toBe(1);
  expect(run.online().status).toBe(0);
});

describe('advisories', () => {
  const cvss = score => [{ id: 'X', severity: [{ type: 'CVSS_V3', score }] }];
  test.each([
    ['CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H', 'critical'],
    ['CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H', 'high'],
    ['CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N', 'medium'],
    ['CVSS:3.0/AV:L/AC:H/PR:L/UI:R/S:U/C:L/I:N/A:N', 'low'],
    ['nonsense', null],
  ])('%s is %s', (score, severity) => expect(getSeverity(cvss(score))).toBe(severity));

  test('malicious packages are critical', () => expect(getSeverity([{ id: 'MAL-1' }])).toBe('critical'));

  test('joins records through a shared alias', () => {
    const groups = groupByAlias([{ id: 'A', aliases: ['CVE-1'] }, { id: 'B', aliases: ['CVE-2'] }, { id: 'GHSA-C', aliases: ['CVE-1', 'CVE-2'] }]);
    expect(groups.map(group => group.map(({ id }) => id))).toEqual([['GHSA-C', 'A', 'B']]);
  });

  test.each([['1.0.0', '1.9.0'], ['3.1.0-rc.1', '3.1.0'], ['4.0.0', null]])('the fix for %s is %s', (version, fixed) =>
    expect(getFixedVersion([RECORDS['GHSA-1']], { ecosystem: 'npm', name: 'bad', version })).toBe(fixed));
});
