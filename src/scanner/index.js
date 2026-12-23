/**
 * Scanner Module
 * Responsible for scanning projects for OWASP Top Ten vulnerabilities
 */

const fs = require('fs-extra');
const path = require('path');
// Import ora with the correct API for version 6.x
const ora = (...args) => {
  const { default: spinner } = require('ora');
  return spinner(...args);
};
const chalk = require('chalk');
const { configureRules } = require('../rules/configure');
const { analyzeFile, SCANNED_EXTENSIONS } = require('./analyzer');
const { findIgnoreComments, isIgnored } = require('./ignore');
const { saveBaseline, loadBaseline, removeAccepted } = require('./baseline');
const { isManifest, selectManifests } = require('../dependencies');
const { createChangeMatcher } = require('../utils/git');
const { getConfigPath, createExcludeMatcher } = require('../utils');

/**
 * Scan a project for OWASP Top Ten vulnerabilities
 * @param {string} projectPath - Path to the project to scan
 * @param {Object} options - Scan options
 * @param {string} [options.config] - Path to a configuration file
 * @param {string} [options.baseline] - Path to a baseline file; its findings are left out
 * @param {boolean} [options.updateBaseline] - Save the current findings to the baseline file first
 * @param {boolean} [options.changed] - Only scan files with uncommitted changes
 * @param {string} [options.changedSince] - Only scan files changed since this branch or commit
 * @param {boolean} [options.offline] - Do not look up dependencies
 * @returns {Object} Scan results
 */
async function scan(projectPath, options = {}) {
  const spinner = ora('Preparing scan...').start();
  
  try {
    // Validate project path
    if (!fs.existsSync(projectPath)) {
      spinner.fail(`Project path does not exist: ${projectPath}`);
      throw new Error(`Project path does not exist: ${projectPath}`);
    }
    
    if (options.updateBaseline && !options.baseline) {
      throw new Error('--update-baseline needs --baseline <path>');
    }
    
    const changedOnly = Boolean(options.changed || options.changedSince !== undefined);
    if (options.updateBaseline && changedOnly) {
      throw new Error('--update-baseline needs a full scan. Leave out --changed and --changed-since');
    }
    
    // Load configuration
    const configPath = options.config || (fs.existsSync(getConfigPath()) ? getConfigPath() : null);
    const config = configPath ? loadConfig(configPath) : getDefaultConfig();
    
    // Get all rules to check
    const { rules, knownIds } = configureRules(config.rules);
    spinner.text = `Loaded ${rules.length} vulnerability rules`;
    
    // Read the baseline first, so that a wrong path fails before the scan. This
    // also stops an update from overwriting a file that is not a baseline.
    let baseline = null;
    if (options.baseline && (!options.updateBaseline || fs.existsSync(options.baseline))) {
      baseline = loadBaseline(options.baseline);
    }
    
    // Get all files to scan
    spinner.text = 'Finding files to scan...';
    const baselinePath = options.baseline && path.resolve(options.baseline);
    const isChanged = changedOnly ? createChangeMatcher(projectPath, options.changedSince) : () => true;
    const allFiles = (await findFilesToScan(projectPath, config.exclude))
      .filter(file => path.resolve(file) !== baselinePath);
    const codeFiles = new Set(allFiles.filter(file => isScannedFile(file) && isChanged(file)));
    
    // Check dependencies, unless the rule for it is turned off
    const dependencyRule = rules.find(rule => rule.checkDependencies);
    const manifests = dependencyRule ? selectManifests(allFiles, isChanged) : [];
    let dependencies = { status: 'offline', checked: 0, unpinned: 0, findings: new Map() };
    if (manifests.length > 0 && !options.offline) {
      spinner.text = 'Checking dependencies for known vulnerabilities...';
      dependencies = await dependencyRule.checkDependencies(manifests, dependencyRule);
    }
    
    const files = [...new Set([...codeFiles, ...(options.offline ? [] : manifests)])];
    spinner.text = `Found ${files.length} files to scan`;
    
    // Initialize results object
    const results = {
      summary: {
        projectPath,
        timestamp: new Date().toISOString(),
        filesScanned: files.length,
        vulnerabilitiesFound: 0,
        ignoredByComment: 0,
        inBaseline: 0,
        changedOnly,
        ...(manifests.length > 0 ? {
          dependencies: {
            status: dependencies.status,
            checked: dependencies.checked,
            unpinned: dependencies.unpinned,
          },
        } : {}),
      },
      vulnerabilities: [],
    };
    
    // Scan each file
    spinner.text = 'Scanning files for vulnerabilities...';
    let filesScanned = 0;
    
    for (const file of files) {
      filesScanned++;
      spinner.text = `Scanning files for vulnerabilities... (${filesScanned}/${files.length})`;
      
      const relativeFilePath = path.relative(projectPath, file);
      const fileContent = await fs.readFile(file, 'utf8');
      
      // Analyze file for vulnerabilities
      const allFileVulnerabilities = [
        ...(codeFiles.has(file) ? await analyzeFile(file, fileContent, rules) : []),
        ...(dependencies.findings.get(file) || []),
      ];
      
      // Leave out the ones accepted by a comment
      const ignoreComments = findIgnoreComments(fileContent);
      const fileVulnerabilities = allFileVulnerabilities.filter(vuln => !isIgnored(vuln, ignoreComments));
      results.summary.ignoredByComment += allFileVulnerabilities.length - fileVulnerabilities.length;
      
      for (const { commentLine, ruleIds } of ignoreComments) {
        ruleIds.filter(id => !knownIds.has(id)).forEach(id => {
          console.error(chalk.yellow(`${relativeFilePath}:${commentLine}: ignore comment names an unknown rule "${id}". Put "--" before a reason.`));
        });
      }
      
      // Add found vulnerabilities to results
      if (fileVulnerabilities.length > 0) {
        results.vulnerabilities.push(
          ...fileVulnerabilities.map(vuln => ({
            ...vuln,
            location: `${relativeFilePath}:${vuln.line}`,
          }))
        );
      }
    }
    
    // Leave out the vulnerabilities accepted in the baseline
    if (options.updateBaseline) {
      // Keep accepted dependency findings that this scan could not check
      const keep = baseline && manifests.length > 0 && dependencies.status !== 'checked';
      saveBaseline(options.baseline, results.vulnerabilities, keep ? { baseline, ruleId: dependencyRule.id } : undefined);
      baseline = loadBaseline(options.baseline);
    }
    if (baseline) {
      const newVulnerabilities = removeAccepted(results.vulnerabilities, baseline);
      results.summary.inBaseline = results.vulnerabilities.length - newVulnerabilities.length;
      results.vulnerabilities = newVulnerabilities;
    }
    
    // Update summary
    results.summary.vulnerabilitiesFound = results.vulnerabilities.length;
    
    spinner.succeed(`Scan completed. Found ${results.vulnerabilities.length} potential vulnerabilities.`);
    return results;
  } catch (error) {
    spinner.fail(`Scan failed: ${error.message}`);
    throw error;
  }
}

