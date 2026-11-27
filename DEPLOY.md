# Deploying (free tiers, no card)

Everything below takes about 20 minutes. Do it early: most problems are configuration.

## 1. Supabase (database + PDF storage)

1. Create a project at supabase.com and save the database password somewhere safe.
2. **Database URL:** click **Connect** → **Session pooler**, copy the URI and put your password into it. Use the *pooler* string: the "direct connection" is IPv6-only, and Render's free tier can't reach it.
3. **Storage:** go to **Storage → New bucket**, name it `po-pdfs` and leave **Public** off.
4. **Key:** go to **Project Settings → API Keys** and copy the **secret** key (`sb_secret_…`) or the legacy **service_role** key. This key bypasses row-level security, so keep it server-side only.
5. Copy the **Project URL** (`https://<ref>.supabase.co`).

You don't need to create any tables: the app runs `db/schema.sql` every time it starts.

## 2. Render (web service)

1. Push this repo to GitHub as a **public** repo named `<AdmissionNumber>_mCaffeine_FDE`.
2. On Render, go to **New → Web Service**, pick the repo and set:
   - Runtime: Node
   - Build command: `npm ci --omit=dev`
   - Start command: `npm start`
   - Instance type: Free
   - Health check path: `/health`

   Alternatively, use **New → Blueprint**, which reads `render.yaml`.
3. Environment variables:

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` |
| `DATABASE_URL` | the Session pooler URI from step 1.2 |
| `DATABASE_SSL` | `true` |
| `JWT_SECRET` | 32 or more random characters (`openssl rand -hex 32`) |
| `STORAGE_DRIVER` | `supabase` |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the key from step 1.4 |
| `SUPABASE_BUCKET` | `po-pdfs` |
| `SEED_PASSWORD` | the password for the 4 test users (put it in the README) |

4. Deploy. When it starts, the app creates the tables and (re)creates `creator1`, `creator2`, `approver1` and `lead1` with `SEED_PASSWORD`. Open `https://<app>.onrender.com/health`: you should see `{"status":"ok","database":"ok",…}`.

## 3. Smoke test on the live URL

1. Log in as `creator1`, upload `sample_1_digital.pdf`, then save and submit it.
2. Upload `sample_2_mismatch.pdf`: the total is flagged and submit is blocked.
3. Log in as `creator2` and upload `sample_3_resent.pdf`: "already exists".
4. Upload `sample_4_garbled.pdf`: the "can't be read automatically" message appears and the form is blank.
5. Log in as `lead1`, create and submit a PO, and check there's no Approve button. Calling the API directly also gets a 403:
   `curl -b cookies.txt -X POST https://<app>/api/pos/<id>/approve`
6. Log in as `approver1`: reject one PO with a reason and approve another. Open **Open original PDF**.

## Keeping it alive until review

- Supabase pauses free projects after about 7 days with no activity. To resume, open the project in the Supabase dashboard and click **Restore**. A free uptime monitor (e.g. UptimeRobot) hitting `/health` every few hours keeps the database active, and it wakes Render as well.
- Render's free tier sleeps after 15 minutes without traffic. The first request takes 30–60 seconds.

## "The Approve button is failing" — how to diagnose

1. Open `GET /health`. A **503 with database unreachable** means Supabase is paused, the database password changed, or `DATABASE_URL` is wrong. Restore the project or fix the env var, then redeploy.
2. If health is OK, open **Render → Logs** and search for the reference code shown in the error toast (`"reqId":"…"`). Each request logs one JSON line with its method, path, status and user id. Errors include the stack trace, which the user never sees.
3. Read the status code the button got:
   - **401:** the session expired. The user should log in again.
   - **403 "cannot approve a PO you created":** this is working as intended; another approver has to decide it.
   - **403 "Only approvers…":** the user's `is_approver` flag is false.
   - **409:** someone else already decided it.
   - **503:** the database is down.
4. If something changed recently, compare the env vars in Render against `.env.example` and check the deploy history.
