const dns = require('dns').promises;
const { db } = require('../config/db');
const { ApiError } = require('../middleware/errorMiddleware');
const { processPaymentNotification, validateSignature } = require('../services/paymentService');

const toUint32 = (a, b, c, d) => (((a << 24) | (b << 16) | (c << 8) | d) >>> 0);

// Complete official PayFast IPv4 ranges (legacy + AS328501 + dedicated ITN)
const PAYFAST_IP_RANGES = [
  { start: toUint32(197, 97, 145, 144), end: toUint32(197, 97, 145, 159) }, // 197.97.145.144/28
  { start: toUint32(41, 74, 179, 192), end: toUint32(41, 74, 179, 223) },  // 41.74.179.192/27
  { start: toUint32(102, 216, 36, 0), end: toUint32(102, 216, 36, 255) },  // 102.216.36.0/24
  { start: toUint32(102, 216, 37, 0), end: toUint32(102, 216, 37, 255) },  // 102.216.37.0/24
  { start: toUint32(102, 64, 112, 0), end: toUint32(102, 64, 113, 255) },  // 102.64.112.0/23
  { start: toUint32(144, 126, 193, 139), end: toUint32(144, 126, 193, 139) }, // 144.126.193.139/32
];

const PAYFAST_HOSTS = ['www.payfast.co.za', 'w1w.payfast.co.za', 'w2w.payfast.co.za'];
const PAYFAST_DNS_CACHE_TTL_MS = 15 * 60 * 1000;
let payfastDnsCache = { ips: new Set(), expiresAt: 0 };

const getResolvedPayfastIps = async () => {
  if (Date.now() < payfastDnsCache.expiresAt && payfastDnsCache.ips.size > 0) {
    return payfastDnsCache.ips;
  }
  const results = await Promise.allSettled(PAYFAST_HOSTS.map((host) => dns.resolve4(host)));
  const resolved = new Set();
  for (const r of results) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) {
      for (const ip of r.value) {
        resolved.add(ip);
      }
    }
  }
  if (resolved.size > 0) {
    payfastDnsCache = { ips: resolved, expiresAt: Date.now() + PAYFAST_DNS_CACHE_TTL_MS };
  }
  return resolved;
};

const isValidPayfastIp = async (rawIp, { skipDns = false } = {}) => {
  const normalized = String(rawIp || '')
    .split(',')[0]
    .trim()
    .replace(/^::ffff:/i, '');
  if (!normalized) return false;

  const ipParts = normalized.split('.').map(Number);
  const isIPv4 = ipParts.length === 4 && ipParts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
  if (!isIPv4) return false;

  const ipNum = toUint32(ipParts[0], ipParts[1], ipParts[2], ipParts[3]);
  if (PAYFAST_IP_RANGES.some((range) => ipNum >= range.start && ipNum <= range.end)) {
    return true;
  }

  if (!skipDns && process.env.NODE_ENV !== 'test') {
    try {
      const resolvedIps = await getResolvedPayfastIps();
      if (resolvedIps.has(normalized)) {
        return true;
      }
    } catch (_) {
      // Fail closed to static ranges if DNS resolution fails
    }
  }

  return false;
};

/**
 * @desc    Handle PayFast payment notifications (ITN)
 * @route   POST /api/v1/webhooks/payfast
 * @access  Public
 */
const handlePayfastWebhook = async (req, res, next) => {
  try {
    // Validate PayFast source IP in production (skip in sandbox testing)
    if (process.env.PAYFAST_SANDBOX !== 'true') {
      const validIp = await isValidPayfastIp(req.ip);
      if (!validIp) {
        console.error(`PayFast webhook rejected: untrusted IP ${req.ip}`);
        return res.status(403).send('Forbidden');
      }
    }

    const data = req.body;

    // Basic validation
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).send('No data received');
    }

    // Log webhook event (omit sensitive payment details in production)
    console.log('PayFast webhook received:', data.m_payment_id || 'unknown');

    // Validate signature
    if (!validateSignature(data)) {
      console.error('Invalid PayFast signature');
      return res.status(400).send('Invalid signature');
    }

    // Process payment notification
    const result = await processPaymentNotification(data);

    if (!result.success) {
      console.error('Failed to process PayFast notification:', result.message);
      return res.status(400).send(result.message);
    }

    // Log webhook event (best-effort so logging issues never fail payment acknowledgement)
    try {
      await db('system_logs').insert({
        action: 'payfast_webhook_received',
        metadata: JSON.stringify({
          payment_status: data.payment_status,
          m_payment_id: data.m_payment_id,
          pf_payment_id: data.pf_payment_id,
          item_name: data.item_name,
          amount_gross: data.amount_gross,
          custom_str1: data.custom_str1,
          custom_str2: data.custom_str2
        })
      });
    } catch (logError) {
      console.error('Failed to log PayFast webhook receipt:', logError.message);
    }

    // Return 200 OK to acknowledge receipt
    res.status(200).send('OK');
  } catch (error) {
    console.error('Error handling PayFast webhook:', error);
    
    // Always return 200 OK to PayFast to prevent retries
    res.status(200).send('OK');
    
    // Log the error
    try {
      await db('system_logs').insert({
        action: 'payfast_webhook_error',
        metadata: JSON.stringify({
          error: error.message,
          stack: error.stack
        })
      });
    } catch (logError) {
      console.error('Failed to log PayFast webhook error:', logError);
    }
  }
};

/**
 * @desc    Handle BulkSMS delivery status updates
 * @route   POST /api/v1/webhooks/bulksms
 * @access  Public
 */
const handleBulkSmsWebhook = async (req, res, next) => {
  try {
    if (process.env.BULKSMS_WEBHOOK_SECRET) {
      const provided = req.headers['x-webhook-secret'] || req.query.secret;
      if (provided !== process.env.BULKSMS_WEBHOOK_SECRET) {
        return res.status(403).send('Forbidden');
      }
    }

    const data = req.body;

    // Basic validation
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).send('No data received');
    }

    // Log webhook event (omit recipient details)
    console.log('BulkSMS webhook received:', data.id || 'unknown', data.status || 'unknown');

    // Extract delivery status
    const { id, status, to, error } = data;

    if (!id || !status) {
      return res.status(400).send('Missing required fields');
    }

    // Log delivery status
    await db('system_logs').insert({
      action: 'bulksms_status_update',
      metadata: JSON.stringify({
        message_id: id,
        status,
        recipient: to,
        error: error || null
      })
    });

    // Return 200 OK to acknowledge receipt
    res.status(200).send('OK');
  } catch (error) {
    console.error('Error handling BulkSMS webhook:', error);
    
    // Always return 200 OK to BulkSMS to prevent retries
    res.status(200).send('OK');
    
    // Log the error
    try {
      await db('system_logs').insert({
        action: 'bulksms_webhook_error',
        metadata: JSON.stringify({
          error: error.message,
          stack: error.stack
        })
      });
    } catch (logError) {
      console.error('Failed to log BulkSMS webhook error:', logError);
    }
  }
};

module.exports = {
  isValidPayfastIp,
  handlePayfastWebhook,
  handleBulkSmsWebhook
};
