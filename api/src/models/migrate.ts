import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import { pool } from './db';
import { logger } from '../utils/logger';

async function migrate() {
  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf-8');

  try {
    logger.info('Running database migration...');
    await pool.query(schema);
    logger.info('Database migration completed successfully');
  } catch (err) {
    logger.error('Migration failed', err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

migrate();
