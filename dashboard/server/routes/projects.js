/**
 * Projects Routes
 * Routes for project management
 */

const express = require('express');
const router = express.Router();
const { check, validationResult } = require('express-validator');
const { Project, ProjectToken, Scan, Vulnerability } = require('../models');
const { authenticate, isProjectMember, isProjectOwner } = require('../middleware/auth');
const { getFindings, unassignUser, countBy, getScanHistory } = require('../services/findings');
const { sendTestAlert, canSendEmail, isAllowedWebhook } = require('../services/alerts');
const { createCsv, createPdf, getFileName } = require('../services/reports');

/**
 * @route   GET /api/projects
 * @desc    Get all projects for current user
 * @access  Private
 */
router.get('/', authenticate, async (req, res) => {
  try {
    // Find projects where user is owner or team member
    const projects = await Project.find({
      $or: [
        { owner: req.user.id },
        { team: req.user.id }
      ]
    }).populate('owner team', 'username email');

    res.json(projects);
  } catch (error) {
    console.error('Get projects error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   POST /api/projects
 * @desc    Create a new project
 * @access  Private
 */
router.post('/', [
  authenticate,
  // Validation
  check('name', 'Name is required').not().isEmpty(),
  check('name', 'Name must be less than 100 characters').isLength({ max: 100 }),
  check('description', 'Description must be less than 500 characters').optional().isLength({ max: 500 })
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { name, description } = req.body;

  try {
    // Create new project
    const project = new Project({
      name,
      description,
      owner: req.user.id
    });

    // Save project to database
    await project.save();
    await project.populate('owner team', 'username email');

    res.status(201).json(project);
  } catch (error) {
    console.error('Create project error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/projects/:id
 * @desc    Get project by ID
 * @access  Private
 */
router.get('/:id', [authenticate, isProjectMember], async (req, res) => {
  try {
    // Project is already attached to req by the isProjectMember middleware
    const project = req.project;
    
    // Populate owner and team members
    await project.populate('owner', 'username email');
    await project.populate('team', 'username email');
    
    res.json(project);
  } catch (error) {
    console.error('Get project error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   PUT /api/projects/:id
 * @desc    Update project
 * @access  Private
 */
router.put('/:id', [
  authenticate,
  isProjectMember,
  // Validation
  check('name', 'Name must be less than 100 characters').optional().isLength({ max: 100 }),
  check('description', 'Description must be less than 500 characters').optional().isLength({ max: 500 })
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { name, description } = req.body;
  const updateFields = {};

  // Only add fields that were provided
  if (name) updateFields.name = name;
  if (description !== undefined) updateFields.description = description;

  try {
    // Check if user is project owner
    if (!req.project.owner.equals(req.user.id) && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Only project owner can update project details' });
    }

    // Update project
    const project = await Project.findByIdAndUpdate(
      req.params.id,
      { $set: updateFields },
      { new: true, runValidators: true }
    ).populate('owner team', 'username email');

    res.json(project);
  } catch (error) {
    console.error('Update project error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   DELETE /api/projects/:id
 * @desc    Delete project
 * @access  Private
 */
router.delete('/:id', [authenticate, isProjectMember], async (req, res) => {
  try {
    // Check if user is project owner or admin
    if (!req.project.owner.equals(req.user.id) && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Only project owner can delete project' });
    }

    // Get all scans for this project
    const scans = await Scan.find({ projectId: req.params.id });
    
    // Delete all vulnerabilities for all scans
    for (const scan of scans) {
      await Vulnerability.deleteMany({ scanId: scan._id });
    }
    
    // Delete all scans
    await Scan.deleteMany({ projectId: req.params.id });
    
    // Delete tokens
    await ProjectToken.deleteMany({ projectId: req.params.id });
    
    // Delete project
    await Project.findByIdAndDelete(req.params.id);

    res.json({ message: 'Project deleted' });
  } catch (error) {
    console.error('Delete project error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   POST /api/projects/:id/team
 * @desc    Add user to project team
 * @access  Private
 */
router.post('/:id/team', [
  authenticate,
  isProjectMember,
  // Validation
  check('email', 'Valid email is required').isEmail()
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { email } = req.body;

  try {
    // Check if user is project owner
    if (!req.project.owner.equals(req.user.id) && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Only project owner can add team members' });
    }

    // Find user by email
    const { User } = require('../models');
    const user = await User.findOne({ email });
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Check if user is already in team
    if (req.project.team.includes(user.id) || req.project.owner.equals(user.id)) {
      return res.status(400).json({ message: 'User is already a team member' });
    }

    // Add user to team
    req.project.team.push(user.id);
    await req.project.save();

    // Populate owner and team members
    await req.project.populate('owner team', 'username email');

    res.json(req.project);
  } catch (error) {
    console.error('Add team member error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   DELETE /api/projects/:id/team/:userId
 * @desc    Remove user from project team
 * @access  Private
 */
router.delete('/:id/team/:userId', [authenticate, isProjectMember], async (req, res) => {
  try {
    // Check if user is project owner
    if (!req.project.owner.equals(req.user.id) && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Only project owner can remove team members' });
    }

    // Check if user is in team
    if (!req.project.team.includes(req.params.userId)) {
      return res.status(400).json({ message: 'User is not a team member' });
    }

    // Remove user from team
    req.project.team = req.project.team.filter(
      userId => userId.toString() !== req.params.userId
    );
    
    await req.project.save();
    await unassignUser(req.project._id, req.params.userId);

    // Populate owner and team members
    await req.project.populate('owner team', 'username email');

    res.json(req.project);
  } catch (error) {
    console.error('Remove team member error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/** Describe a token without its hash */
function describeToken({ _id, name, lastCharacters, createdAt, expiresAt, lastUsedAt }) {
  return { _id, name, lastCharacters, createdAt, expiresAt, lastUsedAt };
}

/**
 * @route   GET /api/projects/:id/tokens
 * @desc    Get the tokens that builds use to upload scans, newest first
 * @access  Private (project owner)
 */
router.get('/:id/tokens', [authenticate, isProjectMember, isProjectOwner], async (req, res) => {
  try {
    const tokens = await ProjectToken.find({ projectId: req.project._id }).sort({ createdAt: -1 });
    res.json(tokens.map(describeToken));
  } catch (error) {
    console.error('Get tokens error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   POST /api/projects/:id/tokens
 * @desc    Create a token. This is the only answer that contains the token itself.
 * @access  Private (project owner)
 */
router.post('/:id/tokens', [
  authenticate,
  isProjectMember,
  isProjectOwner,
  // Validation
  check('name', 'Name must have 1 to 100 characters').isString().trim().isLength({ min: 1, max: 100 }),
  check('expiresInDays', 'Expiry must be 1 to 365 days, or null for never').optional({ values: 'null' }).isInt({ min: 1, max: 365 })
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
  }

  const { name, expiresInDays } = req.body;

  try {
    const { token, document } = await ProjectToken.issue({
      projectId: req.project._id,
      name,
      createdBy: req.user._id,
      ...(expiresInDays ? { expiresAt: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000) } : {})
    });
    res.status(201).json({ ...describeToken(document), token });
  } catch (error) {
    console.error('Create token error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   DELETE /api/projects/:id/tokens/:tokenId
 * @desc    Revoke a token
 * @access  Private (project owner)
 */
router.delete('/:id/tokens/:tokenId', [authenticate, isProjectMember, isProjectOwner], async (req, res) => {
  try {
    const { deletedCount } = await ProjectToken.deleteOne({ _id: req.params.tokenId, projectId: req.project._id });
    if (deletedCount === 0) {
      return res.status(404).json({ message: 'Token not found' });
    }
    res.json({ message: 'Token revoked' });
  } catch (error) {
    console.error('Revoke token error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/** Get the alert settings of a project. The Slack address stays on the server. */
async function getAlertSettings(projectId) {
  const { alerts } = await Project.findById(projectId).select('+alerts.slackWebhookUrl');
  return { email: alerts.email, slack: Boolean(alerts.slackWebhookUrl), emailAvailable: canSendEmail() };
}

/**
 * @route   GET /api/projects/:id/alerts
 * @desc    Get where new critical findings are reported
 * @access  Private (project owner)
 */
router.get('/:id/alerts', [authenticate, isProjectMember, isProjectOwner], async (req, res) => {
  try {
    res.json(await getAlertSettings(req.project._id));
  } catch (error) {
    console.error('Get alert settings error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   PUT /api/projects/:id/alerts
 * @desc    Turn alerts on or off. Use null for "slackWebhookUrl" to turn off Slack.
 * @access  Private (project owner)
 */
router.put('/:id/alerts', [
  authenticate,
  isProjectMember,
  isProjectOwner,
  // Validation
  check('email', 'Email must be on or off').optional().isBoolean({ strict: true }),
  check('email', 'The server has no mail settings').if((value) => value === true).custom(canSendEmail),
  check('slackWebhookUrl', 'Enter a Slack webhook address, such as https://hooks.slack.com/services/...')
    .optional({ values: 'null' }).isString().custom(isAllowedWebhook)
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    // Leave out the values, as an address can be a secret
    return res.status(400).json({ message: errors.array()[0].msg });
  }

  const { email, slackWebhookUrl } = req.body;

  try {
    await Project.updateOne({ _id: req.project._id }, {
      $set: {
        ...(email !== undefined ? { 'alerts.email': email } : {}),
        ...(slackWebhookUrl ? { 'alerts.slackWebhookUrl': slackWebhookUrl } : {})
      },
      ...(slackWebhookUrl === null ? { $unset: { 'alerts.slackWebhookUrl': 1 } } : {})
    });
    res.json(await getAlertSettings(req.project._id));
  } catch (error) {
    console.error('Update alert settings error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   POST /api/projects/:id/alerts/test
 * @desc    Send a test message through every channel that is on
 * @access  Private (project owner)
 */
router.post('/:id/alerts/test', [authenticate, isProjectMember, isProjectOwner], async (req, res) => {
  try {
    res.json(await sendTestAlert(req.project._id));
  } catch (error) {
    console.error('Test alert error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/projects/:id/report?format=pdf&status=open
 * @desc    Download the findings of a project as a PDF or CSV file. Without
 *          "status", it lists all findings.
 * @access  Private
 */
router.get('/:id/report', [
  authenticate,
  isProjectMember,
  // Validation
  check('format', 'Format must be pdf or csv').isIn(['pdf', 'csv']),
  check('status', 'Status must be open, fixed, false-positive or ignored').optional().isIn(['open', 'fixed', 'false-positive', 'ignored'])
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
  }

  const { format, status } = req.query;

  try {
    const findings = (await getFindings(req.project)).filter(finding => !status || finding.status === status);
    res.attachment(getFileName(req.project, format));
    if (format === 'csv') {
      return res.send(createCsv(findings));
    }
    const lastScan = await Scan.findOne({ projectId: req.project._id, status: 'completed' }).sort({ createdAt: -1 });
    createPdf(req.project, findings, { status, lastScanAt: lastScan?.createdAt }).pipe(res);
  } catch (error) {
    console.error('Report error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/projects/:id/scans
 * @desc    Get all scans for a project, newest first, with the changes in each
 * @access  Private
 */
router.get('/:id/scans', [authenticate, isProjectMember], async (req, res) => {
  try {
    res.json(await getScanHistory(req.project._id));
  } catch (error) {
    console.error('Get project scans error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/projects/:id/vulnerabilities
 * @desc    Get all vulnerabilities for a project
 * @access  Private
 */
router.get('/:id/vulnerabilities', [authenticate, isProjectMember], async (req, res) => {
  try {
    res.json(await getFindings(req.project));
  } catch (error) {
    console.error('Get project vulnerabilities error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/projects/:id/scans/stats
 * @desc    Get scan statistics for a project
 * @access  Private
 */
router.get('/:id/scans/stats', [authenticate, isProjectMember], async (req, res) => {
  try {
    const scans = await Scan.find({ projectId: req.params.id, status: 'completed' })
      .sort({ createdAt: -1 }).select('createdAt');
    const findings = await getFindings(req.project);
    const countStatus = status => findings.filter(finding => finding.status === status).length;

    res.json({
      scanStats: {
        totalScans: scans.length,
        lastScan: scans.length > 0 ? scans[0].createdAt : null,
        totalVulnerabilities: findings.length,
        openVulnerabilities: countStatus('open'),
        fixedVulnerabilities: countStatus('fixed'),
        falsePositives: countStatus('false-positive'),
        ignoredVulnerabilities: countStatus('ignored')
      }
    });
  } catch (error) {
    console.error('Get project scan stats error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/projects/:id/vulnerabilities/stats/by-category
 * @desc    Get vulnerability statistics by category for a project
 * @access  Private
 */
router.get('/:id/vulnerabilities/stats/by-category', [authenticate, isProjectMember], async (req, res) => {
  try {
    res.json(countBy(await getFindings(req.project), 'category'));
  } catch (error) {
    console.error('Get project vulnerability stats by category error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/projects/:id/vulnerabilities/stats/by-severity
 * @desc    Get vulnerability statistics by severity for a project
 * @access  Private
 */
router.get('/:id/vulnerabilities/stats/by-severity', [authenticate, isProjectMember], async (req, res) => {
  try {
    res.json(countBy(await getFindings(req.project), 'severity'));
  } catch (error) {
    console.error('Get project vulnerability stats by severity error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;