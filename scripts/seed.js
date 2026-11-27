// Creates (or resets the password of) the four test users required by the brief.
// The shared test password comes from SEED_PASSWORD so it never lives in the code.
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { log } from '../src/logger.js';

const password = process.env.SEED_PASSWORD;
if (!password && process.argv.includes('--if-configured')) {
  process.exit(0); // start script: seeding is optional when SEED_PASSWORD isn't set
}
if (!password || password.length < 8) {
  console.error('Set SEED_PASSWORD (min 8 chars) before running the seed.');
  process.exit(1);
}

const users = [
  { username: 'creator1', display_name: 'Creator One', is_creator: true, is_approver: false },
  { username: 'creator2', display_name: 'Creator Two', is_creator: true, is_approver: false },
  { username: 'approver1', display_name: 'Approver One', is_creator: false, is_approver: true },
  { username: 'lead1', display_name: 'Lead One', is_creator: true, is_approver: true },
];

try {
  const hash = await bcrypt.hash(password, 12);
  for (const u of users) {
    await pool.query(
      `INSERT INTO users (username, display_name, password_hash, is_creator, is_approver)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (username) DO UPDATE
         SET display_name = EXCLUDED.display_name, password_hash = EXCLUDED.password_hash,
             is_creator = EXCLUDED.is_creator, is_approver = EXCLUDED.is_approver`,
      [u.username, u.display_name, hash, u.is_creator, u.is_approver],
    );
  }
  log.info('seeded users', { users: users.map((u) => u.username) });
} catch (err) {
  log.error('seed failed', { error: err.message });
  process.exitCode = 1;
} finally {
  await pool.end();
}
