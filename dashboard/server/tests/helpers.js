/**
 * Test Helpers
 * Run the API against a temporary database
 */

process.env.JWT_SECRET = 'test-secret';

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { User, Project } = require('../models');

// Keep request logs out of the test output
jest.mock('morgan', () => () => (req, res, next) => next());
const app = require('../server');

let database;

async function startDatabase() {
  database = await MongoMemoryServer.create();
  await mongoose.connect(database.getUri());
}

async function stopDatabase() {
  await mongoose.disconnect();
  if (database) await database.stop();
}

let users = 0;

/** Create a user with a project, and functions that call the API as this user */
async function createProject() {
  const name = `user${++users}`;
  const user = await User.create({ username: name, email: `${name}@example.com`, password: 'test-password' });
  const project = await Project.create({ name: `Project of ${name}`, owner: user._id });
  const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET);
  const call = (method, url, body) =>
    request(app)[method](`/api${url}`).set('Authorization', `Bearer ${token}`).send(body);

  return {
    user,
    project,
    call,
    get: async url => (await call('get', url).expect(200)).body,
    scan: async (vulnerabilities, extra) =>
      (await call('post', '/scans', scanBody(project, vulnerabilities, extra)).expect(201)).body,
    setStatus: async (finding, status) =>
      (await call('put', `/vulnerabilities/${finding._id}`, { status }).expect(200)).body
  };
}

function scanBody(project, vulnerabilities, extra) {
  return {
    projectId: project.id,
    scannerVersion: '1.0.0',
    summary: { totalFiles: 10, filesScanned: 10, vulnerabilitiesFound: vulnerabilities.length },
    vulnerabilities,
    ...extra
  };
}

/** Describe a vulnerability as the scanner reports it */
function vulnerability(snippet, fields = {}) {
  const { file = 'src/app.js', line = 1, ...rest } = fields;
  return {
    ruleId: 'A03:2021-001',
    category: 'A03:2021 - Injection',
    title: 'SQL Injection',
    description: 'User input in a query.',
    severity: 'high',
    location: `${file}:${line}`,
    line,
    column: 1,
    snippet,
    remediation: 'Use parameters.',
    ...rest
  };
}

module.exports = { startDatabase, stopDatabase, createProject, scanBody, vulnerability };
