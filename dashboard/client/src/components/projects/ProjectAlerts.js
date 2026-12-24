import React, { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import axios from 'axios';
import {
  Box,
  Button,
  FormControlLabel,
  Paper,
  Switch,
  TextField,
  Typography
} from '@mui/material';
import { setAlert } from '../../redux/slices/alertSlice';

const CHANNEL_NAMES = { email: 'Email', slack: 'Slack' };

/**
 * ProjectAlerts component
 * Lets the owner choose where new critical findings are reported
 */
const ProjectAlerts = ({ projectId }) => {
  const dispatch = useDispatch();
  const [settings, setSettings] = useState(null);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [testing, setTesting] = useState(false);
  const url = `/api/projects/${projectId}/alerts`;

  const show = (message, type) => dispatch(setAlert({ message, type }));
  const showError = (error, message) => show(error.response?.data?.message || message, 'error');

  useEffect(() => {
    axios.get(url).then(({ data }) => setSettings(data), error =>
      dispatch(setAlert({ message: error.response?.data?.message || 'Failed to fetch alert settings', type: 'error' })));
  }, [url, dispatch]);

  const save = async changes => {
    try {
      setSettings((await axios.put(url, changes)).data);
      setWebhookUrl('');
      show('Alert settings saved', 'success');
    } catch (error) {
      showError(error, 'Failed to save the alert settings');
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const { data } = await axios.post(`${url}/test`);
      const failed = data.filter(({ error }) => error);
      if (failed.length > 0) {
        show(failed.map(({ channel, error }) => `${CHANNEL_NAMES[channel]}: ${error}`).join('. '), 'error');
      } else {
        show(`Test sent by ${data.map(({ channel }) => CHANNEL_NAMES[channel]).join(' and ')}`, 'success');
      }
    } catch (error) {
      showError(error, 'Failed to send the test');
    }
    setTesting(false);
  };

  if (!settings) return null;

  return (
    <Paper component="section" elevation={2} sx={{ p: 3 }}>
      <Typography variant="h6" component="h2">Alerts</Typography>
      <Typography variant="body2" color="textSecondary">
        Get one message when a scan finds something critical that the scan before did not find.
      </Typography>

      <Box sx={{ mt: 2 }}>
        <FormControlLabel
          control={
            <Switch
              checked={settings.email}
              // It can still be turned off when the mail settings are gone
              disabled={!settings.emailAvailable && !settings.email}
              onChange={event => save({ email: event.target.checked })}
            />
          }
          label="Email the owner and all team members"
        />
        {!settings.emailAvailable && (
          <Typography variant="body2" color="textSecondary">
            The server has no mail settings. Add SMTP_HOST and ALERT_FROM to its .env file to use email.
          </Typography>
        )}
      </Box>

      <Box sx={{ mt: 2 }}>
        {settings.slack ? (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
            <Typography>Slack is on.</Typography>
            <Button color="error" size="small" onClick={() => save({ slackWebhookUrl: null })}>Turn off Slack</Button>
          </Box>
        ) : (
          <Box
            component="form"
            onSubmit={event => {
              event.preventDefault();
              save({ slackWebhookUrl: webhookUrl.trim() });
            }}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start' }}
          >
            <TextField
              label="Slack webhook address"
              type="url"
              size="small"
              required
              autoComplete="off"
              value={webhookUrl}
              onChange={event => setWebhookUrl(event.target.value)}
              helperText="Create an incoming webhook in Slack. The address is not shown again."
              sx={{ minWidth: 280, flexGrow: 1, maxWidth: 560 }}
            />
            <Button type="submit" variant="contained">Turn on Slack</Button>
          </Box>
        )}
      </Box>

      {(settings.email || settings.slack) && (
        <Button variant="outlined" sx={{ mt: 3 }} onClick={handleTest} disabled={testing}>
          {testing ? 'Sending...' : 'Send a test message'}
        </Button>
      )}
    </Paper>
  );
};

export default ProjectAlerts;
