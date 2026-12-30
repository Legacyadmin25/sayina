/**
 * Add optional `group_name` column to `fields` and `template_fields`
 * so mutually exclusive checkbox pairs (e.g. Yes / No) can be validated
 * as a single required "Pick 1" choice group.
 */

exports.up = async function (knex) {
  if (await knex.schema.hasTable('fields')) {
    const hasFieldsGroup = await knex.schema.hasColumn('fields', 'group_name');
    if (!hasFieldsGroup) {
      await knex.schema.alterTable('fields', (table) => {
        table.string('group_name', 64).nullable();
      });
    }
  }

  if (await knex.schema.hasTable('template_fields')) {
    const hasTplGroup = await knex.schema.hasColumn('template_fields', 'group_name');
    if (!hasTplGroup) {
      await knex.schema.alterTable('template_fields', (table) => {
        table.string('group_name', 64).nullable();
      });
    }
  }
};

exports.down = async function (knex) {
  if (await knex.schema.hasTable('fields')) {
    const hasFieldsGroup = await knex.schema.hasColumn('fields', 'group_name');
    if (hasFieldsGroup) {
      await knex.schema.alterTable('fields', (table) => {
        table.dropColumn('group_name');
      });
    }
  }

  if (await knex.schema.hasTable('template_fields')) {
    const hasTplGroup = await knex.schema.hasColumn('template_fields', 'group_name');
    if (hasTplGroup) {
      await knex.schema.alterTable('template_fields', (table) => {
        table.dropColumn('group_name');
      });
    }
  }
};
