# Checking findings, rule by rule

Each rule is a set of text patterns. "Matches" says what the pattern really looks for, which is often wider than the rule's title. The scanner cannot see middleware, helper functions or where a value comes from, so look those up before you decide.

Contents: [Often missed](#often-missed) · [A01](#a01-broken-access-control) · [A02](#a02-cryptographic-failures) · [A03](#a03-injection) · [A04](#a04-insecure-design) · [A05](#a05-security-misconfiguration) · [A06](#a06-vulnerable-components) · [A07](#a07-authentication-failures) · [A08](#a08-integrity-failures) · [A09](#a09-logging-failures) · [A10](#a10-server-side-request-forgery)

## Often missed

Search for these yourself, as the patterns are narrow:

- **Secrets in other forms.** The secrets rule finds names such as `apiKey`, `API_KEY` and `dbPassword`, but not names such as `token` or `privateKey`, values after a type (`apiKey: string = '...'`), or API keys with `-` or `_` in the value, such as `sk_live_...`. It does not read JSON files. Search without regard to case for `key`, `secret`, `token` and `password` next to a quoted value.
- **SQL and commands built elsewhere.** The SQL rule needs the text inside a call named `db.query`, `connection.query`, `cursor.execute`, `mysql_query` or `mysqli_query`. SQL first built in a variable, joined with `+`, or run through another object, such as `pool.query`, is not found. Find how the project runs queries and commands, and read those places.
- **Records of other users.** Lookups by an ID in raw SQL, without the owner in the query, are not found by A01:2021-002.

## A01 Broken access control

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A01:2021-001 | Any Express route whose handler directly follows the path, and any `exports.x = (...) =>` | The route reads or changes private data, and no `app.use`, router or in-handler check covers it. Public routes such as login or a health check are fine | Add the project's authentication and role check to the route or router |
| A01:2021-002 | A lookup by an ID from the request, such as `findById(req.params.id)` | Nothing compares the record's owner with the signed-in user | Put the owner in the query, such as `{ _id: id, owner: req.user.id }` |
| A01:2021-003 | `Access-Control-Allow-Origin` set to `*` or to the request's origin | Private responses are readable by any site. Repeating the origin together with credentials is the worst case. `*` on public data without cookies is fine | Allow a fixed list of origins |
| A01:2021-004 | Functions named `admin...`, and every `.delete(`, `.update(`, `.create(` and similar call | An unprivileged user can reach it. Mostly noise: `map.delete()` and `hash.update()` also match | Check the role before the operation |
| A01:2021-005 | `jwt.decode(`, or decoding a token by hand | The decoded content decides who the user is. In Python, `jwt.decode(token, key, algorithms=[...])` does verify, so it is safe | Use `jwt.verify` with a fixed list of algorithms |

## A02 Cryptographic failures

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A02:2021-001 | MD5, SHA-1, RC4, DES and 3DES | Used for passwords, signatures, tokens or encryption. Cache keys, ETags and file checksums without an attacker are fine | Passwords: argon2, scrypt or bcrypt. Integrity: SHA-256 or HMAC. Encryption: AES-GCM |
| A02:2021-002 | A quoted value assigned to `password`, `apiKey`, `JWT_SECRET` and similar names, in upper or lower case | The value is a working credential. Labels, error messages, placeholders and test values are not. A default such as `process.env.X \|\| 'value'` is real if production can run without X | Read it from the environment or a secret store, and replace the leaked value |
| A02:2021-003 | RSA or DSA keys of 512 or 1024 bits, and weak curves | Nearly always | RSA of 2048 bits or more, or P-256 |
| A02:2021-004 | `Math.random()`, `rand(`, `random.choice(` and similar | The value must be hard to guess: tokens, IDs that give access, passwords, codes. Not for colours, delays, sampling or tests | `crypto.randomBytes`, `crypto.randomInt`, Python `secrets`, PHP `random_int` |
| A02:2021-005 | Any `http://` address, including localhost, and turned off certificate checks | Private data goes over HTTP to another machine, or certificate checks are off in production. XML namespaces, localhost and comments are noise | Use HTTPS. Add the internal CA instead of turning checks off |

## A03 Injection

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A03:2021-001 | A query call with the SQL text and a variable in the same call | The variable can hold user input. In Python, `execute("... %s", (value,))` is a safe parameter, while `"..." % value` is not | Parameters. For table or column names, a fixed list of allowed names |
| A03:2021-002 | A `${}` value in a Mongo filter, and `$where` with text | User input reaches it as an object, or as code in `$where` | Convert to the expected type first, and avoid `$where` |
| A03:2021-003 | A shell command built with a variable, and any `child_process.exec(` | User input is part of the command. Fixed commands are fine | `execFile` or `spawn` with a list of arguments and no shell. Also stop values starting with `-` from being read as options |
| A03:2021-004 | HTML set from a template, `dangerouslySetInnerHTML`, `[innerHTML]`, PHP `echo $_GET` | The value can hold user input and is not sanitized. Angular's `[innerHTML]` sanitizes by default | `textContent`, normal framework output, `htmlspecialchars`, or DOMPurify if HTML is needed |
| A03:2021-005 | Creating an XML parser. `DOMParser` in a browser also matches | The XML comes from outside and the parser loads external entities. Browsers do not, and neither do current versions of many libraries. Java's defaults do | Turn off DTDs and external entities. In Python, use `defusedxml` |

## A04 Insecure design

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A04:2021-001 | A `/login`, `/signin` or `/auth` route | No limit on attempts in the app, its middleware or the proxy in front of it | Limit by account and by address |
| A04:2021-002 | Every use of `req.body.x`, `req.query.x` and `req.params.x` | The value reaches something that needs it to be valid, without a check. Mostly useful as a list of places where user input enters | Validate type, length and format with the project's schema library |

## A05 Security misconfiguration

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A05:2021-001 | `user: 'root'`, `password: 'admin'` and similar | Used outside local development or tests. A username alone is not a secret, but running as `root` gives too many rights | Read from the environment, and use an account with only the needed rights |
| A05:2021-002 | Sending `err` to the client, and also logging it | The client receives the error. `console.error(err)` on a server is fine | Log the detail, and send a general message |

## A06 Vulnerable components

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A06:2021-001 | A package version with a known advisory. Only with `--check-dependencies` | The vulnerable part is used. If the description mentions "the lowest version" of a range, check which version is installed | Update to the version in the remediation. Check for breaking changes in a new major version, and ask before a large update |
| A06:2021-002 | Old jQuery, Bootstrap, Angular and Moment files in `<script>` tags | Usually, though the effect depends on use | Update the library |

## A07 Authentication failures

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A07:2021-001 | A password length compared with a small number | The minimum is below 8. `length > 0` for a required field is fine if the length is checked elsewhere | Require at least 8 characters, and allow long passwords |
| A07:2021-002 | Any function named `login`, `signIn` or `authenticate` | This is a reminder, not a bug. Mention it once, for sensitive systems | Offer a second factor |
| A07:2021-003 | Setting the user in a session, and any `cookie('name'` call | The session ID is not renewed at login, or a session cookie lacks `httpOnly`, `secure` or `sameSite` | Call `req.session.regenerate` at login, and set the cookie flags |

## A08 Integrity failures

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A08:2021-001 | `JSON.parse(`, `eval(`, `unserialize(`, `pickle.loads(`, `yaml.load(`, `readObject(` and similar | Untrusted data reaches `eval`, `pickle`, PHP `unserialize`, Java `readObject`, or `yaml.load` without a safe loader. `JSON.parse` does not run code, so it is a false positive for this rule | Use JSON or `yaml.safe_load`, and remove `eval` |
| A08:2021-002 | Any `<script>` or stylesheet from another address, even if it already has `integrity` | There is no `integrity` attribute and the file has a fixed version | Add `integrity` and `crossorigin`, or host the file yourself |
| A08:2021-003 | `fetch('https://...')` and similar with a fixed address | The response is run or installed as code. Normal API calls are fine | Check a signature or a known hash first |

## A09 Logging failures

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A09:2021-001 | Login functions and `catch` blocks without the text `log` | Failed logins or security errors leave no trace. `console.error` does not contain `log`, so it is flagged wrongly | Log the event, without passwords or tokens |
| A09:2021-002 | A log call with the word `password`, `token` or `secret` in it | The value is logged. A message such as "wrong password" is fine | Leave the value out |
| A09:2021-003 | Any `save(...)`, `create(...)`, `update(...)`, `delete(...)` | An important action by an administrator leaves no record. Mostly noise | Record who did what, and when |

## A10 Server-side request forgery

| Rule | Matches | Real when | Fix |
| --- | --- | --- | --- |
| A10:2021-001 | A request made directly to an address from user input | On a server, nearly always. The caller can reach internal services | Allow a fixed list of hosts, use only HTTPS, and block private addresses after the name is resolved and on redirects |
| A10:2021-002 | A request to an address with a variable in it | The variable can change the host, or `../` in it can change the path. Code that runs in a browser is not SSRF. A fixed host with an encoded ID is fine | `encodeURIComponent` for the variable part, and keep the host fixed |
| A10:2021-003 | The same XML parsers as A03:2021-005, and `xml2js` | Same as A03:2021-005. Report it once | Same as A03:2021-005 |
