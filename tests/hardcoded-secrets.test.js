const { write, run } = require('./helpers/cli');

const VALUE = 'Zx81Qw92Er73Ty64Ui55';

function secretLines(...args) {
  return run(...args).findings.filter(({ ruleId }) => ruleId === 'A02:2021-002').map(({ line }) => line);
}

test('finds a secret once, whatever the case of its name', () => {
  const names = ['api_key', 'apikey', 'apiKey', 'API_KEY', 'apiSecret', 'jwtSecret', 'JWT_SECRET',
    'SECRET_KEY', 'secretKey', 'AWS_ACCESS_KEY_ID', 'password', 'dbPassword', 'DB_PASSWORD'];
  write('a.js', ...names.map(name => `const ${name} = '${VALUE}';`));
  expect(secretLines()).toEqual(expect.arrayContaining(names.map((name, index) => index + 1)));
  expect(secretLines()).toHaveLength(names.length);
});

test('does not report secrets read from elsewhere, or empty ones', () => {
  write('a.js', 'const apiKey = process.env.API_KEY;', "const PASSWORD = '';", 'const jwtSecret = config.jwtSecret;');
  expect(secretLines()).toEqual([]);
});

test('does not report a prompt for a password', () => {
  write('a.js', "const password = await question('Password: ');", 'next();', "log('done');");
  expect(secretLines()).toEqual([]);
});

test('other rules still depend on the case', () => {
  // RC4( is a cipher, rc4( is not a pattern
  write('a.js', 'RC4(data);', 'rc4(data);');
  expect(run().found).toEqual(['A02:2021-001 high 1']);
});
