/**
 * Findings Service
 * Recognises the same vulnerability in several scans of a project.
 *
 * Every scan keeps its own copy of each vulnerability it found. Copies of the
 * same vulnerability share a fingerprint, and the newest copy holds the status
 * that the user gave it.
 */

const crypto = require('crypto');
const { Scan, Vulnerability } = require('../models');

const OLDEST_FIRST = { createdAt: 1, _id: 1 };

/**
 * Describe a vulnerability without its line number, so that it still matches
 * when code above it changes
 */
function describe({ location, ruleId, title, description, snippet }) {
  const file = location.replace(/:\d+$/, '').replace(/\\/g, '/');
  // One line can hold a package with several advisories, and it changes when
  // the package is updated. Use the package and the advisory instead.
  const [, advisory] = /osv\.dev\/vulnerability\/(\S+)/.exec(description) || [];
  const code = advisory
    ? `${title.replace(/ \S+ \([^)]*\)$/, '')} ${advisory}`
    : (snippet || '').replace(/\s+/g, ' ').trim();
  return JSON.stringify([file, ruleId, code]);
}

/**
 * Add a fingerprint to each vulnerability of one scan. Identical code in the
 * same file is numbered from top to bottom.
 * @param {Array<Object>} vulnerabilities - All vulnerabilities of the scan
 * @returns {Array<Object>} Copies with a fingerprint
 */
function addFingerprints(vulnerabilities) {
  const counts = new Map();
  return [...vulnerabilities]
    .sort((a, b) => a.line - b.line || (a.column || 0) - (b.column || 0))
    .map(vulnerability => {
      const key = describe(vulnerability);
      const number = (counts.get(key) || 0) + 1;
      counts.set(key, number);
      const fingerprint = crypto.createHash('sha256').update(`${key}#${number}`).digest('hex');
      return { ...vulnerability, fingerprint };
    });
}

/**
 * Get what a vulnerability takes over from its last copy
 * @param {Object} [last] - Newest earlier copy
 * @param {Object} [previousScanId] - Scan right before the one it was found in
 * @returns {Object} Fields to set
 */
function takeOver(last, previousScanId) {
  if (!last) return {};
  // It was gone for a while and came back, so it is not fixed any more
  const cameBack = last.status === 'fixed' && !last.scanId.equals(previousScanId);
  return {
    status: cameBack ? 'open' : last.status,
    firstFoundAt: last.firstFoundAt || last.createdAt,
    ...(last.assignedTo ? { assignedTo: last.assignedTo } : {})
  };
}

/** Get the completed scans of a project, oldest first */
function getScans(projectId) {
  return Scan.find({ projectId, status: 'completed' }).sort(OLDEST_FIRST);
}

/** Get the newest copy of each vulnerability in these scans, or of one with this fingerprint */
async function getNewestCopies(scanIds, fingerprint) {
  const newest = await Vulnerability.aggregate([
    { $match: { scanId: { $in: scanIds }, ...(fingerprint ? { fingerprint } : {}) } },
    { $project: { fingerprint: 1, createdAt: 1 } },
    { $sort: OLDEST_FIRST },
    { $group: { _id: '$fingerprint', id: { $last: '$_id' } } }
  ]).allowDiskUse(true);
  return Vulnerability.find({ _id: { $in: newest.map(({ id }) => id) } }).lean();
}

/** Count vulnerabilities by short category code, such as "A01:2021" */
function countCategories(vulnerabilities) {
  const counts = {};
  for (const { category } of vulnerabilities) {
    const code = category.split(' - ')[0];
    counts[code] = (counts[code] || 0) + 1;
  }
  return counts;
}

/**
 * Save a scan and link its vulnerabilities to the ones found before
 * @param {Object} scanData - Fields of the scan
 * @param {Array<Object>} vulnerabilities - Vulnerabilities the scan found
 * @param {Array<string>} [uncheckedRules] - Rules that the scan could not check.
 *   What they found before is kept, as it would look fixed otherwise.
 * @returns {Promise<Object>} The saved "scan", and "newFindings" with the open
 *   vulnerabilities that the scan before did not find
 */
