/**
 * Migration: Phase 1 — Public Signable Forms
 *
 * Adds public form publishing settings to `templates` and links submitted
 * envelopes back to their originating template via `envelopes.source_template_id`.
 */

exports.up = async function (knex) {
  const addColumnIfMissing = async (tableName, columnName, builderFn) => {
    if (!(await knex.schema.hasTable(tableName))) return false;
    if (!(await knex.schema.hasColumn(tableName, columnName))) {
      await knex.schema.alterTable(tableName, builderFn);
      return true;
    }
    return false;
  };

  // ── 1. Public form columns on templates ────────────────────────────────────
  await addColumnIfMissing('templates', 'public_form_enabled', (t) =>
    t.boolean('public_form_enabled').notNullable().defaultTo(false)
  );

  const addedSlug = await addColumnIfMissing('templates', 'public_slug', (t) =>
    t.string('public_slug', 120).nullable()
  );
  if (addedSlug) {
    await knex.schema.alterTable('templates', (t) => {
      t.unique(['public_slug'], 'idx_templates_public_slug');
    });
  }

  await addColumnIfMissing('templates', 'public_form_title', (t) =>
    t.string('public_form_title', 200).nullable()
  );

  await addColumnIfMissing('templates', 'public_form_intro', (t) =>
    t.text('public_form_intro').nullable()
  );

  await addColumnIfMissing('templates', 'require_otp', (t) =>
    t.boolean('require_otp').notNullable().defaultTo(false)
  );

  await addColumnIfMissing('templates', 'submission_count', (t) =>
    t.integer('submission_count').notNullable().defaultTo(0)
  );

  // ── 2. Source template link on envelopes ───────────────────────────────────
  const addedSourceTemplateId = await addColumnIfMissing('envelopes', 'source_template_id', (t) =>
    t
      .uuid('source_template_id')
      .nullable()
      .references('id')
      .inTable('templates')
      .onDelete('SET NULL')
  );
  if (addedSourceTemplateId) {
    await knex.schema.alterTable('envelopes', (t) => {
      t.index(['source_template_id'], 'idx_envelopes_source_template_id');
    });
  }
};

exports.down = async function (knex) {
  if (await knex.schema.hasTable('envelopes')) {
    if (await knex.schema.hasColumn('envelopes', 'source_template_id')) {
      await knex.schema.alterTable('envelopes', (t) => {
        t.dropIndex(['source_template_id'], 'idx_envelopes_source_template_id');
        t.dropColumn('source_template_id');
      });
    }
  }

  if (await knex.schema.hasTable('templates')) {
    const hasSlug = await knex.schema.hasColumn('templates', 'public_slug');
    if (hasSlug) {
      await knex.schema.alterTable('templates', (t) => {
        t.dropUnique(['public_slug'], 'idx_templates_public_slug');
      });
    }

    const cols = [
      'public_form_enabled',
      'public_slug',
      'public_form_title',
      'public_form_intro',
      'require_otp',
      'submission_count',
    ];
    for (const col of cols) {
      if (await knex.schema.hasColumn('templates', col)) {
        await knex.schema.alterTable('templates', (t) => {
          t.dropColumn(col);
        });
      }
    }
  }
};
