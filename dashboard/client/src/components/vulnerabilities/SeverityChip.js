import React from 'react';
import { Chip } from '@mui/material';
import { SEVERITY_COLORS } from '../../utils/vulnerabilities';

const SeverityChip = ({ severity }) => (
  <Chip
    label={severity.toUpperCase()}
    size="small"
    sx={{ backgroundColor: SEVERITY_COLORS[severity], color: 'white' }}
  />
);

export default SeverityChip;
