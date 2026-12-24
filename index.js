#!/usr/bin/env node

/**
 * OWASP Top Ten Compliance Scanner
 * A CLI tool for scanning applications for OWASP Top Ten vulnerabilities
 */

const { program, Option } = require('commander');
const chalk = require('chalk');
const scanner = require('./src/scanner');
const { SEVERITIES, atOrAbove } = require('./src/utils/severity');
const pkg = require('./package.json');

// Exit code when --fail-on finds a match. Errors exit with 1.
const EXIT_FINDINGS = 2;

// Set up the CLI program
program
  .name('owasp-scanner')
  .description('CLI tool for scanning applications for OWASP Top Ten vulnerabilities')
  .version(pkg.version);

// Scan command
program
  .command('scan')
  .description('Scan a project for OWASP Top Ten vulnerabilities')
  .argument('<path>', 'Path to the project to scan')
  .option('-o, --output <format>', 'Output format (json, html, sarif, text)', 'text')
  .option('-f, --output-file <path>', 'Path to save the output file')
  .option('-c, --config <path>', 'Path to configuration file')
  .option('-b, --baseline <path>', 'Path to a baseline file; only report findings that are not in it')
  .option('--update-baseline', 'Save the current findings to the baseline file')
  .addOption(new Option('--fail-on <severity>', `Exit with code ${EXIT_FINDINGS} if a finding has this severity or higher`).choices(SEVERITIES))
  .option('--changed', 'Only scan files with uncommitted Git changes')
  .option('--changed-since <ref>', 'Only scan files changed since the branch left this Git branch or commit')
  .option('--offline', 'Run without network access: no dependency lookup, no results sent to dashboard')
  .action(async (path, options) => {
    try {
      console.log(chalk.blue('Starting OWASP Top Ten vulnerability scan...'));
      console.log(chalk.gray(`Scanning project at: ${path}`));
      
      const results = await scanner.scan(path, options);
      
      console.log(chalk.green('\nScan completed successfully!'));
      console.log(chalk.yellow(`Found ${results.vulnerabilities.length} potential vulnerabilities.`));
      
      const { ignoredByComment, inBaseline, changedOnly, dependencies } = results.summary;
      if (changedOnly) {
        console.log(chalk.gray(`Changed files scanned: ${results.summary.filesScanned}`));
      }
      if (dependencies) {
        console.log(describeDependencyCheck(dependencies));
      }
      if (ignoredByComment > 0) {
        console.log(chalk.gray(`Ignored by comments: ${ignoredByComment}`));
      }
      if (options.updateBaseline) {
        console.log(chalk.green(`Baseline saved to: ${options.baseline} (${inBaseline} findings)`));
      } else if (inBaseline > 0) {
        console.log(chalk.gray(`Already in the baseline: ${inBaseline}`));
      }
      
      // Display summary of results
      if (results.vulnerabilities.length > 0) {
        console.log('\nVulnerability Summary:');
        results.vulnerabilities.forEach((vuln, index) => {
          console.log(`${index + 1}. ${chalk.red(vuln.title)} - ${vuln.category}`);
          console.log(`   ${chalk.gray(vuln.description)}`);
          console.log(`   ${chalk.cyan('Rule:')} ${vuln.ruleId} (${vuln.severity})`);
          console.log(`   ${chalk.cyan('Location:')} ${vuln.location}`);
          console.log();
        });
      }
      // Output detailed results based on format
      await scanner.outputResults(results, options.output, options.outputFile);
      
      if (options.failOn) {
        const failures = atOrAbove(results.vulnerabilities, options.failOn);
        if (failures.length > 0) {
          console.log(chalk.red(`Failed: ${failures.length} finding(s) with severity ${options.failOn} or higher.`));
          // Set the code without exiting, so that results still reach the dashboard
          process.exitCode = EXIT_FINDINGS;
        } else if (dependencies && dependencies.status === 'failed') {
          // A build must not pass because the check did not run
          console.log(chalk.red('Failed: --fail-on needs the dependency check to finish. Use --offline to scan without it.'));
          process.exitCode = 1;
        }
      }
      
      // Send results to dashboard if not in offline mode. Results of changed
      // files would look there as if everything else was fixed.
      if (changedOnly && !options.offline) {
        console.log(chalk.gray('Results of changed files are not sent to the dashboard.'));
      } else if (!options.offline) {
        console.log(chalk.blue('Sending results to dashboard...'));
        
        try {
          // Import API client
          const ApiClient = require('./src/api');
          const fs = require('fs');
          const path = require('path');
          const os = require('os');
          
          // A token in the environment, as in a build, wins over the config file
          const configPath = path.join(os.homedir(), '.owasp-scanner', 'config.json');
          let apiClient;
          
          if (process.env.OWASP_SCANNER_TOKEN) {
            apiClient = new ApiClient();
          } else if (fs.existsSync(configPath)) {
            apiClient = ApiClient.fromConfigFile(configPath);
          } else {
            console.log(chalk.yellow('Dashboard configuration not found.'));
            console.log(chalk.yellow('Run `owasp-scanner init` to configure dashboard integration.'));
            return;
          }
          
          // Check connection. A project token can only send results.
          const connected = apiClient.hasProjectToken() || await apiClient.checkConnection();
          if (!connected) {
            console.log(chalk.red('Failed to connect to dashboard. Please check your configuration.'));
            return;
          }
          
          // Send results
          const response = await apiClient.sendResults(results);
          console.log(chalk.green(`Scan results sent to dashboard. Scan ID: ${response._id}`));
        } catch (error) {
          console.log(chalk.red(`Failed to send results to dashboard: ${error.message}`));
        }
      }
    } catch (error) {
      console.error(chalk.red('Error during scan:'), error.message);
      process.exit(1);
    }
  });

