const request = require('supertest');
const { startDatabase, stopDatabase, createProject, scanBody, vulnerability } = require('./helpers');
const { ProjectToken } = require('../models');
const app = require('../server');

beforeAll(startDatabase, 120000);
afterAll(stopDatabase);

async function createToken(fields = {}) {
  const owner = await createProject();
  const url = `/projects/${owner.project.id}/tokens`;
  const { body } = await owner.call('post', url, { name: 'Build', ...fields }).expect(201);
  const call = (method, path, data) =>
    request(app)[method](`/api${path}`).set('Authorization', `Bearer ${body.token}`).send(data);
  return { owner, url, created: body, call };
}

test('a token uploads scans to its project, with or without the project ID', async () => {
  const { owner, call } = await createToken();
  const body = scanBody(owner.project, [vulnerability('a')]);
  await call('post', '/scans', body).expect(201);
  const { body: scan } = await call('post', '/scans', { ...body, projectId: undefined }).expect(201);
  expect(scan.projectId).toBe(owner.project.id);
  expect(await owner.get(`/projects/${owner.project.id}/scans`)).toHaveLength(2);
});

test('a token does nothing else', async () => {
  const { owner, url, call } = await createToken();
  const other = await createProject();
  await call('post', '/scans', scanBody(other.project, [])).expect(403);
  // Also when the owner of the token has access to the other project
  await other.call('post', `/projects/${other.project.id}/team`, { email: owner.user.email }).expect(200);
  await call('post', '/scans', scanBody(other.project, [])).expect(403);

  for (const path of ['/projects', `/projects/${owner.project.id}`, url, '/vulnerabilities', '/auth/profile', '/scans/stats/overview']) {
    await call('get', path).expect(401);
  }
});

test('a token is stored hashed and shown once', async () => {
  const { owner, url, created } = await createToken();
  expect(created.token).toMatch(/^owasp_ci_[0-9a-f]{64}$/);
  const list = await owner.get(url);
  expect(list).toEqual([{ _id: created._id, name: 'Build', lastCharacters: created.token.slice(-4), createdAt: created.createdAt }]);
  const stored = await ProjectToken.collection.findOne({ name: 'Build' });
  expect(JSON.stringify(stored)).not.toContain(created.token);
});

test('a token stops working when it is revoked or expired', async () => {
  const { owner, url, created, call } = await createToken({ expiresInDays: 30 });
  const upload = () => call('post', '/scans', scanBody(owner.project, []));
  await upload().expect(201);
  expect((await owner.get(url))[0].lastUsedAt).toBeDefined();

  await ProjectToken.updateOne({ _id: created._id }, { expiresAt: new Date(Date.now() - 1000) });
  await upload().expect(401);
  await ProjectToken.updateOne({ _id: created._id }, { $unset: { expiresAt: 1 } });
  await upload().expect(201);
  await owner.call('delete', `${url}/${created._id}`).expect(200);
  await upload().expect(401);
});

test('only the owner manages tokens', async () => {
  const { owner, url, created } = await createToken();
  const member = await createProject();
  await owner.call('post', `/projects/${owner.project.id}/team`, { email: member.user.email }).expect(200);
  await member.call('get', url).expect(403);
  await member.call('post', url, { name: 'x' }).expect(403);
  await member.call('delete', `${url}/${created._id}`).expect(403);
  // A token of another project
  await member.call('delete', `/projects/${member.project.id}/tokens/${created._id}`).expect(404);
  await owner.call('post', url, { name: ' ' }).expect(400);
  await owner.call('post', url, { name: 'x', expiresInDays: 9999 }).expect(400);
});

test('deleting a project deletes its tokens', async () => {
  const { owner, call } = await createToken();
  await owner.call('delete', `/projects/${owner.project.id}`).expect(200);
  await call('post', '/scans', scanBody(owner.project, [])).expect(401);
});
