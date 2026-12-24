#!/usr/bin/env node

/**
 * Finds the scanner and runs its "agent-scan" command. Use --help for the options.
 */

const fs = require('fs');
const path = require('path');

/** Load the command from the scanner that this skill belongs to */
function loadCommand() {
  const fromEnvironment = process.env.OWASP_SCANNER_HOME;
  // Node resolves links, so this also works if the skill folder is linked
  const home = fromEnvironment ? path.resolve(fromEnvironment) : path.resolve(__dirname, '..', '..', '..');
  const command = path.join(home, 'src', 'agent', 'cli.js');
  
  if (!fs.existsSync(command)) {
    throw new Error(`The scanner is not in ${home}. ${fromEnvironment ? 'Correct' : 'Set'} OWASP_SCANNER_HOME`
      + ' to a clone of https://github.com/syarbeats/owasp-top10-scanner-tool, or use npx as SKILL.md describes');
  }
  try {
    return require(command);
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    throw new Error(`The scanner's packages are not installed. Run "npm install" in ${home}`);
  }
}

try {
  loadCommand().runAgentScan(process.argv.slice(2));
} catch (error) {
  console.error(`No scan result: ${error.message}`);
  process.exitCode = 1;
}
