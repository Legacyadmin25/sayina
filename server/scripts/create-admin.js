#!/usr/bin/env node
/**
 * Idempotent Sayina Superuser / Admin Provisioning Script
 *
 * Creates or promotes a user to role='admin' (unlocking /admin/promo-codes,
 * /api/v1/admin/promo-codes, and /api/v1/admin/backup), ensures email is verified,
 * normalizes SA phone numbers to E.164, and attaches the unlimited Enterprise plan
 * with 500 SMS credits.
 *
 * Usage inside Docker VPS:
 *   docker compose exec api node server/scripts/create-admin.js \
 *     --first "Jacques" --last "Surendorff" \
 *     --email "info@legacybit.co.za" --phone "0789809050" \
 *     --org "LegacyBit Technologies"
 */

require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../config/db');
const { formatPhoneNumber } = require('../services/otpService');

const ENTERPRISE_PLAN_ID = '55555555-5555-5555-5555-555555555555';
const MIN_SMS_CREDITS = 500;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const emailRaw = args.email || process.env.ADMIN_EMAIL || '';
  const email = emailRaw.trim().toLowerCase();
  const firstName = (args.first || process.env.ADMIN_FIRST_NAME || 'Admin').trim();
  const lastName = (args.last || process.env.ADMIN_LAST_NAME || 'User').trim();
  const phoneRaw = args.phone || process.env.ADMIN_PHONE || '';
  const phone = phoneRaw ? formatPhoneNumber(phoneRaw) : null;
  const orgName = (args.org || process.env.ADMIN_ORG_NAME || `${firstName} ${lastName}`.trim() || 'Sayina Admin').trim();
  const passwordArg = args.password || process.env.ADMIN_PASSWORD || '';

  if (!email || !email.includes('@')) {
    console.error('Error: --email is required and must be a valid email address.');
    process.exitCode = 1;
    return;
  }

  let generatedPassword = null;
  let user = await db('users').whereRaw('LOWER(email) = ?', [email]).first();
  let orgId = user?.org_id || null;
  let action = 'updated';

  await db.transaction(async (trx) => {
    // Ensure organization exists
    let org = orgId ? await trx('organizations').where({ id: orgId }).first() : null;
    if (!org) {
      orgId = uuidv4();
      [org] = await trx('organizations')
        .insert({
          id: orgId,
          name: orgName,
          email,
          phone: phone || null,
          sms_credits: MIN_SMS_CREDITS,
          is_active: true,
        })
        .returning('*');
    } else if ((Number(org.sms_credits) || 0) < MIN_SMS_CREDITS) {
      await trx('organizations')
        .where({ id: org.id })
        .update({ sms_credits: MIN_SMS_CREDITS, updated_at: trx.fn.now() });
    }

    if (user) {
      const updates = {
        role: 'admin',
        first_name: firstName,
        last_name: lastName,
        org_id: orgId,
        is_active: true,
        is_email_verified: true,
        updated_at: trx.fn.now(),
      };
      if (phone) updates.phone = phone;
      if (passwordArg) {
        updates.password_hash = await bcrypt.hash(passwordArg, 10);
      }
      [user] = await trx('users')
        .where({ id: user.id })
        .update(updates)
        .returning('*');
      action = 'promoted';
    } else {
      const plainPassword = passwordArg || `${crypto.randomBytes(12).toString('base64url')}A1!`;
      if (!passwordArg) generatedPassword = plainPassword;
      const passwordHash = await bcrypt.hash(plainPassword, 10);

      [user] = await trx('users')
        .insert({
          id: uuidv4(),
          email,
          password_hash: passwordHash,
          first_name: firstName,
          last_name: lastName,
          phone: phone || null,
          role: 'admin',
          org_id: orgId,
          is_active: true,
          is_email_verified: true,
        })
        .returning('*');
      action = 'created';
    }

    // Attach Enterprise plan if present
    const enterprisePlan = await trx('plans').where({ id: ENTERPRISE_PLAN_ID }).first();
    if (enterprisePlan) {
      await trx('subscriptions')
        .where({ org_id: orgId })
        .whereIn('status', ['active', 'promo'])
        .whereNot({ plan_id: ENTERPRISE_PLAN_ID })
        .update({ status: 'cancelled', updated_at: trx.fn.now() });

      const existingEnterprise = await trx('subscriptions')
        .where({ org_id: orgId, plan_id: ENTERPRISE_PLAN_ID, status: 'active' })
        .first();

      if (!existingEnterprise) {
        const oneYear = new Date();
        oneYear.setFullYear(oneYear.getFullYear() + 10);
        await trx('subscriptions').insert({
          id: uuidv4(),
          org_id: orgId,
          plan_id: ENTERPRISE_PLAN_ID,
          payfast_token: null,
          status: 'active',
          start_date: new Date().toISOString(),
          end_date: oneYear.toISOString(),
          next_billing_date: null,
        });
      }
    }
  });

  const finalOrg = await db('organizations').where({ id: orgId }).first();
  const hasEnterprise = await db('subscriptions')
    .where({ org_id: orgId, plan_id: ENTERPRISE_PLAN_ID, status: 'active' })
    .first();

  console.log('\n========================================');
  console.log(`Sayina Admin User ${action.toUpperCase()}`);
  console.log('========================================');
  console.log(`User ID:        ${user.id}`);
  console.log(`Name:           ${user.first_name} ${user.last_name}`);
  console.log(`Email:          ${user.email}`);
  console.log(`Phone:          ${user.phone || '(none)'}`);
  console.log(`Role:           ${user.role}`);
  console.log(`Verified:       ${user.is_email_verified}`);
  console.log(`Organization:   ${finalOrg?.name || orgId}`);
  console.log(`SMS Credits:    ${finalOrg?.sms_credits ?? MIN_SMS_CREDITS}`);
  console.log(`Plan:           ${hasEnterprise ? 'Enterprise (unlimited)' : 'Unchanged'}`);
  if (generatedPassword) {
    console.log(`Temp Password:  ${generatedPassword}`);
    console.log('(Change this password after logging in under Account Settings.)');
  } else if (passwordArg) {
    console.log('Password:       Updated from --password / ADMIN_PASSWORD');
  } else {
    console.log('Password:       Kept existing password unchanged');
  }
  console.log('Promo Codes UI: https://sayina.co.za/admin/promo-codes');
  console.log('========================================\n');
}

main()
  .catch((err) => {
    console.error('Failed to provision admin user:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await db.destroy();
    } catch (_) {}
  });
