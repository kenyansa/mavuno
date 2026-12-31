-- What each night's comparison with M-Pesa found.
CREATE TABLE mpesa_checks (
  -- The day whose movements were compared.
  day         date PRIMARY KEY,
  compared    integer NOT NULL CHECK (compared >= 0),
  -- Our references, and what is wrong with each. Empty when all is well.
  differences jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(differences) = 'array'),
  checked_at  timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON mpesa_checks TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  -- Until this long before the pickup, both sides can still change it without losing the deposit.
  ('free_change_hours', '48'),
  ('handover_tries', '5');
