# PO Approval Tool — PEP Brands FDE Assignment

**Name:** Riya Agarwal  ·  **Admission number:** 25MT0420  ·  **GitHub:** [Agarwal-Riya](https://github.com/Agarwal-Riya)

**Live URL:** https://two5mt0420-mcaffeine-fde.onrender.com  (free tier: the first request after idling can take 30–60 s)

**AI session:** full, unedited export in [ai-session/](ai-session/). A share link isn't available because sharing is disabled by the organization that manages my Claude account.

| Username | Role | Password |
|---|---|---|
| `creator1` | Creator | `RIYA2026` |
| `creator2` | Creator | `RIYA2026` |
| `approver1` | Approver | `RIYA2026` |
| `lead1` | Creator + Approver | `RIYA2026` |

A small internal web app that replaces the inbox-and-spreadsheet PO process. A creator uploads a PO PDF, the tool reads it and checks the numbers, and the creator fixes anything flagged and submits. An approver who is not the creator then approves the PO, or rejects it with a reason. Every step is recorded, and the original PDF is stored in a private bucket.

## What works

- **Core A:** login with bcrypt-hashed passwords, roles, the DRAFT → SUBMITTED → APPROVED/REJECTED flow (a rejected PO is edited and resubmitted as the same PO), and an append-only action history shown on each PO. Every rule is enforced by the server, and each one is covered by an automated test that calls the API directly (`test/api.test.js`).
- **Core B:** deployed on Render, with data in Supabase Postgres (the PO number has a `UNIQUE` constraint in the database), PDFs in a **private** Supabase Storage bucket opened through signed links that expire after 2 minutes, a `/health` endpoint that checks the database, friendly errors with JSON logs, and secrets kept in env vars.
- **Part 1, L1 and L2 both work.** The tool reads the PO number, date, vendor, total and every line item (SKU, description, qty, unit price, line total) into an editable form and table, saves the extraction method and shows it on the PO.
- **All five checks** run on the server whenever a PO is saved or opened, and **run again on submit, which is blocked until they pass**. Fields that fail are highlighted.
- **Sample files:** sample 1 is read fully, including MC-027's description that wraps onto a second line. Sample 2's total is flagged (lines add up to ₹1,24,500 but the printed total is ₹1,42,500). Sample 3 is refused as a duplicate (409), and the message doesn't reveal whose PO holds that number. Sample 4 is detected as garbled and opens as a blank form for manual entry.
- **Optional OCR:** not attempted (see below).
- **Tests:** `npm test` runs 30 tests against a real Postgres, covering the permission rules, the checks and PDF reading.

## Architecture and request journey

```
 Browser (plain HTML/JS)            Render web service (Node 22 + Express)               Supabase
 ───────────────────────            ─────────────────────────────────────               ────────
  Upload PO.pdf ──POST /api/pos/upload──▶ requireAuth (JWT cookie) → requireRole(CREATOR)
   (multipart, ≤5 MB)                     multer (memory, 5 MB cap) → "%PDF-" magic check
                                          pdf.js reads text layer → readability check
                                          parse header + line-item table (by x-position)
                                          BEGIN
                                            INSERT purchase_orders (UNIQUE po_number) ──────▶ Postgres
                                            INSERT po_line_items, po_actions(CREATE)  ──────▶ Postgres
                                            PUT object pos/YYYY/MM/<uuid>.pdf ──────────────▶ Storage (private)
                                          COMMIT   (duplicate → ROLLBACK → 409, nothing stored)
                                          run checks → JSON {po, checks, extraction}
  Review form ◀── 201 ───────────────────┘
```

1. The browser sends the file as multipart along with the httpOnly session cookie.
2. The backend checks the session (401 if missing) and the creator role (403 if missing). Multer keeps the file in memory and rejects anything over 5 MB with a 413. The file's first bytes must be `%PDF-`.
3. pdf.js extracts the text with x/y positions. The readability check decides between "read it" and "manual entry" (see below), and the parser fills in the fields.
4. In a single transaction, the PO, its lines and a `CREATE` history entry are inserted, and the PDF is uploaded to object storage. A duplicate PO number fails on the database's unique constraint, the transaction rolls back, and the user gets a 409. The upload sits inside the transaction, so a failed upload leaves no PO row pointing at a missing file.
5. The response carries the saved DRAFT, the results of the checks and any extraction warnings. The browser opens the review form with failed fields highlighted.

## Telling a readable PDF from an unreadable one (`src/pdf/readability.js`)

Counting characters isn't enough: sample 4 has plenty of text, all of it garbage. A text layer is accepted only if:

1. it has at least 40 non-space characters (a scan has almost none),
2. at least 90% of those characters are ordinary letters, digits or PO punctuation (sample 4 scores 0.11), and
3. at least 3 words you'd expect on any PO appear, such as *purchase, order, total, qty, price, amount, vendor* or *date*. This catches text that is plain ASCII but scrambled by a broken font map; it's tested with `test/fixtures/ascii_garbled.pdf`.

If any test fails, the PDF is still stored, but every field is left blank with the message "can't be read automatically" and the extraction method is set to `manual`. No guessed values are filled in.

**How I'd add OCR:** when the check above fails, render each page to an image (pdf.js with a canvas, or `pdftoppm`) and run Tesseract on it, or a hosted OCR service if the business accepts sending supplier documents to a third party. Then send the OCR text through the *same* row-and-column parser and all the same checks. OCR typically confuses 0 with O and 1 with l/I, drops commas and decimal points (₹1,20,000 becomes 12000), and reads a tilted table out of column order. The line-maths and PO-total checks catch most of the number errors. Low-confidence words would also be highlighted, and an OCR'd PO would never be marked "checked" without a person reviewing it. Sample 4 also uses a different template: the parser already handles labels like "Purchase Order No.", values printed *under* their label in a boxed grid, a "Sr." column, "Rs." amounts and a "Grand Total" line (tested with `test/fixtures/variant_template.pdf`).

## Status codes and where each permission check lives

| Situation | Code | Where in the code |
|---|---|---|
| No or invalid session cookie | **401** | `requireAuth` in `src/auth.js`, applied to the whole router in `src/routes/pos.js` |
| Not an approver but tries to approve or reject; not a creator but tries to create, edit or submit | **403** | `requireRole()` in `src/auth.js`, on each route in `src/routes/pos.js` |
| Opening, editing, submitting or downloading a PO you can't see | **404** | `loadVisiblePO()` in `src/routes/pos.js` |
| Approving or rejecting your own PO (including lead1) | **403** | `decide()` in `src/routes/pos.js`, plus `creator_id <> $user` in the `UPDATE` itself |
| An approver who can see a PO tries to edit it | **403** | `PUT /:id` handler in `src/routes/pos.js` |
| Editing a SUBMITTED or APPROVED PO; approving a PO that isn't SUBMITTED; a second approve | **409** | the route handlers, plus conditional `UPDATE … WHERE status = …` statements |
| Rejecting without a reason, or sending a malformed value | **400** | `decide()` and `parsePOInput()` |
| Submitting with failing checks | **422** | `POST /:id/submit` (checks re-run on the stored data) |

**Why 404 for someone else's PO:** it gives the same answer as "doesn't exist", so a creator can't probe ids to learn which POs exist or how many there are. A PO can be seen by its creator, and by approvers once it has left DRAFT. Drafts stay private to their creator.

**Approve is atomic:** `UPDATE … WHERE id = $1 AND status = 'SUBMITTED' AND creator_id <> $user` runs in the same transaction as the history insert. Two simultaneous approvals produce one 200 and one 409, and a test covers this. History is append-only at the database level, because a trigger rejects any `UPDATE` or `DELETE` on `po_actions`.

## Key decisions and libraries

- **Express 5 with plain JS, and a vanilla HTML/JS frontend.** No framework or starter template, so there's little to explain and nothing hidden. All text is rendered with `textContent`, so text from a PDF can't inject HTML.
- **Supabase (Postgres + Storage), hosted on Render.** One free provider covers both the database and private file storage. `pg` is used with raw SQL, so the unique constraint, the conditional updates and the trigger are all visible in the code.
- **Money is stored as integer paise (`BIGINT`) and quantity as `NUMERIC(14,3)`.** Parsing works on the digit strings and the maths uses `BigInt`, so no value ever passes through a float. `₹1,24,500.00`, `Rs. 124500`, `INR 1,24,500` and `124,500` all become `12450000`. Dates are stored as ISO and shown as DD-MM-YYYY.
- **pdf.js (`pdfjs-dist`)** gives each piece of text with its x/y position. Rows are rebuilt from the y values, and each value is assigned to whichever header column (SKU, Qty, Price, Amount) it overlaps most. A row with only description text is joined to the line above it, which handles wrapped descriptions.
- **Auth:** `bcryptjs` (cost 12) and a JWT in an `httpOnly`, `SameSite=Strict` cookie (`Secure` in production). The user is re-read from the database on every request. Logins are rate-limited (`express-rate-limit`), and `helmet` sets security headers.

## Running it locally

```bash
npm install
cp .env.example .env    # then fill it in, see below
npm run dev:db          # terminal 1: throwaway local Postgres on port 54330
npm run migrate && npm run seed && npm run dev   # terminal 2: http://localhost:3000
npm test                # 30 tests (starts its own temporary Postgres)
```

For local work, set these in `.env`:

```
DATABASE_URL=postgres://postgres:postgres@localhost:54330/po
DATABASE_SSL=false
STORAGE_DRIVER=local
JWT_SECRET=<32 or more random characters>
SEED_PASSWORD=<password for the test users>
```

`STORAGE_DRIVER=local` writes PDFs to `./.local-storage` and is refused when `NODE_ENV=production`. Deployment steps are in [DEPLOY.md](DEPLOY.md).

## Known limitations and next steps

- Scanned PDFs need manual entry (no OCR). The parser expects a table with a header row; a PO laid out with no column headers gets header fields only and shows "Line items not checked".
- Multi-page tables are supported by skipping a repeated header row, but this is only lightly tested. Only the first 10 pages are read.
- Sessions are stateless JWTs, so logout clears the cookie but a stolen token stays valid until it expires (12 h). Next step: a server-side session table, or a token version per user.
- An unreadable PDF creates a draft with no PO number. The duplicate check runs once a number is typed in and saved.
- The database TLS connection uses `rejectUnauthorized: false` because Supabase's pooler certificate isn't in Node's default CA bundle. Next step: pin the Supabase CA certificate.
- Next steps: OCR, email notifications to approvers, searching and filtering the list, letting a creator delete a draft, and a CSV export for audit.
