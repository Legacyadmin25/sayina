const axios = require('axios');
const crypto = require('crypto');
const { db } = require('../config/db');
require('dotenv').config();

/**
 * PayFast URL encoding helper matching official PayFast specification:
 * RFC 3986 encoding with spaces encoded as '+'
 */
const pfEncode = (value) =>
  encodeURIComponent(String(value).trim())
    .replace(/%20/g, '+')
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Normalize free-text fields to clean ASCII so PayFast's checkout MD5 validator
 * never rejects Unicode dashes (e.g. '—') or control characters.
 */
const sanitizePayfastText = (value, maxLen = 255) =>
  String(value || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);

/**
 * Trim every value and drop blank/undefined/null entries while preserving exact PayFast key order.
 */
const compactPayfastData = (rawData) => {
  const cleaned = {};
  for (const key of Object.keys(rawData)) {
    const val = rawData[key];
    if (val === undefined || val === null) continue;
    const trimmed = String(val).trim();
    if (!trimmed) continue;
    cleaned[key] = trimmed;
  }
  return cleaned;
};

/**
 * Build PayFast parameter string preserving EXACT key order (non-empty values for checkout forms).
 */
const buildOrderedParamString = (data) => {
  return Object.keys(data)
    .filter((key) => key !== 'signature' && data[key] !== undefined && data[key] !== null && String(data[key]).trim() !== '')
    .map((key) => `${key}=${pfEncode(data[key])}`)
    .join('&');
};

/**
 * Build PayFast ITN parameter string per official PayFast spec:
 * preserves exact incoming order including blank fields, stops at 'signature'.
 */
const buildItnParamString = (data) => {
  const parts = [];
  for (const key of Object.keys(data || {})) {
    if (key === 'signature') break;
    const raw = data[key];
    const value = raw === undefined || raw === null ? '' : String(raw);
    parts.push(`${key}=${pfEncode(value)}`);
  }
  return parts.join('&');
};

/**
 * Generate PayFast MD5 signature for checkout & ITN webhooks (exact field order — NEVER sorted).
 */
const generateSignature = (data, passphraseOverride = undefined) => {
  const dataString = buildOrderedParamString(data);
  const passphrase = passphraseOverride !== undefined ? passphraseOverride : process.env.PAYFAST_PASSPHRASE;
  const signatureString = passphrase && String(passphrase).trim() !== ''
    ? `${dataString}&passphrase=${pfEncode(passphrase)}`
    : dataString;
  return crypto.createHash('md5').update(signatureString).digest('hex');
};

/**
 * Generate sorted PayFast signature for Subscription REST API calls (/subscriptions/api/*).
 */
const generateApiSignature = (data) => {
  const passphrase = process.env.PAYFAST_PASSPHRASE;
  const payload = { ...data };
  if (passphrase && String(passphrase).trim() !== '') {
    payload.passphrase = String(passphrase).trim();
  }
  const dataString = Object.keys(payload)
    .filter((key) => payload[key] !== undefined && payload[key] !== null && String(payload[key]).trim() !== '')
    .sort()
    .map((key) => `${key}=${pfEncode(payload[key])}`)
    .join('&');
  return crypto.createHash('md5').update(dataString).digest('hex');
};

/**
 * Validate PayFast signature for webhook notifications (supports ITNs with blank fields
 * and checkout-ordered payloads, always requiring exact MD5 + passphrase).
 */
const validateSignature = (data, passphraseOverride = undefined) => {
  if (!data || !data.signature) return false;
  const received = String(data.signature).trim().toLowerCase();
  const passphrase = passphraseOverride !== undefined ? passphraseOverride : process.env.PAYFAST_PASSPHRASE;
  const hashParamString = (paramStr) => {
    const sigStr = passphrase && String(passphrase).trim() !== ''
      ? `${paramStr}&passphrase=${pfEncode(passphrase)}`
      : paramStr;
    return crypto.createHash('md5').update(sigStr).digest('hex').toLowerCase();
  };
  return (
    received === hashParamString(buildItnParamString(data)) ||
    received === hashParamString(buildOrderedParamString(data))
  );
};

/**
 * Confirm ITN authenticity directly with PayFast's /eng/query/validate endpoint.
 */
const verifyPayfastServerValidation = async (data) => {
  if (process.env.NODE_ENV === 'test') {
    return true;
  }
  try {
    const validateUrl = process.env.PAYFAST_SANDBOX === 'true'
      ? 'https://sandbox.payfast.co.za/eng/query/validate'
      : 'https://www.payfast.co.za/eng/query/validate';
    const body = buildItnParamString(data);
    const response = await axios.post(validateUrl, body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 15000
    });
    return String(response.data || '').trim() === 'VALID';
  } catch (err) {
    console.error('PayFast server-to-server validation error:', err.message);
    return false;
  }
};

