/**
 * Signed Document Controller
 *
 * Serves completed signed PDFs, tamper-evident Certificates of Completion,
 * and JSON audit trails backed by persistent S3 storage and pdfSigningService.
 */

const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../config/db');
const { ApiError } = require('../middleware/errorMiddleware');
const { buildKey, uploadBuffer, getFileBuffer } = require('../services/storageService');
const { stampSignedDocument, generateCertificateOfCompletion } = require('../services/pdfSigningService');

const safeFilename = (name, fallback = 'document.pdf') =>
  path.basename(String(name || fallback)).replace(/[^a-zA-Z0-9._-]/g, '_');

const parseMetadata = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return {};
  }
};

const checkEnvelopeAccess = async (envelope, req) => {
  const userId = req.user?.id;
  const orgId = req.user?.org_id;
  if (userId && orgId && orgId === envelope.org_id) {
    return true;
  }
  if (req.user?.email) {
    const signer = await db('signers')
      .where({ envelope_id: envelope.id, email: req.user.email })
      .first();
    if (signer) return true;
  }
  if (req.signer && req.signer.envelope_id === envelope.id) {
    return true;
  }
  return false;
};

/**
 * @desc    Download signed document PDF
 * @route   GET /api/v1/signed-documents/:envelopeId/download
 * @access  Private (Organization members or signers)
 */
