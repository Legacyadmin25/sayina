/**
 * Contacts Controller
 *
 * Organization-scoped address book for frequent signers.
 */

const { v4: uuidv4 } = require('uuid');
const { db } = require('../config/db');
const { ApiError } = require('../middleware/errorMiddleware');

/**
 * @desc    List contacts for current organization
 * @route   GET /api/v1/contacts
 * @access  Private
 */
const listContacts = async (req, res, next) => {
  try {
    const orgId = req.user.org_id;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    let query = db('contacts')
      .where({ org_id: orgId })
      .orderBy('first_name', 'asc')
      .orderBy('last_name', 'asc');

    if (q) {
      const pattern = `%${q}%`;
      query = query.andWhere((qb) => {
        qb.whereILike('first_name', pattern)
          .orWhereILike('last_name', pattern)
          .orWhereILike('email', pattern)
          .orWhereILike('company', pattern);
      });
    }

    const contacts = await query;

    res.status(200).json({
      success: true,
      data: { contacts }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create a contact
 * @route   POST /api/v1/contacts
 * @access  Private
 */
const createContact = async (req, res, next) => {
  try {
    const orgId = req.user.org_id;
    const userId = req.user.id;
    const { first_name, last_name = '', email, phone = null, company = null, notes = null } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    const existing = await db('contacts')
      .where({ org_id: orgId, email: normalizedEmail })
      .first();

    if (existing) {
      return next(new ApiError(409, 'A contact with this email already exists'));
    }

    const [contact] = await db('contacts')
      .insert({
        id: uuidv4(),
        org_id: orgId,
        created_by: userId,
        first_name: String(first_name).trim(),
        last_name: String(last_name || '').trim(),
        email: normalizedEmail,
        phone: phone ? String(phone).trim() : null,
        company: company ? String(company).trim() : null,
        notes: notes ? String(notes).trim() : null,
      })
      .returning('*');

    res.status(201).json({
      success: true,
      message: 'Contact created successfully',
      data: { contact }
    });
  } catch (error) {
    if (error.code === '23505') {
      return next(new ApiError(409, 'A contact with this email already exists'));
    }
    next(error);
  }
};

/**
 * @desc    Update a contact
 * @route   PUT /api/v1/contacts/:id
 * @access  Private
 */
const updateContact = async (req, res, next) => {
  try {
    const { id } = req.params;
    const orgId = req.user.org_id;

    const existing = await db('contacts').where({ id, org_id: orgId }).first();
    if (!existing) {
      return next(new ApiError(404, 'Contact not found'));
    }

    const updates = { updated_at: db.fn.now() };
    if (req.body.first_name !== undefined) updates.first_name = String(req.body.first_name).trim();
    if (req.body.last_name !== undefined) updates.last_name = String(req.body.last_name).trim();
    if (req.body.email !== undefined) updates.email = String(req.body.email).trim().toLowerCase();
    if (req.body.phone !== undefined) updates.phone = req.body.phone ? String(req.body.phone).trim() : null;
    if (req.body.company !== undefined) updates.company = req.body.company ? String(req.body.company).trim() : null;
    if (req.body.notes !== undefined) updates.notes = req.body.notes ? String(req.body.notes).trim() : null;

    const [contact] = await db('contacts')
      .where({ id, org_id: orgId })
      .update(updates)
      .returning('*');

    res.status(200).json({
      success: true,
      message: 'Contact updated successfully',
      data: { contact }
    });
  } catch (error) {
    if (error.code === '23505') {
      return next(new ApiError(409, 'Another contact with this email already exists'));
    }
    next(error);
  }
};

/**
 * @desc    Delete a contact
 * @route   DELETE /api/v1/contacts/:id
 * @access  Private
 */
const deleteContact = async (req, res, next) => {
  try {
    const { id } = req.params;
    const orgId = req.user.org_id;

    const deleted = await db('contacts')
      .where({ id, org_id: orgId })
      .delete();

    if (!deleted) {
      return next(new ApiError(404, 'Contact not found'));
    }

    res.status(200).json({
      success: true,
      message: 'Contact deleted successfully'
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listContacts,
  createContact,
  updateContact,
  deleteContact
};
