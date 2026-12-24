#!/usr/bin/env node

/**
 * Runs the OWASP scanner for an AI agent and prints a short JSON result.
 *
 * It uses the scanner as a module instead of the command line, because the
 * command also sends results to the dashboard unless it is fully offline.
 * This script never does that.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');

const HELP = `Usage: node scan.js <project folder> [options]

Scans a project for OWASP Top Ten vulnerabilities and prints JSON.

Options:
  --changed                 Only scan files with uncommitted Git changes
  --changed-since <ref>     Only scan files changed since the branch left <ref>
  --min-severity <level>    List findings from this severity: critical, high, medium, low, info
  --baseline <file>         Leave out the accepted findings in this file
  --config <file>           Scanner configuration file
  --check-dependencies      Look up packages. Sends their names and versions to api.osv.dev
  --help                    Show this help

Exit codes: 0 the scan finished, 1 there is no result.

The scanner is found through the OWASP_SCANNER_HOME environment variable, or
in the repository that this skill is part of.`;

const OPTIONS = {
  changed: { type: 'boolean' },
  'changed-since': { type: 'string' },
  'min-severity': { type: 'string' },
  baseline: { type: 'string' },
  config: { type: 'string' },
  'check-dependencies': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
};

/** Find the folder of the scanner */
function findScanner() {
  const fromEnvironment = process.env.OWASP_SCANNER_HOME;
  // Node resolves links, so this also works if the skill folder is linked
  const home = fromEnvironment ? path.resolve(fromEnvironment) : path.resolve(__dirname, '..', '..', '..');
  
  if (!fs.existsSync(path.join(home, 'src', 'scanner', 'index.js'))) {
    throw new Error(`The scanner is not in ${home}. ${fromEnvironment ? 'Correct' : 'Set'} OWASP_SCANNER_HOME`
      + ' to a clone of https://github.com/syarbeats/owasp-top10-scanner-tool');
  }
  if (!fs.existsSync(path.join(home, 'node_modules'))) {
    throw new Error(`The scanner's packages are not installed. Run "npm install" in ${home}`);
  }
  return home;
}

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

async function main() {
  const { values, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true });
  if (values.help) {
    console.log(HELP);
    return;
  }
  if (positionals.length !== 1) {
    throw new Error(`Give one project folder.\n\n${HELP}`);
  }
  
  const project = path.resolve(positionals[0]);
  // The scanner finishes without findings if the path is a file
  if (!fs.existsSync(project) || !fs.statSync(project).isDirectory()) {
    throw new Error(`Not a folder: ${project}`);
  }
  
  const home = findScanner();
  const { scan } = require(path.join(home, 'src', 'scanner'));
  const { configureRules } = require(path.join(home, 'src', 'rules', 'configure'));
  const { SEVERITIES, atOrAbove } = require(path.join(home, 'src', 'utils', 'severity'));
  
  const minSeverity = values['min-severity'] || 'info';
  if (!SEVERITIES.includes(minSeverity)) {
    throw new Error(`--min-severity must be one of: ${SEVERITIES.join(', ')}`);
  }
  
  // The scanner prints problems that do not stop it, such as an unreadable folder
  const warnings = [];
  const printError = console.error;
  console.error = (...args) => warnings.push(args.join(' ').replace(/\x1b\[[0-9;]*m/g, ''));
  // Hide the progress line. Its total counts a line once for each matching pattern.
  const writeError = process.stderr.write;
  process.stderr.write = () => true;
  
  const defaultConfig = path.join(os.homedir(), '.owasp-scanner', 'config.json');
  const configFile = values.config ? path.resolve(values.config)
    : fs.existsSync(defaultConfig) ? defaultConfig : null;
  
  let results;
  try {
    results = await scan(project, {
      changed: values.changed,
      changedSince: values['changed-since'],
      baseline: values.baseline,
      config: configFile,
      offline: !values['check-dependencies'],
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
  
  console.log(JSON.stringify({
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
    dependencies: getDependencyStatus(summary, values['check-dependencies'], dependencyRuleOn),
    warnings,
    rules: listed,
  }, null, 2));
}

main().catch(error => {
  console.error(`No scan result: ${error.message}`);
  process.exitCode = 1;
});
