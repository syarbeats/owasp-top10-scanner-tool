import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams, Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Breadcrumbs,
  CircularProgress,
  Container,
  FormControl,
  InputLabel,
  Link,
  MenuItem,
  Select,
  Typography
} from '@mui/material';
import VulnerabilityTable from '../components/vulnerabilities/VulnerabilityTable';
import { getProjectById } from '../redux/slices/projectSlice';
import { compareScans, getProjectScans } from '../redux/slices/scanSlice';
import { updateVulnerabilityStatus } from '../redux/slices/vulnerabilitySlice';
import { formatDateTime, sortVulnerabilities } from '../utils/vulnerabilities';

/** Table of one group of vulnerabilities, with its own order and page */
const ChangeGroup = ({ title, hint, vulnerabilities, onStatusChange }) => {
  const [sort, setSort] = useState({ column: 'severity', direction: 'desc' });
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  return (
    <Box component="section" sx={{ mb: 4 }}>
      <Typography variant="h6" component="h2">{title} ({vulnerabilities.length})</Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 1 }}>{hint}</Typography>
      {vulnerabilities.length > 0 && (
        <VulnerabilityTable
          vulnerabilities={sortVulnerabilities(vulnerabilities, sort.column, sort.direction)
            .slice(page * rowsPerPage, (page + 1) * rowsPerPage)}
          onStatusChange={onStatusChange}
          onSort={(column, direction) => setSort({ column, direction })}
          sortBy={sort.column}
          sortDirection={sort.direction}
          page={page}
          rowsPerPage={rowsPerPage}
          onPageChange={(event, newPage) => setPage(newPage)}
          onRowsPerPageChange={event => {
            setRowsPerPage(parseInt(event.target.value, 10));
            setPage(0);
          }}
          totalCount={vulnerabilities.length}
        />
      )}
    </Box>
  );
};

/**
 * ScanComparison page component
 * Shows what is new, fixed or still found in a scan
 */
const ScanComparison = () => {
  const { projectId, scanId } = useParams();
  const dispatch = useDispatch();
  // Empty for the scan right before this one
  const [otherId, setOtherId] = useState('');

  const { project } = useSelector(state => state.projects);
  const { scans, comparison, comparisonError } = useSelector(state => state.scans);

  useEffect(() => {
    dispatch(getProjectById(projectId));
    dispatch(getProjectScans(projectId));
  }, [dispatch, projectId]);

  useEffect(() => {
    dispatch(compareScans({ id: scanId, otherId }));
  }, [dispatch, scanId, otherId]);

  const handleStatusChange = async (id, status) => {
    await dispatch(updateVulnerabilityStatus({ id, status }));
    dispatch(compareScans({ id: scanId, otherId }));
  };

  const projectName = project?._id === projectId ? project.name : 'Project';
  const earlierScans = scans.slice(scans.findIndex(({ _id }) => _id === scanId) + 1);
  const ready = comparison?.scan._id === scanId;
  const before = ready && comparison.comparedWith;
  const groupProps = { onStatusChange: handleStatusChange };

  return (
    <Container maxWidth="xl">
      <Box sx={{ mt: 3, mb: 4 }}>
        <Breadcrumbs>
          <Link component={RouterLink} to="/projects" color="inherit">Projects</Link>
          <Link component={RouterLink} to={`/dashboard/project/${projectId}`} color="inherit">{projectName}</Link>
          <Typography color="textPrimary">Scan</Typography>
        </Breadcrumbs>
        <Typography variant="h4" component="h1" sx={{ mt: 2 }}>
          {ready ? `Scan of ${formatDateTime(comparison.scan.createdAt)}` : 'Scan'}
        </Typography>
      </Box>

      {!ready && (comparisonError
        ? <Typography>{comparisonError}</Typography>
        : <Box sx={{ display: 'flex', justifyContent: 'center' }}><CircularProgress /></Box>)}

      {ready && !before && (
        <>
          <Typography sx={{ mb: 3 }}>There is no earlier scan to compare with.</Typography>
          <ChangeGroup title="Found" hint="All findings of this scan." vulnerabilities={comparison.added} {...groupProps} />
        </>
      )}

      {before && (
        <>
          {earlierScans.length > 0 && (
            <FormControl size="small" sx={{ mb: 3, minWidth: 260 }}>
              <InputLabel id="compare-with">Compare with</InputLabel>
              <Select
                labelId="compare-with"
                label="Compare with"
                value={before._id}
                onChange={event => setOtherId(event.target.value)}
              >
                {earlierScans.map(({ _id, createdAt }) => (
                  <MenuItem key={_id} value={_id}>{formatDateTime(createdAt)}</MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          <ChangeGroup
            key={`new-${before._id}`}
            title="New"
            hint="Found by this scan, but not by the earlier one."
            vulnerabilities={comparison.added}
            {...groupProps}
          />
          <ChangeGroup
            key={`fixed-${before._id}`}
            title="Fixed"
            hint="Found by the earlier scan, but not by this one."
            vulnerabilities={comparison.fixed}
            {...groupProps}
          />
          <ChangeGroup
            key={`remaining-${before._id}`}
            title="Still found"
            hint="Found by both scans."
            vulnerabilities={comparison.remaining}
            {...groupProps}
          />
        </>
      )}
    </Container>
  );
};

export default ScanComparison;
