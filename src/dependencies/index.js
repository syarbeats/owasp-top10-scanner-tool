/**
 * Dependencies Module
 * Checks the packages a project uses against a vulnerability database
 */

const fs = require('fs-extra');
const path = require('path');
const chalk = require('chalk');
const { isManifest, isLockFile, parseManifest } = require('./manifests');
const { findAdvisories } = require('./osv');
const { groupByAlias, getSeverity, getFixedVersion } = require('./advisory');

/**
 * Choose the manifests to check. A package.json is left out if a lock file
 * covers it, because the lock file has the versions that are installed.
 * @param {Array<string>} files - All files in the project
 * @param {function(string): boolean} [isChanged] - Limits the check to changed manifests
 * @returns {Array<string>} Manifests to check
 */
function selectManifests(files, isChanged = () => true) {
  const manifests = files.filter(isManifest);
  const covered = new Set();
  const selected = new Set(manifests.filter(isChanged));
  
  for (const lockFile of manifests.filter(isLockFile)) {
    for (const packageFile of getCoveredPackages(lockFile)) {
      covered.add(packageFile);
      // The lock file can be unchanged or ignored by Git
      if (selected.has(packageFile)) selected.add(lockFile);
    }
  }
  return manifests.filter(file => selected.has(file) && !covered.has(file));
}

/** Get the package.json files that a lock file covers, including workspaces */
function getCoveredPackages(lockFile) {
  let packages;
  try {
    packages = JSON.parse(fs.readFileSync(lockFile, 'utf8')).packages || {};
  } catch (error) {
    // Check package.json instead. Reading the lock file later reports the problem.
    return [];
  }
  const folders = Object.keys(packages).filter(key => !key.includes('node_modules/'));
  return ['', ...folders].map(folder => path.join(path.dirname(lockFile), folder, 'package.json'));
}

/**
 * Check the dependencies in manifests for known vulnerabilities
 * @param {Array<string>} manifests - Manifests from selectManifests
 * @param {Object} rule - Rule that the findings belong to
 * @returns {Promise<{status: string, checked: number, unpinned: number, findings: Map<string, Array<Object>>}>}
 *   Findings by file. The status is "checked", or "failed" if a part could not be checked.
 */
async function checkDependencies(manifests, rule) {
  const result = { status: 'checked', checked: 0, unpinned: 0, findings: new Map() };
  const uses = [];
  
  for (const file of manifests) {
    try {
      const content = await fs.readFile(file, 'utf8');
      const { dependencies, unpinned } = parseManifest(file, content);
      const lines = content.split(/\r?\n/);
      
      // A lock file can hold several copies of the same version
      const unique = new Map(dependencies.map(dependency => [toKey(dependency), dependency]).reverse());
      uses.push(...[...unique.values()].reverse()
        .map(dependency => ({ ...dependency, file, snippet: lines[dependency.line - 1].trim() })));
      result.unpinned += unpinned;
    } catch (error) {
      result.status = 'failed';
      console.error(chalk.yellow(`Could not read the dependencies in ${file}: ${error.message}`));
    }
  }
  
  const packages = new Map(uses.map(use => [toKey(use), use]));
  let advisories;
  try {
    const found = await findAdvisories([...packages.values()]);
    advisories = new Map([...packages.keys()].map((key, index) => [key, groupByAlias(found[index])]));
  } catch (error) {
    result.status = 'failed';
    console.error(chalk.yellow(`Could not check dependencies with the OSV database: ${error.message}`));
    return result;
  }
  
  result.checked = packages.size;
  for (const use of uses) {
    const findings = advisories.get(toKey(use)).map(records => createFinding(use, records, rule));
    if (findings.length > 0) {
      result.findings.set(use.file, [...(result.findings.get(use.file) || []), ...findings]);
    }
  }
  return result;
}

function createFinding(use, records, rule) {
  const { ecosystem, name, version, range, line, snippet } = use;
  const [{ id }] = records;
  const aliases = [...new Set(records.flatMap(record => [record.id, ...(record.aliases || [])]))]
    .filter(alias => alias !== id).sort();
  const label = aliases.find(alias => alias.startsWith('CVE-')) || id;
  const summary = cleanText((records.find(record => record.summary) || {}).summary) || `Known vulnerability ${id}`;
  const fixedVersion = getFixedVersion(records, use);
  const url = `https://osv.dev/vulnerability/${id}`;
  
  return {
    ruleId: rule.id,
    category: rule.category,
    title: `Vulnerable dependency: ${name} ${version} (${label})`,
    description: `${summary}.${range ? ` Checked ${version}, the lowest version that "${range}" allows. The installed one may be newer.` : ''} See ${url}`
      .replace(/([.!?])\.(?= )/, '$1'),
    severity: getSeverity(records) || rule.severity,
    line,
    column: 1,
    snippet,
    remediation: fixedVersion
      ? `Update ${name} to ${fixedVersion} or later.`
      : `No fixed version of ${name} is listed. Consider replacing it.`,
    dependency: { ecosystem, name, version, advisory: id, aliases, fixedVersion, url },
  };
}

/** Keep line breaks and terminal codes in database text out of reports */
function cleanText(text = '') {
  return text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim();
}

function toKey({ ecosystem, name, version }) {
  return JSON.stringify([ecosystem, name, version]);
}

module.exports = { isManifest, selectManifests, checkDependencies };
