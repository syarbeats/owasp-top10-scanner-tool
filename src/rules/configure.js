/**
 * Rule Configuration Module
 * Applies the "rules" setting: turn rules off, change severity, add custom rules
 */

const { getAllRules } = require('./index');
const { SCANNED_FILE_TYPES } = require('../scanner/analyzer');
const { SEVERITIES } = require('../utils/severity');

const BUILT_IN_FIELDS = ['enabled', 'severity'];
const CUSTOM_FIELDS = [
  ...BUILT_IN_FIELDS, 'title', 'category', 'description', 'remediation', 'fileTypes', 'patterns', 'lineByLine',
];

/**
 * Get the rules to run for a "rules" setting
 * @param {Object} [setting] - The "rules" setting, keyed by rule ID
 * @returns {{rules: Array<Object>, knownIds: Set<string>}} Rules to run, and the
 *   IDs of all rules including those turned off
 */
function configureRules(setting = {}) {
  if (!isObject(setting)) {
    throw new Error('Invalid configuration: "rules" must be an object with rule IDs as keys');
  }
  
  const rules = new Map(getAllRules().map(rule => [rule.id, rule]));
  const knownIds = new Set([...rules.keys(), ...Object.keys(setting)]);
  
  for (const [id, value] of Object.entries(setting)) {
    const builtIn = rules.get(id);
    const options = readOptions(id, value, builtIn);
    const rule = builtIn ? overrideRule(builtIn, options) : createCustomRule(id, options);
    
    if (options.enabled === false) {
      rules.delete(id);
    } else {
      rules.set(id, rule);
    }
  }
  
  return { rules: [...rules.values()], knownIds };
}

/**
 * Validate one entry of the "rules" setting and expand its short forms
 */
function readOptions(id, value, builtIn) {
  let options = value;
  if (value === 'off' || value === false) options = { enabled: false };
  else if (value === 'on' || value === true) options = {};
  else if (typeof value === 'string') options = { severity: value };
  
  if (!isObject(options)) {
    fail(id, 'must be "off", "on", a severity or an object');
  }
  if (!builtIn && !isObject(value)) {
    fail(id, 'is not a built-in rule. To add your own rule, use an object with "title", "category", "severity" and "patterns"');
  }
  
  const allowed = builtIn ? BUILT_IN_FIELDS : CUSTOM_FIELDS;
  const unknown = Object.keys(options).find(field => !allowed.includes(field));
  if (unknown) {
    fail(id, `has the unsupported field "${unknown}". ${builtIn ? 'Built-in' : 'Custom'} rules accept: ${allowed.join(', ')}`);
  }
  if (options.enabled !== undefined && typeof options.enabled !== 'boolean') {
    fail(id, 'needs "enabled" to be true or false');
  }
  if (options.severity !== undefined && !SEVERITIES.includes(options.severity)) {
    fail(id, `has an unknown severity. Use one of: ${SEVERITIES.join(', ')}`);
  }
  return options;
}

function overrideRule(rule, { severity }) {
  if (!severity) return rule;
  
  const overridden = { ...rule, severity };
  if (rule.check) {
    // Check functions set the severity of each finding themselves
    overridden.check = async (...args) =>
      (await rule.check(...args)).map(vulnerability => ({ ...vulnerability, severity }));
  }
  if (rule.checkDependencies) {
    overridden.checkDependencies = async (...args) => {
      const result = await rule.checkDependencies(...args);
      const findings = [...result.findings].map(([file, vulnerabilities]) =>
        [file, vulnerabilities.map(vulnerability => ({ ...vulnerability, severity }))]);
      return { ...result, findings: new Map(findings) };
    };
  }
  return overridden;
}

function createCustomRule(id, options) {
  // IDs are separated by spaces or commas in ignore comments
  if (!id || /[\s,]|--|\*\//.test(id)) {
    fail(id, 'has an invalid ID. Do not use spaces, commas, "--" or "*/"');
  }
  for (const field of ['title', 'category', 'severity']) {
    if (typeof options[field] !== 'string' || !options[field].trim()) {
      fail(id, `needs a "${field}"`);
    }
  }
  for (const field of ['description', 'remediation']) {
    if (options[field] !== undefined && typeof options[field] !== 'string') {
      fail(id, `needs "${field}" to be text`);
    }
  }
  if (options.lineByLine !== undefined && typeof options.lineByLine !== 'boolean') {
    fail(id, 'needs "lineByLine" to be true or false');
  }
  if (!isStringList(options.patterns)) {
    fail(id, 'needs "patterns", a list of regular expressions');
  }
  options.patterns.forEach(pattern => checkPattern(id, pattern));
  
  if (options.fileTypes !== undefined) {
    if (!isStringList(options.fileTypes)) {
      fail(id, 'needs "fileTypes" to be a list of file types');
    }
    const unknown = options.fileTypes.find(type => !SCANNED_FILE_TYPES.includes(type));
    if (unknown !== undefined) {
      fail(id, `has the unknown file type "${unknown}". Use: ${SCANNED_FILE_TYPES.join(', ')}`);
    }
  }
  
  return {
    id,
    title: options.title,
    category: findCategory(id, options.category),
    description: options.description || options.title,
    severity: options.severity,
    fileTypes: options.fileTypes,
    patterns: options.patterns,
    lineByLine: options.lineByLine !== false,
    remediation: options.remediation || '',
  };
}

function checkPattern(id, pattern) {
  let regex;
  try {
    regex = new RegExp(pattern);
  } catch (error) {
    fail(id, `has an invalid pattern: ${error.message}`);
  }
  if (regex.test('')) {
    fail(id, `has the pattern "${pattern}", which matches empty text and would report every line`);
  }
}

/**
 * Find the full category name for a category or its code, such as "A03" or
 * "A03:2021". The dashboard only accepts OWASP Top Ten categories.
 */
function findCategory(id, category) {
  const categories = [...new Set(getAllRules().map(rule => rule.category))];
  const code = category.trim().slice(0, 3).toUpperCase();
  const match = /^A\d\d(?::2021)?(?:\s|$)/i.test(category.trim())
    && categories.find(name => name.startsWith(`${code}:`));
  if (!match) {
    fail(id, `has the unknown category "${category}". Use an OWASP Top Ten 2021 category, from "A01:2021" to "A10:2021"`);
  }
  return match;
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringList(value) {
  return Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string');
}

function fail(id, problem) {
  throw new Error(`Invalid configuration: rule "${id}" ${problem}`);
}

module.exports = {
  configureRules,
};