/**
 * Generate payment URL & signed form payload for one-time payment (SMS top-up).
 */
const generateOneTimePaymentUrl = async (paymentData) => {
  try {
    const {
      amount,
      itemName,
      itemDescription,
      email,
      firstName,
      lastName,
      returnUrl,
      cancelUrl,
      notifyUrl,
      mPaymentId,
      transactionId,
      customStr1,
      customStr2,
      customStr3
    } = paymentData;

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return { success: false, message: 'Invalid payment amount' };
    }

    const payfastUrl = process.env.PAYFAST_SANDBOX === 'true'
      ? 'https://sandbox.payfast.co.za/eng/process'
      : 'https://www.payfast.co.za/eng/process';

    const baseClient = process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za';
    const baseApi = process.env.API_URL || 'https://api.sayina.co.za';

    // Exact PayFast field order (sanitized to ASCII & compacted before signing)
    const data = compactPayfastData({
      merchant_id: process.env.PAYFAST_MERCHANT_ID || '',
      merchant_key: process.env.PAYFAST_MERCHANT_KEY || '',
      return_url: returnUrl || `${baseClient}/account/sms-topup?status=success`,
      cancel_url: cancelUrl || `${baseClient}/account/sms-topup?status=cancelled`,
      notify_url: notifyUrl || `${baseApi}/api/v1/webhooks/payfast`,
      name_first: sanitizePayfastText(firstName, 100),
      name_last: sanitizePayfastText(lastName, 100),
      email_address: email,
      m_payment_id: mPaymentId || transactionId || customStr1 || '',
      amount: numericAmount.toFixed(2),
      item_name: sanitizePayfastText(itemName, 100),
      item_description: sanitizePayfastText(itemDescription, 255),
      custom_str1: customStr1 || '',
      custom_str2: customStr2 || '',
      custom_str3: customStr3 || ''
    });

    data.signature = generateSignature(data);

    return {
      success: true,
      paymentUrl: payfastUrl,
      paymentData: data
    };
  } catch (error) {
    console.error('Error generating payment URL:', error);
    return {
      success: false,
      message: 'Failed to generate payment URL',
      error: error.message
    };
  }
};

/**
 * Generate subscription payment URL & signed form payload (recurring monthly).
 */
const generateSubscriptionUrl = async (subscriptionData) => {
  try {
    const {
      amount,
      itemName,
      itemDescription,
      email,
      firstName,
      lastName,
      returnUrl,
      cancelUrl,
      notifyUrl,
      mPaymentId,
      transactionId,
      customStr1,
      customStr2,
      customStr3,
      frequency,
      cycles
    } = subscriptionData;

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return { success: false, message: 'Invalid subscription amount' };
    }

    const payfastUrl = process.env.PAYFAST_SANDBOX === 'true'
      ? 'https://sandbox.payfast.co.za/eng/process'
      : 'https://www.payfast.co.za/eng/process';

    const baseClient = process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za';
    const baseApi = process.env.API_URL || 'https://api.sayina.co.za';

    if (process.env.PAYFAST_SANDBOX !== 'true' && !String(process.env.PAYFAST_PASSPHRASE || '').trim()) {
      console.warn('[PayFast] Warning: PAYFAST_PASSPHRASE is empty in live mode. PayFast requires a passphrase for subscriptions.');
    }

    // Exact PayFast field order (sanitized to ASCII & compacted before signing)
    const data = compactPayfastData({
      merchant_id: process.env.PAYFAST_MERCHANT_ID || '',
      merchant_key: process.env.PAYFAST_MERCHANT_KEY || '',
      return_url: returnUrl || `${baseClient}/account/subscription?status=success`,
      cancel_url: cancelUrl || `${baseClient}/account/subscription?status=cancelled`,
      notify_url: notifyUrl || `${baseApi}/api/v1/webhooks/payfast`,
      name_first: sanitizePayfastText(firstName, 100),
      name_last: sanitizePayfastText(lastName, 100),
      email_address: email,
      m_payment_id: mPaymentId || transactionId || customStr1 || '',
      amount: numericAmount.toFixed(2),
      item_name: sanitizePayfastText(itemName, 100),
      item_description: sanitizePayfastText(itemDescription, 255),
      custom_str1: customStr1 || '',
      custom_str2: customStr2 || '',
      custom_str3: customStr3 || '',
      subscription_type: '1',
      billing_date: new Date().toISOString().split('T')[0],
      recurring_amount: numericAmount.toFixed(2),
      frequency: String(frequency || 3), // 3 = Monthly
      cycles: String(cycles || 0) // 0 = Indefinite
    });

    data.signature = generateSignature(data);

    return {
      success: true,
      paymentUrl: payfastUrl,
      paymentData: data
    };
  } catch (error) {
    console.error('Error generating subscription URL:', error);
    return {
      success: false,
      message: 'Failed to generate subscription URL',
      error: error.message
    };
  }
};

