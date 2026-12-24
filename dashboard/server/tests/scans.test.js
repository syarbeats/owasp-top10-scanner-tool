const { startDatabase, stopDatabase, createProject, scanBody, vulnerability } = require('./helpers');
const { Scan, Vulnerability } = require('../models');

beforeAll(startDatabase, 120000);
afterAll(stopDatabase);

const statuses = findings => Object.fromEntries(findings.map(({ snippet, status }) => [snippet, status]));
const snippets = findings => findings.map(({ snippet }) => snippet).sort();
const dependency = (version, id, cve) => vulnerability(`"lodash": "${version}"`, {
  ruleId: 'A06:2021-001',
  category: 'A06:2021 - Vulnerable and Outdated Components',
  title: `Vulnerable dependency: lodash ${version} (${cve})`,
  description: `Problem. See https://osv.dev/vulnerability/${id}`,
  file: 'package.json'
});

describe('repeated scans', () => {
  test('count each vulnerability once', async () => {
    const { project, get, scan } = await createProject();
    await scan([vulnerability('a'), vulnerability('b')]);
    await scan([vulnerability('a'), vulnerability('b')]);

    expect(await get(`/projects/${project.id}/vulnerabilities`)).toHaveLength(2);
    expect(await get('/vulnerabilities')).toHaveLength(2);
    const [severity] = await get(`/projects/${project.id}/vulnerabilities/stats/by-severity`);
    expect(severity).toMatchObject({ _id: 'high', count: 2, open: 2, fixed: 0 });
    const { scanStats } = await get('/scans/stats/overview');
    expect(scanStats).toMatchObject({ totalScans: 2, totalVulnerabilities: 2, openVulnerabilities: 2 });
  });

  test('keep the status when code moves to another line', async () => {
    const { project, get, scan, setStatus } = await createProject();
    await scan([vulnerability('a'), vulnerability('b'), vulnerability('c')]);
    const found = await get('/vulnerabilities');
    await setStatus(found.find(({ snippet }) => snippet === 'a'), 'ignored');
    await setStatus(found.find(({ snippet }) => snippet === 'b'), 'fixed');
    await scan([vulnerability('a', { line: 8 }), vulnerability('  b', { line: 9, file: 'src\\app.js' }), vulnerability('c')]);

    const findings = await get(`/projects/${project.id}/vulnerabilities`);
    expect(statuses(findings)).toEqual({ a: 'ignored', '  b': 'fixed', c: 'open' });
    expect(findings.every(({ detected }) => detected)).toBe(true);
    const { scanStats } = await get(`/projects/${project.id}/scans/stats`);
    expect(scanStats).toMatchObject({ openVulnerabilities: 1, fixedVulnerabilities: 1, ignoredVulnerabilities: 1 });
  });

  test('count a vulnerability that is gone as fixed, and as open when it returns', async () => {
    const { get, scan, setStatus } = await createProject();
    await scan([vulnerability('a'), vulnerability('b')]);
    const [first] = (await get('/vulnerabilities')).filter(({ snippet }) => snippet === 'b');
    await setStatus(first, 'fixed');
    await scan([]);
    expect(statuses(await get('/vulnerabilities'))).toEqual({ a: 'fixed', b: 'fixed' });
    await scan([vulnerability('a'), vulnerability('b')]);

    const findings = await get('/vulnerabilities');
    expect(statuses(findings)).toEqual({ a: 'open', b: 'open' });
    expect(findings.find(({ snippet }) => snippet === 'b').firstFoundAt).toBe(first.firstFoundAt);
  });

  test('keep identical code in one file apart', async () => {
    const { get, scan } = await createProject();
    await scan([vulnerability('a', { line: 1 }), vulnerability('a', { line: 5 })]);
    await scan([vulnerability('a', { line: 3 })]);
    expect((await get('/vulnerabilities')).map(({ status }) => status).sort()).toEqual(['fixed', 'open']);
  });

  test('tell advisories of one package apart, also after an update', async () => {
    const { get, scan, setStatus } = await createProject();
    await scan([dependency('4.17.10', 'GHSA-1', 'CVE-1'), dependency('4.17.10', 'GHSA-2', 'CVE-2')]);
    await setStatus((await get('/vulnerabilities')).find(({ title }) => title.includes('CVE-2')), 'ignored');
    await scan([dependency('4.17.12', 'GHSA-3', 'CVE-3'), dependency('4.17.12', 'GHSA-2', 'CVE-2')]);

    const findings = await get('/vulnerabilities');
    expect(Object.fromEntries(findings.map(({ title, status }) => [title.match(/CVE-\d/)[0], status])))
      .toEqual({ 'CVE-1': 'fixed', 'CVE-2': 'ignored', 'CVE-3': 'open' });
  });

  test('keep findings of a rule that could not be checked', async () => {
    const { get, scan } = await createProject();
    await scan([dependency('4.17.10', 'GHSA-1', 'CVE-1'), vulnerability('a')]);
    await scan([], { uncheckedRules: ['A06:2021-001'] });
    await scan([], { uncheckedRules: ['A06:2021-001'] });
    expect(statuses(await get('/vulnerabilities'))).toEqual({ '"lodash": "4.17.10"': 'open', a: 'fixed' });
  });

  test('set a status on the newest copy, also through an older one', async () => {
    const { get, scan, setStatus } = await createProject();
    await scan([vulnerability('a')]);
    const [old] = await get('/vulnerabilities');
    await scan([vulnerability('a')]);
    expect(await setStatus(old, 'ignored')).toMatchObject({ status: 'ignored', detected: true });
    expect(statuses(await get('/vulnerabilities'))).toEqual({ a: 'ignored' });
  });
});

