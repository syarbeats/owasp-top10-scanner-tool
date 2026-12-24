const zlib = require('zlib');
const { startDatabase, stopDatabase, createProject, vulnerability } = require('./helpers');

beforeAll(startDatabase, 120000);
afterAll(stopDatabase);

const binary = (res, done) => {
  const parts = [];
  res.on('data', part => parts.push(part));
  res.on('end', () => done(null, Buffer.concat(parts)));
};
const getReport = ({ call, project }, query) => call('get', `/projects/${project.id}/report?${query}`).buffer().parse(binary);

/** Read the text of a PDF that pdfkit made with the standard fonts */
function readPdf(buffer) {
  const file = buffer.toString('latin1');
  return [...file.matchAll(/stream\n([\s\S]*?)\nendstream/g)]
    .map(([, stream]) => zlib.inflateSync(Buffer.from(stream, 'latin1')).toString('latin1'))
    .join('\n')
    .replace(/\[([^\]]*)\] TJ/g, (match, parts) =>
      [...parts.matchAll(/<([0-9a-f]*)>/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''));
}

test('CSV has a row for each finding, most severe first', async () => {
  const project = await createProject();
  await project.scan([
    vulnerability('say "hi",\nthen go', { severity: 'low', line: 7 }),
    vulnerability('b', { severity: 'critical', title: 'Größe' })
  ]);
  const response = await getReport(project, 'format=csv').expect(200).expect('Content-Type', /text\/csv/);
  expect(response.headers['content-disposition']).toMatch(/security-report-project-of-user\d+-\d{4}-\d\d-\d\d\.csv/);

  const [header, first, ...rest] = response.body.toString('utf8').split('\r\n');
  expect(header).toMatch(/^\uFEFFSeverity,Status,Finding,/);
  expect(first).toMatch(/^critical,Open,Größe,A03:2021 - Injection,src\/app.js,1,/);
  expect(rest.join('\r\n')).toMatch(/^low,Open,.*,"say ""hi"",\nthen go"\r\n$/s);
});

test('CSV cells cannot run as formulas', async () => {
  const project = await createProject();
  await project.scan([vulnerability('=HYPERLINK("http://x")'), vulnerability('@SUM(1)', { line: 2 }), vulnerability(' -1+1', { line: 3 })]);
  const text = (await getReport(project, 'format=csv')).body.toString('utf8');
  expect(text).toContain(`"'=HYPERLINK(""http://x"")"`);
  expect(text).toContain(",'@SUM(1)\r\n");
  expect(text).toContain(",' -1+1\r\n");
});

test('PDF lists the findings with the chosen status', async () => {
  const project = await createProject();
  await project.scan([vulnerability('code-a', { title: 'First' }), vulnerability('code-b 漢', { title: 'Second', line: 2 })]);
  await project.setStatus((await project.get('/vulnerabilities')).find(({ title }) => title === 'First'), 'ignored');

  const response = await getReport(project, 'format=pdf&status=open').expect(200).expect('Content-Type', /application\/pdf/);
  expect(response.body.subarray(0, 5).toString()).toBe('%PDF-');
  const text = readPdf(response.body);
  expect(text).toContain('Open findings: 1');
  expect(text).toContain('Second');
  expect(text).toContain('code-b ?');
  expect(text).not.toContain('First\n');
  expect(text).not.toContain('code-a');
  expect(text).toContain('Page 1 of 1');
});

test('reports work without scans and with many findings', async () => {
  const project = await createProject();
  expect(readPdf((await getReport(project, 'format=pdf').expect(200)).body)).toContain('Not scanned yet');
  await project.scan(Array.from({ length: 300 }, (_, i) => vulnerability(`query(${i}) ${'x'.repeat(2000)}`, { line: i + 1 })));
  const text = readPdf((await getReport(project, 'format=pdf').expect(200)).body);
  expect(text.match(/HIGH {2}\| {2}Open/g)).toHaveLength(300);
});

test('reports are only for members, in a known format', async () => {
  const project = await createProject();
  const other = await createProject();
  await other.call('get', `/projects/${project.project.id}/report?format=pdf`).expect(403);
  await project.call('get', `/projects/${project.project.id}/report?format=doc`).expect(400);
});
