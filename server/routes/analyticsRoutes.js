const express = require('express');
const { protect, verifiedEmail } = require('../middleware/authMiddleware');
const analyticsController = require('../controllers/analyticsController');

const router = express.Router();

/**
 * @route   GET /api/v1/analytics/envelopes
 * @desc    Get envelope analytics
 * @access  Private (scoped to org_id)
 */
router.get(
  '/envelopes',
  protect,
  verifiedEmail,
  analyticsController.getEnvelopeAnalytics
);

/**
 * @route   GET /api/v1/analytics/signers
 * @desc    Get signer analytics
 * @access  Private (scoped to org_id)
 */
router.get(
  '/signers',
  protect,
  verifiedEmail,
  analyticsController.getSignerAnalytics
);

/**
 * @route   GET /api/v1/analytics/documents
 * @desc    Get document analytics
 * @access  Private (scoped to org_id)
 */
router.get(
  '/documents',
  protect,
  verifiedEmail,
  analyticsController.getDocumentAnalytics
);

/**
 * @route   GET /api/v1/analytics/usage
 * @desc    Get usage analytics
 * @access  Private (scoped to org_id)
 */
router.get(
  '/usage',
  protect,
  verifiedEmail,
  analyticsController.getUsageAnalytics
);

/**
 * @route   GET /api/v1/analytics/dashboard
 * @desc    Get organization dashboard summary
 * @access  Private (scoped to org_id)
 */
router.get(
  '/dashboard',
  protect,
  verifiedEmail,
  analyticsController.getDashboardSummary
);

module.exports = router;
