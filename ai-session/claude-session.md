FDE_Assignment.zip
ZIP
PDF

check every requirement

I couldn't check any of your work, because neither upload contains it. The zip holds only the PEP Brands FDE brief and its four sample PDFs. The other PDF is the Shopify (SWD) brief. Below is every requirement from both briefs as a checklist. Both are due 28-11-2026 at 10:00 PM IST, which is tomorrow night. If you send your repo link, live URL or a zip of your code, I'll go through it against this list item by item.

A. PEP Brands FDE: Purchase Order (PO) approval tool

Core A: login, roles, approvals (25 marks)

[ ] Login with email or username and password; passwords hashed with bcrypt or argon2 (4)
[ ] Four users listed in the README: creator1, creator2, approver1, and lead1 (who is both creator and approver)
[ ] Statuses: DRAFT → SUBMITTED → APPROVED (final) or REJECTED; a rejected PO is edited and resubmitted as the same PO, not uploaded again
[ ] The server enforces every rule, so it holds even when someone calls the API with curl or Postman (9):
[ ] Requests without a valid login get 401
[ ] Anyone who isn't an approver gets 403 on approve or reject
[ ] Nobody can approve or reject their own PO, whatever their roles (this is what lead1 tests)
[ ] Creators can list, open, edit and submit only their own POs; opening someone else's by ID returns 403 or 404, and the README says which you chose and why
[ ] Edits are allowed only in DRAFT or REJECTED; SUBMITTED and APPROVED POs are locked
[ ] Only a SUBMITTED PO can be approved or rejected; a second approve gets 409 or 400
[ ] A rejection needs a non-empty reason
[ ] Approvers see SUBMITTED POs from all creators and can't edit PO contents
[ ] Action history records who, what, server time and any remark for every submit, approve, reject and resubmit; it's shown on the PO page and is append-only, with no edit or delete anywhere (4)
[ ] Bonus: make approve atomic, e.g. UPDATE … WHERE id=? AND status='SUBMITTED'

Core B: deployment and reliability (20 marks)

[ ] Public URL on a free host that doesn't run out of trial credit, plus a hosted database (no local files or in-memory data) (6)
[ ] A unique constraint on PO number in the database itself
[ ] PDFs kept in object storage (Supabase Storage, R2, S3), not on the server's disk, and the original reopens from the PO page (4); a private bucket with signed links is a bonus
[ ] /health returns OK only when the database is reachable and an error status when it isn't
[ ] Users never see a stack trace; errors are logged with a timestamp and message that show up in the host's log viewer (4 for health check, errors and logs together)
[ ] No secrets in the code or git history; env vars plus a .env.example listing names only (2)
[ ] README describes the request journey from clicking Upload: browser → backend → storage → database → response, with an architecture diagram (4)

Part 1: reading PDFs (15 marks)

[ ] L1 (8): upload a digital PDF of up to 5 MB, read the text layer and fill an editable form with PO number, date, vendor and total; save and show the extraction method
[ ] L2 (7): an editable table of line items with SKU, description, quantity, unit price and line total
[ ] A PDF that is scanned or has a garbled text layer gets a clear "can't be read automatically" message and an empty form for manual entry, not a form full of garbage
[ ] An extracted PO is created as a DRAFT and enters the normal approval flow
[ ] Checks run on the server, block submit, and run again on submit whatever the browser sent:
Required fields: PO number, date, vendor and total
Quantity and unit price are positive; ₹1,24,500.00, Rs. 124500, INR 1,24,500 and 124,500 all parse to the same value
Quantity × unit price equals the line total, within ₹1
Line totals add up to the PO total, within ₹1; a PO with no lines shows "Line items not checked" instead of passing silently
A duplicate PO number is rejected through the database constraint, and the message doesn't reveal whose PO it is or what it contains
[ ] Failed fields are highlighted in the form
[ ] Dates are stored as ISO YYYY-MM-DD and shown as DD-MM-YYYY; money is stored as a decimal or integer paise, never a float
[ ] Messy input handled: dates like 15-11-2026, 15/11/2026, 15.11.2026 and 15 Nov 2026; labels like "PO Number", "Order No." and "P.O. #"; descriptions that wrap onto a second line; garbled text detected by whether it makes sense, not just how much there is

What the sample PDFs should produce (I read all four):