/**
 * Load configuration from file
 * @param {string} configPath - Path to configuration file
 * @returns {Object} Configuration object
 */
function loadConfig(configPath) {
  try {
    const configFile = fs.readFileSync(configPath, 'utf8');
    // Settings missing from the file keep their default value
    return { ...getDefaultConfig(), ...JSON.parse(configFile) };
  } catch (error) {
    throw new Error(`Failed to load configuration file: ${error.message}`);
  }
}

/**
 * Get default configuration
 * @returns {Object} Default configuration
 */
function getDefaultConfig() {
  return {
    exclude: [
      'node_modules/**',
      'dist/**',
      'build/**',
      '.git/**',
      '**/*.min.js',
    ],
    rules: {
      // Enable all rules by default
    },
  };
}

/**
 * Find all files to scan in a project
 * @param {string} projectPath - Path to the project
 * @param {Array<string>|string} exclude - Patterns to exclude
 * @returns {Array<string>} Array of file paths
 */
async function findFilesToScan(projectPath, exclude = []) {
  // This is a simplified implementation
  // In a real-world scenario, we would use a more robust solution like glob
  const files = [];
  const isExcluded = createExcludeMatcher(exclude, projectPath);
  
  try {
    // Check if the path exists and is a directory
    const stats = await fs.stat(projectPath);
    if (!stats.isDirectory()) {
      return files;
    }
    
    async function scanDirectory(dirPath) {
      try {
        const entries = await fs.readdir(dirPath, { withFileTypes: true });
        
        for (const entry of entries) {
          const fullPath = path.join(dirPath, entry.name);
          const relativePath = path.relative(projectPath, fullPath);
          
          if (isExcluded(relativePath)) continue;
          
          if (entry.isDirectory()) {
            await scanDirectory(fullPath);
          } else {
            // Only include text files that can be analyzed, and dependency files
            if (isScannedFile(fullPath) || isManifest(fullPath)) {
              files.push(fullPath);
            }
          }
        }
      } catch (error) {
        console.error(`Error scanning directory ${dirPath}: ${error.message}`);
      }
    }
    
    await scanDirectory(projectPath);
  } catch (error) {
    console.error(`Error scanning project: ${error.message}`);
  }
  
  return files;
}

/**
 * Check if the rules can analyze a file
 * @param {string} filePath - Path to the file
 * @returns {boolean} True if the file has a supported extension
 */
function isScannedFile(filePath) {
  return SCANNED_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
}

/**
 * Output scan results in the specified format
 * @param {Object} results - Scan results
 * @param {string} format - Output format (json, html, sarif, text)
 * @param {string} [outputPath] - Optional path to save the output to a file
 */
async function outputResults(results, format = 'text', outputPath = null) {
  let output;
  
  switch (format.toLowerCase()) {
    case 'json':
      output = JSON.stringify(results, null, 2);
      break;
    case 'html':
      const { generateHtmlReport } = require('../utils/htmlGenerator');
      output = generateHtmlReport(results);
      break;
    case 'sarif':
      const { generateSarifReport } = require('../utils/sarifGenerator');
      output = generateSarifReport(results);
      break;
    case 'text':
    default:
      // Text output is handled in the CLI command
      return;
  }

  if (outputPath) {
    try {
      await fs.writeFile(outputPath, output);
      console.log(chalk.green(`Results saved to: ${outputPath}`));
    } catch (error) {
      console.error(chalk.red(`Error saving results: ${error.message}`));
    }
  } else {
    console.log(output);
  }
}

module.exports = {
  scan,
  outputResults,
};