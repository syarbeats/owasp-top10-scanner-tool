const { spawn } = require('child_process');
const fs = require('fs-extra');
const http = require('http');
const path = require('path');
const { MD5, WEAK_HASH, paths, write } = require('./helpers/cli');

const SKILL = path.join(__dirname, '..', 'skills', 'owasp-scan');

/** Run the skill's script without blocking, so that a test server can answer */
function scan(args = [], { env, script = path.join(SKILL, 'scripts', 'scan.js') } = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [script, paths.project, ...args], {
      env: { ...process.env, HOME: paths.root, USERPROFILE: paths.root, OWASP_SCANNER_HOME: '', ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', data => { stdout += data; });
    child.stderr.on('data', data => { stderr += data; });
    child.on('close', status => resolve({ status, stderr, result: status === 0 ? JSON.parse(stdout) : null }));
  });
}

test('SKILL.md follows the Agent Skills format', () => {
  const content = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(content)[1];
  const fields = Object.fromEntries(frontmatter.split('\n').map(line => /^([\w-]+): (.*)$/.exec(line).slice(1)));
  
  expect(fields.name).toBe(path.basename(SKILL));
  expect(fields.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  expect(fields.description.length).toBeLessThanOrEqual(1024);
  expect(fields.compatibility.length).toBeLessThanOrEqual(500);
  // ": " would make an unquoted value invalid YAML
  Object.values(fields).forEach(value => expect(value).not.toMatch(/: | #/));
  
  for (const [, link] of content.matchAll(/\]\((references\/[^)#]+)\)/g)) {
    expect(fs.existsSync(path.join(SKILL, link))).toBe(true);
  }
});

test('the triage guide covers every built-in rule', () => {
  const guide = fs.readFileSync(path.join(SKILL, 'references', 'triage.md'), 'utf8');
  const missing = require('../src/rules').getAllRules().map(rule => rule.id).filter(id => !guide.includes(`| ${id} |`));
  expect(missing).toEqual([]);
});

test('groups findings by rule and lists a line once', async () => {
  // Two patterns of the random number rule match this line
  write('src/a.js', 'const a = Math.floor(Math.random() * 9);', MD5);
  write('src/b.js', MD5);
  const { status, result } = await scan();
  
  expect(status).toBe(0);
  const locations = Object.fromEntries(result.rules.map(rule => [rule.ruleId, rule.locations]));
  expect(locations).toEqual({ 'A02:2021-004': ['src/a.js:1'], [WEAK_HASH]: ['src/a.js:2', 'src/b.js:1'] });
  expect(result.findings).toBe(3);
  expect(result.bySeverity.high).toBe(3);
});

test('--min-severity leaves findings out of the list but counts them', async () => {
  write('a.js', MD5);
  const { result } = await scan(['--min-severity', 'critical']);
  expect(result).toMatchObject({ rules: [], findings: 1, belowMinSeverity: 1 });
});

test('does not send results to the dashboard', async () => {
  let requests = 0;
  const server = http.createServer((request, response) => {
    requests++;
    response.end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    write('a.js', MD5);
    const env = {
      OWASP_SCANNER_API_URL: `http://127.0.0.1:${server.address().port}/api`,
      OWASP_SCANNER_TOKEN: 'owasp_test',
    };
    // No dependency file, so this does not contact the OSV database either
    const { status } = await scan(['--check-dependencies'], { env });
    expect(status).toBe(0);
    expect(requests).toBe(0);
  } finally {
    server.close();
  }
});

test('says whether dependencies were checked', async () => {
  write('a.js', 'ok();');
  expect((await scan()).result.dependencies).toEqual({ status: 'none-found' });
  
  write('package.json', '{ "dependencies": { "lodash": "4.17.15" } }');
  expect((await scan()).result.dependencies).toEqual({ status: 'not-requested' });
  
  const config = path.join(paths.root, 'rules.json');
  fs.writeJsonSync(config, { rules: { 'A06:2021-001': 'off' } });
  expect((await scan(['--config', config])).result.dependencies).toEqual({ status: 'rule-off' });
});

test('reports the settings that limit a scan, but not the login token', async () => {
  write('a.js', MD5);
  fs.outputJsonSync(path.join(paths.root, '.owasp-scanner', 'config.json'),
    { token: 'private-token', exclude: ['legacy'], rules: { [WEAK_HASH]: 'off' } });
  const { result, stderr } = await scan();
  expect(result.config).toMatchObject({ rulesOff: [WEAK_HASH], exclude: ['legacy'] });
  expect(JSON.stringify(result) + stderr).not.toContain('private-token');
});

test('warns if nothing was scanned', async () => {
  write('notes.txt', 'text');
  const { result } = await scan();
  expect(result.filesScanned).toBe(0);
  expect(result.warnings.join()).toMatch(/No files were scanned/);
});

test('fails with the file name if the configuration is not valid', async () => {
  const config = path.join(paths.root, '.owasp-scanner', 'config.json');
  fs.outputFileSync(config, '{ "exclude": ["a",] }');
  const { status, stderr } = await scan();
  expect(status).toBe(1);
  expect(stderr).toMatch(/Failed to load configuration file/);
  expect(stderr).toContain(config);
});

test('works through a link, and explains what a copy needs', async () => {
  write('a.js', MD5);
  const link = path.join(paths.root, 'linked');
  fs.symlinkSync(SKILL, link, 'junction');
  expect((await scan([], { script: path.join(link, 'scripts', 'scan.js') })).status).toBe(0);
  
  const copy = path.join(paths.root, 'x', 'skills', 'owasp-scan');
  fs.copySync(SKILL, copy);
  const script = path.join(copy, 'scripts', 'scan.js');
  const failed = await scan([], { script });
  expect(failed.status).toBe(1);
  expect(failed.stderr).toMatch(/OWASP_SCANNER_HOME/);
  expect((await scan([], { script, env: { OWASP_SCANNER_HOME: path.join(__dirname, '..') } })).status).toBe(0);
});