/**
 * Fetch subscription details from PayFast.
 */
const fetchSubscription = async (token) => {
  try {
    const apiUrl = process.env.PAYFAST_SANDBOX === 'true'
      ? 'https://api.payfast.co.za/subscriptions'
      : 'https://api.payfast.co.za/subscriptions';
    const timestamp = new Date().toISOString().slice(0, 19);
    const headers = {
      'merchant-id': process.env.PAYFAST_MERCHANT_ID,
      version: 'v1',
      timestamp
    };
    headers.signature = generateApiSignature({
      'merchant-id': headers['merchant-id'],
      version: headers.version,
      timestamp
    });

    const params = process.env.PAYFAST_SANDBOX === 'true' ? { testing: 'true' } : {};
    const response = await axios.get(`${apiUrl}/${token}/fetch`, { headers, params });
    return { success: true, data: response.data };
  } catch (error) {
    console.error('Error fetching subscription:', error.response?.data || error.message);
    return {
      success: false,
      message: 'Failed to fetch subscription details',
      error: error.response?.data || error.message
    };
  }
};

/**
 * Cancel subscription in PayFast.
 */
const cancelSubscription = async (token) => {
  try {
    const timestamp = new Date().toISOString().slice(0, 19);
    const headers = {
      'merchant-id': process.env.PAYFAST_MERCHANT_ID,
      version: 'v1',
      timestamp
    };
    headers.signature = generateApiSignature({
      'merchant-id': headers['merchant-id'],
      version: headers.version,
      timestamp
    });

    const params = process.env.PAYFAST_SANDBOX === 'true' ? { testing: 'true' } : {};
    const response = await axios.put(`https://api.payfast.co.za/subscriptions/${token}/cancel`, {}, { headers, params });
    return { success: true, data: response.data };
  } catch (error) {
    console.error('Error cancelling subscription:', error.response?.data || error.message);
    return {
      success: false,
      message: 'Failed to cancel subscription',
      error: error.response?.data || error.message
    };
  }
};

/**
 * Process PayFast payment notification (ITN) with signature check, merchant check,
 * server-to-server validation, amount check, and idempotency.
 *
 * Aligned custom fields:
 * - m_payment_id: internal transaction UUID
 * - custom_str1: org_id
 * - custom_str2: 'subscription' | 'sms_topup'
 * - custom_str3: plan_id
 */
