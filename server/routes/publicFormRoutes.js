const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, verifiedEmail } = require('../middleware/authMiddleware');
const publicFormController = require('../controllers/publicFormController');

const router = express.Router();

const publicFormReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again shortly.' },
});

const publicFormStartLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many form submissions from this device. Please wait a few minutes.' },
});

// Public self-service form routes
router.get('/public/:slug', publicFormReadLimiter, publicFormController.getPublicFormBySlug);
router.post('/public/:slug/start', publicFormStartLimiter, publicFormController.startPublicFormSubmission);

// Phase 2 Form Builder routes (MUST be declared before /:templateId routes)
router.post('/builder', protect, verifiedEmail, publicFormController.createBuilderForm);
router.get('/builder/:templateId', protect, publicFormController.getBuilderFormById);
router.put('/builder/:templateId', protect, verifiedEmail, publicFormController.updateBuilderForm);

// Authenticated template owner routes
router.put('/:templateId/settings', protect, verifiedEmail, publicFormController.updatePublicFormSettings);
router.get('/:templateId/submissions', protect, publicFormController.getFormSubmissions);
router.get('/:templateId/submissions/export', protect, publicFormController.exportFormSubmissionsCsv);
router.get(
  '/:templateId/submissions/:envelopeId/attachments/:fieldId',
  protect,
  publicFormController.downloadSubmissionAttachment
);

module.exports = router;
