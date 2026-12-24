import React, { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams, Link as RouterLink } from 'react-router-dom';
import { Box, Breadcrumbs, Container, Link, Stack, Typography } from '@mui/material';
import ProjectAlerts from '../components/projects/ProjectAlerts';
import ProjectTeam from '../components/projects/ProjectTeam';
import ProjectTokens from '../components/projects/ProjectTokens';
import { getProjectById } from '../redux/slices/projectSlice';
import { isOwner } from '../utils/projects';

/**
 * ProjectSettings page component
 * Team, CI tokens and alerts of a project
 */
const ProjectSettings = () => {
  const { projectId } = useParams();
  const dispatch = useDispatch();
  const { user } = useSelector(state => state.auth);
  const { project, loading } = useSelector(state => state.projects);

  useEffect(() => {
    dispatch(getProjectById(projectId));
  }, [dispatch, projectId]);

  if (project?._id !== projectId) {
    return <Typography sx={{ mt: 4 }}>{loading ? 'Loading project...' : 'This project could not be opened.'}</Typography>;
  }

  const canEdit = isOwner(project, user);

  return (
    <Container maxWidth="md">
      <Box sx={{ mt: 3, mb: 4 }}>
        <Breadcrumbs>
          <Link component={RouterLink} to="/projects" color="inherit">Projects</Link>
          <Link component={RouterLink} to={`/dashboard/project/${projectId}`} color="inherit">{project.name}</Link>
          <Typography color="textPrimary">Team and Settings</Typography>
        </Breadcrumbs>
        <Typography variant="h4" component="h1" sx={{ mt: 2 }}>Team and Settings</Typography>
        {!canEdit && (
          <Typography color="textSecondary" sx={{ mt: 1 }}>Only the project owner can change these settings.</Typography>
        )}
      </Box>
      <Stack spacing={3}>
        <ProjectTeam project={project} canEdit={canEdit} />
        {canEdit && <ProjectTokens key={`tokens-${projectId}`} projectId={projectId} />}
        {canEdit && <ProjectAlerts key={`alerts-${projectId}`} projectId={projectId} />}
      </Stack>
    </Container>
  );
};

export default ProjectSettings;
