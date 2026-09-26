import { Pool, QueryResult, QueryResultRow } from 'pg';
import { logger } from '../utils/logger';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// ==========================================
// Connection Pool
// ==========================================

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  ssl: process.env.NODE_ENV === 'production'
    ? { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false' }
    : undefined,
});

pool.on('error', (err) => {
  logger.error('Unexpected database pool error', err);
});

// ==========================================
// Query Helpers
// ==========================================

export async function query<T extends QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<QueryResult<T>> {
  const start = Date.now();
  const result = await pool.query<T>(text, params);
  const duration = Date.now() - start;

  if (duration > 1000) {
    logger.warn(`Slow query (${duration}ms): ${text.substring(0, 100)}`);
  }

  return result;
}

export async function queryOne<T extends QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<T | null> {
  const result = await query<T>(text, params);
  return result.rows[0] || null;
}

export async function queryMany<T extends QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const result = await query<T>(text, params);
  return result.rows;
}

// ==========================================
// Transaction Helper
// ==========================================

export async function withTransaction<T>(
  fn: (client: import('pg').PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ==========================================
// Init / Health
// ==========================================

export async function initDatabase(): Promise<void> {
  try {
    const result = await query('SELECT NOW() as now');
    logger.info(`Database connected at ${result.rows[0].now}`);
    // Docker initializes schema.sql only for a brand-new volume. Replaying this
    // idempotent schema keeps existing local volumes compatible with additive
    // releases such as workflow versions, tools, and execution events.
    const schemaPath = path.resolve(__dirname, 'schema.sql');
    if (existsSync(schemaPath)) {
      await pool.query(readFileSync(schemaPath, 'utf8'));
      logger.info('Database schema upgrades applied');
    }
  } catch (err) {
    logger.error('Database connection failed', err);
    throw err;
  }
}

export async function closeDatabasePool(): Promise<void> {
  await pool.end();
  logger.info('Database pool closed');
}

export { pool };
