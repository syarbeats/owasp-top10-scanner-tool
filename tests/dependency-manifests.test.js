const { isManifest, parseManifest } = require('../src/dependencies/manifests');

const parse = (file, content) => {
  const { dependencies, unpinned } = parseManifest(file, Array.isArray(content) ? content.join('\n') : content);
  return {
    found: dependencies.map(({ name, version, range, line }) => `${name} ${version}${range ? ` (${range})` : ''} :${line}`),
    unpinned,
  };
};
const json = value => JSON.stringify(value, null, 2);

test('recognizes dependency files by name', () => {
  const names = ['package.json', 'package-lock.json', 'requirements.txt', 'requirements-dev.txt', 'pom.xml', 'notes.txt', 'web.xml'];
  expect(names.filter(isManifest)).toEqual(names.slice(0, 5));
});

test('package.json', () => {
  expect(parse('package.json', json({
    dependencies: { a: '1.2.3', '@s/b': '^2.1', c: 'npm:real@~3.0.1', d: '>=1.0.0', e: 'latest', f: 'file:../f' },
    devDependencies: { g: '=4.0.0-beta.1' },
  }))).toEqual({
    found: ['a 1.2.3 :3', '@s/b 2.1.0 (^2.1) :4', 'real 3.0.1 (~3.0.1) :5', 'g 4.0.0-beta.1 :11'],
    unpinned: 2,
  });
});

test('package-lock.json version 3', () => {
  expect(parse('package-lock.json', json({
    lockfileVersion: 3,
    packages: {
      '': { name: 'app', version: '9.9.9' },
      'packages/web': { version: '1.0.0' },
      'node_modules/web': { resolved: 'packages/web', link: true },
      'node_modules/a': { version: '1.0.0', resolved: 'https://registry.npmjs.org/a.tgz' },
      'node_modules/a/node_modules/@s/b': { version: '2.0.0' },
      'node_modules/alias': { name: 'real', version: '3.0.0' },
      'node_modules/fork': { version: '4.0.0', resolved: 'git+ssh://git@example.com/fork.git#abc' },
    },
  })).found).toEqual(['a 1.0.0 :15', '@s/b 2.0.0 :19', 'real 3.0.0 :22']);
});

test('package-lock.json version 1, with a package in two versions', () => {
  expect(parse('package-lock.json', json({
    lockfileVersion: 1,
    dependencies: { a: { version: '1.0.0', dependencies: { b: { version: '2.0.0' } } }, b: { version: '3.0.0' } },
  })).found).toEqual(['a 1.0.0 :4', 'b 2.0.0 :7', 'b 3.0.0 :12']);
});

test('requirements.txt', () => {
  expect(parse('requirements.txt', [
    '# comment==1.0', 'Django==3.2.1  # why', 'Flask_Login[extra] == 0.5 ; python_version > "3"', 'jinja2~=2.4.1',
    'six==1.0 --hash=sha256:abc', 'requests>=2', 'numpy', 'pytz==2020.*', '-r other.txt', 'pkg @ https://example.com/p.whl', './local', '',
  ])).toEqual({
    found: ['django 3.2.1 :2', 'flask-login 0.5 :3', 'jinja2 2.4.1 (~=2.4.1) :4', 'six 1.0 :5'],
    unpinned: 3,
  });
});

test('pom.xml', () => {
  const dependency = (artifact, version) =>
    `<dependency><groupId>g</groupId><artifactId>${artifact}</artifactId>${version ? `<version>${version}</version>` : ''}</dependency>`;
  expect(parse('pom.xml', [
    '<project><parent><version>7.0</version></parent>',
    '<properties><v>${w}</v><w>2.0</w></properties>',
    '<dependencyManagement><dependencies>',
    dependency('managed', '1.5'),
    '</dependencies></dependencyManagement><dependencies>',
    dependency('managed'),
    '<!--', dependency('commented', '1.0'), '-->',
    dependency('property', '${v}'),
    dependency('own', '${project.version}'),
    dependency('elsewhere'),
    dependency('unknown', '${nope}'),
    dependency('range', '[1.0,2.0)'),
    '<dependency><groupId>g</groupId><artifactId>split</artifactId>',
    '<exclusions><exclusion><groupId>x</groupId><artifactId>y</artifactId></exclusion></exclusions>',
    '<version>3.0</version></dependency>',
    '</dependencies></project>',
  ])).toEqual({
    found: ['g:managed 1.5 :4', 'g:property 2.0 :10', 'g:own 7.0 :11', 'g:split 3.0 :17'],
    unpinned: 3,
  });
});
