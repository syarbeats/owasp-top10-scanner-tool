/**
 * Severity Module
 * Severity levels and how they compare
 */

// Most severe first
const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

/**
 * Find the vulnerabilities at or above a severity
 * @param {Array<Object>} vulnerabilities - Vulnerabilities to filter
 * @param {string} threshold - Lowest severity to include
 * @returns {Array<Object>} Matching vulnerabilities
 */
function atOrAbove(vulnerabilities, threshold) {
  const included = SEVERITIES.slice(0, SEVERITIES.indexOf(threshold) + 1);
  return vulnerabilities.filter(vulnerability => included.includes(vulnerability.severity));
}

module.exports = {
  SEVERITIES,
  atOrAbove,
};
