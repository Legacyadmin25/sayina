const { validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../config/db');
const { ApiError } = require('../middleware/errorMiddleware');
const { redisClient } = require('../config/redis');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { PDFDocument } = require('pdf-lib');
const axios = require('axios');
const { buildKey, uploadBuffer, getFileBuffer } = require('../services/storageService');
const { sendEmail, renderBrandedEmail, escapeHtml } = require('../services/emailService');
const { stampSignedDocument, generateCertificateOfCompletion } = require('../services/pdfSigningService');

/**
 * @desc    Create a new envelope
 * @route   POST /api/v1/envelopes
 * @access  Private
 */
const createEnvelope = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return next(new ApiError(400, 'Validation error', errors.array()));
    }

    const { name, message, expiry_days } = req.body;
    const userId = req.user.id;
    const orgId = req.user.org_id;

    // Check organization subscription limits
    const orgData = await db('organizations')
      .join('subscriptions', 'organizations.id', 'subscriptions.org_id')
      .join('plans', 'subscriptions.plan_id', 'plans.id')
      .where('organizations.id', orgId)
      .whereIn('subscriptions.status', ['active', 'promo'])
      .orderBy('subscriptions.updated_at', 'desc')
      .select('plans.envelope_limit')
      .first();

    if (!orgData) {
      throw new ApiError(404, 'Organization or subscription not found');
    }

    // Count envelopes created this month
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const envelopeCount = await db('envelopes')
      .where('org_id', orgId)
      .where('created_at', '>=', startOfMonth)
      .count('id as count')
      .first();

    if (envelopeCount.count >= orgData.envelope_limit) {
      throw new ApiError(403, 'Monthly document limit reached for your subscription tier');
    }

    // Create envelope
    const _envelopeIdResult = await db('envelopes').insert({
      id: uuidv4(),
      name,
      message: message || null,
      expiry_days: expiry_days || 30,
      status: 'draft',
      org_id: orgId,
      created_by: userId,
    }).returning('id');
    const envelopeId = _envelopeIdResult[0]?.id ?? _envelopeIdResult[0];

    // Log event
    await db('events').insert({
      envelope_id: envelopeId,
      user_id: userId,
      action: 'envelope_created',
      metadata: JSON.stringify({
        envelope_name: name,
        expiry_days: expiry_days || 30
      }),
      ip_address: req.ip,
      user_agent: req.headers['user-agent']
    });

    // Get the created envelope
    const envelope = await db('envelopes')
      .where({ id: envelopeId })
      .first();

    res.status(201).json({
      success: true,
      message: 'Document created successfully',
      data: { envelope }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get all envelopes for organization
 * @route   GET /api/v1/envelopes
 * @access  Private
 */
const getEnvelopes = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const orgId = req.user.org_id;
    const { status, page = 1, limit = 10 } = req.query;

    // Build query
    const query = db('envelopes')
      .where('org_id', orgId)
      .orderBy('created_at', 'desc');

    // Filter by status if provided
    if (status) {
      query.where('status', status);
    }

    // Count total
    const totalQuery = db('envelopes')
      .where('org_id', orgId)
      .count('id as count')
      .first();

    if (status) {
      totalQuery.where('status', status);
    }

    const total = await totalQuery;

    // Paginate
    const offset = (page - 1) * limit;
    query.offset(offset).limit(limit);

    // Get envelopes
    const envelopes = await query;

    // Get document counts for each envelope
    const envelopeIds = envelopes.map(env => env.id);
    const documentCounts = await db('documents')
      .whereIn('envelope_id', envelopeIds)
      .select('envelope_id')
      .count('id as count')
      .groupBy('envelope_id');

    // Get signer counts for each envelope
    const signerCounts = await db('signers')
      .whereIn('envelope_id', envelopeIds)
      .select('envelope_id')
      .count('id as count')
      .groupBy('envelope_id');

    // Map counts to envelopes
    const mappedEnvelopes = envelopes.map(envelope => {
      const docCount = documentCounts.find(dc => dc.envelope_id === envelope.id);
      const signerCount = signerCounts.find(sc => sc.envelope_id === envelope.id);
      
      return {
        ...envelope,
        document_count: docCount ? parseInt(docCount.count) : 0,
        signer_count: signerCount ? parseInt(signerCount.count) : 0
      };
    });

    res.status(200).json({
      success: true,
      data: {
        envelopes: mappedEnvelopes,
        pagination: {
          total: parseInt(total.count),
          page: parseInt(page),
          limit: parseInt(limit),
          pages: Math.ceil(total.count / limit)
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get envelope by ID
 * @route   GET /api/v1/envelopes/:id
 * @access  Private
 */
const getEnvelopeById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const orgId = req.user.org_id;

    // Get envelope
    const envelope = await db('envelopes')
      .where({ id, org_id: orgId })
      .first();

    if (!envelope) {
      throw new ApiError(404, 'Document not found');
    }

    // Get documents
    const documents = await db('documents')
      .where({ envelope_id: id })
      .select('id', 'name', 'file_type', 'file_size', 'page_count', 'created_at');

    // Get signers
    const signers = await db('signers')
      .where({ envelope_id: id })
      .orderBy('order', 'asc')
      .select('id', 'email', 'first_name', 'last_name', 'phone', 'role', 'order', 'status', 'signing_token', 'completed_at', 'created_at');

    // Get events (leftJoin so external signer events with null user_id are included)
    const events = await db('events')
      .where({ envelope_id: id })
      .leftJoin('users', 'events.user_id', 'users.id')
      .select(
        'events.id',
        'events.action',
        'events.metadata',
        'events.created_at',
        'users.email as user_email',
        'users.first_name as user_first_name',
        'users.last_name as user_last_name'
      )
      .orderBy('events.created_at', 'desc')
      .limit(50);

    res.status(200).json({
      success: true,
      data: {
        envelope,
        documents,
        signers,
        events
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update envelope
 * @route   PUT /api/v1/envelopes/:id
 * @access  Private
 */
const updateEnvelope = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return next(new ApiError(400, 'Validation error', errors.array()));
    }

    const { id } = req.params;
    const { name, message, expiry_days } = req.body;
    const userId = req.user.id;
    const orgId = req.user.org_id;

    // Check if envelope exists and belongs to organization
    const envelope = await db('envelopes')
      .where({ id, org_id: orgId })
      .first();

    if (!envelope) {
      throw new ApiError(404, 'Document not found');
    }

    // Check if envelope is in draft status
    if (envelope.status !== 'draft') {
      throw new ApiError(400, 'Only documents in draft status can be updated');
    }

    // Update envelope
    await db('envelopes')
      .where({ id })
      .update({
        name: name || envelope.name,
        message: message !== undefined ? message : envelope.message,
        expiry_days: expiry_days || envelope.expiry_days,
        updated_at: db.fn.now()
      });

    // Log event
    await db('events').insert({
      envelope_id: id,
      user_id: userId,
      action: 'envelope_updated',
      metadata: JSON.stringify({
        envelope_name: name || envelope.name,
        expiry_days: expiry_days || envelope.expiry_days
      }),
      ip_address: req.ip,
      user_agent: req.headers['user-agent']
    });

    // Get the updated envelope
    const updatedEnvelope = await db('envelopes')
      .where({ id })
      .first();

    res.status(200).json({
      success: true,
      message: 'Document updated successfully',
      data: { envelope: updatedEnvelope }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete envelope
 * @route   DELETE /api/v1/envelopes/:id
 * @access  Private
 */
const deleteEnvelope = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const orgId = req.user.org_id;

    // Check if envelope exists and belongs to organization
    const envelope = await db('envelopes')
      .where({ id, org_id: orgId })
      .first();

    if (!envelope) {
      throw new ApiError(404, 'Document not found');
    }

    // Check if envelope can be deleted (only draft or completed envelopes)
    if (!['draft', 'completed'].includes(envelope.status)) {
      throw new ApiError(400, 'Only draft or completed documents can be deleted');
    }

    // Start a transaction
    await db.transaction(async trx => {
      // Get documents to delete files later
      const documents = await trx('documents')
        .where({ envelope_id: id })
        .select('id', 'file_path');

      // Delete fields
      for (const doc of documents) {
        await trx('fields')
          .where({ document_id: doc.id })
          .delete();
      }

      // Delete signers
      await trx('signers')
        .where({ envelope_id: id })
        .delete();

      // Delete documents
      await trx('documents')
        .where({ envelope_id: id })
        .delete();

      // Delete events
      await trx('events')
        .where({ envelope_id: id })
        .delete();

      // Delete envelope
      await trx('envelopes')
        .where({ id })
        .delete();

      // Log event (outside of envelope events since envelope is deleted)
      await trx('system_logs').insert({
        user_id: userId,
        action: 'envelope_deleted',
        metadata: JSON.stringify({
          envelope_id: id,
          envelope_name: envelope.name,
          org_id: orgId
        }),
        ip_address: req.ip,
        user_agent: req.headers['user-agent']
      });
    });

    res.status(200).json({
      success: true,
      message: 'Document deleted successfully'
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Add signer(s) to envelope
 * @route   POST /api/v1/envelopes/:id/signers
 * @access  Private
 *
 * Accepts two body shapes:
 *   Batch (from wizard): { signers: [{name, email, phone, role}, ...] }
 *   Single (legacy):     { email, first_name, last_name, phone, role, order }
 */
const addSigner = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const orgId = req.user.orgId ?? req.user.org_id;

    // Verify envelope exists and belongs to this org
    const envelope = await db('envelopes').where({ id, org_id: orgId }).first();
    if (!envelope) throw new ApiError(404, 'Document not found');
    if (envelope.status !== 'draft') throw new ApiError(400, 'Signers can only be added to documents in draft status');

    // ── Normalise incoming data into a flat array of signer records ──────────
    let signerList = [];

    if (Array.isArray(req.body.signers)) {
      // Batch form: { signers: [{name, email, phone, role}] }
      signerList = req.body.signers.map((s, idx) => {
        const nameParts = (s.name || '').trim().split(/\s+/);
        const first_name = nameParts[0] || 'Unknown';
        const last_name  = nameParts.slice(1).join(' ') || '';
        return {
          email:      (s.email || '').trim().toLowerCase(),
          first_name,
          last_name,
          phone:      s.phone || null,
          role:       ['signer', 'approver', 'cc', 'viewer'].includes(s.role) ? s.role : 'signer',
          order:      idx + 1,
        };
      });
    } else {
      // Single form (legacy / direct API)
      const errors = validationResult(req);
      if (!errors.isEmpty()) return next(new ApiError(400, 'Validation error', errors.array()));
      const { email, first_name, last_name, phone, role, order } = req.body;
      const highestOrder = await db('signers').where({ envelope_id: id }).max('order as max_order').first();
      signerList = [{
        email: (email || '').trim().toLowerCase(),
        first_name,
        last_name,
        phone: phone || null,
        role: ['signer', 'approver', 'cc', 'viewer'].includes(role) ? role : 'signer',
        order: order || (highestOrder?.max_order || 0) + 1,
      }];
    }

    if (signerList.length === 0) throw new ApiError(400, 'At least one signer is required');

    // ── Insert each signer ───────────────────────────────────────────────────
    const createdSigners = [];

    for (const s of signerList) {
      if (!s.email || !/\S+@\S+\.\S+/.test(s.email)) continue; // skip invalid

      // Skip duplicates silently
      const exists = await db('signers').where({ envelope_id: id, email: s.email }).first();
      if (exists) { createdSigners.push(exists); continue; }

      const newId = uuidv4();
      await db('signers').insert({
        id:          newId,
        envelope_id: id,
        email:       s.email,
        first_name:  s.first_name,
        last_name:   s.last_name,
        phone:       s.phone,
        role:        s.role,
        order:       s.order,
        status:      'pending',
      });

      await db('events').insert({
        envelope_id: id,
        user_id:     userId,
        action:      'signer_added',
        metadata:    JSON.stringify({
          signer_id:    newId,
          signer_email: s.email,
          signer_name:  `${s.first_name} ${s.last_name}`.trim(),
          signer_role:  s.role,
          signer_order: s.order,
        }),
        ip_address: req.ip,
        user_agent: req.headers['user-agent'],
      });

      const created = await db('signers').where({ id: newId }).first();
      createdSigners.push(created);
    }

    res.status(201).json({
      success: true,
      message: `${createdSigners.length} signer(s) added successfully`,
      data: { signers: createdSigners },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Remove signer from envelope
 * @route   DELETE /api/v1/envelopes/:id/signers/:signerId
 * @access  Private
 */
const removeSigner = async (req, res, next) => {
  try {
    const { id, signerId } = req.params;
    const userId = req.user.id;
    const orgId = req.user.org_id;

    // Check if envelope exists and belongs to organization
    const envelope = await db('envelopes')
      .where({ id, org_id: orgId })
      .first();

    if (!envelope) {
      throw new ApiError(404, 'Document not found');
    }

    // Check if envelope is in draft status
    if (envelope.status !== 'draft') {
      throw new ApiError(400, 'Signers can only be removed from documents in draft status');
    }

    // Check if signer exists
    const signer = await db('signers')
      .where({ id: signerId, envelope_id: id })
      .first();

    if (!signer) {
      throw new ApiError(404, 'Signer not found');
    }

    // Start a transaction
    await db.transaction(async trx => {
      // Delete fields associated with this signer
      await trx('fields')
        .where({ signer_id: signerId })
        .delete();

      // Delete signer
      await trx('signers')
        .where({ id: signerId })
        .delete();

      // Log event
      await trx('events').insert({
        envelope_id: id,
        user_id: userId,
        action: 'signer_removed',
        metadata: JSON.stringify({
          signer_id: signerId,
          signer_email: signer.email,
          signer_name: `${signer.first_name} ${signer.last_name}`
        }),
        ip_address: req.ip,
        user_agent: req.headers['user-agent']
      });
    });

    res.status(200).json({
      success: true,
      message: 'Signer removed successfully'
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Send envelope to signers
 * @route   POST /api/v1/envelopes/:id/send
 * @access  Private
 */
const sendEnvelope = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const orgId = req.user.org_id;

    // Check if envelope exists and belongs to organization
    const envelope = await db('envelopes')
      .where({ id, org_id: orgId })
      .first();

    if (!envelope) {
      throw new ApiError(404, 'Document not found');
    }

    // Check if envelope is in draft status
    if (envelope.status !== 'draft') {
      throw new ApiError(400, 'Only documents in draft status can be sent');
    }

    // Check if envelope has documents
    const documentCount = await db('documents')
      .where({ envelope_id: id })
      .count('id as count')
      .first();

    if (parseInt(documentCount?.count || 0, 10) === 0) {
      throw new ApiError(400, 'Please upload at least one PDF file before sending');
    }

    // Check if envelope has signers
    const signerCount = await db('signers')
      .where({ envelope_id: id })
      .count('id as count')
      .first();

    if (parseInt(signerCount?.count || 0, 10) === 0) {
      throw new ApiError(400, 'Please add at least one signer before sending');
    }

    // Check if all documents have fields
    const documents = await db('documents')
      .where({ envelope_id: id })
      .select('id');

    for (const doc of documents) {
      const fieldCount = await db('fields')
        .where({ document_id: doc.id })
        .count('id as count')
        .first();

      if (parseInt(fieldCount?.count || 0, 10) === 0) {
        throw new ApiError(400, 'All documents must have at least one field to be signed');
      }
    }

    // Get organization's SMS credit balance
    const organization = await db('organizations')
      .where({ id: orgId })
      .select('sms_credits', 'name')
      .first();

    // Get signers to send notifications
    const signers = await db('signers')
      .where({ envelope_id: id })
      .orderBy('order', 'asc')
      .select('id', 'email', 'first_name', 'last_name', 'order', 'role');

    const activeSigners = signers.filter((s) => !['cc', 'viewer'].includes(s.role));

    // Check if organization has enough SMS credits
    if ((organization?.sms_credits || 0) < activeSigners.length) {
      throw new ApiError(400, 'Not enough SMS credits to send this document. Please top up your SMS credits.');
    }

    const expiryDays = Number(envelope.expiry_days) || 30;
    const baseClientUrl = process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za';

    // Generate signing URLs and access tokens for each active signer
    const signingUrls = [];
    for (const signer of activeSigners) {
      const accessToken = uuidv4();

      // Store token in Redis (best-effort) and persist on signers row for durability
      const expiryDate = new Date();
      expiryDate.setDate(expiryDate.getDate() + expiryDays);

      await db('signers')
        .where({ id: signer.id })
        .update({ signing_token: accessToken, updated_at: db.fn.now() });

      try {
        await redisClient.set(
          `signing_token:${accessToken}`,
          JSON.stringify({
            envelope_id: id,
            signer_id: signer.id,
            expiry: expiryDate.toISOString()
          }),
          'EX',
          expiryDays * 24 * 60 * 60
        );
      } catch (redisErr) {
        console.error('Redis signing token error:', redisErr.message);
      }

      const signingUrl = `${baseClientUrl}/sign/${accessToken}`;
      const signerName = `${signer.first_name || ''} ${signer.last_name || ''}`.trim() || signer.email;

      signingUrls.push({
        signer_id: signer.id,
        signer_email: signer.email,
        signer_name: signerName,
        signing_url: signingUrl
      });

      // Send invitation email (uses Resend when RESEND_API_KEY is set)
      try {
        await sendEmail(
          signer.email,
          `Please sign: "${envelope.name}"`,
          renderBrandedEmail({
            eyebrow: 'SIGNATURE REQUEST',
            title: 'Please review and sign this document',
            recipientName: signerName,
            introHtml: `<strong>${escapeHtml(organization?.name || 'Sayina')}</strong> has invited you to review and electronically sign the document below.`,
            details: [
              { label: 'Document', value: envelope.name },
              { label: 'Sent By', value: organization?.name || 'Sayina' },
              { label: 'Expires In', value: `${expiryDays} days` },
            ],
            message: envelope.message || '',
            ctaLabel: 'Review & Sign Document',
            ctaUrl: signingUrl,
            fallbackUrl: signingUrl,
            footnote: 'This signing link is unique to you and should not be shared with anyone else.',
          })
        );
      } catch (emailErr) {
        console.error(`Email failed for ${signer.email}:`, emailErr.message);
      }
    }

    // Update envelope status to 'sent'
    await db('envelopes')
      .where({ id })
      .update({
        status: 'sent',
        sent_at: db.fn.now(),
        updated_at: db.fn.now()
      });

    // Update first active signer status to 'current'
    if (activeSigners.length > 0) {
      await db('signers')
        .where({ id: activeSigners[0].id })
        .update({
          status: 'current',
          updated_at: db.fn.now()
        });
    }

    // Deduct SMS credits
    if (activeSigners.length > 0) {
      await db('organizations')
        .where({ id: orgId })
        .decrement('sms_credits', activeSigners.length);
    }

    // Log SMS credit usage
    await db('sms_logs').insert({
      org_id: orgId,
      envelope_id: id,
      count: activeSigners.length,
      action: 'envelope_sent',
      metadata: JSON.stringify({
        envelope_name: envelope.name,
        signer_count: activeSigners.length
      })
    });

    // Log event
    await db('events').insert({
      envelope_id: id,
      user_id: userId,
      action: 'envelope_sent',
      metadata: JSON.stringify({
        signer_count: activeSigners.length,
        expiry_days: expiryDays
      }),
      ip_address: req.ip,
      user_agent: req.headers['user-agent']
    });

    res.status(200).json({
      success: true,
      message: 'Document sent successfully',
      data: {
        envelope_id: id,
        envelope_name: envelope.name,
        signing_urls: signingUrls
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Cancel envelope
 * @route   POST /api/v1/envelopes/:id/cancel
 * @access  Private
 */
const cancelEnvelope = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const orgId = req.user.org_id;

    // Check if envelope exists and belongs to organization
    const envelope = await db('envelopes')
      .where({ id, org_id: orgId })
      .first();

    if (!envelope) {
      throw new ApiError(404, 'Document not found');
    }

    // Check if envelope is in sent or in_progress status
    if (!['sent', 'in_progress'].includes(envelope.status)) {
      throw new ApiError(400, 'Only active documents can be cancelled');
    }

    // Update envelope status to 'cancelled'
    await db('envelopes')
      .where({ id })
      .update({
        status: 'cancelled',
        updated_at: db.fn.now()
      });

    // Update all signers status to 'cancelled'
    await db('signers')
      .where({ envelope_id: id })
      .whereNot('status', 'completed')
      .update({
        status: 'cancelled',
        updated_at: db.fn.now()
      });

    // Log event
    await db('events').insert({
      envelope_id: id,
      user_id: userId,
      action: 'envelope_cancelled',
      metadata: JSON.stringify({
        envelope_name: envelope.name
      }),
      ip_address: req.ip,
      user_agent: req.headers['user-agent']
    });

    res.status(200).json({
      success: true,
      message: 'Document cancelled successfully'
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get envelope signing status
 * @route   GET /api/v1/envelopes/:id/status
 * @access  Private
 */
const getEnvelopeStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const orgId = req.user.org_id;

    // Check if envelope exists and belongs to organization
    const envelope = await db('envelopes')
      .where({ id, org_id: orgId })
      .first();

    if (!envelope) {
      throw new ApiError(404, 'Document not found');
    }

    // Get signers with status
    const signers = await db('signers')
      .where({ envelope_id: id })
      .orderBy('order', 'asc')
      .select('id', 'email', 'first_name', 'last_name', 'order', 'status', 'completed_at');

    // Get signing events
    const events = await db('events')
      .where({ envelope_id: id })
      .whereIn('action', ['envelope_sent', 'document_signed', 'envelope_completed', 'envelope_cancelled'])
      .select('action', 'metadata', 'created_at')
      .orderBy('created_at', 'desc');

    res.status(200).json({
      success: true,
      data: {
        envelope: {
          id: envelope.id,
          name: envelope.name,
          status: envelope.status,
          created_at: envelope.created_at,
          sent_at: envelope.sent_at,
          completed_at: envelope.completed_at
        },
        signers,
        events
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    One-shot wizard: create envelope + upload doc + add signers + add fields + send
 * @route   POST /api/v1/envelopes/wizard
 * @access  Private
 */
const submitWizard = (req, res, next) => {
  // ── Multer setup (inline, same pattern as documentController) ───────────────
  const ACCEPTED = [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
  ];

  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(__dirname, '../../uploads/documents');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const suffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      cb(null, `wizard-${suffix}${path.extname(file.originalname)}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 20 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      if (ACCEPTED.includes(file.mimetype)) cb(null, true);
      else cb(new Error('Unsupported file type. Please upload a PDF, Word document, or image.'));
    },
  }).single('file');

  upload(req, res, async (uploadErr) => {
    if (uploadErr) return next(new ApiError(400, uploadErr.message));
    if (!req.file) return next(new ApiError(400, 'No file uploaded'));

    try {
      const userId = req.user.id;
      const orgId  = req.user.orgId ?? req.user.org_id;

      // ── Parse signers / fields from FormData JSON strings ─────────────────
      let signers = [], fields = [];
      try {
        signers = JSON.parse(req.body.signers || '[]');
        fields  = JSON.parse(req.body.fields  || '[]');
      } catch {
        return next(new ApiError(400, 'Invalid signers or fields JSON'));
      }

      // ── Subscription limit check ───────────────────────────────────────────
      const orgData = await db('organizations')
        .join('subscriptions', 'organizations.id', 'subscriptions.org_id')
        .join('plans', 'subscriptions.plan_id', 'plans.id')
        .where('organizations.id', orgId)
        .whereIn('subscriptions.status', ['active', 'promo'])
        .orderBy('subscriptions.updated_at', 'desc')
        .select('plans.envelope_limit')
        .first();

      if (!orgData) throw new ApiError(404, 'Organization or subscription not found');

      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);
      const { count: envCount } = await db('envelopes')
        .where('org_id', orgId)
        .where('created_at', '>=', startOfMonth)
        .count('id as count')
        .first();
      const envelopeLimit = orgData.envelopeLimit ?? orgData.envelope_limit;
      if (parseInt(envCount) >= envelopeLimit) {
        throw new ApiError(403, 'Monthly document limit reached for your subscription tier');
      }

      // ── Process uploaded file (convert images / Word to PDF) ──────────────
      let filePath = req.file.path;
      const origMime = req.file.mimetype;
      const origName = req.file.originalname;
      let fileType = 'application/pdf';
      let fileName = origName.replace(/\.(docx?|jpe?g|png)$/i, '.pdf');

      if (origMime === 'image/jpeg' || origMime === 'image/png') {
        const imgBuf = fs.readFileSync(filePath);
        const pdfDoc = await PDFDocument.create();
        const img = origMime === 'image/jpeg'
          ? await pdfDoc.embedJpg(imgBuf)
          : await pdfDoc.embedPng(imgBuf);
        const pg = pdfDoc.addPage([img.width, img.height]);
        pg.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        const pdfBytes = await pdfDoc.save();
        const pdfPath = filePath.replace(/\.(jpe?g|png)$/i, '.pdf');
        fs.writeFileSync(pdfPath, pdfBytes);
        fs.unlinkSync(filePath);
        filePath = pdfPath;
      } else if (
        origMime === 'application/msword' ||
        origMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ) {
        try {
          const ext = path.extname(filePath).toLowerCase();
          if (!['.doc', '.docx'].includes(ext)) {
            throw new Error(`Unsupported Word extension: ${ext}`);
          }
          const { execFileSync } = require('child_process');
          execFileSync(
            'libreoffice',
            ['--headless', '--convert-to', 'pdf', '--outdir', path.dirname(filePath), filePath],
            { timeout: 30000 }
          );
          const pdfPath = filePath.replace(/\.docx?$/i, '.pdf');
          if (fs.existsSync(pdfPath)) {
            fs.unlinkSync(filePath);
            filePath = pdfPath;
          } else {
            fileType = origMime;
            fileName = origName;
          }
        } catch {
          fileType = origMime;
          fileName = origName;
        }
      } else {
        fileName = origName;
      }

      const fileBuf  = fs.readFileSync(filePath);
      const fileSize = fileBuf.length;
      const hash     = crypto.createHash('sha256').update(fileBuf).digest('hex');
      let pageCount  = 1;
      if (fileType === 'application/pdf') {
        try { const pd = await PDFDocument.load(fileBuf); pageCount = pd.getPageCount(); } catch {}
      }

      // ── Create envelope ────────────────────────────────────────────────────
      const envelopeId = uuidv4();
      await db('envelopes').insert({
        id:          envelopeId,
        name:        origName,
        status:      'draft',
        org_id:      orgId,
        created_by:  userId,
        expiry_days: 30,
      });

      // ── Save document to persistent storage (S3 af-south-1 or dev local) ──
      const documentId = uuidv4();
      const storageKey = buildKey('documents', `${documentId}-${fileName}`);
      const stored = await uploadBuffer(storageKey, fileBuf, fileType, {
        envelope_id: envelopeId,
        document_id: documentId
      });
      const storedPath = stored.uri || stored.key;

      if (stored.storage === 's3' && fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch (_) {}
      }

      await db('documents').insert({
        id:          documentId,
        envelope_id: envelopeId,
        name:        fileName,
        file_path:   storedPath,
        file_type:   fileType,
        file_size:   fileSize,
        sha256_hash: hash,
        page_count:  pageCount,
      });

      // ── Insert signers, build wizard-index → DB-UUID map ──────────────────
      // Map wizard field types to DB accepted values
      const FIELD_TYPE_MAP = {
        initials: 'initial',
        stamp:    'text',   // no stamp type in DB — store as text
      };

      const signerMap = {}; // numeric wizard index → { id, email, name, phone, role }
      for (let i = 0; i < signers.length; i++) {
        const s = signers[i];
        if (!s.email || !/\S+@\S+\.\S+/.test(s.email)) continue;
        const parts      = (s.name || '').trim().split(/\s+/);
        const first_name = parts[0] || 'Unknown';
        const last_name  = parts.slice(1).join(' ') || '';
        const dbId       = uuidv4();
        const role       = ['signer', 'approver', 'cc', 'viewer'].includes(s.role) ? s.role : 'signer';
        await db('signers').insert({
          id:          dbId,
          envelope_id: envelopeId,
          email:       s.email.trim().toLowerCase(),
          first_name,
          last_name,
          phone:  s.phone || null,
          role,
          order:  i + 1,
          status: 'pending',
        });
        signerMap[i] = {
          id:    dbId,
          email: s.email,
          name:  `${first_name} ${last_name}`.trim(),
          phone: s.phone,
          role,
        };
      }

      // ── Insert fields using canonical DB schema columns ────────────────────
      const ALLOWED_DB_TYPES = ['signature', 'initial', 'date', 'text', 'checkbox'];
      for (const field of fields) {
        const signer = signerMap[field.signerId];
        if (!signer) continue;
        const rawType = FIELD_TYPE_MAP[field.type] || field.type;
        const dbType = ALLOWED_DB_TYPES.includes(rawType) ? rawType : 'text';
        await db('fields').insert({
          id:          uuidv4(),
          document_id: documentId,
          signer_id:   signer.id,
          type:        dbType,
          page:        parseInt(field.page, 10) || 1,
          x:           Number(field.x) || 0,
          y:           Number(field.y) || 0,
          width:       Number(field.width) || 150,
          height:      Number(field.height) || 40,
          required:    field.required !== false,
          label:       field.label || null,
          group_name:  (typeof (field.groupName ?? field.group_name) === 'string' && String(field.groupName ?? field.group_name).trim())
            ? String(field.groupName ?? field.group_name).trim().slice(0, 64)
            : null,
          options:     field.options ? JSON.stringify(field.options) : null,
        });
      }

      // CC/viewer recipients are notified later (after the first signer signs)
      // See fieldController.js submitFieldValues for the trigger

      // ── Generate signing tokens + send emails ──────────────────────────────
      const signingUrls = [];
      const baseClientUrl = process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za';
      const wizardOrg = await db('organizations').where({ id: orgId }).select('name').first().catch(() => null);
      const wizardSender = req.user
        ? (`${req.user.first_name || ''} ${req.user.last_name || ''}`.trim() || req.user.email || '')
        : '';
      const sentByLabel = wizardOrg?.name
        ? (wizardSender ? `${wizardSender} (${wizardOrg.name})` : wizardOrg.name)
        : (wizardSender || 'Sayina');
      for (const signer of Object.values(signerMap)) {
        if (signer.role === 'cc' || signer.role === 'viewer') continue;

        const accessToken = uuidv4();

        // Persist signing token in DB for durability across Redis restarts
        await db('signers')
          .where({ id: signer.id })
          .update({ signing_token: accessToken, updated_at: db.fn.now() });

        // Store token in Redis (best-effort fast lookup)
        try {
          await redisClient.set(
            `signing_token:${accessToken}`,
            JSON.stringify({ envelope_id: envelopeId, signer_id: signer.id }),
            'EX',
            30 * 24 * 60 * 60
          );
        } catch (redisErr) {
          console.error('Redis signing token error:', redisErr.message);
        }

        const signingUrl = `${baseClientUrl}/sign/${accessToken}`;
        signingUrls.push({
          signer_id:    signer.id,
          signer_email: signer.email,
          signer_name:  signer.name,
          signing_url:  signingUrl,
        });

        // Send invitation email via unified emailService (Resend in prod, SMTP fallback in dev)
        try {
          await sendEmail(
            signer.email,
            `Please sign: "${origName}"`,
            renderBrandedEmail({
              eyebrow: 'SIGNATURE REQUEST',
              title: 'Please review and sign this document',
              recipientName: signer.name,
              introHtml: `<strong>${escapeHtml(sentByLabel)}</strong> has invited you to review and electronically sign the document below.`,
              details: [
                { label: 'Document', value: origName },
                { label: 'Sent By', value: sentByLabel },
                { label: 'Expires In', value: '30 days' },
              ],
              ctaLabel: 'Review & Sign Document',
              ctaUrl: signingUrl,
              fallbackUrl: signingUrl,
              footnote: 'This signing link is unique to you and should not be shared with anyone else.',
            })
          );
        } catch (emailErr) {
          console.error(`Email failed for ${signer.email}:`, emailErr.message);
        }
      }

      // ── Update envelope status to 'sent' ────────────────────────────────────
      await db('envelopes').where({ id: envelopeId }).update({
        status:     'sent',
        sent_at:    db.fn.now(),
        updated_at: db.fn.now(),
      });

      // Mark first active signer as 'current'
      const firstActive = Object.values(signerMap).find(s => s.role !== 'cc' && s.role !== 'viewer');
      if (firstActive) {
        await db('signers').where({ id: firstActive.id }).update({ status: 'current', updated_at: db.fn.now() });
      }

      // Log event
      await db('events').insert({
        envelope_id: envelopeId,
        user_id:     userId,
        action:      'envelope_sent',
        metadata:    JSON.stringify({ signer_count: signers.length, source: 'wizard' }),
        ip_address:  req.ip,
        user_agent:  req.headers['user-agent'],
      });

      res.status(200).json({
        success: true,
        message: 'Document created and sent successfully',
        data: { envelopeId, signingUrls },
      });
    } catch (error) {
      // Clean up uploaded file on any error
      try {
        if (req.file && req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      } catch {}
      next(error);
    }
  });
};

/**
 * Resolve a signing token via Redis (fast path) with durable PostgreSQL fallback.
 */
const resolveSigningToken = async (token) => {
  if (!token) return null;

  try {
    const tokenData = await redisClient.get(`signing_token:${token}`);
    if (tokenData) {
      const parsed = JSON.parse(tokenData);
      if (parsed.expiry && new Date(parsed.expiry) < new Date()) {
        return { expired: true };
      }
      return { envelope_id: parsed.envelope_id, signer_id: parsed.signer_id };
    }
  } catch (redisErr) {
    console.error('Redis signing token lookup error:', redisErr.message);
  }

  // Fallback to DB column so signing links survive Redis restarts
  const signerRow = await db('signers')
    .where({ signing_token: token })
    .select('id', 'envelope_id')
    .first();

  if (!signerRow) return null;
  return { envelope_id: signerRow.envelope_id, signer_id: signerRow.id };
};

/**
 * @desc    Get envelope data for external signer (public, token-based)
 * @route   GET /api/v1/envelopes/:token/signing
 * @access  Public (validated via Redis or DB signing token)
 */
const getEnvelopeForSigning = async (req, res, next) => {
  try {
    const { token } = req.params;
    const resolved = await resolveSigningToken(token);

    if (!resolved) {
      return next(new ApiError(401, 'Not authorized, invalid token'));
    }
    if (resolved.expired) {
      return next(new ApiError(401, 'Signing link has expired'));
    }

    const { envelope_id, signer_id } = resolved;

    // Get envelope
    const envelope = await db('envelopes')
      .where({ id: envelope_id })
      .select('id', 'name', 'status', 'org_id', 'expiry_days', 'source_template_id')
      .first();

    if (!envelope) {
      return next(new ApiError(404, 'Document not found'));
    }

    if (['cancelled', 'expired'].includes(envelope.status)) {
      return next(new ApiError(410, `This document has been ${envelope.status}`));
    }

    // Get signer
    const signer = await db('signers')
      .where({ id: signer_id, envelope_id: envelope_id })
      .first();

    if (!signer) {
      return next(new ApiError(404, 'Signer not found'));
    }

    if (['signed', 'completed', 'declined', 'cancelled'].includes(signer.status)) {
      return next(new ApiError(403, 'Signer access is no longer valid'));
    }

    // Get document
    const document = await db('documents')
      .where({ envelope_id: envelope_id })
      .select('id', 'name', 'file_path', 'page_count')
      .first();

    if (!document) {
      return next(new ApiError(404, 'PDF file not found for this document'));
    }

    // Get fields for this signer
    const fields = await db('fields')
      .where({ document_id: document.id, signer_id: signer_id })
      .select('*');

    let requiresOTP = Boolean(signer.phone);
    if (envelope.source_template_id) {
      const sourceTemplate = await db('templates')
        .where({ id: envelope.source_template_id })
        .select('require_otp')
        .first();
      requiresOTP = Boolean(sourceTemplate?.require_otp && signer.phone);
    }

    res.status(200).json({
      envelope: {
        id: envelope.id,
        name: envelope.name,
        fileUrl: `/api/v1/envelopes/${token}/document`,
        documentId: document.id,
        documentName: document.name,
        pageCount: document.page_count || 1,
        orgId: envelope.org_id,
      },
      signer: {
        id: signer.id,
        name: `${signer.first_name || ''} ${signer.last_name || ''}`.trim() || signer.email,
        email: signer.email,
        phone: signer.phone || null,
        status: signer.status,
        compliance_given: Boolean(signer.compliance_given),
      },
      fields,
      requiresOTP,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Stream primary document PDF for external signer (public, token-validated)
 * @route   GET /api/v1/envelopes/:token/document
 * @access  Public (validated via Redis or DB signing token)
 */
const streamSigningDocument = async (req, res, next) => {
  try {
    const { token } = req.params;
    const resolved = await resolveSigningToken(token);

    if (!resolved) {
      return next(new ApiError(401, 'Not authorized, invalid token'));
    }
    if (resolved.expired) {
      return next(new ApiError(401, 'Signing link has expired'));
    }

    const { envelope_id, signer_id } = resolved;

    const envelope = await db('envelopes')
      .where({ id: envelope_id })
      .select('id', 'status')
      .first();

    if (!envelope) {
      return next(new ApiError(404, 'Document not found'));
    }

    if (['cancelled', 'expired'].includes(envelope.status)) {
      return next(new ApiError(410, `This document has been ${envelope.status}`));
    }

    const signer = await db('signers')
      .where({ id: signer_id, envelope_id })
      .select('id', 'status')
      .first();

    if (!signer || ['signed', 'completed', 'declined', 'cancelled'].includes(signer.status)) {
      return next(new ApiError(403, 'Signer access is no longer valid'));
    }

    const document = await db('documents')
      .where({ envelope_id })
      .select('id', 'name', 'file_path', 'file_type')
      .first();

    if (!document) {
      return next(new ApiError(404, 'Document not found'));
    }

    let fileBuffer;
    try {
      fileBuffer = await getFileBuffer(document.file_path);
    } catch (_) {
      return next(new ApiError(404, 'Document file not found'));
    }

    const safeName = path.basename(document.name || 'document.pdf').replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', document.file_type || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(fileBuffer);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Submit completed field values / signatures for external signer (public, token-based)
 * @route   POST /api/v1/envelopes/:token/sign
 * @access  Public (validated via Redis or DB signing token)
 */
const signEnvelopeWithToken = async (req, res, next) => {
  try {
    const { token } = req.params;
    const resolved = await resolveSigningToken(token);

    if (!resolved) {
      return next(new ApiError(401, 'Not authorized, invalid token'));
    }
    if (resolved.expired) {
      return next(new ApiError(401, 'Signing link has expired'));
    }

    const { envelope_id, signer_id } = resolved;

    const envelope = await db('envelopes').where({ id: envelope_id }).first();
    if (!envelope) {
      return next(new ApiError(404, 'Document not found'));
    }
    if (['cancelled', 'expired'].includes(envelope.status)) {
      return next(new ApiError(410, `This document has been ${envelope.status}`));
    }
    if (envelope.status === 'completed') {
      return next(new ApiError(400, 'This document has already been completed'));
    }

    const signer = await db('signers').where({ id: signer_id, envelope_id }).first();
    if (!signer) {
      return next(new ApiError(404, 'Signer not found'));
    }
    if (['signed', 'completed', 'declined', 'cancelled'].includes(signer.status)) {
      return next(new ApiError(403, 'You have already completed or exited this signing request'));
    }

    const { fields: submittedFields = [], compliance_given = true, compliance_at } = req.body || {};

    // Load signer's fields for this envelope's documents
    const envelopeDocs = await db('documents')
      .where({ envelope_id })
      .orderBy('created_at', 'asc');
    if (envelopeDocs.length === 0) {
      return next(new ApiError(404, 'No PDF file found for this document'));
    }

    const docIds = envelopeDocs.map((d) => d.id);
    const signerFields = await db('fields')
      .whereIn('document_id', docIds)
      .andWhere({ signer_id });

    // Normalize submitted values map by field ID
    const submittedMap = new Map();
    if (Array.isArray(submittedFields)) {
      for (const sf of submittedFields) {
        const fid = sf?.field_id || sf?.fieldId;
        if (fid !== undefined && fid !== null) {
          submittedMap.set(String(fid), sf.value);
        }
      }
    }

    // Validate all required fields for this signer are filled (including checkbox choice groups)
    const validation = validateRequiredSignerFields(signerFields, submittedMap);
    if (!validation.valid) {
      return next(new ApiError(400, validation.message));
    }

    const signerName = `${signer.first_name || ''} ${signer.last_name || ''}`.trim() || signer.email;
    const complianceTimestamp = compliance_at ? new Date(compliance_at) : new Date();

    // Persist field values, signer completion & event in transaction
    await db.transaction(async (trx) => {
      for (const f of signerFields) {
        if (!submittedMap.has(String(f.id))) continue;
        const val = submittedMap.get(String(f.id));
        await trx('fields')
          .where({ id: f.id })
          .update({
            value: val === null || val === undefined ? null : String(val),
            signed_at: trx.fn.now(),
            updated_at: trx.fn.now()
          });
      }

      await trx('signers')
        .where({ id: signer_id })
        .update({
          status: 'completed',
          completed_at: trx.fn.now(),
          signed_at: trx.fn.now(),
          ip_address: req.ip,
          user_agent: req.headers['user-agent'] || null,
          compliance_given: Boolean(compliance_given),
          compliance_given_at: Number.isNaN(complianceTimestamp.getTime()) ? trx.fn.now() : complianceTimestamp.toISOString(),
          compliance_via: 'web',
          compliance_metadata: JSON.stringify({ ip: req.ip, user_agent: req.headers['user-agent'] || null }),
          updated_at: trx.fn.now()
        });

      await trx('events').insert({
        id: uuidv4(),
        envelope_id,
        user_id: null,
        action: 'signer_signed',
        metadata: JSON.stringify({
          signer_id,
          signer_name: signerName,
          signer_email: signer.email,
          field_count: signerFields.length
        }),
        ip_address: req.ip,
        user_agent: req.headers['user-agent'] || null
      });
    });

    // Clear Redis token (single-use once signed)
    try {
      await redisClient.del(`signing_token:${token}`);
    } catch (_) {}

    // Check remaining active signers
    const allSigners = await db('signers')
      .where({ envelope_id })
      .orderBy('order', 'asc');
    const remainingActive = allSigners.filter(
      (s) => !['cc', 'viewer'].includes(s.role) && !['completed', 'signed'].includes(s.status)
    );

    const baseClientUrl = process.env.APP_URL || process.env.CLIENT_URL || 'https://sayina.co.za';

    if (remainingActive.length > 0) {
      await db('envelopes')
        .where({ id: envelope_id })
        .update({ status: 'in_progress', updated_at: db.fn.now() });

      // Promote next pending active signer to 'current' if none is currently 'current'
      const hasCurrent = remainingActive.some((s) => s.status === 'current');
      if (!hasCurrent) {
        const nextSigner = remainingActive.find((s) => s.status === 'pending');
        if (nextSigner) {
          await db('signers')
            .where({ id: nextSigner.id })
            .update({ status: 'current', updated_at: db.fn.now() });
        }
      }

      // Notify CC recipients on first signature (best-effort)
      const completedCount = allSigners.filter((s) => ['completed', 'signed'].includes(s.status)).length;
      if (completedCount === 1) {
        const ccRecipients = allSigners.filter((s) => s.role === 'cc' || s.role === 'viewer');
        for (const cc of ccRecipients) {
          const ccName = `${cc.first_name || ''} ${cc.last_name || ''}`.trim() || cc.email;
          try {
            await sendEmail(
              cc.email,
              `Copied on: "${envelope.name}"`,
              renderBrandedEmail({
                eyebrow: 'SIGNING UPDATE',
                title: 'Document signing in progress',
                recipientName: ccName,
                introHtml: `<strong>${escapeHtml(signerName)}</strong> has signed &ldquo;<strong>${escapeHtml(envelope.name)}</strong>&rdquo;. You will receive the final completed copy and Certificate of Completion once all recipients have signed.`,
                details: [
                  { label: 'Document', value: envelope.name },
                  { label: 'Latest Signer', value: signerName },
                  { label: 'Status', value: 'In Progress' },
                ],
              })
            );
          } catch (_) {}
        }
      }

      return res.status(200).json({
        success: true,
        message: 'Signature submitted successfully',
        data: {
          envelope_status: 'in_progress',
          all_completed: false
        }
      });
    }

    // ── ALL ACTIVE SIGNERS COMPLETED: stamp PDF + generate Certificate ──────
    const primaryDoc = envelopeDocs[0];
    const allFields = await db('fields').where({ document_id: primaryDoc.id });
    const allEvents = await db('events')
      .where({ envelope_id })
      .orderBy('created_at', 'asc');
    const organization = await db('organizations').where({ id: envelope.org_id }).first();
    const subscription = await db('subscriptions')
      .join('plans', 'subscriptions.plan_id', 'plans.id')
      .where('subscriptions.org_id', envelope.org_id)
      .whereIn('subscriptions.status', ['active', 'promo'])
      .orderByRaw("CASE WHEN subscriptions.status = 'promo' THEN 0 ELSE 1 END")
      .orderBy('subscriptions.updated_at', 'desc')
      .select('plans.remove_watermark')
      .first();

    const includeWatermark = !(subscription?.remove_watermark);
    const completedAtIso = new Date().toISOString();
    const completedEnvelopeMeta = { ...envelope, status: 'completed', completed_at: completedAtIso };

    let signedPdfBuffer = null;
    let signedHash = null;
    let certPdfBuffer = null;
    let signedStoredPath = null;
    let certStoredPath = null;

    try {
      const originalPdfBuffer = await getFileBuffer(primaryDoc.file_path);

      const stamped = await stampSignedDocument({
        originalPdfBuffer,
        fields: allFields,
        signers: allSigners,
        envelope: completedEnvelopeMeta,
        organization,
        includeWatermark
      });
      signedPdfBuffer = stamped.signedPdfBuffer;
      signedHash = stamped.sha256Hash;

      const signedKey = buildKey('signed', `${envelope.id}-${primaryDoc.id}-signed.pdf`);
      const signedStored = await uploadBuffer(signedKey, signedPdfBuffer, 'application/pdf', {
        envelope_id: envelope.id,
        document_id: primaryDoc.id,
        sha256: signedHash
      });
      signedStoredPath = signedStored.uri || signedStored.key;

      const completionEvent = {
        id: uuidv4(),
        envelope_id,
        user_id: null,
        action: 'envelope_completed',
        metadata: JSON.stringify({ signed_sha256_hash: signedHash }),
        ip_address: req.ip,
        user_agent: req.headers['user-agent'] || null,
        created_at: completedAtIso
      };

      const certResult = await generateCertificateOfCompletion({
        envelope: completedEnvelopeMeta,
        organization,
        documents: envelopeDocs,
        signers: allSigners,
        events: [...allEvents, completionEvent],
        originalHash: primaryDoc.sha256_hash,
        signedHash
      });
      certPdfBuffer = certResult.certificatePdfBuffer;

      const certKey = buildKey('audit', `${envelope.id}-certificate.pdf`);
      const certStored = await uploadBuffer(certKey, certPdfBuffer, 'application/pdf', {
        envelope_id: envelope.id,
        sha256: certResult.certificateSha256Hash
      });
      certStoredPath = certStored.uri || certStored.key;

      await db('documents')
        .where({ id: primaryDoc.id })
        .update({
          signed_file_path: signedStoredPath,
          signed_sha256_hash: signedHash,
          audit_file_path: certStoredPath,
          updated_at: db.fn.now()
        });
    } catch (pdfErr) {
      console.error('Error stamping signed PDF / certificate:', pdfErr.message);
    }

    await db('envelopes')
      .where({ id: envelope_id })
      .update({
        status: 'completed',
        completed_at: completedAtIso,
        ...(signedStoredPath && { signed_document_path: signedStoredPath }),
        ...(certStoredPath && { audit_trail_path: certStoredPath }),
        ...(signedHash && { completed_sha256_hash: signedHash }),
        updated_at: db.fn.now()
      });

    await db('events').insert({
      id: uuidv4(),
      envelope_id,
      user_id: null,
      action: 'envelope_completed',
      metadata: JSON.stringify({
        signed_sha256_hash: signedHash,
        signer_count: allSigners.length
      }),
      ip_address: req.ip,
      user_agent: req.headers['user-agent'] || null
    });

    // Best-effort completion emails with signed PDF + Certificate attached
    try {
      const creator = await db('users').where({ id: envelope.created_by }).select('email', 'first_name', 'last_name').first();
      const recipients = new Map();
      if (creator?.email) {
        recipients.set(creator.email.toLowerCase(), `${creator.first_name || ''} ${creator.last_name || ''}`.trim() || creator.email);
      }
      for (const s of allSigners) {
        if (s.email) {
          recipients.set(s.email.toLowerCase(), `${s.first_name || ''} ${s.last_name || ''}`.trim() || s.email);
        }
      }

      const attachments = [];
      if (signedPdfBuffer) {
        attachments.push({ filename: `Signed_${path.basename(primaryDoc.name || 'document.pdf')}`, content: signedPdfBuffer });
      }
      if (certPdfBuffer) {
        attachments.push({ filename: `Certificate_${path.basename(envelope.name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`, content: certPdfBuffer });
      }

      for (const [email, name] of recipients.entries()) {
        try {
          await sendEmail(
            email,
            `Completed: "${envelope.name}"`,
            renderBrandedEmail({
              eyebrow: 'DOCUMENT COMPLETED',
              title: 'All parties have signed',
              recipientName: name,
              introText: 'All required signatures have been collected. Your signed PDF and Certificate of Completion are attached to this email for your records.',
              details: [
                { label: 'Document', value: envelope.name },
                { label: 'Status', value: 'Completed' },
                ...(signedHash ? [{ label: 'SHA-256 Hash', value: signedHash }] : []),
              ],
              ctaLabel: 'View in Sayina',
              ctaUrl: `${baseClientUrl}/envelopes/${envelope.id}`,
              fallbackUrl: `${baseClientUrl}/envelopes/${envelope.id}`,
              footnote: 'Retain the attached Certificate of Completion for audit and ECT Act verification purposes.',
            }),
            attachments
          );
        } catch (emailErr) {
          console.error(`Completion email failed for ${email}:`, emailErr.message);
        }
      }
    } catch (notifyErr) {
      console.error('Completion notification error:', notifyErr.message);
    }

    return res.status(200).json({
      success: true,
      message: 'Document signed and completed!',
      data: {
        envelope_status: 'completed',
        all_completed: true,
        signed_sha256_hash: signedHash
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Validate required signer fields, treating checkboxes that share a `group_name`
 * as mutually exclusive "pick at least 1" choice groups (e.g. Yes / No pairs).
 */
const validateRequiredSignerFields = (signerFields = [], submittedMap = new Map()) => {
  const checkboxGroups = new Map();

  for (const f of signerFields) {
    const rawGroup = f.type === 'checkbox' && typeof f.group_name === 'string' ? f.group_name.trim() : '';
    if (rawGroup) {
      const key = rawGroup.toLowerCase();
      const existing = checkboxGroups.get(key) || { label: rawGroup, required: false, fields: [] };
      if (f.required !== false) existing.required = true;
      existing.fields.push(f);
      checkboxGroups.set(key, existing);
      continue;
    }

    if (!f.required) continue;
    const val = submittedMap.get(String(f.id));
    const isEmpty =
      val === undefined ||
      val === null ||
      (typeof val === 'string' && val.trim() === '') ||
      (f.type === 'checkbox' && val !== true && val !== 'true');
    if (isEmpty) {
      return {
        valid: false,
        message: `Please complete all required fields (${f.label || f.type})`,
      };
    }
  }

  for (const group of checkboxGroups.values()) {
    if (!group.required) continue;
    const hasSelection = group.fields.some((f) => {
      const val = submittedMap.get(String(f.id));
      return val === true || val === 'true';
    });
    if (!hasSelection) {
      return {
        valid: false,
        message: `Please select an option for: ${group.label}`,
      };
    }
  }

  return { valid: true };
};

module.exports = {
  createEnvelope,
  getEnvelopes,
  getEnvelopeById,
  updateEnvelope,
  deleteEnvelope,
  addSigner,
  removeSigner,
  sendEnvelope,
  cancelEnvelope,
  getEnvelopeStatus,
  submitWizard,
  getEnvelopeForSigning,
  streamSigningDocument,
  signEnvelopeWithToken,
  validateRequiredSignerFields,
};
