/**
 * Scans Routes
 * Routes for scan management
 */

const express = require('express');
const router = express.Router();
const { check, validationResult } = require('express-validator');
const { Scan, Project, Vulnerability } = require('../models');
const { authenticate, authenticateUpload } = require('../middleware/auth');
const { saveScan, deleteScan, getScans, getFindingsOfProjects, countBy, compareScans } = require('../services/findings');
const { alertAboutFindings } = require('../services/alerts');

// Fields of a vulnerability that a scanner reports
const REPORTED_FIELDS = ['ruleId', 'category', 'title', 'description', 'severity', 'location', 'line', 'column', 'snippet', 'remediation'];

/**
 * @route   POST /api/scans
 * @desc    Create a new scan. With a project token, it always goes to the project
 *          of the token, and "projectId" can be left out.
 * @access  Private, or with a project token
 */
router.post('/', [
  authenticateUpload,
  express.json({ limit: process.env.MAX_SCAN_SIZE || '50mb' }),
  // Validation
  check('projectId', 'Project ID is required').if((value, { req }) => !req.projectToken).not().isEmpty(),
  check('scannerVersion', 'Scanner version is required').not().isEmpty(),
  check('summary', 'Summary is required').not().isEmpty(),
  check('summary.totalFiles', 'Total files is required').isNumeric(),
  check('summary.filesScanned', 'Files scanned is required').isNumeric(),
  check('summary.vulnerabilitiesFound', 'Vulnerabilities found is required').isNumeric(),
  // A scan without its vulnerabilities would make everything look fixed
  check('vulnerabilities', 'Vulnerabilities must be a list')
    .if((value, { req }) => value !== undefined || Number(req.body.summary?.vulnerabilitiesFound) > 0).isArray(),
  check('vulnerabilities.*', 'Each vulnerability needs a rule, title, description, location and line')
    .custom(({ ruleId, title, description, location, line }) =>
      [ruleId, title, description, location].every(text => text && typeof text === 'string') && Number.isInteger(line)),
  check('uncheckedRules', 'Unchecked rules must be a list').optional().isArray()
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { scannerVersion, summary, vulnerabilities = [], uncheckedRules } = req.body;
  const projectId = req.body.projectId || req.projectToken.projectId;

  try {
    // Check if project exists and user is a member
    const project = await Project.findById(projectId);
    
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    const allowed = req.projectToken
      ? project._id.equals(req.projectToken.projectId)
      : project.isMember(req.user._id);
    if (!allowed) {
      return res.status(403).json({ message: 'Not authorized to add scans to this project' });
    }

    const { scan, newFindings } = await saveScan(
      { projectId, scannerVersion, summary, status: 'completed' },
      vulnerabilities.map(vulnerability => Object.fromEntries(REPORTED_FIELDS.map(field => [field, vulnerability[field]]))),
      uncheckedRules
    );

    res.status(201).json(scan);

    // The scan is saved, so a slow mail server must not hold up the scanner
    alertAboutFindings(project._id, newFindings)
      .catch(error => console.error('Alert error:', error.message));
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: error.message });
    }
    console.error('Create scan error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/scans/:id
 * @desc    Get scan by ID
 * @access  Private
 */
router.get('/:id', authenticate, async (req, res) => {
  try {
    const scan = await Scan.findById(req.params.id);
    
    if (!scan) {
      return res.status(404).json({ message: 'Scan not found' });
    }
    
    // Check if user is a project member
    const project = await Project.findById(scan.projectId);
    
    if (!project || !project.isMember(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to view this scan' });
    }
    
    res.json(scan);
  } catch (error) {
    console.error('Get scan error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   DELETE /api/scans/:id
 * @desc    Delete scan
 * @access  Private
 */
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const scan = await Scan.findById(req.params.id);
    
    if (!scan) {
      return res.status(404).json({ message: 'Scan not found' });
    }
    
    // Check if user is a project member
    const project = await Project.findById(scan.projectId);
    
    if (!project || !project.isMember(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to delete this scan' });
    }
    
    // Delete scan with its vulnerabilities
    await deleteScan(scan);
    
    res.json({ message: 'Scan deleted' });
  } catch (error) {
    console.error('Delete scan error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/scans/:id/vulnerabilities
 * @desc    Get all vulnerabilities for a scan
 * @access  Private
 */
router.get('/:id/vulnerabilities', authenticate, async (req, res) => {
  try {
    const scan = await Scan.findById(req.params.id);
    
    if (!scan) {
      return res.status(404).json({ message: 'Scan not found' });
    }
    
    // Check if user is a project member
    const project = await Project.findById(scan.projectId);
    
    if (!project || !project.isMember(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to view vulnerabilities for this scan' });
    }
    
    // Get vulnerabilities for this scan
    const vulnerabilities = await Vulnerability.find({ scanId: scan._id })
      .sort({ severity: 1, category: 1 });
    
    res.json(vulnerabilities);
  } catch (error) {
    console.error('Get scan vulnerabilities error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/scans/:id/compare?with=:otherId
 * @desc    Compare a scan with an earlier one of the same project. This is the
 *          scan right before it, unless "with" names another one.
 * @access  Private
 */
router.get('/:id/compare', authenticate, async (req, res) => {
  try {
    const scan = await Scan.findById(req.params.id);
    
    if (!scan) {
      return res.status(404).json({ message: 'Scan not found' });
    }
    
    // Check if user is a project member
    const project = await Project.findById(scan.projectId);
    
    if (!project || !project.isMember(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to view this scan' });
    }
    
    const scans = await getScans(project._id);
    const index = scans.findIndex(({ id }) => id === scan.id);
    const earlierScans = scans.slice(0, Math.max(index, 0));
    const olderScan = req.query.with
      ? earlierScans.find(({ id }) => id === req.query.with)
      : earlierScans[earlierScans.length - 1];
    
    if (req.query.with && !olderScan) {
      return res.status(404).json({ message: 'No earlier scan with this ID in the project' });
    }
    
    res.json({ scan, comparedWith: olderScan || null, ...await compareScans(project, olderScan, scan) });
  } catch (error) {
    console.error('Compare scans error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * @route   GET /api/scans/stats/overview
 * @desc    Get overview statistics for all scans
 * @access  Private
 */
router.get('/stats/overview', authenticate, async (req, res) => {
  try {
    // Get projects where user is a member
    const projects = await Project.find({
      $or: [
        { owner: req.user.id },
        { team: req.user.id }
      ]
    });
    
    const projectIds = projects.map(project => project._id);
    
    // Get scan statistics
    const scanStats = await Scan.aggregate([
      { $match: { projectId: { $in: projectIds }, status: 'completed' } },
      { $group: {
        _id: null,
        totalScans: { $sum: 1 },
        avgVulnerabilities: { $avg: '$summary.vulnerabilitiesFound' }
      }}
    ]);
    
    // Count each vulnerability once, however many scans found it
    const findings = await getFindingsOfProjects(projects);
    
    res.json({
      scanStats: {
        totalScans: scanStats.length > 0 ? scanStats[0].totalScans : 0,
        totalVulnerabilities: findings.length,
        openVulnerabilities: findings.filter(({ status }) => status === 'open').length,
        avgVulnerabilities: scanStats.length > 0 ? scanStats[0].avgVulnerabilities : 0
      },
      vulnerabilityStats: countBy(findings, 'severity'),
      categoryStats: countBy(findings, 'category').map(({ _id, count }) => ({ category: _id.split(' - ')[0], count }))
    });
  } catch (error) {
    console.error('Get scan statistics error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;