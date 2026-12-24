const { startDatabase, stopDatabase, createProject, vulnerability } = require('./helpers');

beforeAll(startDatabase, 120000);
afterAll(stopDatabase);

/** Create a project with a team member, and one finding */
async function createTeam() {
  const owner = await createProject();
  const member = await createProject();
  await owner.call('post', `/projects/${owner.project.id}/team`, { email: member.user.email.toUpperCase() }).expect(200);
  await owner.scan([vulnerability('a')]);
  const getFinding = async () => (await owner.get(`/projects/${owner.project.id}/vulnerabilities`))[0];
  const assign = async (assignedTo, user = owner) =>
    user.call('put', `/vulnerabilities/${(await getFinding())._id}`, { assignedTo });
  return { owner, member, getFinding, assign, url: `/projects/${owner.project.id}` };
}

test('only the owner can change the team', async () => {
  const { owner, member, url } = await createTeam();
  const other = await createProject();
  await member.call('post', `${url}/team`, { email: other.user.email }).expect(403);
  await member.call('delete', `${url}/team/${member.user.id}`).expect(403);
  await owner.call('post', `${url}/team`, { email: 'nobody@example.com' }).expect(404);
  await owner.call('post', `${url}/team`, { email: member.user.email }).expect(400);

  const [project] = (await member.get('/projects')).filter(({ _id }) => _id === owner.project.id);
  expect(project.owner.username).toBe(owner.user.username);
  expect(project.team).toEqual([{ _id: member.user.id, username: member.user.username, email: member.user.email }]);
});

test('findings can be assigned to members, without changing the status', async () => {
  const { owner, member, getFinding, assign } = await createTeam();
  await owner.setStatus(await getFinding(), 'ignored');
  expect((await assign(member.user.id, member)).body).toMatchObject({
    status: 'ignored', assignedTo: { _id: member.user.id, username: member.user.username }
  });

  await owner.setStatus(await getFinding(), 'open');
  await owner.scan([vulnerability('a')]);
  expect((await getFinding()).assignedTo.username).toBe(member.user.username);

  expect((await assign(null)).body).toMatchObject({ status: 'open' });
  expect((await getFinding()).assignedTo).toBeUndefined();
  await owner.scan([vulnerability('a')]);
  expect((await getFinding()).assignedTo).toBeUndefined();
});

test('findings cannot be assigned to other people', async () => {
  const { assign } = await createTeam();
  const other = await createProject();
  expect((await assign(other.user.id)).status).toBe(400);
  expect((await assign('someone')).status).toBe(400);
  expect((await assign(undefined)).status).toBe(400);
  expect((await assign(null, other)).status).toBe(403);
});

test('a member who is removed loses access and assignments', async () => {
  const { owner, member, getFinding, assign, url } = await createTeam();
  await assign(member.user.id);
  await owner.scan([vulnerability('a')]);
  const { body } = await owner.call('delete', `${url}/team/${member.user.id}`).expect(200);

  expect(body).toMatchObject({ team: [], owner: { username: owner.user.username } });
  expect((await getFinding()).assignedTo).toBeUndefined();
  await member.call('get', url).expect(403);
});

test('deleting a scan does not bring back an earlier assignment', async () => {
  const { owner, member, getFinding, assign } = await createTeam();
  await assign(member.user.id);
  const second = await owner.scan([vulnerability('a')]);
  await assign(null);
  await owner.call('delete', `/scans/${second._id}`).expect(200);
  expect((await getFinding()).assignedTo).toBeUndefined();
});
