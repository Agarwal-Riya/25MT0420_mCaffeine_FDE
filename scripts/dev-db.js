// Local development only: starts a throwaway Postgres on port 54330 (no install needed).
// Use DATABASE_URL=postgres://postgres:postgres@localhost:54330/po in .env, then `npm run migrate && npm run seed`.
import EmbeddedPostgres from 'embedded-postgres';
import path from 'node:path';
import fs from 'node:fs';

const dir = path.resolve(process.env.DEV_PG_DIR || '.local-pg');
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: 'postgres',
  password: 'postgres',
  port: 54330,
  persistent: true,
  onLog: () => {},
});

try {
  if (!fs.existsSync(path.join(dir, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
} catch (err) {
  console.error('Could not start the local Postgres:', err?.message || err);
  console.error('Is port 54330 already in use? If you run as root, set DEV_PG_DIR to a folder the postgres user can write (e.g. /tmp/po-pg).');
  process.exit(1);
}
try { await pg.createDatabase('po'); } catch { /* already exists */ }
console.log('Local Postgres running: postgres://postgres:postgres@localhost:54330/po  (Ctrl+C to stop)');
process.on('SIGINT', async () => { await pg.stop(); process.exit(0); });
