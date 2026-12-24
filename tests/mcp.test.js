const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
const fs = require('fs-extra');
const path = require('path');
const { MD5, WEAK_HASH, paths, write } = require('./helpers/cli');

const CLI = path.join(__dirname, '..', 'index.js');
let client;

beforeEach(async () => {
  client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [CLI, 'mcp'],
    env: { ...process.env, HOME: paths.root, USERPROFILE: paths.root },
    stderr: 'ignore',
  }));
});

afterEach(() => client.close());

async function call(name, args) {
  const { content, isError } = await client.callTool({ name, arguments: args });
  return { text: content[0].text, isError: Boolean(isError) };
}

test('offers the tools, and marks the one that uses the network', async () => {
  const { tools } = await client.listTools();
  expect(tools.map(({ name, annotations }) => [name, annotations.openWorldHint])).toEqual([
    ['scan_project', false],
    ['scan_project_and_dependencies', true],
    ['get_triage_guide', false],
  ]);
  expect(client.getInstructions()).toMatch(/api\.osv\.dev/);
});

test('scans a project without checking dependencies', async () => {
  write('a.js', MD5);
  write('package.json', '{ "dependencies": { "lodash": "4.17.15" } }');
  const { text, isError } = await call('scan_project', { project: paths.project });
  const result = JSON.parse(text);
  
  expect(isError).toBe(false);
  expect(result.rules.map(({ ruleId, locations }) => [ruleId, locations])).toEqual([[WEAK_HASH, ['a.js:1']]]);
  expect(result.dependencies).toEqual({ status: 'not-requested' });
});

test('keeps the results of scans at the same time apart', async () => {
  write('a/a.js', MD5);
  write('b/notes.txt', 'text');
  const [a, b] = await Promise.all(['a', 'b'].map(async name =>
    JSON.parse((await call('scan_project', { project: path.join(paths.project, name) })).text)));
  expect([a.findings, a.warnings.length]).toEqual([1, 0]);
  expect([b.findings, b.warnings.length]).toEqual([0, 1]);
});

test('finds a baseline relative to the project', async () => {
  write('a.js', MD5);
  fs.writeFileSync(path.join(paths.project, 'broken.txt'), '{');
  const { text, isError } = await call('scan_project', { project: paths.project, baseline: 'broken.txt' });
  expect(isError).toBe(true);
  expect(text).toMatch(/Failed to load baseline file/);
});

test('reports a wrong path as an error, and keeps running', async () => {
  expect(await call('scan_project', { project: 'relative' })).toMatchObject({ isError: true });
  const missing = await call('scan_project', { project: path.join(paths.project, 'missing') });
  expect(missing).toMatchObject({ isError: true, text: expect.stringMatching(/^No scan result: Not a folder/) });
  expect((await call('scan_project', { project: paths.project })).isError).toBe(false);
});

test('explains only the rules that are asked for', async () => {
  const { text } = await call('get_triage_guide', { ruleIds: [WEAK_HASH] });
  expect(text).toContain(`| ${WEAK_HASH} |`);
  expect(text).not.toContain('| A02:2021-002 |');
  expect(text).toContain('## Often missed');
  expect((await call('get_triage_guide', {})).text).toContain('| A10:2021-001 |');
});
