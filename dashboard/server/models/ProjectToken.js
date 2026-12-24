/**
 * Project Token Model
 * Lets a build upload scans to one project, without a personal login
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const Schema = mongoose.Schema;

// The CLI recognises a project token by this prefix too
const PREFIX = 'owasp_ci_';

const ProjectTokenSchema = new Schema({
  projectId: {
    type: Schema.Types.ObjectId,
    ref: 'Project',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  // The token itself is not stored. It is random, so a fast hash is enough.
  tokenHash: {
    type: String,
    required: true,
    unique: true,
    select: false
  },
  // Helps to tell tokens apart
  lastCharacters: {
    type: String,
    required: true
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // Without a date, the token works until it is revoked
  expiresAt: Date,
  lastUsedAt: Date
}, {
  timestamps: true
});

const hash = token => crypto.createHash('sha256').update(token).digest('hex');

ProjectTokenSchema.statics.isProjectToken = token => token.startsWith(PREFIX);

/**
 * Create a token
 * @param {Object} fields - projectId, name, createdBy and optionally expiresAt
 * @returns {Promise<Object>} "token" with the only copy of the token, and the saved "document"
 */
ProjectTokenSchema.statics.issue = async function(fields) {
  const token = PREFIX + crypto.randomBytes(32).toString('hex');
  const document = await this.create({ ...fields, tokenHash: hash(token), lastCharacters: token.slice(-4) });
  return { token, document };
};

/** Find the document of a token that has not expired, and note that it was used */
ProjectTokenSchema.statics.use = function(token) {
  return this.findOneAndUpdate(
    { tokenHash: hash(token), $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
    { $set: { lastUsedAt: new Date() } },
    { new: true }
  );
};

module.exports = mongoose.model('ProjectToken', ProjectTokenSchema);
