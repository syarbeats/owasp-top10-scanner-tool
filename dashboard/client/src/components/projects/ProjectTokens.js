import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import axios from 'axios';
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import { setAlert } from '../../redux/slices/alertSlice';
import { formatDateTime } from '../../utils/vulnerabilities';

const EXPIRY_OPTIONS = [
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 365, label: '1 year' },
  { value: 0, label: 'Never' }
];

/**
 * ProjectTokens component
 * Lets the owner create and revoke tokens that builds use to upload scans
 */
const ProjectTokens = ({ projectId }) => {
  const dispatch = useDispatch();
  const [tokens, setTokens] = useState([]);
  const [name, setName] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(90);
  // The new token with its secret. It is only kept until this page closes.
  const [created, setCreated] = useState(null);
  const url = `/api/projects/${projectId}/tokens`;

  const showError = useCallback((error, message) =>
    dispatch(setAlert({ message: error.response?.data?.message || message, type: 'error' })), [dispatch]);

  const load = useCallback(async () => {
    try {
      setTokens((await axios.get(url)).data);
    } catch (error) {
      showError(error, 'Failed to fetch tokens');
    }
  }, [url, showError]);

  useEffect(() => { load(); }, [load]);

  const handleCreate = async event => {
    event.preventDefault();
    try {
      setCreated((await axios.post(url, { name, expiresInDays: expiresInDays || null })).data);
      setName('');
      load();
    } catch (error) {
      showError(error, 'Failed to create the token');
    }
  };

  const handleRevoke = async token => {
    if (!window.confirm(`Revoke "${token.name}"? Builds that use it can no longer upload scans.`)) return;
    try {
      await axios.delete(`${url}/${token._id}`);
      if (created?._id === token._id) setCreated(null);
      load();
    } catch (error) {
      showError(error, 'Failed to revoke the token');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(created.token);
      dispatch(setAlert({ message: 'Token copied', type: 'success' }));
    } catch {
      dispatch(setAlert({ message: 'Could not copy. Select the token and copy it yourself.', type: 'error' }));
    }
  };

  const describeExpiry = ({ expiresAt }) => {
    if (!expiresAt) return 'Never';
    return new Date(expiresAt) < new Date() ? 'Expired' : formatDateTime(expiresAt);
  };

  return (
    <Paper component="section" elevation={2} sx={{ p: 3 }}>
      <Typography variant="h6" component="h2">CI Tokens</Typography>
      <Typography variant="body2" color="textSecondary">
        A build uses a token to upload scans to this project. It cannot read or change anything else.
      </Typography>

      {created && (
        <Alert severity="success" sx={{ mt: 2, '& .MuiAlert-message': { minWidth: 0 } }} onClose={() => setCreated(null)}>
          <Typography variant="body2">
            Copy the token now. It is not shown again. Save it as a secret named OWASP_SCANNER_TOKEN in your build,
            and set OWASP_SCANNER_API_URL to the address of this dashboard's API.
          </Typography>
          <Box component="code" sx={{ display: 'block', my: 1, overflowWrap: 'anywhere' }}>{created.token}</Box>
          <Button size="small" variant="outlined" onClick={handleCopy}>Copy token</Button>
        </Alert>
      )}

      {tokens.length > 0 && (
        <TableContainer sx={{ mt: 1 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Ends in</TableCell>
                <TableCell>Last used</TableCell>
                <TableCell>Expires</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {tokens.map(token => (
                <TableRow key={token._id}>
                  <TableCell sx={{ overflowWrap: 'anywhere' }}>{token.name}</TableCell>
                  <TableCell><code>{token.lastCharacters}</code></TableCell>
                  <TableCell>{token.lastUsedAt ? formatDateTime(token.lastUsedAt) : 'Never'}</TableCell>
                  <TableCell>{describeExpiry(token)}</TableCell>
                  <TableCell align="right">
                    <Button color="error" size="small" aria-label={`Revoke ${token.name}`} onClick={() => handleRevoke(token)}>
                      Revoke
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Box component="form" onSubmit={handleCreate} sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', mt: 3 }}>
        <TextField
          label="Token name"
          size="small"
          required
          value={name}
          onChange={event => setName(event.target.value)}
          placeholder="GitHub Actions"
          inputProps={{ maxLength: 100 }}
          sx={{ minWidth: 280 }}
        />
        <TextField
          select
          label="Expires after"
          size="small"
          value={expiresInDays}
          onChange={event => setExpiresInDays(event.target.value)}
          sx={{ minWidth: 140 }}
        >
          {EXPIRY_OPTIONS.map(({ value, label }) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>
        <Button type="submit" variant="contained">Create token</Button>
      </Box>
    </Paper>
  );
};

export default ProjectTokens;