File	What it should do
sample_1	PO-2026-001, five lines with MC-027's description wrapping onto two lines, total ₹2,54,200 (the lines add up correctly)
sample_2	PO-2026-003 with a P.O. # label, a 20.11.2026 date and INR amounts; the lines add up to ₹1,24,500 but the printed total is ₹1,42,500, so it must be flagged
sample_3	The same PO-2026-001 dated 15 Nov 2026 and marked "SIGNED COPY", so it must be rejected as a duplicate
sample_4	The text layer is unreadable, so it must show the "can't read" message (OCR is optional)

Submission

[ ] New public repo named <AdmissionNumber>_mCaffeine_FDE, committed as you go rather than in one big commit
[ ] Live URL and the four test logins
[ ] AI transcript as a share link plus an unedited export in /ai-session/; if you used more than one session, explain why in one line, and mention any inline autocomplete
[ ] README of about two pages covering:
admission number and full name at the top
live URL and logins
which Part 1 levels work, or what sample data you used
how to run it locally
diagram and request journey
how you tell a readable PDF from an unreadable one, and how you would add OCR
your 401/403/404 choices and the file and function where each check lives
libraries and templates used
known limitations
[ ] If you're on Supabase or Render free tiers, keep them active (Supabase pauses after about a week idle) or note in the README how to wake them
B. Shopify technical assignment (SWD)

General

[ ] Development store only; no secrets in the repo; .env.example included
[ ] API version and scopes documented
[ ] README with setup, assumptions, limitations and how to test
[ ] Screenshots or a recording, plus API test material

Part 1: theme section

[ ] One section with a content-type selector for products, collections, articles and pages, rendered dynamically in Liquid with nothing hardcoded
[ ] Card content for each type:
Products: image, title, price, compare-at price when present, link
Collections: image, title, optional description, link
Articles: image, title, published date, excerpt, link
Pages: title, image if supported, excerpt, link
[ ] Settings: heading, subheading, maximum items, desktop items per row, mobile card size or items per view, card spacing, background colour, text colour, CTA text and CTA URL
[ ] Toggles for the slider, the arrows and a View All link
[ ] Missing images and optional fields handled gracefully
[ ] Responsive layout; swipeable on mobile; no horizontal overflow on the page
[ ] Previous/next buttons with smooth scrolling and disabled states at the start and end
[ ] Works with several instances on one page: no global selectors, no duplicate event handlers
[ ] Accessibility: real buttons, keyboard navigation, meaningful alt text, semantic HTML
[ ] Scoped CSS and vanilla JS, lazy-loaded images with responsive sizing, and the section can be added more than once and used on any eligible template
[ ] Admin work: a product metafield and a collection metafield, each defined and filled in on a test item, and dynamic sources used in the Theme Editor
[ ] Written explanations of:
how template JSON references sections
how unavailable or unpublished content is handled
image optimisation, performance and maintainability
[ ] Deliverables: screenshots of all four content types and the responsive layouts, plus architecture notes, testing notes and limitations

Part 2: Node.js API

[ ] GraphQL Admin API with a pinned, documented version, minimal scopes and credentials in env vars
[ ] GET /api/products: ID, title, description, status, vendor, variants and prices, with cursor pagination and a status filter
[ ] POST /api/products: title, description, vendor, type and tags, plus variants and inventory created with the proper mutations
[ ] PUT /api/products/:id: product fields, variant prices and status; inventory changed through inventory items and locations (e.g. inventorySetQuantities or inventoryAdjustQuantities), not by editing a variant field
[ ] POST /api/webhooks/products-update: HMAC checked against the raw body, payload validated, event recorded, duplicate deliveries ignored (e.g. by X-Shopify-Webhook-Id)
[ ] Request validation with correct status codes; handling for throttling, retries with backoff and network failures; no tokens or personal data in logs
[ ] Deliverables: clear folder structure, the GraphQL operations, endpoint docs, a Postman collection, .env.example, README and notes on version-specific decisions
[ ] Optional bonus: bulk operations, search, caching, retry queue or dead-letter handling

Part 3: master logs proof of concept