async function saveScan(scanData, vulnerabilities, uncheckedRules = []) {
  const scan = new Scan(scanData);
  const earlierIds = (await getScans(scan.projectId).select('_id').lean()).map(({ _id }) => _id);
  const previousScanId = earlierIds[earlierIds.length - 1];
  const known = new Map((await getNewestCopies(earlierIds)).map(copy => [copy.fingerprint, copy]));

  const rows = addFingerprints(vulnerabilities).map(vulnerability => ({
    ...vulnerability,
    ...takeOver(known.get(vulnerability.fingerprint), previousScanId),
    scanId: scan._id
  }));

  const newFindings = rows.filter(({ fingerprint, status = 'open' }) =>
    status === 'open' && !known.get(fingerprint)?.scanId.equals(previousScanId));

  const found = new Set(rows.map(row => row.fingerprint));
  for (const copy of known.values()) {
    if (copy.scanId.equals(previousScanId) && uncheckedRules.includes(copy.ruleId) && !found.has(copy.fingerprint)) {
      const { _id, __v, createdAt, updatedAt, ...fields } = copy;
      rows.push({ ...fields, firstFoundAt: copy.firstFoundAt || createdAt, scanId: scan._id });
    }
  }

  scan.summary.categories = countCategories(rows);
  scan.summary.vulnerabilitiesFound = rows.length;

  // Save the scan last. Without its vulnerabilities, everything would look fixed.
  try {
    await scan.validate();
    await Vulnerability.insertMany(rows);
    await scan.save();
    return { scan, newFindings };
  } catch (error) {
    await Vulnerability.deleteMany({ scanId: scan._id });
    throw error;
  }
}

/**
 * Delete a scan. Statuses that were set on its vulnerabilities move to the
 * copies in earlier scans.
 */
async function deleteScan(scan) {
  const scanIds = (await getScans(scan.projectId).select('_id').lean()).map(({ _id }) => _id);
  const newest = await getNewestCopies(scanIds);
  const earlier = await getNewestCopies(scanIds.filter(id => !id.equals(scan._id)));
  const earlierCopies = new Map(earlier.map(copy => [copy.fingerprint, copy]));

  const updates = newest
    .filter(copy => copy.scanId.equals(scan._id) && earlierCopies.has(copy.fingerprint))
    .map(({ fingerprint, status, assignedTo }) => ({
      updateOne: {
        filter: { _id: earlierCopies.get(fingerprint)._id },
        update: { $set: { status, ...(assignedTo ? { assignedTo } : {}) }, ...(assignedTo ? {} : { $unset: { assignedTo: 1 } }) }
      }
    }));
  if (updates.length > 0) await Vulnerability.bulkWrite(updates);

  await Scan.deleteOne({ _id: scan._id });
  await Vulnerability.deleteMany({ scanId: scan._id });
}

/**
 * Get every vulnerability of a project once, with its current state
 * @param {Object} project - Project
 * @param {string} [fingerprint] - Only get the vulnerability with this fingerprint
 * @returns {Promise<Array<Object>>} Vulnerabilities. "detected" tells if the
 *   latest scan found it. One that is not found any more counts as fixed.
 */
async function getFindings(project, fingerprint) {
  const scans = await getScans(project._id).select('createdAt').lean();
  if (scans.length === 0) return [];
  const latest = scans[scans.length - 1];
  const scanDates = new Map(scans.map(scan => [String(scan._id), scan.createdAt]));

  const copies = await getNewestCopies(scans.map(({ _id }) => _id), fingerprint);
  await Vulnerability.populate(copies, { path: 'assignedTo', select: 'username email' });

  return copies.map(copy => {
    const detected = copy.scanId.equals(latest._id);
    return {
      ...copy,
      status: !detected && copy.status === 'open' ? 'fixed' : copy.status,
      detected,
      firstFoundAt: copy.firstFoundAt || copy.createdAt,
      lastFoundAt: scanDates.get(String(copy.scanId)),
      projectId: project._id,
      projectName: project.name
    };
  });
}

/** Take a user's name off all vulnerabilities of a project */
async function unassignUser(projectId, userId) {
  const scanIds = await Scan.distinct('_id', { projectId });
  await Vulnerability.updateMany({ scanId: { $in: scanIds }, assignedTo: userId }, { $unset: { assignedTo: 1 } });
}

/** Get the findings of several projects in one list */
async function getFindingsOfProjects(projects) {
  return (await Promise.all(projects.map(project => getFindings(project)))).flat();
}

/**
 * Count findings by the value of a field
 * @param {Array<Object>} findings - Findings from getFindings
 * @param {string} field - "category" or "severity"
 * @returns {Array<Object>} One entry for each value, with counts by status and severity
 */
function countBy(findings, field) {
  const groups = new Map();
  for (const finding of findings) {
    const key = finding[field];
    if (!groups.has(key)) {
      groups.set(key, {
        _id: key, count: 0,
        open: 0, fixed: 0, falsePositive: 0, ignored: 0,
        critical: 0, high: 0, medium: 0, low: 0, info: 0
      });
    }
    const group = groups.get(key);
    group.count++;
    group[finding.status === 'false-positive' ? 'falsePositive' : finding.status]++;
    // In a group for one severity, this repeats the count
    group[finding.severity]++;
  }
  return [...groups.values()].sort((a, b) => (a._id < b._id ? -1 : 1));
}

/**
 * Sort the vulnerabilities of two scans into new, fixed and still found
 * @param {Array<Object>} before - Vulnerabilities of the older scan
 * @param {Array<Object>} after - Vulnerabilities of the newer scan
 */
