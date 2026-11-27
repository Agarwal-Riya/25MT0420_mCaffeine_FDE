// Local development only: starts a throwaway Postgres on port 54330 (no install needed).
// Use DATABASE_URL=postgres://postgres:postgres@localhost:54330/po in .env, then `npm run migrate && npm run seed`.
import EmbeddedPostgres from 'embedded-postgres';
import path from 'node:path';

const pg = new EmbeddedPostgres({
  databaseDir: path.resolve('.local-pg'),
  user: 'postgres',
  password: 'postgres',
  port: 54330,
  persistent: true,
  onLog: () => {},
});

try { await pg.initialise(); } catch { /* already initialised */ }
await pg.start();
try { await pg.createDatabase('po'); } catch { /* exists */ }
console.log('Local Postgres running: postgres://postgres:postgres@localhost:54330/po  (Ctrl+C to stop)');
process.on('SIGINT', async () => { await pg.stop(); process.exit(0); });
