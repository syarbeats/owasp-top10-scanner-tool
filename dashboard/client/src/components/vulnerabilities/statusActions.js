const ACTIONS = [
  { status: 'fixed', label: 'Mark as Fixed' },
  { status: 'false-positive', label: 'Mark as False Positive' },
  { status: 'ignored', label: 'Ignore' },
  { status: 'open', label: 'Reopen' }
];

/** Get the status changes that make sense for a vulnerability */
export const getStatusActions = ({ status, detected }) =>
  // One that the latest scan did not find counts as fixed, so it cannot be opened
  ACTIONS.filter(action => action.status !== status && (action.status !== 'open' || detected));
