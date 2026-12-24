/**
 * Alerts Service
 * Tells a project's team by email or Slack about new critical findings.
 * Both are off until the project owner turns them on.
 */

const axios = require('axios');
const nodemailer = require('nodemailer');
const { Project, User } = require('../models');

const TIMEOUT = 10000;
// A first scan can find hundreds
const MAX_LISTED = 10;

const withoutSlash = url => url.trim().replace(/\/+$/, '');

function dashboardUrl() {
  return withoutSlash(process.env.DASHBOARD_URL || 'http://localhost:3000');
}

/** Email needs a mail server, which only the administrator of the dashboard can set */
function canSendEmail() {
  return Boolean(process.env.SMTP_HOST && process.env.ALERT_FROM);
}

/**
 * Check a webhook address. The server sends requests to it, so users must not
 * be able to point it at other machines in the server's network.
 */
function isAllowedWebhook(url) {
  const allowed = (process.env.SLACK_WEBHOOK_ORIGINS || 'https://hooks.slack.com').split(',').map(withoutSlash);
  try {
    return allowed.includes(new URL(url).origin);
  } catch {
    return false;
  }
}

async function sendEmail(project, { subject, lines, link }) {
  if (!canSendEmail()) throw new Error('The server has no mail settings');
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, ALERT_FROM } = process.env;
  const members = await User.find({ _id: { $in: [project.owner, ...project.team] } }).select('email').lean();

  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: SMTP_SECURE === 'true',
    ...(SMTP_USER ? { auth: { user: SMTP_USER, pass: SMTP_PASS } } : {}),
    connectionTimeout: TIMEOUT,
    greetingTimeout: TIMEOUT,
    socketTimeout: TIMEOUT
  });
  try {
    await transport.sendMail({
      from: ALERT_FROM,
      to: members.map(({ email }) => email),
      subject,
      text: [subject, '', ...lines, '', link].join('\n')
    });
  } finally {
    transport.close();
  }
}

// Slack reads these characters as links and mentions
const escapeSlack = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function sendSlack(webhookUrl, { subject, lines, link }) {
  if (!isAllowedWebhook(webhookUrl)) throw new Error('This webhook address is not allowed');
  const text = [`*${escapeSlack(subject)}*`, ...lines.map(escapeSlack), `<${link}|Open the dashboard>`].join('\n');
  try {
    await axios.post(webhookUrl, { text }, { timeout: TIMEOUT, maxRedirects: 0 });
  } catch (error) {
    // The original error holds the address, which is a secret
    throw new Error(error.response ? `Slack answered with status ${error.response.status}` : `Could not reach Slack (${error.code})`);
  }
}

/**
 * Send a message through every channel that is on for a project
 * @returns {Promise<Array<Object>>} For each channel its name, and "error" if it failed
 */
async function send(projectId, createMessage) {
  const project = await Project.findById(projectId).select('+alerts.slackWebhookUrl');
  if (!project) return [];
  const { email, slackWebhookUrl } = project.alerts;
  const message = createMessage(project);

  const channels = [
    ...(email ? [{ channel: 'email', sending: sendEmail(project, message) }] : []),
    ...(slackWebhookUrl ? [{ channel: 'slack', sending: sendSlack(slackWebhookUrl, message) }] : [])
  ];
  return Promise.all(channels.map(({ channel, sending }) => sending.then(
    () => ({ channel }),
    error => {
      console.error(`Could not send the ${channel} alert of project ${projectId}: ${error.message}`);
      return { channel, error: error.message };
    }
  )));
}

/**
 * Tell the team about the critical ones among new findings
 * @param {Object} projectId - Project that was scanned
 * @param {Array<Object>} newFindings - Open findings that the scan before did not have
 */
async function alertAboutFindings(projectId, newFindings) {
  const critical = newFindings.filter(({ severity }) => severity === 'critical');
  if (critical.length === 0) return [];

  return send(projectId, project => ({
    subject: `${critical.length} new critical finding${critical.length === 1 ? '' : 's'} in ${project.name}`,
    // Leave out the code, as it can hold passwords
    lines: [
      ...critical.slice(0, MAX_LISTED).map(({ title, location }) => `- ${title} (${location})`),
      ...(critical.length > MAX_LISTED ? [`...and ${critical.length - MAX_LISTED} more`] : [])
    ],
    link: `${dashboardUrl()}/vulnerabilities/project/${projectId}`
  }));
}

/** Send a message that shows if the alert settings of a project work */
function sendTestAlert(projectId) {
  return send(projectId, project => ({
    subject: `Test alert for ${project.name}`,
    lines: ['Alerts work. You will get a message like this when a scan finds something new and critical.'],
    link: `${dashboardUrl()}/projects/${projectId}/settings`
  }));
}

module.exports = { alertAboutFindings, sendTestAlert, canSendEmail, isAllowedWebhook };
