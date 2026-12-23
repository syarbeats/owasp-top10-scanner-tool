const { MD5, WEAK_HASH, write, run } = require('./helpers/cli');

describe('ignore comments', () => {
  test.each([
    ['same line', [`${MD5} // owasp-ignore-line`]],
    ['same line with rule', [`${MD5} // owasp-ignore-line ${WEAK_HASH}`]],
    ['next line', ['// owasp-ignore-next-line', MD5]],
    ['reason', [`// owasp-ignore-next-line ${WEAK_HASH} -- only a cache key`, MD5]],
    ['several rules', [`/* owasp-ignore-next-line: A08:2021-001, ${WEAK_HASH} */`, MD5]],
    ['hash comment', [`# owasp-ignore-next-line ${WEAK_HASH}`, MD5]],
    ['HTML comment', [`<!-- owasp-ignore-next-line ${WEAK_HASH} -->`, MD5]],
  ])('%s', (name, lines) => {
    write('a.js', ...lines);
    const { found, summary, stderr } = run('--fail-on', 'info');
    expect(found).toEqual([]);
    expect(summary.ignoredByComment).toBe(1);
    expect(stderr).not.toContain('unknown rule');
  });

  test.each([
    ['another rule', ['// owasp-ignore-next-line A08:2021-001', MD5]],
    ['another line', ['// owasp-ignore-next-line', '', MD5]],
    ['no comment', [`const text = 'owasp-ignore-line'; ${MD5}`]],
  ])('does not apply to %s', (name, lines) => {
    write('a.js', ...lines);
    expect(run().found).toHaveLength(1);
  });

  test('warns about an unknown rule and keeps the finding', () => {
    write('a.js', `${MD5} // owasp-ignore-line safe`);
    const { found, stderr } = run();
    expect(found).toHaveLength(1);
    expect(stderr).toContain('a.js:1: ignore comment names an unknown rule "safe"');
  });
});
