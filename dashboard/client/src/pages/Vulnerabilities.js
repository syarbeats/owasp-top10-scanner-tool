import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  Container,
  Box,
  Typography,
  Paper,
  Breadcrumbs,
  Link
} from '@mui/material';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import VulnerabilityTable from '../components/vulnerabilities/VulnerabilityTable';
import VulnerabilityStats from '../components/vulnerabilities/VulnerabilityStats';
import VulnerabilityFilters from '../components/vulnerabilities/VulnerabilityFilters';
import { 
  getAllVulnerabilities,
  getVulnerabilityStatsByCategory, 
  getVulnerabilityStatsBySeverity,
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

const Vulnerabilities = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { vulnerabilities, categoryStats, severityStats, loading } = useSelector(
    (state) => state.vulnerabilities
  );
  const { projects } = useSelector((state) => state.projects);
  const { user } = useSelector((state) => state.auth);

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
    projectId: ''
  });

  useEffect(() => {
    // Fetch initial data
    dispatch(getAllVulnerabilities());
    dispatch(getVulnerabilityStatsByCategory());
    dispatch(getVulnerabilityStatsBySeverity());
    dispatch(getProjects()); // Fixed action name
  }, [dispatch]);

  // Watch for project filter changes to redirect to project vulnerabilities page
  useEffect(() => {
    if (filters.projectId) {
      navigate(`/vulnerabilities/project/${filters.projectId}`);
    }
  }, [filters.projectId, navigate]);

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
    setFilters(newFilters);
    setPage(0); // Reset to first page when filters change
  };

  const handleFilterClear = () => {
    setFilters({
      severity: '',
      category: '',
      status: '',
      assignee: '',
      search: '',
      projectId: ''
    });
    setPage(0);
  };

  const handleUpdate = async (id, changes) => {
    await dispatch(updateVulnerability({ id, ...changes }));
    // Refresh data after the update
    dispatch(getAllVulnerabilities());
    dispatch(getVulnerabilityStatsByCategory());
    dispatch(getVulnerabilityStatsBySeverity());
  };

  // Filter and sort vulnerabilities
  const filteredVulnerabilities = sortVulnerabilities(
    filterVulnerabilities(vulnerabilities, filters), sortBy, sortDirection
  );

  const paginatedVulnerabilities = filteredVulnerabilities.slice(
    page * rowsPerPage,
    (page + 1) * rowsPerPage
  );

  return (
    <Container maxWidth="xl">
      <Box sx={{ mt: 3, mb: 4 }}>
        <Breadcrumbs>
          <Link component={RouterLink} to="/dashboard" color="inherit">
            Dashboard
          </Link>
          <Typography color="textPrimary">Vulnerabilities</Typography>
        </Breadcrumbs>
        <Typography variant="h4" sx={{ mt: 2 }}>
          All Vulnerabilities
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
          showProject={true}
        />
      </Box>
    </Container>
  );
};

export default Vulnerabilities;