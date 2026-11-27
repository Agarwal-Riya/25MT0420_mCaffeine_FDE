// Object storage for original PDFs.
//  - supabase (production): a PRIVATE Supabase Storage bucket; downloads use short-lived signed URLs.
//  - local (development/tests only; refused when NODE_ENV=production): files under ./.local-storage.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

const SIGNED_URL_SECONDS = 120;

export function newObjectKey() {
  const d = new Date();
  return `pos/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.pdf`;
}

// Works with both Supabase key styles: the legacy service_role JWT ("eyJ...") goes in both headers;
// the newer secret key ("sb_secret_...") is not a JWT and goes in the apikey header only.
function supabaseHeaders(extra = {}) {
  const key = config.supabaseServiceKey;
  return {
    apikey: key,
    ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
    ...extra,
  };
}

function encodeKey(key) {
  return key.split('/').map(encodeURIComponent).join('/');
}

async function check(res, action) {
  if (res.ok) return res;
  const body = await res.text().catch(() => '');
  // Body can include a Supabase error message; it never includes our key.
  throw new Error(`storage ${action} failed: HTTP ${res.status} ${body.slice(0, 200)}`);
}

const supabase = {
  async put(key, buffer) {
    const url = `${config.supabaseUrl}/storage/v1/object/${config.supabaseBucket}/${encodeKey(key)}`;
    await check(await fetch(url, {
      method: 'POST',
      headers: supabaseHeaders({ 'Content-Type': 'application/pdf', 'x-upsert': 'false' }),
      body: buffer,
    }), 'upload');
  },
  async signedUrl(key) {
    const url = `${config.supabaseUrl}/storage/v1/object/sign/${config.supabaseBucket}/${encodeKey(key)}`;
    const res = await check(await fetch(url, {
      method: 'POST',
      headers: supabaseHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS }),
    }), 'sign');
    const { signedURL } = await res.json();
    return `${config.supabaseUrl}/storage/v1${signedURL}`;
  },
  async remove(key) {
    const url = `${config.supabaseUrl}/storage/v1/object/${config.supabaseBucket}`;
    await check(await fetch(url, {
      method: 'DELETE',
      headers: supabaseHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [key] }),
    }), 'delete');
  },
};

const localRoot = path.resolve('.local-storage');
const local = {
  async put(key, buffer) {
    const file = path.join(localRoot, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, buffer, { flag: 'wx' });
  },
  async read(key) {
    const file = path.join(localRoot, key);
    if (!file.startsWith(localRoot + path.sep)) throw new Error('bad key');
    return fs.readFile(file);
  },
  async signedUrl() {
    return null; // the route streams the file itself in local mode
  },
  async remove(key) {
    await fs.rm(path.join(localRoot, key), { force: true });
  },
};

export const storage = config.storageDriver === 'local' ? local : supabase;
export const storageDriver = config.storageDriver;
