-- Where a farmer is in the USSD menu. A line may drop at any moment, so every step is saved.
CREATE TABLE ussd_sessions (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  provider_session_id text NOT NULL UNIQUE,
  phone               text NOT NULL,
  -- Empty when the number has no account.
  user_id             uuid REFERENCES users,
  step                text NOT NULL,
  -- What was typed so far, but never a buyer's code.
  answers             jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(answers) = 'object'),
  -- How many inputs have been dealt with. The same request may arrive twice, and then gets the same screen.
  inputs              integer NOT NULL DEFAULT 0 CHECK (inputs >= 0),
  screen              text NOT NULL DEFAULT '',
  -- Until then, it can be continued by dialling again.
  expires_at          timestamptz NOT NULL,
  ended_at            timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
-- Finds an unfinished session, and counts the new ones.
CREATE INDEX ussd_sessions_phone_idx ON ussd_sessions (phone, created_at);
CREATE INDEX ussd_sessions_user_id_idx ON ussd_sessions (user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON ussd_sessions TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  ('ussd_continue_hours', '24'),
  ('ussd_sessions_per_phone_per_hour', '40'),
  -- The longest text of one screen. Networks cut off what is longer.
  ('ussd_screen_letters', '182');
