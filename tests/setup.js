/**
 * Jest Test Setup (PostgreSQL / Stateless Core Test Suite)
 *
 * Replaces the legacy MongoMemoryServer/Mongoose setup.
 */

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-jest';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-for-jest';
process.env.PAYFAST_PASSPHRASE = process.env.PAYFAST_PASSPHRASE || 'test-passphrase';
process.env.PAYFAST_SANDBOX = 'true';
process.env.PAYFAST_MERCHANT_ID = '10000100';
process.env.PAYFAST_MERCHANT_KEY = '46f0cd694581a';
process.env.ALLOW_LOCAL_STORAGE = 'true';

jest.setTimeout(20000);
