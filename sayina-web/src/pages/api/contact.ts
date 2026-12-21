import type { NextApiRequest, NextApiResponse } from 'next';
import nodemailer from 'nodemailer';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX = 5;

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const stripHeaderInjection = (value: string): string =>
  value.replace(/[\r\n"]/g, ' ').trim();

const getClientIp = (req: NextApiRequest): string => {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
};

const isRateLimited = (ip: string): boolean => {
  const now = Date.now();
  const entry = rateLimitStore.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitStore.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    return true;
  }

  entry.count += 1;
  return false;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    return res.status(429).json({ error: 'Too many messages sent. Please try again in 15 minutes.' });
  }

  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const rawSubject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

  if (!rawName || !rawEmail || !rawMessage) {
    return res.status(400).json({ error: 'Name, email and message are required.' });
  }

  if (!EMAIL_REGEX.test(rawEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  if (rawName.length > 120) {
    return res.status(400).json({ error: 'Name must be 120 characters or fewer.' });
  }
  if (rawSubject.length > 200) {
    return res.status(400).json({ error: 'Subject must be 200 characters or fewer.' });
  }
  if (rawMessage.length > 5000) {
    return res.status(400).json({ error: 'Message must be 5000 characters or fewer.' });
  }

  const headerName = stripHeaderInjection(rawName);
  const headerEmail = stripHeaderInjection(rawEmail);
  const headerSubject = stripHeaderInjection(rawSubject);

  const safeName = escapeHtml(rawName);
  const safeEmail = escapeHtml(rawEmail);
  const safeSubject = escapeHtml(rawSubject);
  const safeMessage = escapeHtml(rawMessage);

  const smtpHost = process.env.SMTP_HOST || 'mail.sayina.co.za';
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
  const smtpUser = process.env.SMTP_USER || 'info@sayina.co.za';
  const smtpPass = process.env.SMTP_PASS || process.env.EMAIL_PASSWORD || '';

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });

  try {
    // Send notification to Sayina inbox
    await transporter.sendMail({
      from: `"Sayina Website" <${smtpUser}>`,
      to: 'info@sayina.co.za',
      replyTo: `"${headerName}" <${headerEmail}>`,
      subject: headerSubject ? `[Contact] ${headerSubject}` : `[Contact] Message from ${headerName}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #DAB44A; padding: 20px; border-radius: 8px 8px 0 0;">
            <h2 style="color: white; margin: 0;">New Contact Message — Sayina</h2>
          </div>
          <div style="background: #f9f9f9; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e5e7eb;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr><td style="padding: 8px 0; font-weight: bold; color: #333; width: 100px;">Name:</td><td style="padding: 8px 0; color: #555;">${safeName}</td></tr>
              <tr><td style="padding: 8px 0; font-weight: bold; color: #333;">Email:</td><td style="padding: 8px 0; color: #555;"><a href="mailto:${safeEmail}" style="color: #DAB44A;">${safeEmail}</a></td></tr>
              ${safeSubject ? `<tr><td style="padding: 8px 0; font-weight: bold; color: #333;">Subject:</td><td style="padding: 8px 0; color: #555;">${safeSubject}</td></tr>` : ''}
            </table>
            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 16px 0;"/>
            <p style="font-weight: bold; color: #333; margin-bottom: 8px;">Message:</p>
            <div style="background: white; padding: 16px; border-radius: 6px; border: 1px solid #e5e7eb; color: #444; white-space: pre-wrap;">${safeMessage}</div>
            <p style="color: #999; font-size: 12px; margin-top: 20px;">Sent from sayina.co.za contact form</p>
          </div>
        </div>
      `,
    });

    // Send auto-reply to sender
    await transporter.sendMail({
      from: `"Sayina" <${smtpUser}>`,
      to: `"${headerName}" <${headerEmail}>`,
      subject: 'We received your message — Sayina',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #DAB44A; padding: 20px; border-radius: 8px 8px 0 0;">
            <h2 style="color: white; margin: 0;">Thanks for reaching out!</h2>
          </div>
          <div style="background: #f9f9f9; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e5e7eb;">
            <p style="color: #444;">Hi <strong>${safeName}</strong>,</p>
            <p style="color: #444;">We've received your message and will get back to you within 1 business day (Mon–Fri, 08:00–17:00 SAST).</p>
            <p style="color: #444;">If your query is urgent, you can reply directly to this email.</p>
            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;"/>
            <p style="color: #999; font-size: 12px;">LegacyBit Technologies · Sayina E-Signature Platform · <a href="https://sayina.co.za" style="color: #DAB44A;">sayina.co.za</a></p>
          </div>
        </div>
      `,
    });

    return res.status(200).json({ success: true });
  } catch (err: unknown) {
    console.error('Contact email error:', err);
    return res.status(500).json({ error: 'Failed to send message. Please email us directly at info@sayina.co.za' });
  }
}