[ ] At least one store connected, with the data model built for many stores
[ ] At least 2–3 event types (e.g. product update, collection create/update, discount create/update) received, verified, normalised and saved
[ ] Dashboard showing store, description and resource, actor and actor type (or explicitly "Unknown / not supplied"), category and action, time in IST (stored as UTC), and source
[ ] Filters for store, date range, category, action and actor type; search by name, ID or description; pagination; a detail view
[ ] Before and after values only where the source supplies them; otherwise label the gap (e.g. propose keeping snapshots)
[ ] A theme or deployment event source, simulated if necessary and clearly labelled as such
[ ] Idempotent processing, handling for out-of-order events, a queue with dead-letter handling (at least documented), encrypted tokens, per-store access control, a retention policy, and event time kept separate from received time
[ ] Suggested endpoints:
/api/stores/connect
/api/stores
/api/webhooks/shopify
/api/activities, plus /:id, /summary and /export
[ ] Deliverables:
architecture diagram and walkthrough
schema or migrations
webhook configuration and scopes
API docs and redacted sample payloads
README with roadmap and limitations
a demo of an event made in Shopify appearing in the dashboard
[ ] Prepared answers for the seven walkthrough questions in section 3.11

The things most often missed are:

FDE: the database-level unique constraint, re-running the checks on submit, never storing money as a float, the "Line items not checked" message, and the /ai-session/ export.
Shopify: HMAC on the raw body, inventory changes through locations, and labelling unknown actors instead of guessing.


Those console messages are expected: the 401s come from checking for a session before login, the 409 is the duplicate, and the 404s are the missing favicon. Now the screenshots:

The UI works. One small tweak to widen the description column, then I'll confirm /health returns 503 when the database is down.

Port 54330 is still taken by the Postgres I started earlier for testing. I'll stop it and retry.

I've built the FDE purchase-order tool, and all 30 of its tests pass. What's left is putting it online, which needs your own accounts. You didn't pick a stack, so I went with Node/Express plus Supabase (database and file storage) hosted on Render. The app reads PDFs at both levels the brief asks for (L1 header fields and L2 line items) but has no OCR.

Logins and approvals: all seven server-side rules hold when someone calls the API directly, and a test checks each one. Approving is atomic: when two approvers click at the same moment, exactly one succeeds. The database itself refuses any edit or delete of the action history.
The four sample PDFs:
Sample 1 is read completely, including the description that wraps onto a second line.
Sample 2's total is flagged (lines add up to ₹1,24,500, the printed total says ₹1,42,500) and submitting is blocked.
Sample 3 is refused as a duplicate, without revealing whose PO it is.
Sample 4 opens a blank form with a "can't be read automatically" message.
Extra PDFs I made: a different PO template is read correctly, and a scanned page and scrambled text are both refused. I also clicked through the app in a browser.
Deployment checks: /health returns an error status when the database is down, and money is never stored as a decimal fraction. I couldn't connect to Supabase from here, so I checked the file-storage code against a stand-in server instead. Your first real upload on the live site will be its first real test.

What you need to do before 10 PM tomorrow:

Unzip po-tool.zip. It already has 7 commits. Push it to a new public GitHub repo named <AdmissionNumber>_mCaffeine_FDE.
Follow DEPLOY.md to set up Supabase and Render (about 20 minutes). The test users are created automatically when the app starts, using the SEED_PASSWORD you set.
Fill in your name, admission number, live URL and password at the top of README.md.
Export this chat into /ai-session/ in the repo and add the share link. The brief requires this. I didn't create that folder.
Read the code and the README sections on "Status codes" and "Telling a readable PDF from an unreadable one". The interview includes making a small change live and explaining your choices; for example, I chose 404 for someone else's PO so ids can't be probed to learn which POs exist.



Step 1: Put the code on GitHub 
Unzip po-tool.zip. You get a po-tool folder that already contains the git history.
Open a terminal inside po-tool and check the history is there:
bash
git log --oneline

You should see 7 commits.

