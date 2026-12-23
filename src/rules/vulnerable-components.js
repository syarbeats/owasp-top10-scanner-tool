/**
 * Vulnerable and Outdated Components Rules
 * Rules for detecting vulnerable and outdated components (OWASP Top Ten A06:2021)
 */

const path = require('path');
const { checkDependencies } = require('../dependencies');

module.exports = [
  {
    id: 'A06:2021-001',
    title: 'Vulnerable Dependencies',
    category: 'A06:2021 - Vulnerable and Outdated Components',
    description: 'Dependencies with known vulnerabilities.',
    // Used when the database has no severity for a vulnerability
    severity: 'high',
    fileTypes: ['json'],
    // Runs once for all manifests, because it needs the network
    checkDependencies,
    check: async (filePath, content) => {
      if (path.basename(filePath) !== 'package.json') return [];
      try {
        JSON.parse(content.replace(/^\uFEFF/, ''));
        return [];
      } catch (error) {
        return [{
          ruleId: 'A06:2021-001',
          category: 'A06:2021 - Vulnerable and Outdated Components',
          title: 'Invalid package.json',
          description: 'The package.json file contains invalid JSON and could not be parsed.',
          severity: 'medium',
          line: 1,
          column: 1,
          snippet: 'package.json',
          remediation: 'Fix the JSON syntax in the package.json file.',
        }];
      }
    },
    remediation: 'Regularly update dependencies and use automated tools to scan for vulnerabilities in dependencies. Remove unused dependencies. Subscribe to security advisories for components you use.',
  },
  {
    id: 'A06:2021-002',
    title: 'Vulnerable JavaScript Libraries',
    category: 'A06:2021 - Vulnerable and Outdated Components',
    description: 'Direct inclusion of potentially vulnerable JavaScript libraries.',
    severity: 'high',
    fileTypes: ['html', 'php', 'jsp', 'aspx'],
    patterns: [
      // jQuery < 3.0.0
      '<script[^>]*src=[\'"`][^\'"`]*jquery-1\\.[0-9.]+\\.min\\.js[\'"`]',
      '<script[^>]*src=[\'"`][^\'"`]*jquery-2\\.[0-9.]+\\.min\\.js[\'"`]',
      // Bootstrap < 4.0.0
      '<script[^>]*src=[\'"`][^\'"`]*bootstrap-3\\.[0-9.]+\\.min\\.js[\'"`]',
      // AngularJS < 1.6.0
      '<script[^>]*src=[\'"`][^\'"`]*angular-1\\.[0-5]\\.[0-9.]+\\.min\\.js[\'"`]',
      // Moment.js < 2.19.3
      '<script[^>]*src=[\'"`][^\'"`]*moment-2\\.(?:0|1[0-8]|19\\.[0-2])\\.min\\.js[\'"`]',
    ],
    remediation: 'Update to the latest versions of JavaScript libraries. Consider using package managers instead of direct CDN links to make updates easier. Implement Subresource Integrity (SRI) checks for third-party resources.',
  },
];