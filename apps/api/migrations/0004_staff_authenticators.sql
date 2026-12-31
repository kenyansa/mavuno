-- The authenticator app that staff need as well as an SMS code.

CREATE TABLE staff_authenticators (
  -- One-to-one with users: the foreign key is also the primary key, so a second row is impossible.
  user_id          uuid PRIMARY KEY REFERENCES users,
  secret_encrypted bytea NOT NULL,
  confirmed_at     timestamptz,
  -- Tries since the last SMS code. Counted before comparing, like sign_in_codes.attempts.
  tries            smallint NOT NULL DEFAULT 0,
  -- The 30-second step of the last code used, so that no code works twice.
  last_step        bigint,
  created_at       timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON staff_authenticators TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  ('staff_sign_in_minutes', '10'),
  ('staff_session_hours', '12');
