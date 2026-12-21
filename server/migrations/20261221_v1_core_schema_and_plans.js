/**
 * Migration: Canonical v1 core schema & unified pricing plans
 *
 * Idempotently creates missing core v1 tables (contacts, notifications, template_fields),
 * adds missing columns to existing core tables (users, subscriptions, signers, fields,
 * documents, envelopes, plans), and upserts the canonical v1 ZAR pricing plans and
 * SMS top-up bundles.
 */

exports.up = async function (knex) {
  // ── 1. Missing core tables ─────────────────────────────────────────────────
  if (!(await knex.schema.hasTable('contacts'))) {
    await knex.schema.createTable('contacts', (table) => {
      table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      table.uuid('org_id').notNullable().references('id').inTable('organizations').onDelete('CASCADE');
      table.uuid('created_by').nullable().references('id').inTable('users').onDelete('SET NULL');
      table.string('first_name').notNullable();
      table.string('last_name').notNullable().defaultTo('');
      table.string('email').notNullable();
      table.string('phone').nullable();
      table.string('company').nullable();
      table.text('notes').nullable();
      table.timestamps(true, true);

      table.unique(['org_id', 'email']);
    });
  }

  if (!(await knex.schema.hasTable('notifications'))) {
    await knex.schema.createTable('notifications', (table) => {
      table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('org_id').nullable().references('id').inTable('organizations').onDelete('CASCADE');
      table.string('type').notNullable().defaultTo('info');
      table.string('title').notNullable();
      table.text('message').notNullable();
      table.boolean('is_read').notNullable().defaultTo(false);
      table.jsonb('metadata').nullable();
      table.timestamps(true, true);
    });
  }

  if (!(await knex.schema.hasTable('template_fields'))) {
    await knex.schema.createTable('template_fields', (table) => {
      table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      table.uuid('template_id').notNullable().references('id').inTable('templates').onDelete('CASCADE');
      table.string('type').notNullable();
      table.integer('page').notNullable().defaultTo(1);
      table.float('x').notNullable();
      table.float('y').notNullable();
      table.float('width').notNullable();
      table.float('height').notNullable();
      table.boolean('required').notNullable().defaultTo(true);
      table.string('signer_role').notNullable().defaultTo('signer');
      table.string('label').nullable();
      table.timestamps(true, true);
    });
  }

  // ── 2. Missing columns on existing core tables ─────────────────────────────
  const addColumnIfMissing = async (tableName, columnName, builderFn) => {
    if (!(await knex.schema.hasTable(tableName))) return;
    if (!(await knex.schema.hasColumn(tableName, columnName))) {
      await knex.schema.alterTable(tableName, builderFn);
      return true;
    }
    return false;
  };

  // users
  await addColumnIfMissing('users', 'is_phone_verified', (t) => t.boolean('is_phone_verified').defaultTo(false));
  await addColumnIfMissing('users', 'two_factor_enabled', (t) => t.boolean('two_factor_enabled').defaultTo(false));
  await addColumnIfMissing('users', 'two_factor_method', (t) => t.string('two_factor_method').nullable());

  // subscriptions
  await addColumnIfMissing('subscriptions', 'cancelled_at', (t) => t.timestamp('cancelled_at').nullable());
  await addColumnIfMissing('subscriptions', 'cancelled_by', (t) => t.uuid('cancelled_by').nullable());

  // signers
  const addedSigningToken = await addColumnIfMissing('signers', 'signing_token', (t) => t.string('signing_token').nullable());
  if (addedSigningToken) {
    await knex.schema.alterTable('signers', (t) => t.index(['signing_token'], 'idx_signers_signing_token'));
  }
  await addColumnIfMissing('signers', 'signed_at', (t) => t.timestamp('signed_at').nullable());
  await addColumnIfMissing('signers', 'ip_address', (t) => t.string('ip_address').nullable());
  await addColumnIfMissing('signers', 'user_agent', (t) => t.text('user_agent').nullable());
  await addColumnIfMissing('signers', 'reminder_count', (t) => t.integer('reminder_count').defaultTo(0));
  await addColumnIfMissing('signers', 'last_reminded_at', (t) => t.timestamp('last_reminded_at').nullable());

  // fields
  await addColumnIfMissing('fields', 'label', (t) => t.string('label').nullable());
  await addColumnIfMissing('fields', 'options', (t) => t.jsonb('options').nullable());

  // documents
  await addColumnIfMissing('documents', 'signed_file_path', (t) => t.string('signed_file_path').nullable());
  await addColumnIfMissing('documents', 'signed_sha256_hash', (t) => t.string('signed_sha256_hash').nullable());
  await addColumnIfMissing('documents', 'audit_file_path', (t) => t.string('audit_file_path').nullable());

  // envelopes
  await addColumnIfMissing('envelopes', 'signed_document_path', (t) => t.string('signed_document_path').nullable());
  await addColumnIfMissing('envelopes', 'audit_trail_path', (t) => t.string('audit_trail_path').nullable());
  await addColumnIfMissing('envelopes', 'completed_sha256_hash', (t) => t.string('completed_sha256_hash').nullable());

  // plans
  await addColumnIfMissing('plans', 'is_custom', (t) => t.boolean('is_custom').defaultTo(false));

  // ── 3. Upsert canonical v1 pricing plans & SMS top-up bundles ──────────────
  const now = new Date();
  const plans = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Free',
      description: 'Try Sayina free — 5 envelopes and 5 SMS OTP credits per month',
      price: 0,
      currency: 'ZAR',
      billing_cycle: 'monthly',
      envelope_limit: 5,
      sms_credits: 5,
      custom_branding: false,
      remove_watermark: false,
      api_access: false,
      priority_support: false,
      is_custom: false,
      is_active: true,
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      name: 'Starter',
      description: 'Perfect for individuals and small businesses — no Sayina watermark',
      price: 15000,
      currency: 'ZAR',
      billing_cycle: 'monthly',
      envelope_limit: 20,
      sms_credits: 30,
      custom_branding: false,
      remove_watermark: true,
      api_access: false,
      priority_support: false,
      is_custom: false,
      is_active: true,
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      name: 'Basic',
      description: 'Ideal for growing teams with custom branding and bulk sending',
      price: 35000,
      currency: 'ZAR',
      billing_cycle: 'monthly',
      envelope_limit: 50,
      sms_credits: 100,
      custom_branding: true,
      remove_watermark: true,
      api_access: false,
      priority_support: false,
      is_custom: false,
      is_active: true,
    },
    {
      id: '44444444-4444-4444-4444-444444444444',
      name: 'Professional',
      description: 'High-volume signing with API access, advanced reports, and priority support',
      price: 75000,
      currency: 'ZAR',
      billing_cycle: 'monthly',
      envelope_limit: 200,
      sms_credits: 300,
      custom_branding: true,
      remove_watermark: true,
      api_access: true,
      priority_support: true,
      is_custom: false,
      is_active: true,
    },
    {
      id: '55555555-5555-5555-5555-555555555555',
      name: 'Enterprise',
      description: 'Custom pricing for high-volume organizations — Contact Sales',
      price: 0,
      currency: 'ZAR',
      billing_cycle: 'custom',
      envelope_limit: 999999,
      sms_credits: 0,
      custom_branding: true,
      remove_watermark: true,
      api_access: true,
      priority_support: true,
      is_custom: true,
      is_active: true,
    },
    // SMS Top-Up Bundles (one-time purchases)
    {
      id: '66666666-6666-6666-6666-666666666601',
      name: '50 SMS Credits',
      description: 'One-time top-up of 50 SMS OTP credits',
      price: 4900,
      currency: 'ZAR',
      billing_cycle: 'once',
      envelope_limit: 0,
      sms_credits: 50,
      custom_branding: false,
      remove_watermark: false,
      api_access: false,
      priority_support: false,
      is_custom: false,
      is_active: true,
    },
    {
      id: '66666666-6666-6666-6666-666666666602',
      name: '150 SMS Credits',
      description: 'One-time top-up of 150 SMS OTP credits',
      price: 12900,
      currency: 'ZAR',
      billing_cycle: 'once',
      envelope_limit: 0,
      sms_credits: 150,
      custom_branding: false,
      remove_watermark: false,
      api_access: false,
      priority_support: false,
      is_custom: false,
      is_active: true,
    },
    {
      id: '66666666-6666-6666-6666-666666666603',
      name: '500 SMS Credits',
      description: 'One-time top-up of 500 SMS OTP credits',
      price: 39900,
      currency: 'ZAR',
      billing_cycle: 'once',
      envelope_limit: 0,
      sms_credits: 500,
      custom_branding: false,
      remove_watermark: false,
      api_access: false,
      priority_support: false,
      is_custom: false,
      is_active: true,
    },
  ];

  for (const plan of plans) {
    const existing = await knex('plans').where({ id: plan.id }).first();
    if (existing) {
      await knex('plans').where({ id: plan.id }).update({ ...plan, updated_at: now });
    } else {
      await knex('plans').insert({ ...plan, created_at: now, updated_at: now });
    }
  }
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('template_fields');
  await knex.schema.dropTableIfExists('notifications');
  await knex.schema.dropTableIfExists('contacts');
};
