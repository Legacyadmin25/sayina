const cron = require('node-cron');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../config/db');
const { redisClient } = require('../config/redis');
const { sendEmail } = require('../services/emailService');
const fs = require('fs');
const path = require('path');
const handlebars = require('handlebars');

const FREE_PLAN_ID = '11111111-1111-1111-1111-111111111111';

/**
 * Load the signing invitation template (reused for reminders)
 */
let reminderTemplate;
try {
  const templatePath = path.join(__dirname, '../templates/emails/signing-invitation.html');
  const source = fs.readFileSync(templatePath, 'utf-8');
  reminderTemplate = handlebars.compile(source);
} catch (err) {
  console.warn('Reminder email template not found, using plain text fallback');
}

/**
 * Send signing reminders to active ('current') signers who haven't signed after 2 days
 */
async function sendSigningReminders() {
  try {
    const twoDaysAgo = new Date();
    twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);

    const pendingSigners = await db('signers')
      .join('envelopes', 'signers.envelope_id', 'envelopes.id')
      .join('organizations', 'envelopes.org_id', 'organizations.id')
      .whereIn('envelopes.status', ['sent', 'in_progress'])
      .where('signers.status', 'current')
      .whereNotIn('signers.role', ['cc', 'viewer'])
      .where('envelopes.created_at', '<', twoDaysAgo.toISOString())
      .whereNull('signers.reminder_sent_at')
      .select(
        'signers.id as signer_id',
        'signers.first_name as signer_first_name',
        'signers.last_name as signer_last_name',
        'signers.email as signer_email',
        'signers.signing_token as signing_token',
        'signers.role as signer_role',
        'envelopes.id as envelope_id',
        'envelopes.name as envelope_name',
        'envelopes.expiry_days as expiry_days',
        'envelopes.created_at as envelope_created_at',
        'organizations.name as org_name',
        'organizations.primary_color'
      )
      .limit(50);

    if (pendingSigners.length === 0) {
      return { sent: 0 };
    }

    const baseClientUrl = process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za';
    let sentCount = 0;

    for (const signer of pendingSigners) {
      try {
        const signerName = `${signer.signer_first_name || ''} ${signer.signer_last_name || ''}`.trim() || signer.signer_email;
        let token = signer.signing_token;

        // Ensure signer has a durable signing token
        if (!token) {
          token = uuidv4();
          await db('signers')
            .where({ id: signer.signer_id })
            .update({ signing_token: token, updated_at: db.fn.now() });

          const expiryDays = Number(signer.expiry_days) || 30;
          try {
            await redisClient.set(
              `signing_token:${token}`,
              JSON.stringify({ envelope_id: signer.envelope_id, signer_id: signer.signer_id }),
              'EX',
              expiryDays * 24 * 60 * 60
            );
          } catch (_) {}
        }

        const signingUrl = `${baseClientUrl}/sign/${token}`;

        let html;
        if (reminderTemplate) {
          html = reminderTemplate({
            name: signerName,
            signerName,
            organizationName: signer.org_name,
            envelopeName: signer.envelope_name,
            signingUrl,
            isReminder: true,
            message: 'This is a friendly reminder that you have a document waiting for your signature. Please sign at your earliest convenience.',
            brandColor: signer.primary_color || '#D4A832',
            year: new Date().getFullYear()
          });
        } else {
          html = `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
              <div style="background-color:#1a1a1a;padding:20px;text-align:center;border-radius:8px 8px 0 0;">
                <h2 style="color:#D4A832;margin:0;">Reminder: Document Awaiting Your Signature</h2>
              </div>
              <div style="padding:20px;border:1px solid #e5e7eb;border-top:none;">
                <p>Hi ${signerName},</p>
                <p>${signer.org_name} is waiting for you to sign "<strong>${signer.envelope_name}</strong>".</p>
                <p style="text-align:center;margin:24px 0;">
                  <a href="${signingUrl}" style="background:#D4A832;color:#fff;padding:12px 24px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Review &amp; Sign Document</a>
                </p>
                <p style="color:#666;font-size:13px;">Or copy this link into your browser:<br>${signingUrl}</p>
              </div>
              <div style="background-color:#f8f9fa;padding:15px;text-align:center;font-size:12px;color:#666;border-top:1px solid #eee;">
                <p>&copy; ${new Date().getFullYear()} Sayina. All rights reserved.</p>
              </div>
            </div>
          `;
        }

        await sendEmail(
          signer.signer_email,
          `Reminder: "${signer.envelope_name}" is awaiting your signature`,
          html
        );

        await db('signers')
          .where('id', signer.signer_id)
          .update({
            reminder_sent_at: new Date().toISOString(),
            last_reminded_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          });

        sentCount++;
      } catch (err) {
        console.error(`Failed to send reminder to ${signer.signer_email}:`, err.message);
      }
    }

    console.log(`Signing reminders: sent ${sentCount} of ${pendingSigners.length}`);
    return { sent: sentCount, total: pendingSigners.length };
  } catch (error) {
    console.error('Reminder scheduler error:', error.message);
    throw error;
  }
}

