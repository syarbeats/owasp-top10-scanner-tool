const { MD5, WEAK_HASH, write, run, runWithRules } = require('./helpers/cli');

describe('--fail-on', () => {
  beforeEach(() => write('a.js', MD5));

  test.each([
    [[], 0],
    [['--fail-on', 'critical'], 0],
    [['--fail-on', 'high'], 2],
    [['--fail-on', 'low'], 2],
    [['--fail-on', 'severe'], 1],
  ])('%j exits with %i', (args, status) => {
    expect(run(...args).status).toBe(status);
  });

  test('uses the configured severity', () => {
    expect(runWithRules({ [WEAK_HASH]: 'low' }, '--fail-on', 'high').status).toBe(0);
    expect(runWithRules({ [WEAK_HASH]: 'critical' }, '--fail-on', 'critical').status).toBe(2);
  });
});

test('a report saved to a file is not printed too', () => {
  write('a.js', MD5);
  expect(run().stdout).not.toContain('"vulnerabilities"');
});
