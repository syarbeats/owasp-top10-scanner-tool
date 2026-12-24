/**
 * Baseline Module
 * Stores accepted findings, so that later scans only report new ones
 */

const crypto = require('crypto');
const fs = require('fs-extra');

const BASELINE_VERSION = 1;

/**
 * Describe a vulnerability without its line number, so that it still matches
 * when code above it changes. The code is hashed to keep secrets out of the file.
 * A dependency is described by its advisory, so that a new one is not hidden.
 */
function describe(vulnerability) {
  const { dependency } = vulnerability;
  const file = vulnerability.location.replace(/:\d+$/, '').replace(/\\/g, '/');
  const code = dependency
    ? JSON.stringify([dependency.ecosystem, dependency.name, dependency.advisory])
    : vulnerability.snippet.replace(/\s+/g, ' ').trim();
  return { file, ruleId: vulnerability.ruleId, hash: sha256(code) };
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/** Get a value that stays the same for a vulnerability when its line number changes */
function getFingerprint(vulnerability) {
  return sha256(toKey(describe(vulnerability)));
}

function toKey({ file, ruleId, hash }) {
  return JSON.stringify([file, ruleId, hash]);
}

/**
 * Save vulnerabilities as the accepted findings
 * @param {string} baselinePath - Path to the baseline file
 * @param {Array<Object>} vulnerabilities - Vulnerabilities to accept
 * @param {Object} [previous] - Findings to keep from the old baseline
 * @param {Map<string, number>} previous.baseline - Accepted findings from loadBaseline
 * @param {string} previous.ruleId - Rule that this scan could not check in full
 */
function saveBaseline(baselinePath, vulnerabilities, previous) {
  const findings = new Map();
  for (const vulnerability of vulnerabilities) {
    const finding = describe(vulnerability);
    const key = toKey(finding);
    const count = findings.has(key) ? findings.get(key).count : 0;
    findings.set(key, { ...finding, count: count + 1 });
  }
  
  if (previous) {
    for (const [key, count] of previous.baseline) {
      const [file, ruleId, hash] = JSON.parse(key);
      if (ruleId === previous.ruleId && !findings.has(key)) findings.set(key, { file, ruleId, hash, count });
    }
  }
  
  // A fixed order keeps changes to the file easy to review
  const sorted = [...findings.keys()].sort().map(key => findings.get(key));
  fs.outputJsonSync(baselinePath, { version: BASELINE_VERSION, findings: sorted }, { spaces: 2 });
}

/**
 * Load the accepted findings
 * @param {string} baselinePath - Path to the baseline file
 * @returns {Map<string, number>} How often each finding is accepted
 */
function loadBaseline(baselinePath) {
  if (!fs.existsSync(baselinePath)) {
    throw new Error(`Baseline file does not exist: ${baselinePath}. Add --update-baseline to create it.`);
  }
  
  let baseline;
  try {
    baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  } catch (error) {
    throw new Error(`Failed to load baseline file: ${error.message}`);
  }
  
  const valid = baseline && baseline.version === BASELINE_VERSION && Array.isArray(baseline.findings)
    && baseline.findings.every(finding => finding && Number.isInteger(finding.count));
  if (!valid) {
    throw new Error(`Not a valid baseline file: ${baselinePath}`);
  }
  return new Map(baseline.findings.map(finding => [toKey(finding), finding.count]));
}

/**
 * Remove accepted findings from a list of vulnerabilities
 * @param {Array<Object>} vulnerabilities - Vulnerabilities found by a scan
 * @param {Map<string, number>} baseline - Accepted findings from loadBaseline
 * @returns {Array<Object>} Vulnerabilities that are not in the baseline
 */
function removeAccepted(vulnerabilities, baseline) {
  const remaining = new Map(baseline);
  return vulnerabilities.filter(vulnerability => {
    const key = toKey(describe(vulnerability));
    const count = remaining.get(key) || 0;
    if (count > 0) remaining.set(key, count - 1);
    return count === 0;
  });
}

module.exports = {
  getFingerprint,
  saveBaseline,
  loadBaseline,
  removeAccepted,
};