(Recommended) Make the commits show your own name instead of "Candidate". Run this in Git Bash; on Windows, PowerShell's quoting will break it:
bash
git config user.name "Your Name"
git config user.email "your-github-email@example.com"
git filter-branch -f --env-filter 'export GIT_AUTHOR_NAME="Your Name" GIT_AUTHOR_EMAIL="your-github-email@example.com" GIT_COMMITTER_NAME="Your Name" GIT_COMMITTER_EMAIL="your-github-email@example.com"' -- --all
On github.com, click New repository. Name it exactly <AdmissionNumber>_mCaffeine_FDE (e.g. 22JE0456_mCaffeine_FDE), set it to Public, and don't add a README or .gitignore.
Push:
bash
git remote add origin https://github.com/<your-username>/<AdmissionNumber>_mCaffeine_FDE.git
git push -u origin main
On GitHub, confirm there is no .env file in the repo. Only .env.example should be there.
Step 2: Supabase, for the database and PDF storage 
Sign in at supabase.com with GitHub, then click New project.
Name: po-tool. Region: Mumbai (ap-south-1).
Database password: use only letters and numbers (e.g. Po2026xYz8812). Symbols like @ # % break the connection string. Save the password somewhere.
Wait about 2 minutes for the project to finish setting up.
Connection string: click Connect at the top of the project page. On the Connection String tab, choose Method Session pooler and copy the URI. It looks like:
postgresql://postgres.abcd1234:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:5432/postgres
Replace [YOUR-PASSWORD], including the brackets, with your password.
⚠️ Don't use the "Direct connection" string. It's IPv6-only, and Render's free tier can't reach it.
Storage bucket: in the left menu, open Storage, click New bucket, name it po-pdfs, keep Public bucket OFF, and click Save.
Keys: open Project Settings → API Keys. Copy the secret key (sb_secret_…); if your project only shows legacy keys, copy the service_role key instead. Also copy the Project URL (https://abcd1234.supabase.co), which is under Project Settings → Data API.

You don't need to create any tables. The app does that itself when it starts.

Step 3: Render, for the public URL 
Sign in at render.com with GitHub. Click New + → Web Service, connect GitHub, and pick your repo.
Fill in:
Language: Node · Branch: main · Region: Singapore
Build Command: npm ci --omit=dev
Start Command: npm start
Instance Type: Free
Generate a JWT secret on your computer:
bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
Under Environment Variables, add each of these:
Key	Value
NODE_ENV	production
NODE_VERSION	22
DATABASE_URL	the Session pooler URI from step 2.2
DATABASE_SSL	true
JWT_SECRET	the output of step 3.3
STORAGE_DRIVER	supabase
SUPABASE_URL	https://abcd1234.supabase.co
SUPABASE_SERVICE_ROLE_KEY	the key from step 2.4
SUPABASE_BUCKET	po-pdfs
SEED_PASSWORD	the password for the 4 test users, e.g. PepTest2026
Under Advanced, set Health Check Path to /health.
Click Create Web Service. The first build takes 3–5 minutes. Watch the Logs tab until you see "msg":"server started".
Step 4: Check it works 
Open https://<your-app>.onrender.com/health. You should see {"status":"ok","database":"ok",…}.
Log in as creator1 with your SEED_PASSWORD and upload sample_1_digital.pdf. You should see 5 line items and "All checks pass". Click Open original PDF; it should open.
Upload sample_2: the total is flagged. Upload sample_3: "already exists". Upload sample_4: the "can't be read automatically" message and a blank form.
Submit sample 1. Log in as lead1 to check that lead1 can't approve their own PO, then as approver1 and approve it. The History section should show every step.

If something fails, open Render's Logs tab and look for the first error line:
Step 5: Finish the submission 
In README.md, fill in your name, admission number, live URL and SEED_PASSWORD at the top, then commit and push:
bash
git add README.md && git commit -m "README: name, live URL, logins" && git push
AI transcript: the brief requires it. Create a share link for this chat, and export the full conversation into ai-session/ in the repo (e.g. ai-session/claude-session.md). Commit and push.
Keep it alive until they review it: at uptimerobot.com, add a free HTTP monitor for https://<your-app>.onrender.com/health every 5 minutes. This stops Supabase pausing (it pauses after about 7 idle days) and keeps Render awake.
Submit the repo link, the live URL and the 4 logins.

I'm starting the Shopify assignment now. While I build it, set up a Shopify Partner account and a development store at partners.shopify.com, because Parts 2 and 3 need a real store to test against. I'll send exact setup steps with the code.

Now the Shopify assignment. First I'll confirm the current Shopify API details, because several of them have changed recently.

:

powershell


I'm still building the Shopify assignment and will send it when it's done.



powershell
git log --format="%an <%ae>" | Select-Object -First 3

It should show Riya <riyaagarwal2110@gmail.com>. Then continue from step 1.4 of the guide:


Move on to Supabase (step 2).





1. Update the README and push. First save the file I just sent as README.md inside your po-tool folder, replacing the old one. Then run this in PowerShell, inside the po-tool folder:

powershell
git add README.md
git commit -m "README: name and admission number"
git remote add origin https://github.com/Agarwal-Riya/25MT0420_mCaffeine_FDE.git
git push -u origin main

If it asks you to sign in, use the browser sign-in that pops up.

2. Check it on GitHub. Open https://github.com/Agarwal-Riya/25MT0420_mCaffeine_FDE. You should see 8 commits and no .env file.

3. Carry on with Supabase (step 2) and Render (step 3). Once the Render URL is live, put it and your SEED_PASSWORD into the README's "Live URL" line and logins table, then:

powershell
git commit -am "README: live URL and logins"; git push

I've also set the Shopify assignment's repo to commit as Riya <riyaagarwal2110@gmail.com>, so it won't need the filter-branch step. I'm continuing with Shopify Part 1 now.

Back to Part 1. I'll render the section with a Liquid engine using fake store data, check it in headless Chrome, and run Shopify's theme linter.



Continuing Part 3: event normalization and the before/after diff.

https://github.com/Agarwal-Riya/25MT0420_mCaffeine_FDE

Read github.com
https://github.com/Agarwal-Riya/25MT0420_mCaffeine_FDE

The repo exists and is public, but it's still empty, so the push hasn't gone through yet. Run these in the po-tool folder:

powershell
git remote set-url origin https://github.com/Agarwal-Riya/25MT0420_mCaffeine_FDE.git
git push -u origin main

When it asks, sign in through the browser window that opens. After that, refresh the GitHub page: you should see src/, public/, test/, README.md and about 8 commits.

If the push fails, paste the error here.

Now actor attribution, the per-store Shopify client, and the queue worker.

Now dashboard auth with per-store access control, and the stores, activities, deliveries and live-stream APIs.


Reviewing next steps for Supabase and Render.

The push worked. * [new branch] main -> main means your code is on GitHub at https://github.com/Agarwal-Riya/25MT0420_mCaffeine_FDE. The second "Everything up-to-date" is just confirmation.

Next: Supabase 

At supabase.com, sign in with GitHub and click New project. Name it po-tool, pick region Mumbai, and set a database password with only letters and numbers. Save the password.
When the project is ready, click Connect, go to the Connection String tab and pick Session pooler. Copy the URI and replace [YOUR-PASSWORD] with your password.
Go to Storage → New bucket, name it po-pdfs, keep Public OFF, and save.
Go to Project Settings → API Keys and copy the secret key (sb_secret_…) or the service_role key. Also copy the Project URL.

Then: Render 

Go to render.com → New + → Web Service and pick 25MT0420_mCaffeine_FDE.
Build command npm ci --omit=dev, start command npm start, instance type Free, Health Check Path /health.
Add the 10 environment variables from step 3 of my guide (DATABASE_URL, JWT_SECRET, SUPABASE_URL, and the rest).
Click Deploy, then open https://<your-app>.onrender.com/health.

Paste any error here and I'll fix it.

Shopify progress: Part 2 (product API, 20 tests passing) and Part 1 (theme section, linter-clean, slider tested in Chrome) are done. I'm continuing Part 3, the multi-store activity dashboard.

Meanwhile, for Shopify: go to dev.shopify.com (the Dev Dashboard), sign up or log in, and create a development store. Parts 2 and 3 need it, and I'll send the app setup steps with the code.


1. Get the connection string

Click Connect at the top of the project page.
Open the Connection String tab, and under Method choose Session pooler.
Copy the URI. It looks like:
postgresql://postgres.xxxxxxxx:[YOUR-PASSWORD]@aws-1-ap-south-1.pooler.supabase.com:5432/postgres
In Notepad, replace [YOUR-PASSWORD] (brackets included) with your new password. This full line is your DATABASE_URL.

2. Create the storage bucket

Left sidebar → Storage → New bucket.
Name: po-pdfs. Keep Public bucket OFF. Click Create.

3. Copy the keys

Project Settings → API Keys: copy the secret key (sb_secret_…). If you only see "Legacy API keys", copy service_role instead. This is your SUPABASE_SERVICE_ROLE_KEY.
Project Settings → Data API (or General): copy the Project URL (https://xxxxxxxx.supabase.co). This is your SUPABASE_URL.

You should now have 3 values in Notepad: DATABASE_URL, SUPABASE_URL and the secret key. Tell me when you have them and I'll walk you through Render.









