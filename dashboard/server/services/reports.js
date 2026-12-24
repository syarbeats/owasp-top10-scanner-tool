/**
 * Reports Service
 * Creates a CSV or PDF file with the findings of a project
 */

const PDFDocument = require('pdfkit');

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
const STATUS_NAMES = { open: 'Open', fixed: 'Fixed', 'false-positive': 'False positive', ignored: 'Ignored' };

const getFile = ({ location }) => location.replace(/:\d+$/, '');
const getAssignee = ({ assignedTo }) => assignedTo?.username || '';
const formatDate = date => new Date(date).toISOString().slice(0, 10);
const bySeverity = (a, b) =>
  SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
  a.category.localeCompare(b.category) || a.location.localeCompare(b.location);

const CSV_COLUMNS = {
  Severity: ({ severity }) => severity,
  Status: ({ status }) => STATUS_NAMES[status],
  Finding: ({ title }) => title,
  Category: ({ category }) => category,
  File: getFile,
  Line: ({ line }) => line,
  'Assigned to': getAssignee,
  'First found': ({ firstFoundAt }) => formatDate(firstFoundAt),
  'Last found': ({ lastFoundAt }) => formatDate(lastFoundAt),
  Rule: ({ ruleId }) => ruleId,
  Problem: ({ description }) => description,
  'How to fix it': ({ remediation }) => remediation || '',
  Code: ({ snippet }) => snippet || ''
};

function toCsvCell(value) {
  let text = String(value);
  // Scanned code can start with these. A spreadsheet would run it as a formula.
  if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** @returns {string} CSV text with one row for each finding */
function createCsv(findings) {
  const rows = [
    Object.keys(CSV_COLUMNS),
    ...[...findings].sort(bySeverity).map(finding => Object.values(CSV_COLUMNS).map(getValue => getValue(finding)))
  ];
  // Excel needs the mark at the start to read the file as UTF-8
  return `\uFEFF${rows.map(row => row.map(toCsvCell).join(',')).join('\r\n')}\r\n`;
}

const COLORS = { critical: '#7B1FA2', high: '#C62828', medium: '#B45309', low: '#1565C0', info: '#00796B' };
const MAX_CODE_LENGTH = 600;

// The fonts that every PDF reader has only cover Western European letters
const toPdfText = text => String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
  .replace(/[^\n\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g, '?');

/**
 * Create a PDF report
 * @param {Object} project - Project
 * @param {Array<Object>} findings - Findings to list
 * @param {Object} details - "status" that all findings have, if they were chosen by it, and "lastScanAt" if there is a scan
 * @returns {PDFDocument} Stream with the file
 */
function createPdf(project, findings, { status, lastScanAt }) {
  const doc = new PDFDocument({
    size: 'A4', margin: 50, bufferPages: true,
    info: { Title: `Security report: ${project.name}` }
  });
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const write = (text, { font = 'Helvetica', size = 10, color = '#212121', ...options } = {}) =>
    doc.font(font).fontSize(size).fillColor(color).text(toPdfText(text), left, doc.y, { width, ...options });

  write('Security report', { size: 11, color: '#616161' });
  write(project.name, { font: 'Helvetica-Bold', size: 22 });
  doc.moveDown(0.5);
  write(`Created on ${formatDate(new Date())}. ${lastScanAt ? `Last scan on ${formatDate(lastScanAt)}.` : 'Not scanned yet.'}`);
  write(`${status ? STATUS_NAMES[status] : 'All'} findings: ${findings.length}`);
  doc.moveDown();

  const countOf = severity => findings.filter(finding => finding.severity === severity).length;
  const boxWidth = width / SEVERITIES.length;
  const top = doc.y;
  SEVERITIES.forEach((severity, index) => {
    const x = left + index * boxWidth;
    doc.font('Helvetica-Bold').fontSize(20).fillColor(COLORS[severity]).text(countOf(severity), x, top, { width: boxWidth });
    doc.font('Helvetica').fontSize(10).fillColor('#616161').text(severity[0].toUpperCase() + severity.slice(1), x, top + 24, { width: boxWidth });
  });
  doc.y = top + 50;

  for (const finding of [...findings].sort(bySeverity)) {
    // Keep the heading together with the start of the text
    if (doc.y > bottom() - 110) doc.addPage();
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.5).strokeColor('#BDBDBD').stroke();
    doc.moveDown(0.8);

    const assignee = getAssignee(finding);
    write(`${finding.severity.toUpperCase()}  |  ${STATUS_NAMES[finding.status]}${assignee ? `  |  Assigned to ${assignee}` : ''}`,
      { font: 'Helvetica-Bold', size: 9, color: COLORS[finding.severity] });
    write(finding.title, { font: 'Helvetica-Bold', size: 12 });
    write(`${getFile(finding)}, line ${finding.line}`, { color: '#616161' });
    write(`${finding.category}. First found on ${formatDate(finding.firstFoundAt)}.`, { color: '#616161' });
    doc.moveDown(0.5);

    if (finding.snippet) {
      const code = finding.snippet.length > MAX_CODE_LENGTH ? `${finding.snippet.slice(0, MAX_CODE_LENGTH)}...` : finding.snippet;
      write(code, { font: 'Courier', size: 9 });
      doc.moveDown(0.5);
    }
    write(finding.description);
    if (finding.remediation) {
      doc.moveDown(0.5);
      write('How to fix it', { font: 'Helvetica-Bold' });
      write(finding.remediation);
    }
    doc.moveDown();
  }

  const { count } = doc.bufferedPageRange();
  for (let page = 0; page < count; page++) {
    doc.switchToPage(page);
    // Text below the margin would start a new page
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#616161')
      .text(`Page ${page + 1} of ${count}`, left, doc.page.height - 35, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return doc;
}

/** Get a file name such as "security-report-my-shop-2026-01-31.pdf" */
function getFileName(project, extension) {
  const name = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `security-report-${name || project.id}-${formatDate(new Date())}.${extension}`;
}

module.exports = { createCsv, createPdf, getFileName };
