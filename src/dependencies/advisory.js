/**
 * Advisory Module
 * Reads severity and fixed versions from OSV records
 */

const { SEVERITIES } = require('../utils/severity');

const DATABASE_SEVERITIES = { CRITICAL: 'critical', HIGH: 'high', MODERATE: 'medium', MEDIUM: 'medium', LOW: 'low' };

/**
 * Group records that describe the same vulnerability. OSV often has one
 * from GitHub (GHSA) and one from the ecosystem (such as PYSEC).
 * @param {Array<Object>} records - OSV records of one package
 * @returns {Array<Array<Object>>} Groups, each with its GitHub record first
 */
function groupByAlias(records) {
  const groups = [];
  for (const record of records) {
    const ids = new Set([record.id, ...(record.aliases || [])]);
    const related = groups.filter(group => [...group.ids].some(id => ids.has(id)));
    const merged = { ids, records: [record] };
    for (const group of related) {
      groups.splice(groups.indexOf(group), 1);
      group.ids.forEach(id => merged.ids.add(id));
      merged.records.push(...group.records);
    }
    groups.push(merged);
  }
  
  const order = id => `${id.startsWith('GHSA-') ? 0 : 1}${id}`;
  return groups.map(group => group.records.sort((a, b) => order(a.id) < order(b.id) ? -1 : 1));
}

/**
 * Get the severity of a vulnerability
 * @param {Array<Object>} records - OSV records of the vulnerability
 * @returns {string|null} Severity, or null if no record has a usable one
 */
function getSeverity(records) {
  // Records of malicious packages have no severity
  if (records.some(record => record.id.startsWith('MAL-'))) return 'critical';
  
  for (const record of records) {
    const severity = DATABASE_SEVERITIES[String((record.database_specific || {}).severity).toUpperCase()];
    if (severity) return severity;
  }
  const severities = records.flatMap(record => record.severity || [])
    .map(({ type, score }) => type === 'CVSS_V3' ? cvss3Severity(score) : null);
  return SEVERITIES.find(severity => severities.includes(severity)) || null;
}

/**
 * Calculate the severity of a CVSS 3 vector from its base score
 * (https://www.first.org/cvss/v3-1/specification-document, section 7)
 */
function cvss3Severity(vector) {
  const metrics = Object.fromEntries(String(vector).split('/').map(part => part.split(':')));
  const changed = metrics.S === 'C';
  const impacts = { H: 0.56, L: 0.22, N: 0 };
  const privileges = changed ? { N: 0.85, L: 0.68, H: 0.5 } : { N: 0.85, L: 0.62, H: 0.27 };
  
  const missed = [metrics.C, metrics.I, metrics.A].reduce((product, value) => product * (1 - impacts[value]), 1);
  const base = 1 - missed;
  const impact = changed ? 7.52 * (base - 0.029) - 3.25 * (base - 0.02) ** 15 : 6.42 * base;
  const exploitability = 8.22 * { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[metrics.AV]
    * { L: 0.77, H: 0.44 }[metrics.AC] * privileges[metrics.PR] * { N: 0.85, R: 0.62 }[metrics.UI];
  if (Number.isNaN(impact + exploitability)) return null;
  if (impact <= 0) return 'info';
  
  const sum = Math.min((changed ? 1.08 : 1) * (impact + exploitability), 10);
  const score = Math.ceil(Number((sum * 10).toFixed(4))) / 10;
  if (score >= 9) return 'critical';
  if (score >= 7) return 'high';
  return score >= 4 ? 'medium' : 'low';
}

/**
 * Find the first fixed version after the one in use
 * @param {Array<Object>} records - OSV records of the vulnerability
 * @param {Object} dependency - Dependency with an ecosystem, name and version
 * @returns {string|null} Fixed version, or null if there is none
 */
function getFixedVersion(records, { ecosystem, name, version }) {
  const fixed = records
    .flatMap(record => record.affected || [])
    .filter(affected => affected.package && affected.package.ecosystem === ecosystem
      && affected.package.name.toLowerCase() === name.toLowerCase())
    .flatMap(affected => affected.ranges || [])
    // Git ranges hold commits instead of versions
    .filter(range => range.type !== 'GIT')
    .flatMap(range => range.events || [])
    .map(event => event.fixed)
    // An equal number is a pre-release of the fixed version, as this version is affected
    .filter(candidate => candidate && compareVersions(candidate, version) >= 0);
  return fixed.sort(compareVersions)[0] || null;
}

/** Compare the numbers at the start of two versions */
function compareVersions(a, b) {
  const [first, second] = [a, b].map(version => (/^\d+(\.\d+)*/.exec(version) || ['0'])[0].split('.').map(Number));
  for (let i = 0; i < Math.max(first.length, second.length); i++) {
    const difference = (first[i] || 0) - (second[i] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

module.exports = { groupByAlias, getSeverity, getFixedVersion };
