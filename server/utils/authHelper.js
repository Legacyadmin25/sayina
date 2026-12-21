/**
 * Auth Helper
 *
 * Provides authentication utility functions used primarily by test suites.
 */

const jwt = require('jsonwebtoken');

/**
 * Generate a signed JWT for a test/service user.
 * @param {Object} payload - Token payload (e.g. { id, email, role })
 * @param {string} [expiresIn='1h'] - Token expiry
 * @returns {string} Signed JWT string
 */
const generateAuthToken = (payload, expiresIn = '1h') => {
  const secret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'test' ? 'test-secret' : null);
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return jwt.sign(payload, secret, { expiresIn });
};

module.exports = { generateAuthToken };
