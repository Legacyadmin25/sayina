const express = require('express');
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const { protect } = require('../middleware/authMiddleware');
const { validationErrorHandler } = require('../middleware/errorMiddleware');
const { isAiConfigured, detectFormFieldsOnPage } = require('../services/aiFieldDetectionService');

const router = express.Router();

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : req.ip),
  message: { success: false, message: 'AI detection limit reached. Please wait a few minutes and try again.' },
});

/**
 * @route   GET /api/v1/ai/status
 * @desc    Check whether AI field detection is configured
 * @access  Private
 */
router.get('/status', protect, (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      enabled: isAiConfigured(),
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    },
  });
});

/**
 * @route   POST /api/v1/ai/detect-fields
 * @desc    Detect blank fillable form fields on a rendered PDF page using Gemini Vision
 * @access  Private
 */
router.post(
  '/detect-fields',
  protect,
  aiLimiter,
  [
    body('image_base64')
      .isString()
      .notEmpty()
      .withMessage('image_base64 is required')
      .isLength({ max: 14_000_000 })
      .withMessage('Image payload exceeds 10 MB limit'),
    body('mime_type')
      .isIn(['image/jpeg', 'image/png', 'image/webp'])
      .withMessage('mime_type must be image/jpeg, image/png, or image/webp'),
    body('page')
      .isInt({ min: 1 })
      .withMessage('page must be an integer >= 1'),
    body('page_width')
      .isFloat({ gt: 50 })
      .withMessage('page_width must be > 50'),
    body('page_height')
      .isFloat({ gt: 50 })
      .withMessage('page_height must be > 50'),
    validationErrorHandler,
  ],
  async (req, res, next) => {
    try {
      if (!isAiConfigured()) {
        return res.status(503).json({
          success: false,
          message: 'AI Auto-Detect is not configured yet. Add GEMINI_API_KEY to your server .env file.',
        });
      }

      const { image_base64, mime_type, page, page_width, page_height } = req.body;
      const fields = await detectFormFieldsOnPage({
        imageBase64: image_base64,
        mimeType: mime_type,
        pageNumber: parseInt(page, 10),
        pageWidth: Number(page_width),
        pageHeight: Number(page_height),
      });

      return res.status(200).json({
        success: true,
        data: {
          page: parseInt(page, 10),
          fields,
        },
      });
    } catch (error) {
      if (error.statusCode === 503 || error.statusCode === 400) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.message,
        });
      }
      console.error('[aiFieldRoutes] detect-fields error:', error.message);
      return res.status(502).json({
        success: false,
        message: 'AI field detection failed. Please try again or place fields manually.',
      });
    }
  }
);

module.exports = router;
