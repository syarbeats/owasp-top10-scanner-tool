# Scanner reference

## What is scanned

- Files ending in `.js`, `.jsx`, `.ts`, `.tsx`, `.html`, `.css`, `.php`, `.py`, `.java`, `.rb`, `.go`, `.c`, `.cpp`, `.cs` and `.json`. Other files, such as `.vue`, `.mjs`, `.kt`, `.yml`, `.env` and `Dockerfile`, are not read. Say so if they matter for the project.
- Few rules cover Go, C, C++, C# and CSS. A clean result there means little.
- `node_modules`, `dist`, `build`, `.git` and `*.min.js` are skipped, unless the configuration has its own `exclude` list.

With `--check-dependencies`, versions come from `package-lock.json` or `npm-shrinkwrap.json`, otherwise `package.json`, and from `requirements*.txt` and `pom.xml`. `yarn.lock` and `pnpm-lock.yaml` are not read. `unpinned` counts packages without a version to look up.

## Configuration

`--config <file>`, otherwise `~/.owasp-scanner/config.json` if it exists. It must be strict JSON: no comments and no comma after the last item. The settings that affect a scan:

```json
{
  "exclude": ["node_modules/**", "dist/**", "build/**", ".git/**", "**/*.min.js", "legacy"],
  "rules": {
    "A09:2021-001": "low",
    "A03:2021-002": "off"
  }
}
```

An `exclude` list replaces the default one. A rule accepts `"off"`, `"on"`, a severity, or an object. Custom rules are described in the scanner's README.

The default file also holds the user's dashboard login. Do not print it, and do not edit it without asking.

## Accepted findings

Only add these if the user approved the exact findings.

- **Ignore comment**, for one false positive: `// owasp-ignore-line A02:2021-001 -- cache key, not security`, or `owasp-ignore-next-line` on the line above. Always name the rule and give a reason.
- **Baseline**, for many existing findings. It accepts everything the scan currently finds, so agree on that first:

  ```bash
  node <scanner>/index.js scan <project> --offline --baseline <project>/owasp-baseline.json --update-baseline
  ```

  With `--offline`, dependency findings are not added. Pass the same project folder in later scans.

To see what others accepted, search the project for `owasp-ignore`.

## Reports for people and other tools

The script only prints JSON for you. For a report file, use the scanner's own command:

```bash
node <scanner>/index.js scan <project> --offline --output sarif --output-file results.sarif
node <scanner>/index.js scan <project> --offline --output html --output-file report.html
```

Keep `--offline`. Without it, the command looks up dependencies and also sends the results to the user's dashboard, if one is configured. Reports contain all findings, including the ones you judged false. JSON reports include the lines of code, so they may hold secrets.

`<scanner>` is the clone of the scanner: `OWASP_SCANNER_HOME` if set, otherwise three folders above this skill's real `scripts` folder. Without a clone, replace `node <scanner>/index.js` with `npx --yes github:syarbeats/owasp-top10-scanner-tool`, if the user agreed to that.

## Errors

| Message | Do this |
| --- | --- |
| `The scanner is not in ...` | The skill was copied without the scanner. Ask the user where the clone is, and set `OWASP_SCANNER_HOME` to it, or ask to use `npx` as SKILL.md describes |
| `The scanner's packages are not installed` | Ask the user, then run `npm install` in that folder |
| `Failed to load configuration file` | The JSON is not valid. Show the user the message and the file path. To scan without it, pass `--config` with a file that contains `{}`, and say that the user's settings were not used |
| `Finding changed files needs Git and a Git repository` | Scan the whole project instead, and say so |
| `Git does not know the branch or commit` | Check the name. The branch may need to be fetched |
| `Git found no shared history` | The clone is shallow. Fetch its full history |
| `require() of ES Module` | Node.js is too old. Use 20.19 or later, or 22.12 or later |
