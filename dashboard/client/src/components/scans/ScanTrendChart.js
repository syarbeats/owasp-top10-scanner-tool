import React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTheme } from '@mui/material';
import { SEVERITIES, SEVERITY_COLORS, capitalize, formatDateTime } from '../../utils/vulnerabilities';

const MAX_SCANS = 30;

/**
 * ScanTrendChart component
 * Shows the open vulnerabilities after each scan, by severity
 * @param {Object} props - Component props
 * @param {Array<Object>} props.scans - Scans of a project, newest first
 */
const ScanTrendChart = ({ scans }) => {
  const { palette } = useTheme();
  const data = scans.slice(0, MAX_SCANS).reverse().map(({ _id, createdAt, open }) => ({ _id, createdAt, ...open }));
  const dates = new Map(data.map(({ _id, createdAt }) => [_id, createdAt]));
  const formatDay = id => new Date(dates.get(id)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const axis = { stroke: palette.divider, tick: { fill: palette.text.secondary, fontSize: 12 }, tickLine: false };

  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={palette.divider} />
        <XAxis dataKey="_id" tickFormatter={formatDay} {...axis} />
        <YAxis allowDecimals={false} {...axis} />
        <Tooltip
          cursor={{ fill: palette.action.hover }}
          labelFormatter={id => (dates.has(id) ? formatDateTime(dates.get(id)) : '')}
          itemStyle={{ color: palette.text.primary }}
        />
        <Legend formatter={name => <span style={{ color: palette.text.primary }}>{name}</span>} />
        {SEVERITIES.map(severity => (
          <Bar
            key={severity}
            dataKey={severity}
            name={capitalize(severity)}
            stackId="open"
            fill={SEVERITY_COLORS[severity]}
            stroke={palette.background.paper}
            maxBarSize={24}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
};

export default ScanTrendChart;
