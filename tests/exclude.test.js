const fs = require('fs-extra');
const os = require('os');
const path = require('path');

// ora is an ES module, which Jest cannot load with require()
jest.mock('ora', () => ({
  default: () => {
    const spinner = { start: () => spinner, succeed: () => spinner, fail: () => spinner };
    return spinner;
  },
}));

const { scan } = require('../src/scanner');

const VULNERABLE_CODE = 'const hash = crypto.createHash("md5");\n';
const FOLDERS = [
  'src',
  'src/generated',
  'src/legacy',
  'legacy',
  'legacy/deep/er',
  'legacy-api',
  'node_modules/a',
  'client/node_modules/b',
];

let root;
let project;
let homedir;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'owasp-exclude-'));
  project = path.join(root, 'project');
  FOLDERS.forEach(folder => fs.outputFileSync(path.join(project, folder, 'f.js'), VULNERABLE_CODE));
  homedir = jest.spyOn(os, 'homedir').mockReturnValue(path.join(root, 'home'));
});

afterEach(() => {
  homedir.mockRestore();
  fs.removeSync(root);
});

async function scannedFolders(options) {
  const results = await scan(project, options);
  const folders = results.vulnerabilities.map(vuln =>
    path.dirname(vuln.location.replace(/:\d+$/, '')).split(path.sep).join('/'));
  return [...new Set(folders)].sort();
}

function writeConfig(config) {
  const file = path.join(root, 'config.json');
  fs.writeJsonSync(file, config);
  return { config: file };
}

const without = (...skipped) => FOLDERS.filter(folder => !skipped.includes(folder)).sort();

test('scans every folder when nothing is excluded', async () => {
  expect(await scannedFolders(writeConfig({ exclude: [] }))).toEqual(without());
});

test.each(['legacy', 'legacy/', 'legacy/**', '**/legacy/**', 'legacy\\'])(
  '%s skips the folder at any depth, but not similar names', async pattern => {
    expect(await scannedFolders(writeConfig({ exclude: [pattern] })))
      .toEqual(without('legacy', 'legacy/deep/er', 'src/legacy'));
  });

test.each(['/legacy', './legacy', './legacy/**'])('%s skips only the root folder', async pattern => {
  expect(await scannedFolders(writeConfig({ exclude: [pattern] })))
    .toEqual(without('legacy', 'legacy/deep/er'));
});

test.each(['src/generated', 'src/generated/**', 'src\\generated', 'src/gen*', '**/generated'])(
  '%s skips a nested folder', async pattern => {
    expect(await scannedFolders(writeConfig({ exclude: [pattern] }))).toEqual(without('src/generated'));
  });

test('skips an absolute path inside the project', async () => {
  expect(await scannedFolders(writeConfig({ exclude: [path.join(project, 'src', 'generated')] })))
    .toEqual(without('src/generated'));
});

test('skips every folder in the list', async () => {
  expect(await scannedFolders(writeConfig({ exclude: ['node_modules/**', 'src/generated', '/legacy'] })))
    .toEqual(['legacy-api', 'src', 'src/legacy']);
});

test('accepts a single string', async () => {
  expect(await scannedFolders(writeConfig({ exclude: 'src/generated' }))).toEqual(without('src/generated'));
});

test('uses the default excludes when the setting is missing', async () => {
  expect(await scannedFolders(writeConfig({ apiUrl: 'http://localhost' })))
    .toEqual(without('node_modules/a', 'client/node_modules/b'));
});

test('reads the default configuration file when --config is not given', async () => {
  fs.outputJsonSync(path.join(root, 'home', '.owasp-scanner', 'config.json'), { exclude: ['src'] });
  expect(await scannedFolders()).toEqual(without('src', 'src/generated', 'src/legacy'));
});

test('still excludes files by extension', async () => {
  fs.outputFileSync(path.join(project, 'lib', 'x.min.js'), VULNERABLE_CODE);
  expect(await scannedFolders(writeConfig({ exclude: ['**/*.min.js'] }))).toEqual(without());
});

test('rejects an invalid exclude setting', async () => {
  await expect(scan(project, writeConfig({ exclude: [{ folder: 'legacy' }] }))).rejects.toThrow('"exclude" must be');
});
