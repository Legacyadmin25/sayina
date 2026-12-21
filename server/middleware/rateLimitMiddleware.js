const rateLimit = require('express-rate-limit');
const { ApiError } = require('./errorMiddleware');
const { logSecurityEvent } = require('../services/loggerService');
const { redisClient } = require('../config/redis');

/**
 * Configure Redis store per limiter with a unique prefix, reusing the shared
 * redisClient. Falls back to in-memory store in test/dev or when REDIS_URL is absent.
 */
const configureStore = (prefixName) => {
  if (process.env.REDIS_URL && process.env.NODE_ENV !== 'test') {
    try {
      const RedisStore = require('rate-limit-redis').default || require('rate-limit-redis');
      return new RedisStore({
        sendCommand: (...args) => redisClient.call(...args),
        prefix: `rl:sayina:${prefixName}:`
      });
    } catch (err) {
      console.warn('Redis rate-limit store unavailable, using memory store:', err.message);
      return undefined;
    }
  }
  return undefined;
};

const safeLogSecurityEvent = (payload) => {
  try {
    Promise.resolve(logSecurityEvent(payload)).catch(() => {});
  } catch (_) {
    // Never break rate limiting response due to logging
  }
};

/**
 * Global rate limiter for all API routes
 */
const globalLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10), // 15 minutes default
  max: parseInt(process.env.RATE_LIMIT_MAX || '300', 10), // 300 requests per windowMs default
  standardHeaders: true,
  legacyHeaders: false,
  store: configureStore('global'),
  handler: (req, res, next) => {
    safeLogSecurityEvent({
      user_id: req.user ? req.user.id : null,
      event_type: 'rate_limit_exceeded',
      ip_address: req.ip,
      user_agent: req.headers['user-agent'],
      metadata: {
        path: req.path,
        method: req.method
      }
    });
    next(new ApiError(429, 'Too many requests, please try again later'));
  }
});

/**
 * Authentication rate limiter for login and registration
 */
const authLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // Limit each IP to 10 login/registration attempts per hour
  standardHeaders: true,
  legacyHeaders: false,
  store: configureStore('auth'),
  handler: (req, res, next) => {
    safeLogSecurityEvent({
      user_id: null,
      event_type: 'auth_rate_limit_exceeded',
      ip_address: req.ip,
      user_agent: req.headers['user-agent'],
      metadata: {
        path: req.path,
        method: req.method,
        email: req.body?.email
      }
    });
    next(new ApiError(429, 'Too many authentication attempts, please try again later'));
  }
});

/**
 * OTP rate limiter for sending OTPs
 */
const otpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // Limit each IP to 5 OTP requests per hour
  standardHeaders: true,
  legacyHeaders: false,
  store: configureStore('otp'),
  handler: (req, res, next) => {
    safeLogSecurityEvent({
      user_id: req.user ? req.user.id : null,
      event_type: 'otp_rate_limit_exceeded',
      ip_address: req.ip,
      user_agent: req.headers['user-agent'],
      metadata: {
        path: req.path,
        method: req.method
      }
    });
    next(new ApiError(429, 'Too many OTP requests, please try again later'));
  }
});

/**
 * API key rate limiter for API access
 */
const apiKeyLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // Limit each API key to 60 requests per minute (1 req/sec)
  standardHeaders: true,
  legacyHeaders: false,
  store: configureStore('apikey'),
  keyGenerator: (req) => req.headers['x-api-key'] || req.ip,
  handler: (req, res, next) => {
    safeLogSecurityEvent({
      user_id: req.user ? req.user.id : null,
      event_type: 'api_key_rate_limit_exceeded',
      ip_address: req.ip,
      user_agent: req.headers['user-agent'],
      metadata: {
        path: req.path,
        method: req.method,
        api_key: req.headers['x-api-key'] ? '***' : null
      }
    });
    next(new ApiError(429, 'API rate limit exceeded, please reduce request frequency'));
  }
});

/**
 * Webhook rate limiter
 */
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // Limit each IP to 30 webhook requests per minute
  standardHeaders: true,
  legacyHeaders: false,
  store: configureStore('webhook'),
  handler: (req, res, next) => {
    safeLogSecurityEvent({
      user_id: null,
      event_type: 'webhook_rate_limit_exceeded',
      ip_address: req.ip,
      user_agent: req.headers['user-agent'],
      metadata: {
        path: req.path,
        method: req.method
      }
    });
    next(new ApiError(429, 'Webhook rate limit exceeded'));
  }
});

/**
 * Document upload rate limiter
 */
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 50, // Limit each IP to 50 uploads per hour
  standardHeaders: true,
  legacyHeaders: false,
  store: configureStore('upload'),
  handler: (req, res, next) => {
    safeLogSecurityEvent({
      user_id: req.user ? req.user.id : null,
      event_type: 'upload_rate_limit_exceeded',
      ip_address: req.ip,
      user_agent: req.headers['user-agent'],
      metadata: {
        path: req.path,
        method: req.method
      }
    });
    next(new ApiError(429, 'Upload rate limit exceeded, please try again later'));
  }
});

module.exports = {
  globalLimiter,
  authLimiter,
  otpLimiter,
  apiKeyLimiter,
  webhookLimiter,
  uploadLimiter
};
