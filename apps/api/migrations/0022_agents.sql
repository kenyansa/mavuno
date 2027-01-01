-- Agents work in counties. Someone is verified once their ID and, for a farmer, a farm have been checked.

CREATE TABLE agent_counties (
  user_id    uuid NOT NULL REFERENCES users,
  county_id  smallint NOT NULL REFERENCES counties,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, county_id)
);
-- The primary key finds an agent's counties; this finds a county's agents.
CREATE INDEX agent_counties_county_id_idx ON agent_counties (county_id);
CREATE INDEX users_registered_by_idx ON users (registered_by) WHERE registered_by IS NOT NULL;

-- Apart from users, so that ordinary code never loads an ID number.
CREATE TABLE identity_checks (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id             uuid NOT NULL REFERENCES users,
  id_number_encrypted bytea NOT NULL,
  -- With a secret key, because there are few enough ID numbers to try them all.
  id_number_hash      bytea NOT NULL CHECK (length(id_number_hash) = 32),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'failed')),
  checked_by          uuid REFERENCES users,
  checked_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT identity_checks_checked CHECK (num_nonnulls(checked_by, checked_at) = CASE status WHEN 'pending' THEN 0 ELSE 2 END),
  CONSTRAINT identity_checks_not_your_own CHECK (checked_by <> user_id)
);
CREATE INDEX identity_checks_user_id_idx ON identity_checks (user_id);
-- Not unique: the same ID twice is for a person to look at, and may be a typing mistake.
CREATE INDEX identity_checks_id_number_hash_idx ON identity_checks (id_number_hash);
-- After a failed check someone may try again.
CREATE UNIQUE INDEX identity_checks_one_open ON identity_checks (user_id) WHERE status <> 'failed';

GRANT SELECT, INSERT, DELETE ON agent_counties TO mavuno_app;
GRANT SELECT, INSERT, UPDATE ON identity_checks TO mavuno_app;

ALTER TABLE flags DROP CONSTRAINT flags_kind_check,
  ADD CONSTRAINT flags_kind_check
    CHECK (kind IN ('same_id', 'same_payout_phone', 'repeat_pair', 'cancels_after_contact', 'never_accepts', 'copied_photo'));

INSERT INTO settings (key, value) VALUES
  ('trusted_bookings', '10'),
  ('trusted_reliability_percent', '90'),
  -- Made up. Where farmers can say that an agent asked for money (rule S2).
  ('support_phone', '"0700000000"');

-- What level everyone has earned. users.trust_level is a copy, refreshed from here, because search and every order read it.
CREATE VIEW earned_trust AS
SELECT u.id AS user_id,
       CASE
         WHEN NOT EXISTS (SELECT FROM identity_checks WHERE user_id = u.id AND status = 'passed') THEN 'new'
         WHEN EXISTS (SELECT FROM user_roles WHERE user_id = u.id AND role = 'farmer')
              AND NOT EXISTS (SELECT FROM farms WHERE owner_id = u.id AND verified_at IS NOT NULL) THEN 'new'
         WHEN r.kept >= (SELECT value::int FROM settings WHERE key = 'trusted_bookings')
              AND r.kept * 100 >= (r.kept + r.broken) * (SELECT value::int FROM settings WHERE key = 'trusted_reliability_percent') THEN 'trusted'
         ELSE 'verified'
       END AS level
FROM users u JOIN user_records r ON r.user_id = u.id;
GRANT SELECT ON earned_trust TO mavuno_app;
