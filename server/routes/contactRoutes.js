const express = require('express');
const { body, param } = require('express-validator');
const { protect } = require('../middleware/authMiddleware');
const { validationErrorHandler } = require('../middleware/validationMiddleware');
const contactController = require('../controllers/contactController');

const router = express.Router();

router.use(protect);

router.get('/', contactController.listContacts);

router.post(
  '/',
  [
    body('first_name').trim().notEmpty().withMessage('First name is required'),
    body('last_name').optional().trim(),
    body('email').isEmail().withMessage('Valid email is required'),
    body('phone').optional({ nullable: true }).trim(),
    body('company').optional({ nullable: true }).trim(),
    body('notes').optional({ nullable: true }).trim(),
    validationErrorHandler
  ],
  contactController.createContact
);

router.put(
  '/:id',
  [
    param('id').isUUID().withMessage('Invalid contact ID format'),
    body('first_name').optional().trim().notEmpty().withMessage('First name cannot be empty'),
    body('last_name').optional().trim(),
    body('email').optional().isEmail().withMessage('Valid email is required'),
    body('phone').optional({ nullable: true }).trim(),
    body('company').optional({ nullable: true }).trim(),
    body('notes').optional({ nullable: true }).trim(),
    validationErrorHandler
  ],
  contactController.updateContact
);

router.delete(
  '/:id',
  [
    param('id').isUUID().withMessage('Invalid contact ID format'),
    validationErrorHandler
  ],
  contactController.deleteContact
);

module.exports = router;
