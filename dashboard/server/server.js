/**
 * OWASP Scanner Dashboard - Server
 * Main entry point for the Express server
 */

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config();

// Import routes
const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const scanRoutes = require('./routes/scans');
const vulnerabilityRoutes = require('./routes/vulnerabilities');
const { upgradeStoredScans } = require('./services/findings');

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 5001;

// Middleware
app.use(cors());
app.use(morgan('dev'));

// Scans can be large, so this route reads the request body itself
app.use('/api/scans', scanRoutes);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/vulnerabilities', vulnerabilityRoutes);

// Serve static assets in production
if (process.env.NODE_ENV === 'production') {
  // Set static folder
  app.use(express.static(path.join(__dirname, '../client/build')));

  app.get('*', (req, res) => {
    res.sendFile(path.resolve(__dirname, '../client/build', 'index.html'));
  });
}

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  // Errors in the request itself, such as a body that is too large, have a status
  res.status(err.status || 500).json({
    message: err.message,
    error: process.env.NODE_ENV === 'production' ? {} : err
  });
});

// Connect to MongoDB, then start the server
async function start() {
  const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/owasp-scanner';
  await mongoose.connect(MONGO_URI);
  console.log('MongoDB connected');

  const upgraded = await upgradeStoredScans();
  if (upgraded > 0) console.log(`Linked the earlier scans of ${upgraded} project(s)`);

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

if (require.main === module) {
  start().catch(err => {
    console.error('Could not start the server:', err);
    process.exit(1);
  });
}

module.exports = app; // For testing