/**
 * Mark overdue sent/in_progress envelopes as expired (never expires drafts)
 */
async function expireEnvelopes() {
  try {
    const result = await db('envelopes')
      .whereIn('status', ['sent', 'in_progress'])
      .whereNotNull('expiry_days')
      .whereRaw("created_at + (expiry_days || ' days')::interval < NOW()")
      .update({ status: 'expired', updated_at: new Date().toISOString() });

    if (result > 0) {
      console.log(`Expired ${result} overdue envelopes`);
    }
    return { expired: result };
  } catch (error) {
    console.error('Envelope expiry error:', error.message);
    throw error;
  }
}

/**
 * Expire promo subscriptions past end_date and fall back to Free plan if no active sub exists
 */
async function expirePromoSubscriptions() {
  try {
    const expiredPromos = await db('subscriptions')
      .where({ status: 'promo' })
      .whereNotNull('end_date')
      .where('end_date', '<', db.fn.now())
      .select('id', 'org_id');

    if (expiredPromos.length === 0) {
      return { expired: 0 };
    }

    for (const promo of expiredPromos) {
      await db.transaction(async (trx) => {
        await trx('subscriptions')
          .where({ id: promo.id })
          .update({ status: 'expired', updated_at: trx.fn.now() });

        const otherActive = await trx('subscriptions')
          .where({ org_id: promo.org_id })
          .whereIn('status', ['active', 'promo'])
          .first();

        if (!otherActive) {
          const freePlan = await trx('plans').where({ id: FREE_PLAN_ID }).first();
          if (freePlan) {
            await trx('subscriptions').insert({
              id: uuidv4(),
              org_id: promo.org_id,
              plan_id: FREE_PLAN_ID,
              status: 'active',
              start_date: trx.fn.now(),
              created_at: trx.fn.now(),
              updated_at: trx.fn.now()
            });
          }
        }
      });
    }

    console.log(`Expired ${expiredPromos.length} promo subscriptions`);
    return { expired: expiredPromos.length };
  } catch (error) {
    console.error('Promo expiry error:', error.message);
    throw error;
  }
}

/**
 * Initialize reminder, envelope expiry, and promo expiry schedulers
 */
function initReminderScheduler() {
  // Send reminders every day at 9am SAST (7am UTC)
  cron.schedule('0 7 * * *', async () => {
    console.log('Running signing reminder job...');
    try {
      await sendSigningReminders();
    } catch (err) {
      console.error('Reminder job failed:', err.message);
    }
  });

  // Expire overdue envelopes every day at 1am SAST (11pm UTC previous day)
  cron.schedule('0 23 * * *', async () => {
    console.log('Running envelope expiry job...');
    try {
      await expireEnvelopes();
    } catch (err) {
      console.error('Expiry job failed:', err.message);
    }
  });

  // Expire promo subscriptions every day at 2:30am SAST (00:30 UTC)
  cron.schedule('30 0 * * *', async () => {
    console.log('Running promo expiry job...');
    try {
      await expirePromoSubscriptions();
    } catch (err) {
      console.error('Promo expiry job failed:', err.message);
    }
  });

  console.log('Reminder, envelope expiry & promo expiry schedulers initialized');
}

module.exports = {
  initReminderScheduler,
  sendSigningReminders,
  expireEnvelopes,
  expirePromoSubscriptions
};
