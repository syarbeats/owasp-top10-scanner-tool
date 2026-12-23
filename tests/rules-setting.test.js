const fs = require('fs-extra');
const path = require('path');
const { MD5, WEAK_HASH, paths, write, runWithRules } = require('./helpers/cli');

const EVAL_RULE = { title: 'Use of eval', category: 'A03:2021', severity: 'low', patterns: ['^\\s*eval\\(.*\\);$'] };

describe('rules setting', () => {
  beforeEach(() => write('a.js', MD5));

  test('runs built-in rules by default', () => {
    expect(runWithRules({}).found).toEqual([`${WEAK_HASH} high 1`]);
  });

  test.each([['off'], [false], [{ enabled: false }]])('%j turns a rule off', value => {
    expect(runWithRules({ [WEAK_HASH]: value }).found).toEqual([]);
  });

  test.each([['low'], [{ severity: 'low' }]])('%j changes the severity', value => {
    expect(runWithRules({ [WEAK_HASH]: value }).found).toEqual([`${WEAK_HASH} low 1`]);
  });

  test('changes the severity of a rule with a check function', () => {
    write('package.json', '{');
    expect(runWithRules({ [WEAK_HASH]: 'off' }).found).toEqual(['A06:2021-001 medium 1']);
    expect(runWithRules({ [WEAK_HASH]: 'off', 'A06:2021-001': 'high' }).found).toEqual(['A06:2021-001 high 1']);
  });

  test('runs a custom rule line by line, also with Windows line endings', () => {
    fs.writeFileSync(path.join(paths.project, 'a.js'), 'let a;\r\n  eval(a);\r\n');
    const { findings } = runWithRules({ 'CUSTOM-1': EVAL_RULE, 'A08:2021-001': 'off' });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'CUSTOM-1', line: 2, severity: 'low', category: 'A03:2021 - Injection', description: 'Use of eval',
    });
  });

  test('a custom pattern can span lines and match empty text without hanging', () => {
    write('a.js', 'first', 'second');
    const rule = { ...EVAL_RULE, lineByLine: false };
    expect(runWithRules({ X: { ...rule, patterns: ['first\\nsecond'] } }).found).toEqual(['X low 1']);
    expect(runWithRules({ X: { ...rule, patterns: ['(?=second)'] } }).found).toEqual(['X low 2']);
  });

  test.each([
    ['an unknown rule', { 'A03:2021-999': 'off' }, 'not a built-in rule'],
    ['an unknown severity', { [WEAK_HASH]: 'severe' }, 'unknown severity'],
    ['an unsupported field', { [WEAK_HASH]: { sevrity: 'low' } }, '"sevrity"'],
    ['a list', [], '"rules" must be an object'],
    ['a missing title', { X: { ...EVAL_RULE, title: undefined } }, 'needs a "title"'],
    ['a bad pattern', { X: { ...EVAL_RULE, patterns: ['('] } }, 'invalid pattern'],
    ['a pattern that matches everything', { X: { ...EVAL_RULE, patterns: ['a*'] } }, 'matches empty text'],
    ['an unknown category', { X: { ...EVAL_RULE, category: 'Style' } }, 'unknown category'],
    ['an unknown file type', { X: { ...EVAL_RULE, fileTypes: ['js'] } }, 'unknown file type "js"'],
    ['an ID with a space', { 'my rule': EVAL_RULE }, 'invalid ID'],
  ])('rejects %s', (name, rules, message) => {
    const { status, stderr } = runWithRules(rules);
    expect(status).toBe(1);
    expect(stderr).toContain(message);
  });
});
