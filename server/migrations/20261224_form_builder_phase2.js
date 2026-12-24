/**
 * Migration: Phase 2 — No-PDF Form Builder
 *
 * Adds builder schema & terms columns to `templates` and stores structured
 * submitted answers/attachment metadata on `envelopes.form_answers`.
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

  await addColumnIfMissing('templates', 'form_mode', (t) =>
    t.string('form_mode', 32).notNullable().defaultTo('pdf')
  );
  await addColumnIfMissing('templates', 'form_schema', (t) =>
    t.jsonb('form_schema').nullable()
  );
  await addColumnIfMissing('templates', 'include_terms_text', (t) =>
    t.text('include_terms_text').nullable()
  );

  await addColumnIfMissing('envelopes', 'form_answers', (t) =>
    t.jsonb('form_answers').nullable()
  );
};

exports.down = async function (knex) {
  if (await knex.schema.hasTable('envelopes')) {
    if (await knex.schema.hasColumn('envelopes', 'form_answers')) {
      await knex.schema.alterTable('envelopes', (t) => {
        t.dropColumn('form_answers');
      });
    }
  }

  if (await knex.schema.hasTable('templates')) {
    for (const col of ['form_mode', 'form_schema', 'include_terms_text']) {
      if (await knex.schema.hasColumn('templates', col)) {
        await knex.schema.alterTable('templates', (t) => {
          t.dropColumn(col);
        });
      }
    }
  }
};
