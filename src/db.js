import pg from 'pg';
import { config } from './config.js';
import { log } from './logger.js';

// NUMERIC and BIGINT already come back as strings; we convert explicitly so money never becomes a float by accident.
// DATE also comes back as a plain 'YYYY-MM-DD' string, so server time zones can't shift it by a day.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  // Supabase's pooler presents a certificate not in Node's default CA store; traffic is still encrypted.
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => log.error('postgres pool error', { error: err.message }));

export function query(text, params) {
  return pool.query(text, params);
}

// Run fn(client) inside a transaction.
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
