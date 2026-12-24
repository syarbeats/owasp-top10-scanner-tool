import { filterVulnerabilities, getAssigneeOptions, sortVulnerabilities } from './vulnerabilities';

const injection = {
  category: 'A03:2021 - Injection', severity: 'medium', status: 'open',
  title: 'SQL Injection', description: 'User input in a query.', location: 'src/app.js:3'
};
const access = { ...injection, category: 'A01:2021 - Broken Access Control', severity: 'critical', title: 'No check', location: 'src/admin.js:1' };
const list = [injection, access];

test('filters by the category name that the server stores', () => {
  expect(filterVulnerabilities(list, { category: 'A03:2021 - Injection' })).toEqual([injection]);
  expect(filterVulnerabilities(list, { category: '', severity: '', status: '', search: '' })).toEqual(list);
});

test('searches in the title and the file name', () => {
  expect(filterVulnerabilities(list, { search: 'ADMIN' })).toEqual([access]);
  expect(filterVulnerabilities(list, { search: 'sql' })).toEqual([injection]);
});

test('sorts the most severe first', () => {
  expect(sortVulnerabilities(list, 'severity', 'desc')).toEqual([access, injection]);
  expect(sortVulnerabilities(list, 'severity', 'asc')).toEqual([injection, access]);
});

test('filters and sorts by who a finding is assigned to', () => {
  const ana = { ...injection, assignedTo: { _id: '1', username: 'ana' } };
  const budi = { ...injection, assignedTo: { _id: '2', username: 'budi' } };
  const all = [budi, access, ana];
  expect(getAssigneeOptions(all, { id: '1' })).toEqual([
    { value: '1', label: 'Me' }, { value: 'nobody', label: 'Nobody' }, { value: '2', label: 'budi' }
  ]);
  expect(filterVulnerabilities(all, { assignee: '1' })).toEqual([ana]);
  expect(filterVulnerabilities(all, { assignee: 'nobody' })).toEqual([access]);
  expect(sortVulnerabilities(all, 'assignedTo', 'asc')).toEqual([access, ana, budi]);
});