function compare(before, after) {
  const [inBefore, inAfter] = [before, after].map(list => new Set(list.map(({ fingerprint }) => fingerprint)));
  return {
    added: after.filter(({ fingerprint }) => !inBefore.has(fingerprint)),
    fixed: before.filter(({ fingerprint }) => !inAfter.has(fingerprint)),
    remaining: after.filter(({ fingerprint }) => inBefore.has(fingerprint))
  };
}

/**
 * Compare two scans of a project
 * @param {Object} project - Project
 * @param {Object} [olderScan] - Scan to compare with. Without it, everything is new.
 * @param {Object} newerScan - Scan to look at
 * @returns {Promise<Object>} Findings with their current state, and the code as the scan saw it
 */
async function compareScans(project, olderScan, newerScan) {
  const getRows = scan => Vulnerability.find({ scanId: scan._id }).lean();
  const [before, after, findings] = await Promise.all([
    olderScan ? getRows(olderScan) : [], getRows(newerScan), getFindings(project)
  ]);
  const current = new Map(findings.map(finding => [finding.fingerprint, finding]));
  const describeRow = ({ fingerprint, location, line, column, snippet }) =>
    ({ ...current.get(fingerprint), location, line, column, snippet });

  const { added, fixed, remaining } = compare(before, after);
  return {
    added: added.map(describeRow),
    fixed: fixed.map(describeRow),
    remaining: remaining.map(describeRow)
  };
}

/**
 * Get the scans of a project, newest first, with what changed in each
 * @returns {Promise<Array<Object>>} Scans with "changes" since the scan before,
 *   and "open" with the number of open vulnerabilities by severity
 */
async function getScanHistory(projectId) {
  const scans = await getScans(projectId).lean();
  const rows = await Vulnerability.find({ scanId: { $in: scans.map(({ _id }) => _id) } })
    .select('scanId fingerprint severity status').lean();
  const rowsByScan = new Map(scans.map(({ _id }) => [String(_id), []]));
  rows.forEach(row => rowsByScan.get(String(row.scanId)).push(row));

  return scans.map((scan, index) => {
    const after = rowsByScan.get(String(scan._id));
    const before = index > 0 ? rowsByScan.get(String(scans[index - 1]._id)) : [];
    const { added, fixed, remaining } = compare(before, after);
    const open = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    after.filter(({ status }) => status === 'open').forEach(({ severity }) => open[severity]++);
    return {
      ...scan,
      changes: { added: added.length, fixed: fixed.length, remaining: remaining.length },
      open
    };
  }).reverse();
}

/**
 * Prepare data that was saved before vulnerabilities had fingerprints. Statuses
 * that a later scan reset to "open" are restored. Safe to run on every start.
 */
async function upgradeStoredScans() {
  const scanIdsWithRows = new Set((await Vulnerability.distinct('scanId')).map(String));
  const scans = await Scan.find({ status: 'completed', 'summary.vulnerabilitiesFound': { $gt: 0 } }).select('_id').lean();
  // Saving or deleting these failed halfway, so they do not show what the project had
  const incomplete = scans.filter(({ _id }) => !scanIdsWithRows.has(String(_id))).map(({ _id }) => _id);
  if (incomplete.length > 0) {
    await Scan.updateMany({ _id: { $in: incomplete } }, { $set: { status: 'failed' } });
  }

  const outdated = await Vulnerability.distinct('scanId', { fingerprint: { $exists: false } });
  const projectIds = await Scan.distinct('projectId', { _id: { $in: outdated } });
  for (const projectId of projectIds) {
    await upgradeProject(projectId, new Set(outdated.map(String)));
  }
  return projectIds.length;
}

async function upgradeProject(projectId, outdatedScanIds) {
  const known = new Map();
  let previousScanId;

  for (const scan of await getScans(projectId)) {
    let rows = await Vulnerability.find({ scanId: scan._id }).lean();
    if (outdatedScanIds.has(String(scan._id))) {
      rows = addFingerprints(rows).map(row => {
        const { status, ...rest } = takeOver(known.get(row.fingerprint), previousScanId);
        // "open" is what a new scan always set. Another status is the user's own.
        return { firstFoundAt: row.createdAt, ...rest, ...row, status: row.status === 'open' && status ? status : row.status };
      });
      await Vulnerability.bulkWrite(rows.map(({ _id, fingerprint, firstFoundAt, status, assignedTo }) => ({
        updateOne: {
          filter: { _id },
          update: { $set: { fingerprint, firstFoundAt, status, ...(assignedTo ? { assignedTo } : {}) } }
        }
      })));
      scan.summary.categories = countCategories(rows);
      await scan.save();
    }
    rows.forEach(row => known.set(row.fingerprint, row));
    previousScanId = scan._id;
  }
}

module.exports = {
  saveScan,
  deleteScan,
  getScans,
  getFindings,
  getFindingsOfProjects,
  unassignUser,
  countBy,
  compareScans,
  getScanHistory,
  upgradeStoredScans
};
