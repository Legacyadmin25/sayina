const nodemailer = require('nodemailer');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const handlebars = require('handlebars');

const assetBaseUrlRaw = process.env.ASSET_BASE_URL || process.env.CDN_BASE_URL || process.env.CLIENT_URL || process.env.API_URL || '';
const assetBaseUrl = assetBaseUrlRaw.replace(/\/$/, '');
const ABSOLUTE_ASSET_PATTERN = /^(https?:|cid:|data:)/i;
let assetBaseWarningLogged = false;

const resolveOrganizationLogo = (logoPath) => {
  if (!logoPath) {
    return null;
  }

  const trimmed = logoPath.toString().trim();
  if (!trimmed) {
    return null;
  }

  if (ABSOLUTE_ASSET_PATTERN.test(trimmed)) {
    return trimmed;
  }

  let normalized = trimmed.replace(/\\/g, '/');
  const uploadsIndex = normalized.toLowerCase().lastIndexOf('/uploads/');
  if (uploadsIndex !== -1) {
    normalized = normalized.substring(uploadsIndex);
  }

  if (!normalized.startsWith('/uploads/')) {
    normalized = `/uploads/${normalized.replace(/^\/+/,'')}`;
  }

  if (!assetBaseUrl) {
    if (!assetBaseWarningLogged) {
      console.warn('[emailService] ASSET_BASE_URL/CLIENT_URL/API_URL not configured; email logos will be skipped to avoid leaking file paths.');
      assetBaseWarningLogged = true;
    }
    return null;
  }

  return `${assetBaseUrl}${normalized}`;
};

const buildBrandingContext = (payload = {}) => {
  return {
    organizationName: payload.organizationName || payload.organization_name || 'Sayina',
    organizationLogo: resolveOrganizationLogo(payload.organizationLogo || payload.organization_logo)
  };
};

// Create reusable transporter object using SMTP transport
const createTransporter = () => {
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: process.env.EMAIL_PORT,
    secure: process.env.EMAIL_SECURE === 'true',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD
    }
  });
};

/**
 * Load and compile email template
 * @param {string} templateName - Name of the template file (without extension)
 * @returns {Function} - Compiled template function
 */
const loadTemplate = (templateName) => {
  const templatePath = path.join(__dirname, `../templates/emails/${templateName}.html`);
  const templateSource = fs.readFileSync(templatePath, 'utf-8');
  return handlebars.compile(templateSource);
};

/**
 * Send email
 * @param {string} to - Recipient email
 * @param {string} subject - Email subject
 * @param {string} html - Email HTML content
 * @param {Array} attachments - Email attachments (optional)
 * @returns {Promise<Object>} - Nodemailer send mail response
 */
const sendEmail = async (to, subject, html, attachments = []) => {
  try {
    const fromName = process.env.EMAIL_FROM_NAME || 'Sayina';
    const fromAddress = process.env.EMAIL_FROM_ADDRESS || process.env.EMAIL_USER || 'no-reply@sayina.co.za';
    const fromHeader = process.env.EMAIL_FROM || `${fromName} <${fromAddress}>`;

    // Prefer Resend HTTP API (required on Railway — outbound SMTP is blocked)
    if (process.env.RESEND_API_KEY) {
      const resendAttachments = (attachments || [])
        .map((a) => {
          if (!a) return null;
          let contentBase64 = '';
          if (Buffer.isBuffer(a.content)) {
            contentBase64 = a.content.toString('base64');
          } else if (a.path && fs.existsSync(a.path)) {
            contentBase64 = fs.readFileSync(a.path).toString('base64');
          } else if (a.content !== undefined && a.content !== null) {
            contentBase64 = Buffer.from(String(a.content)).toString('base64');
          }
          if (!contentBase64) return null;
          return {
            filename: a.filename || (a.path ? path.basename(a.path) : 'attachment'),
            content: contentBase64
          };
        })
        .filter(Boolean);

      const payload = {
        from: fromHeader,
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
        ...(resendAttachments.length > 0 && { attachments: resendAttachments })
      };

      const response = await axios.post('https://api.resend.com/emails', payload, {
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        timeout: 15000
      });

      console.log('Email sent via Resend:', response.data?.id);
      return { success: true, messageId: response.data?.id };
    }

    // Fallback to SMTP (local development / non-Railway hosts)
    const transporter = createTransporter();
    const mailOptions = {
      from: `"${fromName}" <${fromAddress}>`,
      to,
      subject,
      html,
      attachments
    };

    const info = await transporter.sendMail(mailOptions);
    console.log('Email sent via SMTP:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Error sending email:', error.response?.data || error.message);
    return { success: false, error: error.response?.data?.message || error.message };
  }
};

