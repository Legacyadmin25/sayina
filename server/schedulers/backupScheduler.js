/**
 * Scheduled Database Backup (AWS S3 — af-south-1 Cape Town)
 *
 * Exports critical PostgreSQL tables as encrypted JSON backups to S3
 * (with AES-256 server-side encryption). Sensitive credential fields are
 * stripped from the users table before export.
 */

const cron = require('node-cron');
const { db } = require('../config/db');
const logger = require('../config/winston');
const { isS3Configured, uploadBuffer } = require('../services/storageService');

const SENSITIVE_USER_FIELDS = new Set([
  'password',
  'reset_password_token',
  'resetPasswordToken',
  'verification_token',
  'verificationToken'
]);

const sanitizeRow = (table, row) => {
  if (table !== 'users' || !row || typeof row !== 'object') {
    return row;
  }
  const clean = {};
  for (const [key, value] of Object.entries(row)) {
    if (!SENSITIVE_USER_FIELDS.has(key)) {
      clean[key] = value;
    }
  }
  return clean;
};

/**
 * Export critical tables as JSON and upload to S3 with AES-256 SSE.
 * Cleanly skips when S3 is not configured.
 */
async function runBackup() {
  if (!isS3Configured()) {
    logger.warn('Skipping scheduled backup: S3 storage is not configured');
    return { skipped: true, reason: 'S3 not configured' };
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const tables = [
    'organizations', 'users', 'plans', 'subscriptions',
    'envelopes', 'documents', 'signers', 'fields',
    'events', 'system_logs', 'sms_logs', 'transactions',
    'promo_codes', 'promo_code_redemptions', 'templates'
  ];

  logger.info(`Starting S3 database backup: ${timestamp}`);
  let successCount = 0;
  let errorCount = 0;

  for (const table of tables) {
    try {
      const exists = await db.schema.hasTable(table);
      if (!exists) continue;

      const rows = await db(table).select('*');
      if (rows.length === 0) continue;

      const safeRows = rows.map((row) => sanitizeRow(table, row));
      const payload = Buffer.from(JSON.stringify(safeRows, null, 2), 'utf8');
      const key = `backups/${timestamp}/${table}.json`;

      await uploadBuffer(key, payload, 'application/json', {
        table,
        row_count: String(safeRows.length),
        backup_timestamp: timestamp
      });

      successCount++;
      logger.info(`Backed up ${table}: ${safeRows.length} rows -> s3://${process.env.S3_BUCKET}/${key}`);
    } catch (err) {
      errorCount++;
      logger.error(`Backup failed for ${table}: ${err.message}`);
    }
  }

  logger.info(`S3 backup completed: ${successCount} tables backed up, ${errorCount} errors`);
  return { skipped: false, successCount, errorCount, timestamp };
}

/**
 * Schedule daily backup at 00:00 UTC (02:00 SAST).
 */
function scheduleBackups() {
  cron.schedule('0 0 * * *', async () => {
    try {
      await runBackup();
    } catch (err) {
      logger.error(`Scheduled backup failed: ${err.message}`);
    }
  });

  logger.info('Backup scheduler initialized: daily at 00:00 UTC (02:00 SAST)');
}

module.exports = { scheduleBackups, runBackup };
