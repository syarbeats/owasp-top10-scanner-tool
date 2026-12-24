const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const { MD5, paths, write } = require('./helpers/cli');

const CLI = path.join(__dirname, '..', 'index.js');
const TOKEN = `owasp_ci_${'a'.repeat(64)}`;

let server;
let requests;
let status;

beforeEach(done => {
  requests = [];
  status = 201;
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', data => { body += data; });
    req.on('end', () => {
      requests.push({ route: `${req.method} ${req.url}`, authorization: req.headers.authorization, body: body && JSON.parse(body) });
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status === 201 ? { _id: 'scan-1' } : { message: 'This project token is wrong, expired or revoked' }));
    });
  }).listen(0, '127.0.0.1', done);
});

afterEach(done => { server.close(done); });

// The server above runs in this process, so the scan must not block it
function scan(env) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [CLI, 'scan', paths.project], {
      env: {
        ...process.env, HOME: paths.root, USERPROFILE: paths.root, OWASP_SCANNER_PROJECT_ID: '',
        OWASP_SCANNER_API_URL: `http://127.0.0.1:${server.address().port}/api`, ...env
      }
    });
    let stdout = '';
    child.stdout.on('data', data => { stdout += data; });
    child.on('close', code => resolve({ code, stdout }));
  });
}

test('a project token sends results without a login or project ID', async () => {
  write('app.js', MD5);
  const { code, stdout } = await scan({ OWASP_SCANNER_TOKEN: TOKEN });
  expect(code).toBe(0);
  expect(stdout).toContain('Scan ID: scan-1');
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ route: 'POST /api/scans', authorization: `Bearer ${TOKEN}` });
  expect(requests[0].body.projectId).toBeFalsy();
  expect(requests[0].body.vulnerabilities.length).toBeGreaterThan(0);
});

test('a refused token is explained', async () => {
  write('app.js', MD5);
  status = 401;
  const { stdout } = await scan({ OWASP_SCANNER_TOKEN: TOKEN });
  expect(stdout).toContain('This project token is wrong, expired or revoked');
});

test('without a token or configuration, nothing is sent', async () => {
  write('app.js', MD5);
  const { stdout } = await scan({ OWASP_SCANNER_TOKEN: '' });
  expect(stdout).toContain('Dashboard configuration not found');
  expect(requests).toEqual([]);
});
