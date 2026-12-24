import React, { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams, Link as RouterLink } from 'react-router-dom';
import {
  Container,
  Grid,
  Paper,
  Typography,
  Box,
  Breadcrumbs,
  Link,
  Button
} from '@mui/material';
import { BugReport as BugReportIcon, CheckCircle as CheckCircleIcon, Download as DownloadIcon, Security as SecurityIcon, Settings as SettingsIcon, Warning as WarningIcon } from '@mui/icons-material';
import { getProjectById } from '../redux/slices/projectSlice';
import { 
  getProjectVulnerabilityStatsByCategory,
  getProjectVulnerabilityStatsBySeverity 
} from '../redux/slices/vulnerabilitySlice';
import { getProjectScans } from '../redux/slices/scanSlice';
import StatCard from '../components/dashboard/StatCard';
import VulnerabilityStats from '../components/vulnerabilities/VulnerabilityStats';
import EmptyChartState from '../components/dashboard/EmptyChartState';
import ScanHistory from '../components/scans/ScanHistory';

const ProjectDashboard = () => {
  const { projectId } = useParams();
  const dispatch = useDispatch();
  
  const project = useSelector(state => 
    // The list is empty when this page is opened directly
    [state.projects.project, ...state.projects.projects].find(p => p?._id === projectId)
  );
  const { scans } = useSelector(state => state.scans);
  const { severityStats, categoryStats, loading } = useSelector(state => state.vulnerabilities);

  useEffect(() => {
    if (projectId) {
      dispatch(getProjectById(projectId));
      dispatch(getProjectScans(projectId));
      dispatch(getProjectVulnerabilityStatsByCategory(projectId));
      dispatch(getProjectVulnerabilityStatsBySeverity(projectId));
    }
  }, [dispatch, projectId]);

  if (!project) {
    return (
      <Container maxWidth="xl">
        <Box sx={{ mt: 4 }}>
          <Typography>Loading project...</Typography>
        </Box>
      </Container>
    );
  }

  const sum = field => severityStats.reduce((total, stat) => total + stat[field], 0);
  const totalVulnerabilities = sum('count');

  return (
    <Container maxWidth="xl">
      <Box sx={{ mt: 3, mb: 4 }}>
        <Breadcrumbs>
          <Link component={RouterLink} to="/dashboard" color="inherit">
            Dashboard
          </Link>
          <Link component={RouterLink} to="/projects" color="inherit">
            Projects
          </Link>
          <Typography color="textPrimary">{project.name}</Typography>
        </Breadcrumbs>
        
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'space-between', alignItems: 'center', mt: 2 }}>
          <Typography variant="h4">
            {project.name}
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button component={RouterLink} to={`/projects/${projectId}/settings`} startIcon={<SettingsIcon />}>
              Team and Settings
            </Button>
            <Button component={RouterLink} to={`/reports?project=${projectId}`} startIcon={<DownloadIcon />}>
              Report
            </Button>
            <Button
              component={RouterLink}
              to={`/vulnerabilities/project/${projectId}`}
              variant="contained"
              color="primary"
              startIcon={<SecurityIcon />}
            >
              View All Vulnerabilities
            </Button>
          </Box>
        </Box>
      </Box>

      <Grid container spacing={3}>
        <Grid item xs={12} md={4}>
          <StatCard
            title="Total Vulnerabilities"
            value={loading ? '…' : totalVulnerabilities}
            icon={<BugReportIcon fontSize="large" />}
            color="#1976d2"
          />
        </Grid>
        <Grid item xs={12} md={4}>
          <StatCard
            title="Open Vulnerabilities"
            value={loading ? '…' : sum('open')}
            icon={<WarningIcon fontSize="large" />}
            color="#d32f2f"
          />
        </Grid>
        <Grid item xs={12} md={4}>
          <StatCard
            title="Fixed Vulnerabilities"
            value={loading ? '…' : sum('fixed')}
            icon={<CheckCircleIcon fontSize="large" />}
            color="#2e7d32"
          />
        </Grid>

        {scans.length > 0 && (
          <Grid item xs={12}>
            <ScanHistory key={projectId} projectId={projectId} scans={scans} />
          </Grid>
        )}

        <Grid item xs={12}>
          {totalVulnerabilities > 0 ? (
            <VulnerabilityStats
              severityStats={severityStats}
              categoryStats={categoryStats}
              loading={loading}
            />
          ) : (
            <Paper sx={{ p: 3 }}>
              <EmptyChartState
                message="No vulnerabilities found"
                subMessage="Run a scan to detect vulnerabilities in your project"
              />
            </Paper>
          )}
        </Grid>
      </Grid>
    </Container>
  );
};

export default ProjectDashboard;