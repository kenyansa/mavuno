-- Outgoing SMS, the record of who did what, and settings.

CREATE TABLE messages_out (
  id                      uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id                 uuid REFERENCES users,
  phone                   text,
  event_key               text NOT NULL UNIQUE,
  template                text NOT NULL,
  language                text NOT NULL CHECK (language IN ('sw', 'en')),
  params                  jsonb NOT NULL DEFAULT '{}',
  secret_params_encrypted bytea,
  status                  text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sending', 'sent', 'failed')),
  provider_reference      text UNIQUE,
  attempts                smallint NOT NULL DEFAULT 0,
  next_attempt_at         timestamptz NOT NULL DEFAULT now(),
  expires_at              timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messages_out_phone_present CHECK (phone IS NOT NULL OR status IN ('sent', 'failed')),
  -- A code must not stay in the database once it has been sent.
  CONSTRAINT messages_out_secret_emptied CHECK (secret_params_encrypted IS NULL OR status IN ('queued', 'sending'))
);
-- Only the few still waiting are in this index, however many have been sent.
CREATE INDEX messages_out_waiting_idx ON messages_out (next_attempt_at) WHERE status IN ('queued', 'sending');
CREATE INDEX messages_out_user_id_idx ON messages_out (user_id);

CREATE TABLE audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    uuid REFERENCES users,
  action      text NOT NULL,
  entity_type text NOT NULL,
  -- No foreign key: it can name a row in any table.
  entity_id   text NOT NULL,
  from_status text,
  to_status   text,
  reason      text,
  details     jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id, id);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, id);

CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_by uuid REFERENCES users,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO settings (key, value) VALUES
  ('sign_in_code_minutes', '5'),
  ('sign_in_code_tries', '5'),
  ('sign_in_codes_per_phone_per_hour', '5'),
  -- High, because mobile networks put many customers behind one address.
  ('sign_in_codes_per_address_per_hour', '60'),
  ('sign_up_minutes', '30'),
  ('session_days', '30'),
  ('message_tries', '5');

GRANT SELECT, INSERT, UPDATE ON messages_out TO mavuno_app;
-- Rows can only be added.
GRANT SELECT, INSERT ON audit_log TO mavuno_app;
GRANT SELECT, UPDATE ON settings TO mavuno_app;

-- The worker's timers. pg-boss makes and looks after its own tables, kept apart from ours.
CREATE SCHEMA pgboss;
GRANT USAGE, CREATE ON SCHEMA pgboss TO mavuno_app;
