import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams, Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Container,
  Box,
  Typography,
  Breadcrumbs,
  Link,
  CircularProgress
} from '@mui/material';
import VulnerabilityTable from '../components/vulnerabilities/VulnerabilityTable';
import VulnerabilityStats from '../components/vulnerabilities/VulnerabilityStats';
import VulnerabilityFilters from '../components/vulnerabilities/VulnerabilityFilters';
import {
  getProjectVulnerabilities,
  getProjectVulnerabilityStatsByCategory,
  getProjectVulnerabilityStatsBySeverity,
  updateVulnerability
} from '../redux/slices/vulnerabilitySlice';
import { getProjects } from '../redux/slices/projectSlice';
import {
  CATEGORIES,
  SEVERITIES,
  STATUSES,
  filterVulnerabilities,
  getAssigneeOptions,
  sortVulnerabilities
} from '../utils/vulnerabilities';

const ProjectVulnerabilities = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  
  const { vulnerabilities, categoryStats, severityStats, loading } = useSelector(
    (state) => state.vulnerabilities
  );
  const { projects } = useSelector((state) => state.projects);
  const { user } = useSelector((state) => state.auth);
  const currentProject = useSelector((state) => 
    state.projects.projects.find(p => p._id === projectId)
  );

  // Local state for pagination and sorting
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [sortBy, setSortBy] = useState('severity');
  const [sortDirection, setSortDirection] = useState('desc');
  const [filters, setFilters] = useState({
    severity: '',
    category: '',
    status: '',
    assignee: '',
    search: '',
    projectId: projectId // Initialize with current project ID
  });

  useEffect(() => {
    dispatch(getProjects());
  }, [dispatch]);

  useEffect(() => {
    if (projectId) {
      dispatch(getProjectVulnerabilities(projectId));
      dispatch(getProjectVulnerabilityStatsByCategory(projectId));
      dispatch(getProjectVulnerabilityStatsBySeverity(projectId));
      // Update filter when projectId changes
      setFilters(prev => ({ ...prev, projectId }));
    }
  }, [dispatch, projectId]);

  const handlePageChange = (event, newPage) => {
    setPage(newPage);
  };

  const handleRowsPerPageChange = (event) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const handleSort = (column, direction) => {
    setSortBy(column);
    setSortDirection(direction);
  };

  const handleFilterChange = (newFilters) => {
    // If project selection changes, navigate to the new project's vulnerability page
    if (newFilters.projectId !== filters.projectId) {
      if (newFilters.projectId) {
        navigate(`/vulnerabilities/project/${newFilters.projectId}`);
      } else {
        navigate('/vulnerabilities');
      }
      return;
    }
    
    setFilters(newFilters);
    setPage(0);
  };

  const handleFilterClear = () => {
    // Don't clear project selection in project view
    setFilters({
      severity: '',
      category: '',
      status: '',
      assignee: '',
      search: '',
      projectId: projectId // Keep the current project selected
    });
    setPage(0);
  };

  const handleUpdate = async (id, changes) => {
    await dispatch(updateVulnerability({ id, ...changes }));
    // Refresh project-specific data after the update
    dispatch(getProjectVulnerabilities(projectId));
    dispatch(getProjectVulnerabilityStatsByCategory(projectId));
    dispatch(getProjectVulnerabilityStatsBySeverity(projectId));
  };

  // Filter and sort vulnerabilities
  const filteredVulnerabilities = sortVulnerabilities(
    filterVulnerabilities(vulnerabilities, filters), sortBy, sortDirection
  );

  const paginatedVulnerabilities = filteredVulnerabilities.slice(
    page * rowsPerPage,
    (page + 1) * rowsPerPage
  );

  if (!currentProject) {
    return (
      <Container maxWidth="xl">
        <Box display="flex" justifyContent="center" alignItems="center" minHeight="200px">
          <CircularProgress />
        </Box>
      </Container>
    );
  }

  return (
    <Container maxWidth="xl">
      <Box sx={{ mt: 3, mb: 4 }}>
        <Breadcrumbs>
          <Link component={RouterLink} to="/dashboard" color="inherit">
            Dashboard
          </Link>
          <Link component={RouterLink} to="/vulnerabilities" color="inherit">
            Vulnerabilities
          </Link>
          <Typography color="textPrimary">{currentProject.name}</Typography>
        </Breadcrumbs>
        <Typography variant="h4" sx={{ mt: 2 }}>
          {currentProject.name} - Vulnerabilities
        </Typography>
      </Box>

      <VulnerabilityStats
        severityStats={severityStats}
        categoryStats={categoryStats}
      />

      <Box sx={{ mt: 4 }}>
        <VulnerabilityFilters
          filters={filters}
          onFilterChange={handleFilterChange}
          onFilterClear={handleFilterClear}
          severityOptions={SEVERITIES}
          categoryOptions={CATEGORIES}
          statusOptions={STATUSES}
          assigneeOptions={getAssigneeOptions(vulnerabilities, user)}
          projectOptions={projects}
          showProjectFilter={true}
        />

        <VulnerabilityTable
          vulnerabilities={paginatedVulnerabilities}
          onUpdate={handleUpdate}
          onSort={handleSort}
          sortBy={sortBy}
          sortDirection={sortDirection}
          page={page}
          rowsPerPage={rowsPerPage}
          onPageChange={handlePageChange}
          onRowsPerPageChange={handleRowsPerPageChange}
          totalCount={filteredVulnerabilities.length}
          loading={loading}
          showProject={false}
        />
      </Box>
    </Container>
  );
};

export default ProjectVulnerabilities;