-- People, what they may do, and how they sign in.

CREATE TABLE users (
  -- uuidv7 starts with the time, so new rows sit together in the index, yet nobody can guess one.
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  name                 text NOT NULL CHECK (length(name) <= 100),
  business_name        text CHECK (length(business_name) <= 100),
  phone                text UNIQUE CHECK (phone ~ '^\+254[17][0-9]{8}$'),
  phone_verified_at    timestamptz,
  email                text CHECK (length(email) <= 254),
  ward_id              smallint NOT NULL REFERENCES wards,
  language             text NOT NULL CHECK (language IN ('sw', 'en')),
  notes                text CHECK (length(notes) <= 300),
  trust_level          text NOT NULL DEFAULT 'new' CHECK (trust_level IN ('new', 'verified', 'trusted')),
  status               text NOT NULL DEFAULT 'active'
                         CHECK (status IN ('active', 'limited', 'suspended', 'banned', 'deleted')),
  status_until         timestamptz,
  registered_by        uuid REFERENCES users,
  payout_phone         text CHECK (payout_phone ~ '^\+254[17][0-9]{8}$'),
  payouts_paused_until timestamptz,
  rules_version        text NOT NULL,
  rules_accepted_at    timestamptz NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  -- A deleted user keeps the row, for past orders, but not the details.
  CONSTRAINT users_details_present CHECK (status = 'deleted' OR (phone IS NOT NULL AND name <> ''))
);

-- UNIQUE cannot ignore capital letters, but a unique index on lower(email) can.
CREATE UNIQUE INDEX users_email_key ON users (lower(email));
CREATE INDEX users_payout_phone_idx ON users (payout_phone) WHERE payout_phone IS NOT NULL;

CREATE TABLE user_roles (
  user_id    uuid NOT NULL REFERENCES users,
  role       text NOT NULL CHECK (role IN ('farmer', 'buyer', 'agent', 'support', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

-- Rule S1: staff may not trade. A CHECK sees only its own row, so this needs a trigger.
CREATE FUNCTION refuse_trading_staff() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Two roles added at the same moment would not see each other without this lock.
  PERFORM 1 FROM users WHERE id = NEW.user_id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM user_roles
    WHERE user_id = NEW.user_id
      AND (role IN ('farmer', 'buyer')) <> (NEW.role IN ('farmer', 'buyer'))
  ) THEN
    RAISE EXCEPTION 'Staff may not trade' USING ERRCODE = 'check_violation', CONSTRAINT = 'user_roles_staff_may_not_trade';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER user_roles_staff_may_not_trade
  BEFORE INSERT OR UPDATE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION refuse_trading_staff();

CREATE TABLE sessions (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id    uuid NOT NULL REFERENCES users,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

CREATE TABLE sign_in_codes (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  -- No foreign key: the first code is sent before the user exists.
  phone      text NOT NULL,
  code_hash  bytea NOT NULL,
  ip         inet NOT NULL,
  attempts   smallint NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sign_in_codes_phone_idx ON sign_in_codes (phone, created_at);
CREATE INDEX sign_in_codes_ip_idx ON sign_in_codes (ip, created_at);

-- No DELETE on users: orders and the ledger will point at them.
GRANT SELECT, INSERT, UPDATE ON users TO mavuno_app;
GRANT SELECT, INSERT, DELETE ON user_roles TO mavuno_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, sign_in_codes TO mavuno_app;
