import 'dotenv/config';

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return v;
}

const isProduction = process.env.NODE_ENV === 'production';

export const config = {
  isProduction,
  port: Number(process.env.PORT || 3000),
  databaseUrl: required('DATABASE_URL'),
  // Supabase/Neon need TLS; a local Postgres usually doesn't.
  databaseSsl: process.env.DATABASE_SSL === 'true',
  jwtSecret: required('JWT_SECRET'),
  sessionHours: Number(process.env.SESSION_HOURS || 12),
  storageDriver: process.env.STORAGE_DRIVER || 'supabase',
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  supabaseBucket: process.env.SUPABASE_BUCKET || 'po-pdfs',
  maxUploadBytes: 5 * 1024 * 1024,
};

if (config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters');
}
if (config.storageDriver === 'local' && isProduction) {
  // Local disk is wiped on Render restarts; the brief requires object storage.
  throw new Error('STORAGE_DRIVER=local is for development only; use supabase in production');
}
if (config.storageDriver === 'supabase' && (!config.supabaseUrl || !config.supabaseServiceKey)) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when STORAGE_DRIVER=supabase');
}