/**
 * Send OTP email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendOtpEmail = async (to, name, data) => {
  try {
    const template = loadTemplate('otp');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      otp: data.otp,
      purpose: data.purpose,
      expiryMinutes: data.expiryMinutes,
      organizationName: branding.organizationName,
      organizationLogo: branding.organizationLogo,
      year: new Date().getFullYear()
    });
    
    return await sendEmail(
      to,
      `Your One-Time Password (OTP) for ${data.purpose}`,
      html
    );
  } catch (error) {
    console.error('Error sending OTP email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send welcome email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendWelcomeEmail = async (to, name, data) => {
  try {
    const template = loadTemplate('welcome');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      loginUrl: data.loginUrl,
      organizationName: branding.organizationName,
      organizationLogo: branding.organizationLogo,
      year: new Date().getFullYear()
    });
    
    return await sendEmail(
      to,
      `Welcome to ${data.organizationName || 'Sayina'} E-Signature Service`,
      html
    );
  } catch (error) {
    console.error('Error sending welcome email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send password reset email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendPasswordResetEmail = async (to, name, data) => {
  try {
    const template = loadTemplate('password-reset');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      resetUrl: data.resetUrl,
      expiryHours: data.expiryHours,
      organizationName: branding.organizationName,
      organizationLogo: branding.organizationLogo,
      year: new Date().getFullYear()
    });
    
    return await sendEmail(
      to,
      'Reset Your Password',
      html
    );
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send signing invitation email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendSigningInvitation = async (to, name, data) => {
  try {
    const template = loadTemplate('signing-invitation');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      envelopeName: data.envelope_name,
      envelopeMessage: data.envelope_message,
      customMessage: data.custom_message,
      documents: data.documents,
      signingUrl: data.signing_url,
      organizationName: branding.organizationName,
      organizationLogo: branding.organizationLogo,
      isReminder: data.is_reminder || false,
      year: new Date().getFullYear()
    });
    
    const subject = data.is_reminder 
      ? `Reminder: Please sign "${data.envelope_name}"`
      : `Please sign "${data.envelope_name}"`;
    
    return await sendEmail(
      to,
      subject,
      html
    );
  } catch (error) {
    console.error('Error sending signing invitation email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send envelope completed email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendEnvelopeCompletedEmail = async (to, name, data) => {
  try {
    const template = loadTemplate('envelope-completed');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      envelopeName: data.envelope_name,
      documents: data.documents,
      downloadUrl: data.download_url,
      organizationName: branding.organizationName,
      organizationLogo: branding.organizationLogo,
      year: new Date().getFullYear()
    });
    
    // Prepare attachments if provided
    const attachments = [];
    if (data.attachments && Array.isArray(data.attachments)) {
      data.attachments.forEach(attachment => {
        attachments.push({
          filename: attachment.filename,
          path: attachment.path,
          contentType: 'application/pdf'
        });
      });
    }
    
    return await sendEmail(
      to,
      `Completed: "${data.envelope_name}"`,
      html,
      attachments
    );
  } catch (error) {
    console.error('Error sending envelope completed email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send user invitation email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendUserInvitationEmail = async (to, name, data) => {
  try {
    const template = loadTemplate('user-invitation');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      inviterName: data.inviter_name,
      organizationName: branding.organizationName,
      role: data.role,
      tempPassword: data.temp_password,
      loginUrl: data.login_url,
      organizationLogo: branding.organizationLogo,
      year: new Date().getFullYear()
    });
    
    return await sendEmail(
      to,
      `You've been invited to join ${data.organization_name} on Sayina`,
      html
    );
  } catch (error) {
    console.error('Error sending user invitation email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send subscription confirmation email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendSubscriptionConfirmationEmail = async (to, name, data) => {
  try {
    const template = loadTemplate('subscription-confirmation');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      planName: data.plan_name,
      amount: data.amount,
      currency: data.currency,
      nextBillingDate: data.next_billing_date,
      organizationName: branding.organizationName,
      organizationLogo: branding.organizationLogo,
      year: new Date().getFullYear()
    });
    
    return await sendEmail(
      to,
      `Subscription Confirmation: ${data.plan_name} Plan`,
      html
    );
  } catch (error) {
    console.error('Error sending subscription confirmation email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send SMS top-up confirmation email
 * @param {string} to - Recipient email
 * @param {string} name - Recipient name
 * @param {Object} data - Template data
 * @returns {Promise<Object>} - Send mail response
 */
