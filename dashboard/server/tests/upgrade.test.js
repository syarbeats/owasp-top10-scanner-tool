const { startDatabase, stopDatabase, createProject, scanBody, vulnerability } = require('./helpers');
const { Scan, Vulnerability } = require('../models');
const { upgradeStoredScans } = require('../services/findings');

beforeAll(startDatabase, 120000);
afterAll(stopDatabase);

/** Save a scan the way the dashboard did before it linked vulnerabilities */
async function saveOldScan(project, vulnerabilities, day) {
  const { vulnerabilities: list, ...fields } = scanBody(project, vulnerabilities);
  const createdAt = new Date(Date.UTC(2025, 0, day));
  const { insertedId: scanId } = await Scan.collection.insertOne({
    ...fields, projectId: project._id, status: 'completed', createdAt, updatedAt: createdAt
  });
  if (list.length > 0) {
    await Vulnerability.collection.insertMany(list.map(item =>
      ({ status: 'open', ...item, scanId, createdAt, updatedAt: createdAt })));
  }
  return scanId;
}

test('earlier scans are linked, and lost statuses are restored', async () => {
  const { project, get, scan } = await createProject();
  await saveOldScan(project, [
    vulnerability('ignored', { status: 'ignored' }), vulnerability('fixed', { status: 'fixed' }), vulnerability('gone')
  ], 1);
  await saveOldScan(project, [vulnerability('ignored', { line: 4 }), vulnerability('fixed'), vulnerability('new')], 2);

  expect(await upgradeStoredScans()).toBe(1);
  const getStatuses = async () => Object.fromEntries((await get('/vulnerabilities')).map(v => [v.snippet, v.status]));
  const expected = { ignored: 'ignored', fixed: 'fixed', gone: 'fixed', new: 'open' };
  expect(await getStatuses()).toEqual(expected);

  const [ignored] = (await get('/vulnerabilities')).filter(({ snippet }) => snippet === 'ignored');
  expect(ignored.firstFoundAt).toBe('2025-01-01T00:00:00.000Z');
  const history = await get(`/projects/${project.id}/scans`);
  expect(history[0].changes).toEqual({ added: 1, fixed: 1, remaining: 2 });
  expect(history[0].summary.categories['A03:2021']).toBe(3);

  // A second start changes nothing, and new scans continue from here
  expect(await upgradeStoredScans()).toBe(0);
  expect(await getStatuses()).toEqual(expected);
  await scan([vulnerability('ignored'), vulnerability('new')]);
  expect(await getStatuses()).toEqual(expected);
});

test('a scan that lost its vulnerabilities is left out', async () => {
  const { project, get } = await createProject();
  await saveOldScan(project, [vulnerability('a')], 1);
  const broken = await saveOldScan(project, [], 2);
  await Scan.updateOne({ _id: broken }, { $set: { 'summary.vulnerabilitiesFound': 3 } });

  await upgradeStoredScans();
  expect((await get('/vulnerabilities'))[0]).toMatchObject({ status: 'open', detected: true });
  expect(await get(`/projects/${project.id}/scans`)).toHaveLength(1);
});
