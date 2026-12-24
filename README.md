# OWASP Top 10 Scanner Tool

A command-line tool for scanning applications for OWASP Top Ten vulnerabilities.

## Features

- Scans projects for potential OWASP Top Ten vulnerabilities
- Supports multiple file types (JavaScript, TypeScript, HTML, CSS, PHP, Python, Java, etc.)
- Provides detailed vulnerability reports with locations and remediation suggestions
- Looks up npm, Python and Maven dependencies in the [OSV](https://osv.dev) vulnerability database
- Configurable rules and exclusion patterns
- Ignore comments and a baseline for accepted findings
- `--fail-on` to stop a CI build when a scan finds serious problems
- `--changed` to scan only the files in the current Git change
- Multiple output formats:
  - Text: Human-readable console output
  - JSON: Machine-readable format for integration
  - SARIF: For GitHub code scanning and editors such as VS Code
  - HTML: Interactive reports with:
    - Clean, modern design
    - Detailed vulnerability tables
    - Severity indicators
    - File location links
    - Responsive layout

## Installation

```bash
# Clone the repository
git clone https://github.com/syarbeats/owasp-top10-scanner-tool.git
cd owasp-top10-scanner-tool

# Install dependencies
npm install
```

Or run it without cloning. This downloads the current `main` branch from GitHub, and needs Git:

```bash
npx github:syarbeats/owasp-top10-scanner-tool scan /path/to/project
```

The scanner needs Node.js 20.19 or later, or 22.12 or later.

## Usage

### Scanning a Project

```bash
# Basic scan
node index.js scan /path/to/project

# Scan with specific output format
node index.js scan /path/to/project --output json

# Generate HTML report
node index.js scan /path/to/project --output html

# Save HTML report to file
node index.js scan /path/to/project --output html --output-file report.html

# Scan with custom configuration
node index.js scan /path/to/project --config /path/to/config.json

# Exit with code 2 if a finding is high or critical
node index.js scan /path/to/project --fail-on high

# Accept all current findings, then report only new ones
node index.js scan /path/to/project --baseline owasp-baseline.json --update-baseline
node index.js scan /path/to/project --baseline owasp-baseline.json

# Scan only files with uncommitted changes, or everything changed on this branch
node index.js scan /path/to/project --changed
node index.js scan /path/to/project --changed-since origin/main

# Save a SARIF report
node index.js scan /path/to/project --output sarif --output-file results.sarif

# Scan in offline mode (no dependency lookup, no results sent to dashboard)
node index.js scan /path/to/project --offline
```

### Initializing Configuration

```bash
# Initialize default configuration
node index.js init

# Force overwrite existing configuration
node index.js init --force
```

### Help

```bash
# Show help
node index.js --help

# Show help for a specific command
node index.js scan --help
```

## OWASP Top Ten Categories

The scanner checks for vulnerabilities in the following OWASP Top Ten 2021 categories:

1. **A01:2021 – Broken Access Control**
   - Missing access control checks
   - Insecure direct object references (IDOR)
   - Cross-origin resource sharing (CORS) misconfiguration
   - Missing function level access control
   - JWT without signature verification

2. **A02:2021 – Cryptographic Failures**
   - Weak cryptographic algorithms
   - Hardcoded secrets
   - Insufficient key length
   - Insecure random number generation
   - Missing TLS configuration

3. **A03:2021 – Injection**
   - SQL injection
   - NoSQL injection
   - Command injection
   - Cross-site scripting (XSS)
   - XML injection (XXE)

4. **A04:2021 – Insecure Design**
   - Missing rate limiting
   - Lack of input validation

5. **A05:2021 – Security Misconfiguration**
   - Default or weak credentials
   - Verbose error messages

6. **A06:2021 – Vulnerable and Outdated Components**
   - Dependencies with known vulnerabilities
   - Vulnerable JavaScript libraries

7. **A07:2021 – Identification and Authentication Failures**
   - Weak password requirements
   - Missing multi-factor authentication
   - Insecure session management

8. **A08:2021 – Software and Data Integrity Failures**
   - Insecure deserialization
   - Missing subresource integrity
   - Unsigned code or updates

9. **A09:2021 – Security Logging and Monitoring Failures**
   - Insufficient logging
   - Sensitive data in logs
   - Missing audit trails

10. **A10:2021 – Server-Side Request Forgery (SSRF)**
    - Unvalidated URL in server-side request
    - Server-side request to internal resources
    - XML/document parsers with external entity resolution

## Configuration

The scanner can be configured using a JSON configuration file. The default configuration file is located at `~/.owasp-scanner/config.json`.

Example configuration:

```json
{
  "apiUrl": "http://localhost:3000/api",
  "debug": false,
  "exclude": [
    "node_modules/**",
    "dist/**",
    "build/**",
    ".git/**",
    "**/*.min.js"
  ],
  "rules": {}
}
```

A different file can be passed with `--config`. The file must be JSON.

### Excluding folders

Every folder that matches an `exclude` entry is skipped, with everything inside it:

| Entry | Skips |
| --- | --- |
| `"legacy"`, `"legacy/"` or `"legacy/**"` | Every folder named `legacy`, at any depth |
| `"/legacy"` or `"./legacy"` | Only `legacy` in the project root |
| `"src/generated"` or `"src/generated/**"` | That folder, relative to the project root |
| `"**/api/generated"` | `api/generated` at any depth |
| `"**/*.min.js"` | Matching files at any depth |

Both `/` and `\` work as separators (write `\` as `\\` in JSON). An `exclude` list replaces the default one shown above, so keep the default entries you still need. If `exclude` is left out, the defaults apply.

### Configuring rules

The `rules` setting turns rules off, changes their severity and adds your own. Its keys are rule IDs, which every report shows next to the finding. Rules that are not listed run as usual.

```json
{
  "rules": {
    "A03:2021-002": "off",
    "A09:2021-001": "low",
    "CUSTOM-001": {
      "title": "Use of eval",
      "category": "A03:2021 - Injection",
      "severity": "high",
      "description": "eval runs text as code.",
      "remediation": "Avoid eval. Use JSON.parse for data.",
      "fileTypes": ["javascript", "typescript"],
      "patterns": ["\\beval\\s*\\("]
    }
  }
}
```

A built-in rule accepts `"off"`, `"on"`, a severity, or an object such as `{ "enabled": true, "severity": "low" }`. The severities are `critical`, `high`, `medium`, `low` and `info`.

A custom rule accepts these fields:

| Field | Required | Meaning |
| --- | --- | --- |
| `title` | Yes | Name shown in reports |
| `category` | Yes | An OWASP Top Ten 2021 category, such as `A03:2021 - Injection` or just `A03:2021` |
| `severity` | Yes | One of the severities above |
| `patterns` | Yes | JavaScript regular expressions. Write `\` as `\\` in JSON |
| `description`, `remediation` | No | Text shown in reports |
| `fileTypes` | No | `javascript`, `typescript`, `html`, `css`, `php`, `python`, `java`, `ruby`, `go`, `c`, `cpp`, `csharp`, `json`. All of them if left out |
| `lineByLine` | No | `true` by default. Set to `false` for patterns that span lines |
| `enabled` | No | `false` turns the rule off |

A mistake in `rules`, such as an unknown rule ID, stops the scan with an error.

## Accepting Findings

### Ignore comments

Mark a single false positive in the code:

```js
const cacheKey = md5(file); // owasp-ignore-line A02:2021-001 -- not used for security

// owasp-ignore-next-line A08:2021-001 -- trusted input
const data = JSON.parse(text);
```

The comment applies to the line a finding is reported on. Separate several rule IDs with commas. Without a rule ID it accepts every finding on that line. Text after `--` is the reason. The comment styles `//`, `#`, `/* */` and `<!-- -->` work. JSON files have no comments, so use a baseline for those.

### Baseline

A baseline is a file with the findings you accept, so an existing project can start with a clean report:

1. Create it with `--baseline owasp-baseline.json --update-baseline` and commit it.
2. Scan with `--baseline owasp-baseline.json`. Only findings that are not in the file are reported.
3. Run step 1 again to accept the current findings and drop the fixed ones.

Findings are matched by rule, file and the text of the line, not by line number, so moving code does not bring them back. Editing the line or renaming the file does. Always scan the same project path, because file names in the baseline are relative to it.

Accepted findings are left out of all reports and of the results sent to the dashboard. Reports show how many were left out.

## Failing a Build

`--fail-on <severity>` sets the exit code from the findings that are reported:

| Exit code | Meaning |
| --- | --- |
| `0` | No finding with that severity or higher |
| `1` | The scan could not run, for example because of a wrong path or configuration, or the dependency check could not finish |
| `2` | At least one finding with that severity or higher |

Without `--fail-on`, a completed scan always exits with `0`. A typical CI step:

```bash
node index.js scan . --baseline owasp-baseline.json --fail-on high
```

Add `--offline` if the CI machine has no internet access. Dependencies are then not checked.

## Checking Dependencies

A scan looks up the project's packages in the [OSV](https://osv.dev) database and reports each known vulnerability with the version that fixes it.

| File | Versions checked |
| --- | --- |
| `package-lock.json`, `npm-shrinkwrap.json` | The installed version of every package, including indirect ones |
| `package.json` | Used if no lock file covers it. For a range such as `^1.2.0`, the lowest version it allows |
| `requirements.txt`, `requirements-*.txt` | Versions set with `==`, and the lowest version for `~=` |
| `pom.xml` | Versions in the file, including `${properties}` and `dependencyManagement` |

Dependencies without such a version, for example `>=1.0` or a version set in another `pom.xml`, are counted but not checked. `yarn.lock` and `pnpm-lock.yaml` are not read.

The names and versions of the packages, including private ones, are sent to `api.osv.dev`. Nothing else is. To prevent it, use `--offline`, or turn off only this check with `"A06:2021-001": "off"` in the `rules` setting.

If the database cannot be reached, the scan prints a warning and reports its other findings. With `--fail-on` it then exits with `1`, so that a build does not pass unchecked.

In a baseline, each vulnerability is accepted separately, so a new one in the same package is still reported.

## Scanning Only Changed Files

- `--changed` scans staged, unstaged and new files. Files that Git ignores are left out.
- `--changed-since <ref>` also includes the commits made since the branch left `<ref>`, which suits pull requests. CI needs the full Git history for this (`fetch-depth: 0` in `actions/checkout`).

Changed files are scanned in full, as they are on disk, so findings in unchanged lines are reported too. Use a baseline to hide those. Dependencies are only checked if a dependency file changed. The results are not sent to the dashboard, because everything outside the change would look fixed.

A pre-commit hook, saved as `.git/hooks/pre-commit`:

```sh
#!/bin/sh
node /path/to/owasp-top10-scanner-tool/index.js scan . --changed --offline --fail-on high
```

## SARIF Reports

`--output sarif` creates a SARIF 2.1.0 report. File paths in it start at the root of the Git repository. To show the findings in GitHub code scanning, upload the report in a workflow:

```yaml
permissions:
  contents: read
  security-events: write
steps:
  # Check out the project and install the scanner first
  - run: node /path/to/owasp-top10-scanner-tool/index.js scan . --output sarif --output-file results.sarif
  - uses: github/codeql-action/upload-sarif@v4
    with:
      sarif_file: results.sarif
```

In VS Code, open the report with the SARIF Viewer extension.

## Using the Scanner From an AI Agent

[`skills/owasp-scan`](./skills/owasp-scan/SKILL.md) is an [Agent Skill](https://agentskills.io) that teaches an AI agent to run the scanner, check each finding in the code, and report or fix the real problems. Clone and install the scanner first, as described above, and keep the clone: the skill runs it from there.

Link the skill folder into the folder where your agent looks for skills. `~/.claude/skills` is for Claude Code, and `~/.agents/skills` for Codex and Cursor. Run this in the root of the clone:

```powershell
# Windows
New-Item -ItemType Directory -Force "$HOME\.claude\skills"
New-Item -ItemType Junction -Path "$HOME\.claude\skills\owasp-scan" -Target "$PWD\skills\owasp-scan"
```

```bash
# macOS and Linux
mkdir -p ~/.claude/skills
ln -s "$PWD/skills/owasp-scan" ~/.claude/skills/owasp-scan
```

If you copy the folder instead, set the `OWASP_SCANNER_HOME` environment variable to the clone. Without a clone, the agent can run the scanner with `npx`, after asking you.

Then ask the agent for a security scan of your project. The skill tells it to ask before it sends package names to OSV, and before it hides a finding. It never sends results to the dashboard.

### MCP Server

For agents that cannot run commands, the scanner is also an [MCP](https://modelcontextprotocol.io) server. Add it to the MCP settings of your agent:

```json
{
  "mcpServers": {
    "owasp-scanner": {
      "command": "node",
      "args": ["/path/to/owasp-top10-scanner-tool/index.js", "mcp"]
    }
  }
}
```

In Claude Code, run `claude mcp add owasp-scanner -- node /path/to/owasp-top10-scanner-tool/index.js mcp`.

| Tool | What it does |
| --- | --- |
| `scan_project` | Scans a folder. Makes no network requests |
| `scan_project_and_dependencies` | Also sends package names and versions to OSV. Do not allow this tool permanently if you want to be asked each time |
| `get_triage_guide` | Explains what each rule matches, when a finding is real, and how to fix it |

The server can scan every folder that your user account can read. It returns rule names and locations, not lines of code, changes no files, and never sends results to the dashboard.

## Dashboard Integration

The scanner can send results to a dashboard for visualization and tracking. The dashboard provides the following features:

- **Project Management**: Create and manage projects for scanning
- **Scan History**: View scan history and track vulnerabilities over time
- **Vulnerability Management**: Track, assign, and update vulnerability status
- **Visualization**: Interactive charts and graphs for vulnerability analysis
- **Team Collaboration**: Add team members and assign findings to them

### Setting Up Dashboard Integration

1. Start the dashboard:
   ```bash
   cd dashboard
   npm run install-all
   npm start
   ```

2. Initialize the CLI scanner configuration:
   ```bash
   node index.js init
   ```

3. Follow the prompts to configure the dashboard URL, login credentials, and project selection.

4. Run scans with dashboard integration:
   ```bash
   node index.js scan /path/to/project
   ```

### Sending Results From a Build

A build does not need a personal login. The project owner can create a token in the dashboard, under **Team and settings** of the project. It can only add scans to that project. Set two environment variables:

- `OWASP_SCANNER_API_URL`: address of the dashboard API, such as `https://dashboard.example.com/api`
- `OWASP_SCANNER_TOKEN`: the token

For example, in GitHub Actions, with the token saved as a repository secret:

```yaml
- run: node index.js scan /path/to/project
  env:
    OWASP_SCANNER_API_URL: https://dashboard.example.com/api
    OWASP_SCANNER_TOKEN: ${{ secrets.OWASP_SCANNER_TOKEN }}
```

If `OWASP_SCANNER_TOKEN` is set, the scanner does not read the configuration file that `init` creates. A failed upload prints a message, but does not fail the build.

For more information about the dashboard, see the [Dashboard README](./dashboard/README.md).

## Publishing to npm

`package.json` is ready for `npm publish`, which runs the tests first. Only `index.js`, `src` and `skills` are included. After that, `npx owasp-scanner` works if the package still has that name. Do not use that command before the package is published, because someone else could take the name.

## License

MIT
