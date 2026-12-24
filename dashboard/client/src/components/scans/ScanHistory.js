import React, { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Link,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography
} from '@mui/material';
import ScanTrendChart from './ScanTrendChart';
import { formatDateTime } from '../../utils/vulnerabilities';

const ROWS_PER_PAGE = 10;

/**
 * ScanHistory component
 * Shows a trend chart, and a table with what changed in each scan
 * @param {Object} props - Component props
 * @param {string} props.projectId - Project ID
 * @param {Array<Object>} props.scans - Scans of the project, newest first
 */
const ScanHistory = ({ projectId, scans }) => {
  const [page, setPage] = useState(0);

  return (
    <Paper elevation={2} sx={{ p: 2 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Scan History
      </Typography>
      <Typography variant="body2" color="textSecondary" gutterBottom>
        Open vulnerabilities after each scan
      </Typography>
      <ScanTrendChart scans={scans} />

      <TableContainer sx={{ mt: 2 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Scan</TableCell>
              <TableCell align="right">Files scanned</TableCell>
              <TableCell align="right">New</TableCell>
              <TableCell align="right">Fixed</TableCell>
              <TableCell align="right">Still found</TableCell>
              <TableCell align="right">Open</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {scans.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE).map(({ _id, createdAt, summary, changes, open }) => (
              <TableRow key={_id}>
                <TableCell>
                  <Link component={RouterLink} to={`/projects/${projectId}/scans/${_id}`}>
                    {formatDateTime(createdAt)}
                  </Link>
                </TableCell>
                <TableCell align="right">{summary.filesScanned}</TableCell>
                <TableCell align="right">{changes.added}</TableCell>
                <TableCell align="right">{changes.fixed}</TableCell>
                <TableCell align="right">{changes.remaining}</TableCell>
                <TableCell align="right">{Object.values(open).reduce((sum, count) => sum + count, 0)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {scans.length > ROWS_PER_PAGE && (
        <TablePagination
          component="div"
          count={scans.length}
          page={page}
          onPageChange={(event, newPage) => setPage(newPage)}
          rowsPerPage={ROWS_PER_PAGE}
          rowsPerPageOptions={[ROWS_PER_PAGE]}
        />
      )}
      <Box sx={{ mt: 1 }}>
        <Typography variant="caption" color="textSecondary">
          Select a scan to see what changed. "Open" leaves out findings marked as fixed, false positive or ignored.
        </Typography>
      </Box>
    </Paper>
  );
};

export default ScanHistory;
