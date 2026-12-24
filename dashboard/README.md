# OWASP Top Ten Scanner Dashboard

A web-based dashboard for visualizing and tracking OWASP Top Ten vulnerabilities detected by the OWASP Scanner.

## Features

- **Project Management**: Create and manage projects for scanning
- **Scan History**: View scan history and track vulnerabilities over time
- **Vulnerability Management**: Track, assign, and update vulnerability status
- **Visualization**: Interactive charts and graphs for vulnerability analysis
- **Team Collaboration**: Invite team members to collaborate on projects
- **API Integration**: Seamless integration with the OWASP Scanner CLI tool

## Architecture

The dashboard is built using the MERN stack:

- **MongoDB**: NoSQL database for storing scan results and user data
- **Express**: Backend API server
- **React**: Frontend user interface
- **Node.js**: JavaScript runtime environment

## Getting Started

### Prerequisites

- Node.js (v14 or higher)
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
   Edit the `.env` file to set your MongoDB connection string and JWT secret.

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

The server accepts scans of up to 50 MB. Set `MAX_SCAN_SIZE` (for example `100mb`) in `server/.env` to change this.

## Dashboard Usage

### User Management

- **Registration**: Create a new account with email and password
- **Login**: Authenticate with your credentials
- **Profile**: Update your profile information

### Project Management

- **Create Project**: Create a new project for scanning
- **Project Details**: View project details and scan history
- **Team Management**: Invite team members to collaborate on projects

### Vulnerability Management

- **View Vulnerabilities**: Browse vulnerabilities by project or scan
- **See Details**: Select a finding to see its file, line and code, and how to fix it
- **Filter and Search**: Filter vulnerabilities by category, severity, or status
- **Update Status**: Mark vulnerabilities as fixed, false positive, or ignored
- **Assign Vulnerabilities**: Assign vulnerabilities to team members

### Repeated Scans

The dashboard recognises a finding when a later scan reports it again, even if the code moved to another line. It counts each finding once:

- A status that you set stays when the project is scanned again.
- A finding that the latest scan does not report any more counts as fixed. This includes findings that you accepted in a baseline or with an ignore comment, and those in files that you excluded.
- A fixed finding that comes back is open again.
- If the scanner could not check dependencies, earlier findings about them are kept.

The project page has a trend chart and the scan history. Select a scan to see what is new, fixed or still found compared with an earlier scan.

The server links scans that were saved by earlier versions of the dashboard when it starts. Statuses that were lost through a repeated scan are restored.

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

### Scans

- `GET /api/projects/:id/scans`: List all scans for a project, with the changes in each
- `POST /api/scans`: Create a new scan (used by CLI scanner)
- `GET /api/scans/:id`: Get scan details
- `GET /api/scans/:id/compare`: Compare a scan with the one before, or with `?with=<scan id>`
- `DELETE /api/scans/:id`: Delete scan

### Vulnerabilities

- `GET /api/scans/:id/vulnerabilities`: List all vulnerabilities for a scan
- `GET /api/projects/:id/vulnerabilities`: List all vulnerabilities for a project
- `PUT /api/vulnerabilities/:id`: Update vulnerability status
- `GET /api/vulnerabilities/stats`: Get vulnerability statistics

## Tests

```bash
cd server && npm test
cd ../client && npm test
```

The server tests use a temporary database. The first run downloads MongoDB for it (about 500 MB).

## License

MIT