require('dotenv').config();

const resolveSsl = (hasConnectionString) => {
  if (process.env.DB_SSL === 'true') return { rejectUnauthorized: false };
  if (process.env.DB_SSL === 'false') return false;
  if (hasConnectionString && !/sslmode=disable/i.test(process.env.DATABASE_URL || '')) {
    return { rejectUnauthorized: false };
  }
  return false;
};

module.exports = {
  development: {
    client: 'pg',
    connection: process.env.DATABASE_URL
      ? { connectionString: process.env.DATABASE_URL, ssl: resolveSsl(true) }
      : {
          host: process.env.DB_HOST || 'localhost',
          port: process.env.DB_PORT || 5432,
          user: process.env.DB_USER || 'postgres',
          password: process.env.DB_PASSWORD || 'postgres',
          database: process.env.DB_NAME || 'sayina',
          ssl: resolveSsl(false)
        },
    pool: { min: 2, max: 10 },
    migrations: {
      tableName: 'knex_migrations',
      directory: './server/migrations'
    },
    seeds: {
      directory: './server/seeds'
    }
  },

  production: {
    client: 'pg',
    connection: process.env.DATABASE_URL
      ? { connectionString: process.env.DATABASE_URL, ssl: resolveSsl(true) }
      : {
          host: process.env.DB_HOST,
          port: process.env.DB_PORT || 5432,
          user: process.env.DB_USER,
          password: process.env.DB_PASSWORD,
          database: process.env.DB_NAME,
          ssl: resolveSsl(false)
        },
    pool: { min: 2, max: 10 },
    migrations: {
      tableName: 'knex_migrations',
      directory: './server/migrations'
    },
    seeds: {
      directory: './server/seeds'
    }
  }
};