describe('scan history', () => {
  test('lists what changed in each scan, newest first', async () => {
    const { project, get, scan } = await createProject();
    await scan([vulnerability('a'), vulnerability('b')]);
    await scan([vulnerability('b'), vulnerability('c', { severity: 'low' })]);

    const history = await get(`/projects/${project.id}/scans`);
    expect(history.map(({ changes }) => changes)).toEqual([
      { added: 1, fixed: 1, remaining: 1 },
      { added: 2, fixed: 0, remaining: 0 }
    ]);
    expect(history[0].open).toEqual({ critical: 0, high: 1, medium: 0, low: 1, info: 0 });
    expect(history[0].summary.categories['A03:2021']).toBe(2);
  });

  test('compares a scan with the one before, or with another earlier one', async () => {
    const { get, scan, call, setStatus } = await createProject();
    const first = await scan([vulnerability('a'), vulnerability('b')]);
    const second = await scan([vulnerability('b')]);
    const third = await scan([vulnerability('b'), vulnerability('c')]);
    await setStatus((await get('/vulnerabilities')).find(({ snippet }) => snippet === 'b'), 'ignored');

    const previous = await get(`/scans/${third._id}/compare`);
    expect(previous.comparedWith._id).toBe(second._id);
    expect([previous.added, previous.fixed, previous.remaining].map(snippets)).toEqual([['c'], [], ['b']]);
    expect(previous.remaining[0].status).toBe('ignored');

    const older = await get(`/scans/${third._id}/compare?with=${first._id}`);
    expect([older.added, older.fixed, older.remaining].map(snippets)).toEqual([['c'], ['a'], ['b']]);

    expect((await get(`/scans/${first._id}/compare`)).comparedWith).toBeNull();
    await call('get', `/scans/${first._id}/compare?with=${third._id}`).expect(404);
  });

  test('is only for project members', async () => {
    const { project, scan } = await createProject();
    const { _id } = await scan([vulnerability('a')]);
    const other = await createProject();
    await other.call('get', `/scans/${_id}/compare`).expect(403);
    await other.call('get', `/projects/${project.id}/scans`).expect(403);
    expect(await other.get('/vulnerabilities')).toEqual([]);
  });
});

describe('uploads', () => {
  test('can be larger than 100 KB', async () => {
    const { get, scan } = await createProject();
    await scan(Array.from({ length: 1000 }, (_, i) => vulnerability(`query(${i}) ${'x'.repeat(500)}`, { line: i + 1 })));
    expect(await get('/vulnerabilities')).toHaveLength(1000);
  });

  test('are only read from users who are logged in', async () => {
    const { project, call } = await createProject();
    await call('post', '/scans', scanBody(project, [])).set('Authorization', 'Bearer wrong').expect(401);
  });

  test('leave nothing behind when they are not valid', async () => {
    const { project, get, scan, call } = await createProject();
    await scan([vulnerability('a')]);
    const upload = (list, extra) => call('post', '/scans', scanBody(project, list, extra)).expect(400);
    await upload([vulnerability('a'), vulnerability('b', { category: 'Unknown' })]);
    await upload([vulnerability('a', { location: undefined })]);
    await upload([null]);
    await upload([vulnerability('a')], { vulnerabilities: undefined });

    expect(statuses(await get('/vulnerabilities'))).toEqual({ a: 'open' });
    expect(await get(`/projects/${project.id}/scans`)).toHaveLength(1);
  });

  test('cannot set fields that the dashboard manages', async () => {
    const { get, scan } = await createProject();
    await scan([vulnerability('a', { status: 'ignored', fingerprint: 'x' })]);
    expect((await get('/vulnerabilities'))[0]).toMatchObject({ status: 'open' });
  });
});

test('deleting a scan keeps statuses that were set on it', async () => {
  const { get, scan, call, setStatus } = await createProject();
  await scan([vulnerability('a')]);
  const second = await scan([vulnerability('a'), vulnerability('b')]);
  await setStatus((await get('/vulnerabilities')).find(({ snippet }) => snippet === 'a'), 'ignored');
  await call('delete', `/scans/${second._id}`).expect(200);

  expect(statuses(await get('/vulnerabilities'))).toEqual({ a: 'ignored' });
  expect(await Scan.exists({ _id: second._id })).toBeNull();
  expect(await Vulnerability.countDocuments({ scanId: second._id })).toBe(0);
});
