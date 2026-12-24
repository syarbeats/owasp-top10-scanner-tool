/**
 * Agent Command Module
 * The "agent-scan" command, which the script of the Agent Skill also runs
 */

const { parseArgs } = require('util');
const { scanForAgent } = require('./scan');

const HELP = `Usage: owasp-scanner agent-scan <project folder> [options]

Scans a project for OWASP Top Ten vulnerabilities and prints JSON.

Options:
  --changed                 Only scan files with uncommitted Git changes
  --changed-since <ref>     Only scan files changed since the branch left <ref>
  --min-severity <level>    List findings from this severity: critical, high, medium, low, info
  --baseline <file>         Leave out the accepted findings in this file
  --config <file>           Scanner configuration file
  --check-dependencies      Look up packages. Sends their names and versions to api.osv.dev
  --help                    Show this help

Exit codes: 0 the scan finished, 1 there is no result.`;

const OPTIONS = {
  changed: { type: 'boolean' },
  'changed-since': { type: 'string' },
  'min-severity': { type: 'string' },
  baseline: { type: 'string' },
  config: { type: 'string' },
  'check-dependencies': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
};

/**
 * Run the command
 * @param {Array<string>} args - Arguments after the name of the command
 */
async function runAgentScan(args) {
  try {
    const { values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true });
    if (values.help) {
      console.log(HELP);
      return;
    }
    if (positionals.length !== 1) {
      throw new Error(`Give one project folder.\n\n${HELP}`);
    }
    
    const result = await scanForAgent(positionals[0], {
      changed: values.changed,
      changedSince: values['changed-since'],
      minSeverity: values['min-severity'],
      baseline: values.baseline,
      config: values.config,
      checkDependencies: values['check-dependencies'],
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`No scan result: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { runAgentScan };
