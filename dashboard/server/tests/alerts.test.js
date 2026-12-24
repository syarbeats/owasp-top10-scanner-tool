const { startDatabase, stopDatabase, createProject, vulnerability } = require('./helpers');
const { startMailServer, startSlackServer } = require('./standIns');

let mail;
let slack;

beforeAll(async () => {
  await startDatabase();
  mail = await startMailServer();
  slack = await startSlackServer();
}, 120000);

afterAll(async () => {
  mail.stop();
  slack.stop();
  await stopDatabase();
});

beforeEach(() => {
  mail.messages.length = 0;
  slack.messages.length = 0;
  slack.status = 200;
  Object.assign(process.env, {
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(mail.port), ALERT_FROM: 'scanner@example.com',
    SLACK_WEBHOOK_ORIGINS: slack.origin
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

const critical = (snippet, fields) => vulnerability(snippet, { severity: 'critical', ...fields });

async function createWithAlerts(settings) {
  const owner = await createProject();
  const url = `/projects/${owner.project.id}/alerts`;
  if (settings) await owner.call('put', url, settings).expect(200);
  return { ...owner, url };
}

/** Alerts are sent after the upload was answered */
async function waitFor(messages, count) {
  for (let i = 0; i < 100 && messages.length < count; i++) await new Promise(resolve => setTimeout(resolve, 20));
  expect(messages).toHaveLength(count);
}
const waitForNone = async () => {
  await new Promise(resolve => setTimeout(resolve, 300));
  expect([...mail.messages, ...slack.messages]).toEqual([]);
};

test('nothing is sent until the owner turns alerts on', async () => {
  const { get, scan, url } = await createWithAlerts();
  expect(await get(url)).toEqual({ email: false, slack: false, emailAvailable: true });
  await scan([critical('a')]);
  await waitForNone();
});

test('a new critical finding is reported once', async () => {
  const { scan, project } = await createWithAlerts({ slackWebhookUrl: `${slack.origin}/services/1` });
  await scan([critical('password = "hunter2"', { title: 'Bad <!channel>' }), vulnerability('b')]);
  await waitFor(slack.messages, 1);
  const { url, text } = slack.messages[0];
  expect(url).toBe('/services/1');
  expect(text).toContain(`1 new critical finding in ${project.name}`);
  expect(text).toContain('Bad &lt;!channel&gt; (src/app.js:1)');
  expect(text).toContain(`/vulnerabilities/project/${project.id}|`);
  expect(text).not.toContain('hunter2');

  slack.messages.length = 0;
  await scan([critical('password = "hunter2"', { line: 9 }), vulnerability('b'), vulnerability('c')]);
  await waitForNone();
});

test('a critical finding that comes back is reported, but not one that is ignored', async () => {
  const { get, scan, setStatus } = await createWithAlerts({ slackWebhookUrl: `${slack.origin}/x` });
  await scan([critical('a'), critical('b', { line: 2 })]);
  await waitFor(slack.messages, 1);
  await setStatus((await get('/vulnerabilities')).find(({ snippet }) => snippet === 'b'), 'ignored');
  await scan([]);
  await scan([critical('a'), critical('b', { line: 2 })]);
  await waitFor(slack.messages, 2);
  expect(slack.messages[1].text).toContain('1 new critical finding in');
});

test('email goes to the owner and the team', async () => {
  const { call, scan, project, user } = await createWithAlerts({ email: true });
  const member = await createProject();
  await call('post', `/projects/${project.id}/team`, { email: member.user.email }).expect(200);
  await scan(Array.from({ length: 12 }, (_, i) => critical(`a${i}`, { line: i + 1 })));
  await waitFor(mail.messages, 1);
  expect(mail.messages[0].to.sort()).toEqual([user.email, member.user.email].sort());
  expect(mail.messages[0].text).toContain(`Subject: 12 new critical findings in ${project.name}`);
  expect(mail.messages[0].text).toContain('...and 2 more');
});

test('a test message shows if the settings work, without showing the Slack address', async () => {
  const { call, get, url, project } = await createWithAlerts({ email: true, slackWebhookUrl: `${slack.origin}/secret-path` });
  expect((await call('post', `${url}/test`).expect(200)).body).toEqual([{ channel: 'email' }, { channel: 'slack' }]);
  expect([mail.messages.length, slack.messages.length]).toEqual([1, 1]);

  slack.status = 404;
  const { body } = await call('post', `${url}/test`).expect(200);
  expect(body[1]).toEqual({ channel: 'slack', error: 'Slack answered with status 404' });
  const answers = [await get(url), await get(`/projects/${project.id}`), await get('/projects'),
    (await call('put', `/projects/${project.id}`, { name: 'New name' })).body];
  expect(JSON.stringify(answers)).not.toContain('secret-path');
  expect(JSON.stringify(console.error.mock.calls)).not.toContain('secret-path');

  await call('put', url, { slackWebhookUrl: null }).expect(200);
  expect(await get(url)).toMatchObject({ email: true, slack: false });
});

test('a failed alert does not fail the upload', async () => {
  const { get, scan } = await createWithAlerts({ email: true, slackWebhookUrl: `${slack.origin}/x` });
  process.env.SMTP_PORT = '1';
  slack.status = 500;
  await scan([critical('a')]);
  expect(await get('/vulnerabilities')).toHaveLength(1);
});

test('the server only calls allowed webhook addresses', async () => {
  delete process.env.SLACK_WEBHOOK_ORIGINS;
  const { call, url } = await createWithAlerts();
  for (const slackWebhookUrl of [
    'http://localhost:5001/x', `${slack.origin}/x`, 'https://hooks.slack.com.example.com/x', 'https://hooks.slack.com@example.com/x', 'x', ''
  ]) {
    await call('put', url, { slackWebhookUrl }).expect(400);
  }
  await call('put', url, { slackWebhookUrl: 'https://hooks.slack.com/services/T0/B0/x' }).expect(200);
});

test('email needs a mail server, and only the owner changes settings', async () => {
  delete process.env.SMTP_HOST;
  const { call, get, url, project } = await createWithAlerts();
  expect((await get(url)).emailAvailable).toBe(false);
  await call('put', url, { email: true }).expect(400);
  await call('put', url, { email: false }).expect(200);

  const member = await createProject();
  await call('post', `/projects/${project.id}/team`, { email: member.user.email }).expect(200);
  await member.call('get', url).expect(403);
  await member.call('put', url, { email: false }).expect(403);
  await member.call('post', `${url}/test`).expect(403);
});
