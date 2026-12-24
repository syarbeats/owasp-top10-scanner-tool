# OWASP Top Ten Scanner Dashboard

A web-based dashboard for visualizing and tracking OWASP Top Ten vulnerabilities detected by the OWASP Scanner.

## Features

- **Project Management**: Create and manage projects for scanning
- **Scan History**: View scan history and track vulnerabilities over time
- **Vulnerability Management**: Track, assign, and update vulnerability status
- **Visualization**: Interactive charts and graphs for vulnerability analysis
- **Team Collaboration**: Add team members to projects and assign findings to them
- **Reports**: Download the findings of a project as PDF or CSV
- **CI Tokens**: Upload scans from a build without a personal login
- **Alerts**: Get an email or Slack message about new critical findings
- **API Integration**: Seamless integration with the OWASP Scanner CLI tool

## Architecture

The dashboard is built using the MERN stack:

- **MongoDB**: NoSQL database for storing scan results and user data
- **Express**: Backend API server
- **React**: Frontend user interface
- **Node.js**: JavaScript runtime environment

## Getting Started

### Prerequisites

- Node.js (v20 or higher)
- MongoDB (v4.4 or higher)
- OWASP Scanner CLI tool

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/syarbeats/owasp-top10-scanner-tool.git
   cd owasp-top10-scanner-tool/dashboard
   ```

2. Install dependencies:
   ```bash
   npm run install-all
   ```

3. Configure environment variables:
   ```bash
   cp server/.env.example server/.env
   ```
   Edit the `.env` file to set your MongoDB connection string and JWT secret. The other settings are optional.

4. Start the development server:
   ```bash
   npm start
   ```

5. Access the dashboard at http://localhost:3000

### CLI Integration

To integrate the CLI scanner with the dashboard:

1. Run the scanner with the `init` command to set up the dashboard connection:
   ```bash
   owasp-scanner init
   ```

2. Follow the prompts to configure the dashboard URL, login credentials, and project selection.

3. Run scans with dashboard integration:
   ```bash
   owasp-scanner scan /path/to/project
   ```

In a build, use a [CI token](#ci-tokens) instead of steps 1 and 2.

The server accepts scans of up to 50 MB. Set `MAX_SCAN_SIZE` (for example `100mb`) in `server/.env` to change this.

## Dashboard Usage

### User Management

- **Registration**: Create a new account with email and password
- **Login**: Authenticate with your credentials
- **Profile**: Update your profile information

### Project Management

- **Create Project**: Create a new project for scanning
- **Project Details**: View project details and scan history
- **Team Management**: Add people who have an account, by email, under **Team and Settings** of the project. Only the owner can change the team.

### Vulnerability Management

- **View Vulnerabilities**: Browse vulnerabilities by project or scan
- **See Details**: Select a finding to see its file, line and code, and how to fix it
- **Filter and Search**: Filter vulnerabilities by category, severity, or status
- **Update Status**: Mark vulnerabilities as fixed, false positive, or ignored
- **Assign Vulnerabilities**: Open a finding to assign it to a team member. Use the "Assigned to" filter to see your own.

### Repeated Scans

The dashboard recognises a finding when a later scan reports it again, even if the code moved to another line. It counts each finding once:

- A status that you set stays when the project is scanned again.
- A finding that the latest scan does not report any more counts as fixed. This includes findings that you accepted in a baseline or with an ignore comment, and those in files that you excluded.
- A fixed finding that comes back is open again.
- If the scanner could not check dependencies, earlier findings about them are kept.

The project page has a trend chart and the scan history. Select a scan to see what is new, fixed or still found compared with an earlier scan.

The server links scans that were saved by earlier versions of the dashboard when it starts. Statuses that were lost through a repeated scan are restored.

### Reports

The **Reports** page downloads the findings of a project as a PDF, or as a CSV file for a spreadsheet. Dates are in UTC. The PDF shows letters outside Western European alphabets as `?`; the CSV file keeps them. Reports contain lines of code, which can include passwords that the scanner found.

### CI Tokens

The project owner creates tokens under **Team and Settings**. A token can only add scans to its project. The dashboard shows it once and stores only a hash. Set it in the build as `OWASP_SCANNER_TOKEN`, and the address of the API as `OWASP_SCANNER_API_URL`. The [scanner guide](../README.md#sending-results-from-a-build) has an example.

### Alerts

The project owner turns alerts on under **Team and Settings**. They are off at first. When a scan finds critical problems that the scan before did not find, the dashboard sends one message with their titles and places, but without code.

- **Slack**: Create an [incoming webhook](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/) and enter its address. For a service with compatible webhooks, add its origin to `SLACK_WEBHOOK_ORIGINS` in `server/.env`.
- **Email**: Set `SMTP_HOST` and `ALERT_FROM` in `server/.env`, and the other `SMTP_` settings that your mail server needs. Messages go to the owner and all team members.

Set `DASHBOARD_URL` to the address of the dashboard, so that links in messages work for everyone. If a message cannot be sent, the reason is in the server log. **Send a test message** shows it as well.

### Visualization

- **Dashboard Overview**: View summary statistics and trends
- **Category Distribution**: Analyze vulnerabilities by OWASP Top Ten category
- **Severity Distribution**: Analyze vulnerabilities by severity level
- **Trend Analysis**: Track vulnerability trends over time

## API Documentation

The dashboard provides a RESTful API for integration with the CLI scanner and other tools.

### Authentication

- `POST /api/auth/register`: Register a new user
- `POST /api/auth/login`: Login and get JWT token
- `GET /api/auth/profile`: Get current user profile

### Projects

- `GET /api/projects`: List all projects for current user
- `POST /api/projects`: Create a new project
- `GET /api/projects/:id`: Get project details
- `PUT /api/projects/:id`: Update project
- `DELETE /api/projects/:id`: Delete project
- `POST /api/projects/:id/team`: Add user to project team
- `DELETE /api/projects/:id/team/:userId`: Remove user from project team
- `GET /api/projects/:id/report?format=pdf`: Download a report (`pdf` or `csv`), optionally with `&status=open`
- `GET`, `POST /api/projects/:id/tokens`: List or create CI tokens
- `DELETE /api/projects/:id/tokens/:tokenId`: Revoke a CI token
- `GET`, `PUT /api/projects/:id/alerts`: Get or change alert settings
- `POST /api/projects/:id/alerts/test`: Send a test message

### Scans

- `GET /api/projects/:id/scans`: List all scans for a project, with the changes in each
- `POST /api/scans`: Create a new scan (used by CLI scanner, also with a CI token)
- `GET /api/scans/:id`: Get scan details
- `GET /api/scans/:id/compare`: Compare a scan with the one before, or with `?with=<scan id>`
- `DELETE /api/scans/:id`: Delete scan

### Vulnerabilities

- `GET /api/scans/:id/vulnerabilities`: List all vulnerabilities for a scan
- `GET /api/projects/:id/vulnerabilities`: List all vulnerabilities for a project
- `PUT /api/vulnerabilities/:id`: Update `status` or `assignedTo`
- `GET /api/vulnerabilities/stats`: Get vulnerability statistics

## Tests

```bash
cd server && npm test
cd ../client && npm test
```

The server tests use a temporary database. The first run downloads MongoDB for it (about 500 MB).

## License

MIT