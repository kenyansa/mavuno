-- ID numbers are not kept for ever. That one was checked, by whom and when, stays.

ALTER TABLE identity_checks
  ALTER COLUMN id_number_encrypted DROP NOT NULL,
  ALTER COLUMN id_number_hash DROP NOT NULL,
  ADD COLUMN erased_at timestamptz,
  ADD CONSTRAINT identity_checks_erased CHECK (num_nonnulls(id_number_encrypted, id_number_hash) = CASE WHEN erased_at IS NULL THEN 2 ELSE 0 END),
  -- Without the number there is nothing left to check.
  ADD CONSTRAINT identity_checks_pending_has_number CHECK (status <> 'pending' OR erased_at IS NULL);

-- One that nobody ever looked at goes as a whole, so that its owner can send it again.
GRANT DELETE ON identity_checks TO mavuno_app;

INSERT INTO settings (key, value) VALUES ('identity_years', '5');
