// Values that the server stores, most severe first
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
export const STATUSES = ['open', 'fixed', 'false-positive', 'ignored'];
export const CATEGORIES = [
  'A01:2021 - Broken Access Control',
  'A02:2021 - Cryptographic Failures',
  'A03:2021 - Injection',
  'A04:2021 - Insecure Design',
  'A05:2021 - Security Misconfiguration',
  'A06:2021 - Vulnerable and Outdated Components',
  'A07:2021 - Identification and Authentication Failures',
  'A08:2021 - Software and Data Integrity Failures',
  'A09:2021 - Security Logging and Monitoring Failures',
  'A10:2021 - Server-Side Request Forgery'
];

// Neighbours in this order stay apart for colour-blind readers
export const SEVERITY_COLORS = {
  critical: '#7B1FA2',
  high: '#C62828',
  medium: '#EF6C00',
  low: '#1565C0',
  info: '#00897B'
};

export const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);

export const formatDateTime = date =>
  new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Filter value for vulnerabilities that are not assigned
const NOBODY = 'nobody';

/** Get the choices for the "Assigned to" filter: the user, nobody, and everyone else with an assignment */
export const getAssigneeOptions = (vulnerabilities, user) => {
  const others = new Map(vulnerabilities
    .filter(({ assignedTo }) => assignedTo && assignedTo._id !== user?.id)
    .map(({ assignedTo }) => [assignedTo._id, assignedTo.username]));
  return [
    ...(user ? [{ value: user.id, label: 'Me' }] : []),
    { value: NOBODY, label: 'Nobody' },
    ...[...others].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
  ];
};

/** Find the vulnerabilities that match all filters that are set */
export const filterVulnerabilities = (vulnerabilities, { severity, category, status, assignee, search }) => {
  const text = (search || '').toLowerCase();
  return vulnerabilities.filter(vulnerability =>
    (!severity || vulnerability.severity === severity) &&
    (!category || vulnerability.category === category) &&
    (!status || vulnerability.status === status) &&
    (!assignee || (vulnerability.assignedTo?._id || NOBODY) === assignee) &&
    (!text || ['title', 'description', 'location', 'projectName']
      .some(field => (vulnerability[field] || '').toLowerCase().includes(text)))
  );
};

/** Sort vulnerabilities by a column. "desc" puts the most severe or newest first. */
export const sortVulnerabilities = (vulnerabilities, column, direction) => {
  const compare = (a, b) => {
    if (column === 'severity') return SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity);
    if (column === 'firstFoundAt') return new Date(a.firstFoundAt) - new Date(b.firstFoundAt);
    if (column === 'assignedTo') return (a.assignedTo?.username || '').localeCompare(b.assignedTo?.username || '');
    return (a[column] || '').localeCompare(b[column] || '');
  };
  return [...vulnerabilities].sort((a, b) => (direction === 'asc' ? compare(a, b) : compare(b, a)));
};