function describeDependencyCheck({ status, checked, unpinned }) {
  if (status === 'offline') return chalk.gray('Dependencies not checked: offline mode');
  if (status === 'failed') return chalk.yellow('Dependencies could not all be checked. See the messages above.');
  const skipped = unpinned > 0 ? ` (${unpinned} more have no fixed version to look up)` : '';
  return chalk.gray(`Dependencies checked: ${checked}${skipped}`);
}

// Initialize command
program
  .command('init')
  .description('Initialize a configuration file for the scanner')
  .option('-f, --force', 'Overwrite existing configuration file')
  .action(async (options) => {
    try {
      console.log(chalk.blue('Initializing OWASP Scanner configuration...'));
      
      // Import API client
      const ApiClient = require('./src/api');
      const fs = require('fs');
      const path = require('path');
      const os = require('os');
      
      // Check if config file already exists
      const configPath = path.join(os.homedir(), '.owasp-scanner', 'config.json');
      
      if (fs.existsSync(configPath) && !options.force) {
        console.log(chalk.yellow('Configuration file already exists.'));
        console.log(chalk.yellow('Use --force to overwrite.'));
        return;
      }
      
      // Initialize configuration interactively
      try {
        await ApiClient.initInteractive();
        console.log(chalk.green('Configuration file created successfully!'));
      } catch (error) {
        console.error(chalk.red('Failed to initialize configuration:'), error.message);
        process.exit(1);
      }
    } catch (error) {
      console.error(chalk.red('Error during initialization:'), error.message);
      process.exit(1);
    }
  });

// Commands for AI agents
program
  .command('agent-scan')
  .description('Scan a project and print a short JSON result for an AI agent. Never uses the dashboard')
  .argument('[args...]')
  .helpOption(false)
  .allowUnknownOption()
  .action(() => require('./src/agent/cli').runAgentScan(process.argv.slice(3)));

program
  .command('mcp')
  .description('Start an MCP server on standard input and output, for AI agents that cannot run commands')
  .action(() => require('./src/agent/mcp').startServer());

// Parse command line arguments
program.parse(process.argv);

// If no arguments provided, show help
if (!process.argv.slice(2).length) {
  program.outputHelp();
}