const processPaymentNotification = async (data) => {
  try {
    if (!validateSignature(data)) {
      return { success: false, message: 'Invalid signature' };
    }

    if (process.env.PAYFAST_MERCHANT_ID && data.merchant_id && String(data.merchant_id) !== String(process.env.PAYFAST_MERCHANT_ID)) {
      return { success: false, message: 'Merchant ID mismatch' };
    }

    const serverValid = await verifyPayfastServerValidation(data);
    if (!serverValid) {
      return { success: false, message: 'PayFast server validation failed' };
    }

    const {
      payment_status,
      m_payment_id,
      pf_payment_id,
      amount_gross,
      amount_fee,
      amount_net,
      custom_str1,
      custom_str2,
      custom_str3,
      token
    } = data;

    // Idempotency check
    if (pf_payment_id) {
      const existingCompleted = await db('transactions')
        .where({ payfast_payment_id: String(pf_payment_id), status: 'completed' })
        .first();
      if (existingCompleted) {
        return { success: true, message: 'Duplicate payment notification already processed' };
      }
    }

    const orgId = custom_str1;
    const paymentType = custom_str2 || 'unknown';
    const planId = custom_str3;
    const transactionId = m_payment_id;

    if (!orgId) {
      return { success: false, message: 'Missing organization ID' };
    }

    const organization = await db('organizations').where({ id: orgId }).first();
    if (!organization) {
      return { success: false, message: 'Organization not found' };
    }

    if (payment_status !== 'COMPLETE') {
      if (transactionId) {
        await db('transactions')
          .where({ id: transactionId, org_id: orgId })
          .update({
            status: payment_status === 'CANCELLED' ? 'cancelled' : 'failed',
            payfast_payment_id: pf_payment_id || null,
            updated_at: db.fn.now()
          })
          .catch(() => {});
      }
      return { success: true, message: `Payment notification received with status: ${payment_status}` };
    }

    if (!planId) {
      return { success: false, message: 'Missing plan ID' };
    }

    const plan = await db('plans').where({ id: planId }).first();
    if (!plan) {
      return { success: false, message: 'Plan not found' };
    }

    // Amount verification (cents tolerance of R1.00 for rounding)
    const grossCents = Math.round(parseFloat(amount_gross || '0') * 100);
    if (!Number.isFinite(grossCents) || Math.abs(grossCents - Number(plan.price)) > 100) {
      return { success: false, message: 'Payment amount mismatch' };
    }

    if (paymentType === 'subscription') {
      await db.transaction(async (trx) => {
        // Cancel all other active or promo subscriptions for this org
        await trx('subscriptions')
          .where('org_id', orgId)
          .whereIn('status', ['active', 'promo'])
          .update({ status: 'cancelled', cancelled_at: trx.fn.now(), updated_at: trx.fn.now() });

        const nextBillingDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        const [newSub] = await trx('subscriptions')
          .insert({
            org_id: orgId,
            plan_id: planId,
            payfast_token: token || null,
            status: 'active',
            start_date: trx.fn.now(),
            next_billing_date: nextBillingDate.toISOString(),
            created_at: trx.fn.now(),
            updated_at: trx.fn.now()
          })
          .returning('*');

        if (plan.sms_credits > 0) {
          await trx('organizations')
            .where({ id: orgId })
            .andWhere('sms_credits', '<', plan.sms_credits)
            .update({ sms_credits: plan.sms_credits, updated_at: trx.fn.now() });
        }

        const txMeta = JSON.stringify({
          payment_id: transactionId,
          payfast_payment_id: pf_payment_id,
          plan_id: planId,
          plan_name: plan.name,
          amount_gross,
          amount_fee,
          amount_net,
          token
        });

        const updatedRows = transactionId
          ? await trx('transactions')
              .where({ id: transactionId, org_id: orgId })
              .update({
                subscription_id: newSub.id,
                payfast_payment_id: pf_payment_id || null,
                status: 'completed',
                metadata: txMeta,
                updated_at: trx.fn.now()
              })
          : 0;

        if (!updatedRows) {
          await trx('transactions').insert({
            org_id: orgId,
            subscription_id: newSub.id,
            payfast_payment_id: pf_payment_id || null,
            type: 'subscription',
            amount: grossCents,
            currency: 'ZAR',
            status: 'completed',
            metadata: txMeta
          });
        }

        await trx('system_logs').insert({
          action: 'subscription_payment_received',
          metadata: JSON.stringify({
            org_id: orgId,
            plan_id: planId,
            plan_name: plan.name,
            amount: amount_gross,
            payment_id: pf_payment_id
          })
        });
      });

      return { success: true, message: 'Subscription payment processed successfully' };
    }

    if (paymentType === 'sms_topup') {
      await db.transaction(async (trx) => {
        await trx('organizations')
          .where({ id: orgId })
          .increment('sms_credits', Number(plan.sms_credits) || 0);

        const txMeta = JSON.stringify({
          payment_id: transactionId,
          payfast_payment_id: pf_payment_id,
          sms_plan_id: planId,
          sms_plan_name: plan.name,
          sms_credits: plan.sms_credits,
          amount_gross,
          amount_fee,
          amount_net
        });

        const updatedRows = transactionId
          ? await trx('transactions')
              .where({ id: transactionId, org_id: orgId })
              .update({
                payfast_payment_id: pf_payment_id || null,
                status: 'completed',
                metadata: txMeta,
                updated_at: trx.fn.now()
              })
          : 0;

        if (!updatedRows) {
          await trx('transactions').insert({
            org_id: orgId,
            payfast_payment_id: pf_payment_id || null,
            type: 'sms_topup',
            amount: grossCents,
            currency: 'ZAR',
            status: 'completed',
            metadata: txMeta
          });
        }

        await trx('system_logs').insert({
          action: 'sms_topup_payment_received',
          metadata: JSON.stringify({
            org_id: orgId,
            sms_plan_id: planId,
            sms_plan_name: plan.name,
            sms_credits: plan.sms_credits,
            amount: amount_gross,
            payment_id: pf_payment_id
          })
        });
      });

      return { success: true, message: 'SMS top-up payment processed successfully' };
    }

    return { success: true, message: `Payment notification received for type: ${paymentType}` };
  } catch (error) {
    console.error('Error processing payment notification:', error);
    return {
      success: false,
      message: 'Failed to process payment notification',
      error: error.message
    };
  }
};

module.exports = {
  buildItnParamString,
  generateSignature,
  generateApiSignature,
  validateSignature,
  verifyPayfastServerValidation,
  generateOneTimePaymentUrl,
  generateSubscriptionUrl,
  fetchSubscription,
  cancelSubscription,
  processPaymentNotification
};
