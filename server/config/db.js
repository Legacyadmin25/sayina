const knex = require('knex');
require('dotenv').config();

const resolveSsl = (hasConnectionString) => {
  if (process.env.DB_SSL === 'true') return { rejectUnauthorized: false };
  if (process.env.DB_SSL === 'false') return false;
  if (hasConnectionString && !/sslmode=disable/i.test(process.env.DATABASE_URL || '')) {
    return { rejectUnauthorized: false };
  }
  return false;
};

// Database configuration — prefer DATABASE_URL if available (managed Postgres), else host/port (Docker VPS)
const dbConnection = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL, ssl: resolveSsl(true) }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 5432,
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || 'postgres',
      database: process.env.DB_NAME || 'sayina',
      ssl: resolveSsl(false)
    };

const dbConfig = {
  client: 'pg',
  connection: dbConnection,
  pool: {
    min: 2,
    max: 10
  },
  migrations: {
    tableName: 'knex_migrations',
    directory: '../migrations'
  },
  seeds: {
    directory: '../seeds'
  }
};

// Initialize Knex instance
const db = knex(dbConfig);

// Helper functions
const executeTransaction = async (callback) => {
  return db.transaction(callback);
};

// Check if a table exists
const tableExists = async (tableName) => {
  return db.schema.hasTable(tableName);
};

// Create a table if it doesn't exist
const createTableIfNotExists = async (tableName, tableBuilder) => {
  const exists = await tableExists(tableName);
  if (!exists) {
    return db.schema.createTable(tableName, tableBuilder);
  }
  return Promise.resolve();
};

// Utility function to check database connection
const checkConnection = async () => {
  try {
    await db.raw('SELECT 1');
    return true;
  } catch (error) {
    console.error('Database connection error:', error);
    return false;
  }
};

module.exports = {
  db,
  executeTransaction,
  tableExists,
  createTableIfNotExists,
  checkConnection
};
