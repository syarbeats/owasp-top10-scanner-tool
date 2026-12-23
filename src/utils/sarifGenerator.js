/**
 * SARIF Generator Module
 * Creates SARIF 2.1.0 reports, which GitHub code scanning and editors can show
 */

const { getFingerprint } = require('../scanner/baseline');
const { getRepositoryPrefix } = require('./git');
const { SEVERITIES } = require('./severity');
const pkg = require('../../package.json');

const LEVELS = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note' };
// GitHub turns these scores back into critical, high, medium and low
const SECURITY_SEVERITIES = { critical: '9.5', high: '8.0', medium: '5.5', low: '2.0' };
const MAX_TEXT_LENGTH = 1000;

/**
 * Generate a SARIF report from scan results
 * @param {Object} results - Scan results
 * @returns {string} SARIF content
 */
function generateSarifReport(results) {
  // Code scanning needs paths from the root of the repository
  const prefix = getRepositoryPrefix(results.summary.projectPath);
  const rules = new Map();
  
  const sarifResults = results.vulnerabilities.map(vulnerability => {
    const id = getRuleId(vulnerability);
    if (!rules.has(id)) rules.set(id, { index: rules.size, vulnerabilities: [] });
    const rule = rules.get(id);
    rule.vulnerabilities.push(vulnerability);
    
    const file = vulnerability.location.replace(/:\d+$/, '').replace(/\\/g, '/');
    return {
      ruleId: id,
      ruleIndex: rule.index,
      level: LEVELS[vulnerability.severity],
      message: { text: [vulnerability.title, vulnerability.description, vulnerability.remediation].filter(Boolean).join('\n\n') },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: encodeURI(`${prefix}${file}`).replace(/[?#]/g, encodeURIComponent) },
          region: { startLine: vulnerability.line, startColumn: vulnerability.column || 1 },
        },
      }],
      partialFingerprints: { 'owaspScanner/v1': getFingerprint(vulnerability) },
    };
  });
  
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'OWASP Top 10 Scanner',
          version: pkg.version,
          informationUri: 'https://github.com/syarbeats/owasp-top10-scanner-tool',
          rules: [...rules].map(([id, { vulnerabilities }]) => createRule(id, vulnerabilities)),
        },
      },
      columnKind: 'utf16CodeUnits',
      results: sarifResults,
    }],
  }, null, 2);
}

/** Severity belongs to a rule in GitHub, so each advisory needs its own rule */
function getRuleId({ ruleId, dependency }) {
  return dependency ? `${ruleId}/${dependency.advisory}` : ruleId;
}

function createRule(id, vulnerabilities) {
  const [{ title, description, remediation, category, dependency }] = vulnerabilities;
  const severity = SEVERITIES.find(level => vulnerabilities.some(vulnerability => vulnerability.severity === level));
  const name = dependency ? `Vulnerable dependency: ${dependency.name}` : title;
  const score = SECURITY_SEVERITIES[severity];
  
  return {
    id,
    name: name.slice(0, 255),
    shortDescription: { text: name.slice(0, MAX_TEXT_LENGTH) },
    fullDescription: { text: (description || title).slice(0, MAX_TEXT_LENGTH) },
    help: { text: remediation || description || title },
    ...(dependency ? { helpUri: dependency.url } : {}),
    defaultConfiguration: { level: LEVELS[severity] },
    properties: {
      tags: ['security', category],
      ...(score ? { 'security-severity': score } : {}),
    },
  };
}

module.exports = { generateSarifReport };
