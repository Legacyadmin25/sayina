/**
 * Logger Middleware
 * 
 * This middleware integrates Winston and Morgan for HTTP request logging
 */

const morgan = require('morgan');
const logger = require('../config/winston');

const SENSITIVE_KEYS = new Set([
  'password',
  'current_password',
  'new_password',
  'credit_card',
  'token',
  'refresh_token',
  'refreshToken',
  'api_key',
  'otp',
  'passphrase',
  'signature',
  'value'
]);

const sanitizeForLog = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeForLog);
  const clean = {};
  for (const [key, val] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key)) {
      clean[key] = '[REDACTED]';
    } else if (typeof val === 'string' && val.length > 300) {
      clean[key] = `${val.slice(0, 300)}...[truncated ${val.length} chars]`;
    } else if (val && typeof val === 'object') {
      clean[key] = sanitizeForLog(val);
    } else {
      clean[key] = val;
    }
  }
  return clean;
};

// Define custom Morgan token for request body (dev only)
morgan.token('body', (req) => {
  if (process.env.NODE_ENV === 'production') return '';
  return JSON.stringify(sanitizeForLog(req.body || {}));
});

// Define custom Morgan token for response body (in development only)
morgan.token('response', (req, res) => {
  if (process.env.NODE_ENV !== 'development') return '';
  
  const rawResponse = res.__morgan_body_response;
  if (!rawResponse) return '';
  
  try {
    const parsedResponse = JSON.parse(rawResponse);
    
    // Remove sensitive information
    if (parsedResponse.token) parsedResponse.token = '[REDACTED]';
    if (parsedResponse.data && parsedResponse.data.token) parsedResponse.data.token = '[REDACTED]';
    
    return JSON.stringify(parsedResponse);
  } catch (e) {
    return '';
  }
});

// Omit request body in production to avoid leaking PII/OTPs/signatures
const morganFormat = process.env.NODE_ENV === 'production'
  ? ':remote-addr :method :url :status :response-time ms'
  : ':remote-addr :method :url :status :response-time ms - :body';

// Create middleware
const loggerMiddleware = morgan(morganFormat, { stream: logger.stream });

// Response body capture middleware (for development only)
const responseCapture = (req, res, next) => {
  if (process.env.NODE_ENV !== 'development') return next();
  
  // Store original write and end functions
  const originalWrite = res.write;
  const originalEnd = res.end;
  
  // Create a buffer to hold response chunks
  const chunks = [];
  
  // Override write function
  res.write = function(chunk) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return originalWrite.apply(res, arguments);
  };
  
  // Override end function
  res.end = function(chunk) {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString('utf8');
    res.__morgan_body_response = body;
    return originalEnd.apply(res, arguments);
  };
  
  next();
};

// Error logger
const errorLogger = (err, req, res, next) => {
  logger.error({
    message: err.message,
    stack: err.stack,
    method: req.method,
    url: req.url,
    ip: req.ip,
    user: req.user ? req.user.id : 'unauthenticated'
  });
  
  next(err);
};

module.exports = {
  loggerMiddleware,
  responseCapture,
  errorLogger
};
