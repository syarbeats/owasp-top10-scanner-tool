/**
 * Ignore Comments Module
 * Finds comments that mark a finding as accepted:
 *   owasp-ignore-line [rule IDs] [-- reason]
 *   owasp-ignore-next-line [rule IDs] [-- reason]
 */

const IGNORE_COMMENT = /(?:\/\/|\/\*|<!--|#|\*)\s*owasp-ignore-(next-line|line)(?![\w-]):?(.*)/;

/**
 * Read the ignore comments in a file
 * @param {string} content - File content
 * @returns {Array<{line: number, commentLine: number, ruleIds: Array<string>}>}
 *   The line each comment applies to. No rule IDs means every rule.
 */
function findIgnoreComments(content) {
  const comments = [];
  
  content.split(/\r?\n/).forEach((text, index) => {
    const match = IGNORE_COMMENT.exec(text);
    if (!match) return;
    
    // "--" starts the reason, and is also how "-->" ends an HTML comment
    const ruleIds = match[2].split(/--|\*\//)[0].split(/[\s,]+/).filter(Boolean);
    const commentLine = index + 1;
    comments.push({
      line: match[1] === 'line' ? commentLine : commentLine + 1,
      commentLine,
      ruleIds,
    });
  });
  
  return comments;
}

/**
 * Check if a vulnerability is accepted by an ignore comment
 * @param {Object} vulnerability - Vulnerability to check
 * @param {Array<Object>} comments - Comments from findIgnoreComments
 * @returns {boolean} True if the vulnerability is ignored
 */
function isIgnored(vulnerability, comments) {
  return comments.some(({ line, ruleIds }) =>
    line === vulnerability.line && (ruleIds.length === 0 || ruleIds.includes(vulnerability.ruleId)));
}

module.exports = {
  findIgnoreComments,
  isIgnored,
};
