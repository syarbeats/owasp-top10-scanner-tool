const { spawnSync } = require('child_process');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

// These tests run the real command, because exit codes are part of the feature
const CLI = path.join(__dirname, '..', '..', 'index.js');
const MD5 = 'md5(file);';
const WEAK_HASH = 'A02:2021-001';

jest.setTimeout(60000);

const paths = {};

beforeEach(() => {
  paths.root = fs.mkdtempSync(path.join(os.tmpdir(), 'owasp-accept-'));
  paths.project = path.join(paths.root, 'project');
  fs.ensureDirSync(paths.project);
});

afterEach(() => fs.removeSync(paths.root));

function write(name, ...lines) {
  fs.outputFileSync(path.join(paths.project, name), lines.join('\n'));
}

function run(...args) {
  return runScan('--offline', ...args);
}

// Only for scans that have nothing to look up, so that tests do not need a network
run.online = (...args) => runScan(...args);

function runScan(...args) {
  const report = path.join(paths.root, 'report.json');
  fs.removeSync(report);
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [CLI, 'scan', paths.project, '-o', 'json', '-f', report, ...args],
    { encoding: 'utf8', env: { ...process.env, HOME: paths.root, USERPROFILE: paths.root } });
  const results = fs.existsSync(report) ? fs.readJsonSync(report) : null;
  return {
    status,
    stdout,
    stderr,
    summary: results && results.summary,
    findings: results && results.vulnerabilities,
    found: results && results.vulnerabilities.map(vuln => `${vuln.ruleId} ${vuln.severity} ${vuln.line}`),
  };
}

function runWithRules(rules, ...args) {
  const config = path.join(paths.root, 'config.json');
  fs.writeJsonSync(config, { rules });
  return run('--config', config, ...args);
}

module.exports = { MD5, WEAK_HASH, paths, write, run, runWithRules };