const downloadSignedDocument = async (req, res, next) => {
  try {
    const { envelopeId } = req.params;
    const userId = req.user?.id;

    const envelope = await db('envelopes').where('id', envelopeId).first();
    if (!envelope) {
      throw new ApiError(404, 'Envelope not found');
    }

    if (!(await checkEnvelopeAccess(envelope, req))) {
      throw new ApiError(403, 'You do not have permission to access this document');
    }

    if (envelope.status !== 'completed') {
      throw new ApiError(400, 'This envelope has not been fully signed yet');
    }

    const documents = await db('documents')
      .where('envelope_id', envelopeId)
      .orderBy('created_at', 'asc');
    if (documents.length === 0) {
      throw new ApiError(404, 'No documents found in this envelope');
    }

    const primaryDocument = documents[0];
    const storedSignedPath = primaryDocument.signed_file_path || envelope.signed_document_path;

    let pdfBuffer = null;
    if (storedSignedPath) {
      try {
        pdfBuffer = await getFileBuffer(storedSignedPath);
      } catch (_) {
        pdfBuffer = null;
      }
    }

    // Regenerate on-the-fly if missing (e.g. legacy completed envelope)
    if (!pdfBuffer) {
      const originalPdfBuffer = await getFileBuffer(primaryDocument.file_path);
      const allFields = await db('fields').where({ document_id: primaryDocument.id });
      const allSigners = await db('signers').where({ envelope_id: envelopeId }).orderBy('order', 'asc');
      const organization = await db('organizations').where({ id: envelope.org_id }).first();
      const subscription = await db('subscriptions')
        .join('plans', 'subscriptions.plan_id', 'plans.id')
        .where('subscriptions.org_id', envelope.org_id)
        .whereIn('subscriptions.status', ['active', 'promo'])
        .orderByRaw("CASE WHEN subscriptions.status = 'promo' THEN 0 ELSE 1 END")
        .orderBy('subscriptions.updated_at', 'desc')
        .select('plans.remove_watermark')
        .first();

      const stamped = await stampSignedDocument({
        originalPdfBuffer,
        fields: allFields,
        signers: allSigners,
        envelope,
        organization,
        includeWatermark: !(subscription?.remove_watermark)
      });
      pdfBuffer = stamped.signedPdfBuffer;

      try {
        const key = buildKey('signed', `${envelope.id}-${primaryDocument.id}-signed.pdf`);
        const stored = await uploadBuffer(key, pdfBuffer, 'application/pdf', {
          envelope_id: envelope.id,
          document_id: primaryDocument.id,
          sha256: stamped.sha256Hash
        });
        const newPath = stored.uri || stored.key;
        await db('documents').where({ id: primaryDocument.id }).update({
          signed_file_path: newPath,
          signed_sha256_hash: stamped.sha256Hash,
          updated_at: db.fn.now()
        });
        await db('envelopes').where({ id: envelopeId }).update({
          signed_document_path: newPath,
          completed_sha256_hash: stamped.sha256Hash,
          updated_at: db.fn.now()
        });
      } catch (_) {}
    }

    await db('events').insert({
      id: uuidv4(),
      envelope_id: envelopeId,
      user_id: userId || null,
      action: 'signed_document_downloaded',
      metadata: JSON.stringify({
        document_id: primaryDocument.id,
        document_name: primaryDocument.name
      }),
      ip_address: req.ip,
      user_agent: req.headers['user-agent'] || null
    });

    const downloadName = `Signed_${safeFilename(primaryDocument.name, 'document.pdf')}`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Download Certificate of Completion PDF
 * @route   GET /api/v1/signed-documents/:envelopeId/certificate
 * @access  Private (Organization members or signers)
 */
const downloadCertificateOfCompletion = async (req, res, next) => {
  try {
    const { envelopeId } = req.params;
    const userId = req.user?.id;

    const envelope = await db('envelopes').where('id', envelopeId).first();
    if (!envelope) {
      throw new ApiError(404, 'Envelope not found');
    }

    if (!(await checkEnvelopeAccess(envelope, req))) {
      throw new ApiError(403, 'You do not have permission to access this certificate');
    }

    if (envelope.status !== 'completed') {
      throw new ApiError(400, 'Certificate of Completion is only available for completed envelopes');
    }

    const documents = await db('documents')
      .where('envelope_id', envelopeId)
      .orderBy('created_at', 'asc');
    const primaryDocument = documents[0] || {};
    const storedCertPath = envelope.audit_trail_path || primaryDocument.audit_file_path;

    let certBuffer = null;
    if (storedCertPath) {
      try {
        certBuffer = await getFileBuffer(storedCertPath);
      } catch (_) {
        certBuffer = null;
      }
    }

    if (!certBuffer) {
      const organization = await db('organizations').where({ id: envelope.org_id }).first();
      const signers = await db('signers').where({ envelope_id: envelopeId }).orderBy('order', 'asc');
      const events = await db('events').where({ envelope_id: envelopeId }).orderBy('created_at', 'asc');

      const generated = await generateCertificateOfCompletion({
        envelope,
        organization,
        documents,
        signers,
        events,
        originalHash: primaryDocument.sha256_hash,
        signedHash: primaryDocument.signed_sha256_hash || envelope.completed_sha256_hash
      });
      certBuffer = generated.certificatePdfBuffer;

      try {
        const key = buildKey('audit', `${envelope.id}-certificate.pdf`);
        const stored = await uploadBuffer(key, certBuffer, 'application/pdf', {
          envelope_id: envelope.id,
          sha256: generated.certificateSha256Hash
        });
        const newPath = stored.uri || stored.key;
        await db('envelopes').where({ id: envelopeId }).update({
          audit_trail_path: newPath,
          updated_at: db.fn.now()
        });
        if (primaryDocument.id) {
          await db('documents').where({ id: primaryDocument.id }).update({
            audit_file_path: newPath,
            updated_at: db.fn.now()
          });
        }
      } catch (_) {}
    }

    await db('events').insert({
      id: uuidv4(),
      envelope_id: envelopeId,
      user_id: userId || null,
      action: 'certificate_downloaded',
      metadata: JSON.stringify({ envelope_name: envelope.name }),
      ip_address: req.ip,
      user_agent: req.headers['user-agent'] || null
    });

    const downloadName = `Certificate_${safeFilename(envelope.name, 'envelope')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(certBuffer);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get envelope audit trail (JSON)
 * @route   GET /api/v1/signed-documents/:envelopeId/audit
 * @access  Private (Organization members or signers)
 */
const getEnvelopeAuditTrail = async (req, res, next) => {
  try {
    const { envelopeId } = req.params;

    const envelope = await db('envelopes').where('id', envelopeId).first();
    if (!envelope) {
      throw new ApiError(404, 'Envelope not found');
    }

    if (!(await checkEnvelopeAccess(envelope, req))) {
      throw new ApiError(403, 'You do not have permission to access this audit trail');
    }

    const envelopeDetails = await db('envelopes')
      .where('envelopes.id', envelopeId)
      .join('users', 'envelopes.created_by', 'users.id')
      .join('organizations', 'envelopes.org_id', 'organizations.id')
      .select(
        'envelopes.*',
        'users.email as creator_email',
        'users.first_name as creator_first_name',
        'users.last_name as creator_last_name',
        'organizations.name as organization_name'
      )
      .first();

    const documents = await db('documents')
      .where('envelope_id', envelopeId)
      .select('id', 'name', 'sha256_hash', 'signed_sha256_hash', 'page_count', 'created_at');

    const signers = await db('signers')
      .where('envelope_id', envelopeId)
      .select(
        'id',
        'first_name',
        'last_name',
        'email',
        'role',
        'status',
        'signed_at',
        'completed_at',
        'compliance_given',
        'compliance_timestamp',
        'compliance_ip',
        'ip_address',
        'order'
      )
      .orderBy('order', 'asc');

    const events = await db('events')
      .where('envelope_id', envelopeId)
      .leftJoin('users', 'events.user_id', 'users.id')
      .select(
        'events.*',
        'users.email as user_email',
        'users.first_name as user_first_name',
        'users.last_name as user_last_name'
      )
      .orderBy('events.created_at', 'desc');

    const formattedEvents = events.map((event) => ({
      id: event.id,
      action: event.action,
      timestamp: event.created_at,
      user: event.user_id
        ? {
            id: event.user_id,
            email: event.user_email,
            name: `${event.user_first_name || ''} ${event.user_last_name || ''}`.trim()
          }
        : null,
      ip_address: event.ip_address,
      user_agent: event.user_agent,
      metadata: parseMetadata(event.metadata)
    }));

    const formattedComplianceRecords = signers
      .filter((s) => s.compliance_given)
      .map((s) => ({
        id: s.id,
        signer: {
          id: s.id,
          name: `${s.first_name || ''} ${s.last_name || ''}`.trim() || s.email,
          email: s.email
        },
        timestamp: s.compliance_timestamp || s.signed_at || s.completed_at,
        ip_address: s.compliance_ip || s.ip_address,
        consent_text: 'ECT Act 25 of 2002 & POPIA electronic signature consent'
      }));

    res.status(200).json({
      success: true,
      data: {
        envelope: {
          id: envelopeDetails.id,
          name: envelopeDetails.name,
          status: envelopeDetails.status,
          completed_sha256_hash: envelopeDetails.completed_sha256_hash,
          created_at: envelopeDetails.created_at,
          completed_at: envelopeDetails.completed_at,
          creator: {
            email: envelopeDetails.creator_email,
            name: `${envelopeDetails.creator_first_name || ''} ${envelopeDetails.creator_last_name || ''}`.trim()
          },
          organization: {
            id: envelopeDetails.org_id,
            name: envelopeDetails.organization_name
          }
        },
        documents,
        signers: signers.map((s) => ({
          ...s,
          name: `${s.first_name || ''} ${s.last_name || ''}`.trim() || s.email
        })),
        events: formattedEvents,
        compliance_records: formattedComplianceRecords
      }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  downloadSignedDocument,
  downloadCertificateOfCompletion,
  getEnvelopeAuditTrail
};
