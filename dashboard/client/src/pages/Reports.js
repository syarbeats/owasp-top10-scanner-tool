import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Box, Button, Container, MenuItem, Paper, TextField, Typography } from '@mui/material';
import { Download as DownloadIcon } from '@mui/icons-material';
import { setAlert } from '../redux/slices/alertSlice';
import { getProjects } from '../redux/slices/projectSlice';

/** Let the browser save a file that the server sent */
const saveFile = ({ data, headers }) => {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = /filename="([^"]+)"/.exec(headers['content-disposition'])?.[1] || 'security-report';
  link.click();
  URL.revokeObjectURL(url);
};

/**
 * Reports page component
 * Downloads the findings of a project as a PDF or CSV file
 */
const Reports = () => {
  const dispatch = useDispatch();
  const { projects, loading } = useSelector(state => state.projects);
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState('open');
  const [format, setFormat] = useState('pdf');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    dispatch(getProjects());
  }, [dispatch]);

  const wanted = searchParams.get('project');
  const projectId = projects.some(({ _id }) => _id === wanted) ? wanted : '';

  const handleDownload = async event => {
    event.preventDefault();
    setDownloading(true);
    try {
      saveFile(await axios.get(`/api/projects/${projectId}/report`, {
        params: { format, ...(status ? { status } : {}) },
        responseType: 'blob'
      }));
    } catch (error) {
      dispatch(setAlert({ message: 'Failed to create the report', type: 'error' }));
    }
    setDownloading(false);
  };

  return (
    <Container maxWidth="sm">
      <Typography variant="h4" component="h1" sx={{ mt: 3, mb: 3 }}>Reports</Typography>
      {!loading && projects.length === 0 ? (
        <Typography>Create a project first. Then you can download its findings here.</Typography>
      ) : (
        <Paper component="form" onSubmit={handleDownload} elevation={2} sx={{ p: 3 }}>
          <Box sx={{ display: 'grid', gap: 3 }}>
            <TextField
              select
              required
              label="Project"
              value={projectId}
              onChange={event => setSearchParams({ project: event.target.value }, { replace: true })}
            >
              {projects.map(({ _id, name }) => <MenuItem key={_id} value={_id}>{name}</MenuItem>)}
            </TextField>
            <TextField select label="Findings" value={status} onChange={event => setStatus(event.target.value)}
              SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}>
              <MenuItem value="open">Open only</MenuItem>
              <MenuItem value="">All, also fixed and ignored</MenuItem>
            </TextField>
            <TextField
              select
              label="Format"
              value={format}
              onChange={event => setFormat(event.target.value)}
              helperText={format === 'pdf' ? 'To read, print or share.' : 'To open in Excel or another spreadsheet.'}
            >
              <MenuItem value="pdf">PDF</MenuItem>
              <MenuItem value="csv">CSV</MenuItem>
            </TextField>
            <Typography variant="body2" color="textSecondary">
              Reports contain lines of your code, which can include passwords that the scanner found. Share them with care.
            </Typography>
            <Button type="submit" variant="contained" startIcon={<DownloadIcon />} disabled={!projectId || downloading}>
              {downloading ? 'Creating...' : 'Download report'}
            </Button>
          </Box>
        </Paper>
      )}
    </Container>
  );
};

export default Reports;
