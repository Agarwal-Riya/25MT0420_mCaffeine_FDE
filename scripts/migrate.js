import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/db.js';
import { log } from '../src/logger.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(here, '..', 'db', 'schema.sql'), 'utf8');

try {
  await pool.query(sql);
  log.info('migration complete');
} catch (err) {
  log.error('migration failed', { error: err.message });
  process.exitCode = 1;
} finally {
  await pool.end();
}