const sendSmsTopupConfirmationEmail = async (to, name, data) => {
  try {
    const template = loadTemplate('sms-topup-confirmation');
    const branding = buildBrandingContext(data);
    const html = template({
      name,
      credits: data.credits,
      amount: data.amount,
      currency: data.currency,
      currentBalance: data.current_balance,
      organizationName: branding.organizationName,
      organizationLogo: branding.organizationLogo,
      year: new Date().getFullYear()
    });
    
    return await sendEmail(
      to,
      'SMS Credits Top-up Confirmation',
      html
    );
  } catch (error) {
    console.error('Error sending SMS top-up confirmation email:', error);
    return { success: false, error: error.message };
  }
};

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/**
 * Render an Outlook-Desktop / Gmail / Apple-Mail bulletproof branded Sayina email.
 * Uses table-based layout, explicit bgcolor attributes, and MSO-safe buttons.
 */
const renderBrandedEmail = ({
  eyebrow = 'SAYINA E-SIGNATURE',
  title = '',
  recipientName = '',
  introText = '',
  introHtml = '',
  details = [],
  message = '',
  otpCode = '',
  ctaLabel = '',
  ctaUrl = '',
  fallbackUrl = '',
  footnote = '',
  organizationName = 'Sayina',
} = {}) => {
  const year = new Date().getFullYear();
  const safeEyebrow = escapeHtml(eyebrow);
  const safeTitle = escapeHtml(title);
  const safeRecipient = escapeHtml(recipientName || 'there');
  const safeOrg = escapeHtml(organizationName || 'Sayina');
  const logoBase = (process.env.ASSET_BASE_URL || process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za').replace(/\/$/, '');
  const logoUrl = `${logoBase}/sayina-logo.png?v=2`;

  const introBlock = introHtml
    ? `<p style="margin:0 0 18px 0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:15px;line-height:1.6;color:#374151;">${introHtml}</p>`
    : introText
      ? `<p style="margin:0 0 18px 0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:15px;line-height:1.6;color:#374151;">${escapeHtml(introText)}</p>`
      : '';

  const filteredDetails = Array.isArray(details)
    ? details.filter((d) => d && d.label && d.value !== undefined && d.value !== null && String(d.value).trim() !== '')
    : [];

  const detailsBlock = filteredDetails.length > 0
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px 0;background-color:#F9FAFB;border:1px solid #E5E7EB;border-left:3px solid #D4A832;border-collapse:collapse;">
        ${filteredDetails.map((row, idx) => `
          <tr>
            <td style="padding:${idx === 0 ? '14px' : '6px'} 16px ${idx === filteredDetails.length - 1 ? '14px' : '6px'} 16px;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#6B7280;width:120px;vertical-align:top;">
              ${escapeHtml(row.label)}
            </td>
            <td style="padding:${idx === 0 ? '14px' : '6px'} 16px ${idx === filteredDetails.length - 1 ? '14px' : '6px'} 0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:14px;color:#111827;word-break:break-word;vertical-align:top;">
              ${escapeHtml(row.value)}
            </td>
          </tr>
        `).join('')}
      </table>
    `
    : '';

  const messageBlock = message
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px 0;background-color:#FFFBEB;border:1px solid #FDE68A;border-collapse:collapse;">
        <tr>
          <td style="padding:14px 16px;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:14px;line-height:1.55;color:#374151;">
            <strong style="color:#92400E;">Message from sender:</strong><br/>
            ${escapeHtml(message)}
          </td>
        </tr>
      </table>
    `
    : '';

  const otpBlock = otpCode
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px 0;border-collapse:collapse;">
        <tr>
          <td align="center" bgcolor="#F9FAFB" style="padding:20px 16px;background-color:#F9FAFB;border:1px dashed #D4A832;border-radius:6px;">
            <span style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#141414;">${escapeHtml(otpCode)}</span>
          </td>
        </tr>
      </table>
    `
    : '';

  const ctaBlock = (ctaLabel && ctaUrl)
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 24px 0;border-collapse:collapse;">
        <tr>
          <td align="center">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
              <tr>
                <td align="center" bgcolor="#D4A832" style="background-color:#D4A832;border-radius:6px;padding:14px 32px;">
                  <a href="${escapeHtml(ctaUrl)}" target="_blank" style="font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:15px;font-weight:700;color:#141414 !important;text-decoration:none !important;display:inline-block;line-height:1.2;">
                    <span style="color:#141414;text-decoration:none;">${escapeHtml(ctaLabel)}</span>
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `
    : '';

  const fallbackBlock = fallbackUrl
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px 0;border-top:1px solid #E5E7EB;border-collapse:collapse;">
        <tr>
          <td style="padding-top:16px;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:12px;line-height:1.55;color:#6B7280;">
            Having trouble with the button? Copy and paste this secure link into your browser:<br/>
            <a href="${escapeHtml(fallbackUrl)}" style="color:#92400E;word-break:break-all;text-decoration:underline;">${escapeHtml(fallbackUrl)}</a>
          </td>
        </tr>
      </table>
    `
    : '';

  const footnoteBlock = footnote
    ? `<p style="margin:0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:12px;line-height:1.55;color:#6B7280;">${escapeHtml(footnote)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${safeTitle || safeOrg}</title>
  <!--[if mso]>
  <xml>
    <o:OfficeDocumentSettings>
      <o:AllowPNG/>
      <o:PixelsPerInch>96</o:PixelsPerInch>
    </o:OfficeDocumentSettings>
  </xml>
  <![endif]-->
</head>
<body style="margin:0;padding:0;background-color:#F3F4F6;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F3F4F6" style="background-color:#F3F4F6;width:100%;border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:28px 16px;">
        <!--[if mso]>
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td>
        <![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border:1px solid #E5E7EB;border-collapse:collapse;">
          <!-- Charcoal Brand Header -->
          <tr>
            <td align="left" bgcolor="#141414" style="background-color:#141414;padding:22px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td valign="middle">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                      <tr>
                        <td valign="middle" style="padding-right:10px;">
                          <img src="${escapeHtml(logoUrl)}" alt="Sayina" width="36" height="36" style="width:36px;height:36px;display:block;border:0;border-radius:18px;" />
                        </td>
                        <td valign="middle" style="font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:20px;font-weight:700;letter-spacing:0.5px;color:#FFFFFF;">
                          Sayina
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle" style="font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:1.4px;color:#D4A832;text-transform:uppercase;">
                    ${safeEyebrow}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Gold Accent Divider -->
          <tr>
            <td bgcolor="#D4A832" height="3" style="background-color:#D4A832;height:3px;font-size:1px;line-height:1px;">&nbsp;</td>
          </tr>
          <!-- Body Content -->
          <tr>
            <td style="padding:32px 36px;background-color:#FFFFFF;">
              ${safeTitle ? `<h1 style="margin:0 0 18px 0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:22px;font-weight:700;line-height:1.3;color:#111827;">${safeTitle}</h1>` : ''}
              <p style="margin:0 0 14px 0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:15px;line-height:1.6;color:#111827;">Hi ${safeRecipient},</p>
              ${introBlock}
              ${detailsBlock}
              ${messageBlock}
              ${otpBlock}
              ${ctaBlock}
              ${fallbackBlock}
              ${footnoteBlock}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td align="center" bgcolor="#F9FAFB" style="background-color:#F9FAFB;padding:20px 32px;border-top:1px solid #E5E7EB;">
              <p style="margin:0 0 6px 0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:11px;line-height:1.5;color:#6B7280;">
                Electronic signatures executed via Sayina are compliant with South Africa&rsquo;s ECT Act (25 of 2002) &amp; POPIA.
              </p>
              <p style="margin:0;font-family:'Segoe UI','Helvetica Neue',Arial,sans-serif;font-size:11px;line-height:1.5;color:#9CA3AF;">
                &copy; ${year} ${safeOrg} &bull; LegacyBit Technologies (Pty) Ltd &bull; <a href="https://sayina.co.za" style="color:#6B7280;text-decoration:none;">sayina.co.za</a>
              </p>
            </td>
          </tr>
        </table>
        <!--[if mso]>
        </td></tr></table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const sendNotificationEmail = async (to, name, data = {}) => {
  try {
    const branding = buildBrandingContext(data);
    const title = data.title || 'Sayina Notification';
    const message = data.message || '';
    const actionUrl = data.actionUrl || data.action_url || process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za';
    const actionLabel = data.actionLabel || data.action_label || 'Open Sayina';
    const html = renderBrandedEmail({
      eyebrow: data.eyebrow || 'NOTIFICATION',
      title,
      recipientName: name,
      introText: message,
      ctaLabel: actionUrl ? actionLabel : '',
      ctaUrl: actionUrl || '',
      organizationName: branding.organizationName,
    });

    return await sendEmail(to, title, html);
  } catch (error) {
    console.error('Error sending notification email:', error);
    return { success: false, error: error.message };
  }
};

module.exports = {
  sendEmail,
  sendOtpEmail,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendSigningInvitation,
  sendEnvelopeCompletedEmail,
  sendUserInvitationEmail,
  sendSubscriptionConfirmationEmail,
  sendSmsTopupConfirmationEmail,
  sendNotificationEmail,
  renderBrandedEmail,
  escapeHtml
};
