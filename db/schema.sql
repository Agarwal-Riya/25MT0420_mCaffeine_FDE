-- Schema for the PO approval tool. Safe to run repeatedly (idempotent).

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_creator    BOOLEAN NOT NULL DEFAULT FALSE,
  is_approver   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id                    SERIAL PRIMARY KEY,
  -- Normalised (trimmed, upper-case). NULL allowed only while a draft has no number yet;
  -- Postgres UNIQUE treats NULLs as distinct, so several such drafts can coexist.
  po_number             TEXT,
  po_date               DATE,
  vendor_name           TEXT,
  -- Money is stored as integer paise (BIGINT), never as a float.
  document_total_paise  BIGINT,
  status                TEXT NOT NULL DEFAULT 'DRAFT'
                        CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED')),
  creator_id            INTEGER NOT NULL REFERENCES users(id),
  extraction_method     TEXT NOT NULL DEFAULT 'manual'
                        CHECK (extraction_method IN ('text_layer', 'manual')),
  extraction_note       TEXT,
  pdf_object_key        TEXT,
  pdf_original_name     TEXT,
  rejection_reason      TEXT,
  decided_by            INTEGER REFERENCES users(id),
  decided_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT purchase_orders_po_number_key UNIQUE (po_number)
);

CREATE INDEX IF NOT EXISTS purchase_orders_creator_idx ON purchase_orders (creator_id);
CREATE INDEX IF NOT EXISTS purchase_orders_status_idx  ON purchase_orders (status);

CREATE TABLE IF NOT EXISTS po_line_items (
  id                SERIAL PRIMARY KEY,
  po_id             INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_no           INTEGER NOT NULL,
  sku               TEXT,
  description       TEXT,
  quantity          NUMERIC(14, 3),
  unit_price_paise  BIGINT,
  line_total_paise  BIGINT,
  UNIQUE (po_id, line_no)
);

-- Action history. Append-only: the trigger below blocks UPDATE and DELETE at the database level,
-- so even a bug in the API (or someone with SQL access through the app's role) cannot rewrite it.
CREATE TABLE IF NOT EXISTS po_actions (
  id           SERIAL PRIMARY KEY,
  po_id        INTEGER NOT NULL REFERENCES purchase_orders(id),
  actor_id     INTEGER NOT NULL REFERENCES users(id),
  action       TEXT NOT NULL CHECK (action IN ('CREATE', 'SUBMIT', 'RESUBMIT', 'APPROVE', 'REJECT')),
  from_status  TEXT,
  to_status    TEXT NOT NULL,
  remark       TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS po_actions_po_idx ON po_actions (po_id, id);

CREATE OR REPLACE FUNCTION po_actions_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'po_actions is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS po_actions_no_update ON po_actions;
CREATE TRIGGER po_actions_no_update BEFORE UPDATE OR DELETE ON po_actions
  FOR EACH ROW EXECUTE FUNCTION po_actions_append_only();
