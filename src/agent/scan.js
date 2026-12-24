/**
 * Agent Scan Module
 * Runs a scan for an AI agent and returns a short result
 *
 * It uses the scanner as a module instead of the "scan" command, because that
 * command also sends results to the dashboard unless it is fully offline.
 * This module never does that.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { scan } = require('../scanner');
const { configureRules } = require('../rules/configure');
const { SEVERITIES, atOrAbove } = require('../utils/severity');

/** Group findings by rule. Several patterns of a rule can match the same line. */
function groupByRule(vulnerabilities, severities) {
  const groups = new Map();
  for (const { ruleId, severity, title, category, description, remediation, location, dependency } of vulnerabilities) {
    // Each advisory has its own text, so it gets its own group
    const key = JSON.stringify([ruleId, severity, dependency ? title : '']);
    if (!groups.has(key)) {
      groups.set(key, { ruleId, severity, title, category, description, remediation, locations: new Set() });
    }
    groups.get(key).locations.add(location.replace(/\\/g, '/'));
  }
  return [...groups.values()]
    .map(group => ({ ...group, locations: [...group.locations].sort(compareLocations) }))
    .sort((a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity)
      || a.ruleId.localeCompare(b.ruleId));
}

/** Sort by file, then by line as a number */
function compareLocations(a, b) {
  return a.localeCompare(b, 'en', { numeric: true });
}

function countLocations(groups) {
  return groups.reduce((total, { locations }) => total + locations.length, 0);
}

function getDependencyStatus(summary, checkRequested, dependencyRuleOn) {
  if (!dependencyRuleOn) return { status: 'rule-off' };
  // The scanner only reports on dependencies if it selected a dependency file
  if (!summary.dependencies) return { status: 'none-found' };
  if (!checkRequested) return { status: 'not-requested' };
  return summary.dependencies;
}

let lastScan = Promise.resolve();

/**
 * Scan a project
 * @param {string} projectPath - Path to the project folder
 * @param {Object} [options] - Scan options
 * @param {boolean} [options.changed] - Only scan files with uncommitted changes
 * @param {string} [options.changedSince] - Only scan files changed since this branch or commit
 * @param {string} [options.minSeverity] - Lowest severity to list
 * @param {string} [options.baseline] - Path to a baseline file
 * @param {string} [options.config] - Path to a configuration file
 * @param {boolean} [options.checkDependencies] - Send package names and versions to the OSV database
 * @returns {Promise<Object>} Findings grouped by rule, and what limits the result
 */
function scanForAgent(projectPath, options = {}) {
  // One at a time, because a scan replaces the global error output for a while
  const next = lastScan.then(() => runScan(projectPath, options));
  lastScan = next.catch(() => {});
  return next;
}

async function runScan(projectPath, options) {
  const project = path.resolve(projectPath);
  // The scanner finishes without findings if the path is a file
  if (!fs.existsSync(project) || !fs.statSync(project).isDirectory()) {
    throw new Error(`Not a folder: ${project}`);
  }
  
  const minSeverity = options.minSeverity || 'info';
  if (!SEVERITIES.includes(minSeverity)) {
    throw new Error(`The lowest severity must be one of: ${SEVERITIES.join(', ')}`);
  }
  
  // The scanner prints problems that do not stop it, such as an unreadable folder
  const warnings = [];
  const printError = console.error;
  console.error = (...args) => warnings.push(args.join(' ').replace(/\x1b\[[0-9;]*m/g, ''));
  // Hide the progress line. Its total counts a line once for each matching pattern.
  const writeError = process.stderr.write;
  process.stderr.write = () => true;
  
  const defaultConfig = path.join(os.homedir(), '.owasp-scanner', 'config.json');
  const configFile = options.config ? path.resolve(options.config)
    : fs.existsSync(defaultConfig) ? defaultConfig : null;
  
  let results;
  try {
    results = await scan(project, {
      changed: options.changed,
      changedSince: options.changedSince,
      baseline: options.baseline,
      config: configFile,
      offline: !options.checkDependencies,
    });
  } catch (error) {
    throw new Error(configFile ? `${error.message}\nConfiguration file: ${configFile}` : error.message);
  } finally {
    console.error = printError;
    process.stderr.write = writeError;
  }
  
  const { summary, vulnerabilities } = results;
  const settings = configFile ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {};
  const { rules: activeRules, knownIds } = configureRules(settings.rules);
  const rulesOff = [...knownIds].filter(id => !activeRules.some(rule => rule.id === id));
  const dependencyRuleOn = activeRules.some(rule => rule.checkDependencies);
  
  if (summary.filesScanned === 0) {
    warnings.push(summary.changedOnly
      ? 'No files were scanned: no changed file has a supported type.'
      : 'No files were scanned: the project has no file with a supported type, or all are excluded.');
  }
  
  const all = groupByRule(vulnerabilities, SEVERITIES);
  const listed = atOrAbove(all, minSeverity);
  const bySeverity = Object.fromEntries(SEVERITIES
    .map(severity => [severity, countLocations(all.filter(group => group.severity === severity))]));
  
  return {
    project,
    // Only the settings that affect a scan, because the file can hold a login token
    config: { file: configFile, rulesOff, exclude: settings.exclude || 'default' },
    changedOnly: summary.changedOnly,
    filesScanned: summary.filesScanned,
    findings: countLocations(all),
    bySeverity,
    belowMinSeverity: countLocations(all) - countLocations(listed),
    ignoredByComment: summary.ignoredByComment,
    inBaseline: summary.inBaseline,
    dependencies: getDependencyStatus(summary, options.checkDependencies, dependencyRuleOn),
    warnings,
    rules: listed,
  };
}

module.exports = { scanForAgent };
