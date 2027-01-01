-- What happens when someone breaks the rules. The system and users point things out; only a person decides.

-- One breach that a member of staff confirmed.
CREATE TABLE strikes (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid NOT NULL REFERENCES users,
  severity    text NOT NULL CHECK (severity IN ('minor', 'serious', 'severe')),
  -- Such as F4. The words are in docs/rules.*.md.
  rule        text NOT NULL CHECK (rule ~ '^[GFB][1-8]$'),
  reason      text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  lot_id      uuid REFERENCES lots,
  given_by    uuid NOT NULL REFERENCES users,
  -- What it brought on that day, because it depends on the strikes that counted then.
  consequence text NOT NULL CHECK (consequence IN ('warning', 'limited', 'strike', 'suspended', 'banned')),
  -- When the limit or the suspension ends. Empty for a suspension that waits for a second person.
  until       timestamptz,
  -- The second person, who looked at a severe one.
  reviewed_by uuid REFERENCES users,
  expires_at  timestamptz NOT NULL,
  removed_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- So that an appeal can prove who gave it.
  UNIQUE (id, given_by),
  CONSTRAINT strikes_not_your_own CHECK (user_id NOT IN (given_by, reviewed_by)),
  CONSTRAINT strikes_two_people CHECK (reviewed_by <> given_by),
  CONSTRAINT strikes_until CHECK (CASE consequence WHEN 'limited' THEN until IS NOT NULL WHEN 'suspended' THEN true ELSE until IS NULL END)
);
CREATE INDEX strikes_user_id_idx ON strikes (user_id, expires_at);
CREATE INDEX strikes_lot_id_idx ON strikes (lot_id) WHERE lot_id IS NOT NULL;

-- One appeal at most for each strike: the foreign key is also the primary key.
CREATE TABLE strike_appeals (
  strike_id  uuid PRIMARY KEY,
  given_by   uuid NOT NULL,
  reason     text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  outcome    text CHECK (outcome IN ('upheld', 'removed')),
  answer     text CHECK (length(answer) BETWEEN 1 AND 1000),
  decided_by uuid REFERENCES users,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (strike_id, given_by) REFERENCES strikes (id, given_by),
  CONSTRAINT strike_appeals_other_person CHECK (decided_by <> given_by),
  CONSTRAINT strike_appeals_decided CHECK (num_nonnulls(outcome, answer, decided_by, decided_at) IN (0, 4))
);

-- Something the system noticed, for a person to look at.
CREATE TABLE flags (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  kind          text NOT NULL CHECK (kind IN ('same_payout_phone', 'repeat_pair', 'cancels_after_contact', 'never_accepts', 'copied_photo')),
  user_id       uuid NOT NULL REFERENCES users,
  other_user_id uuid REFERENCES users,
  -- How often it happened.
  times         integer NOT NULL CHECK (times > 0),
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'acted_on')),
  handled_by    uuid REFERENCES users,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT flags_handled CHECK ((status = 'open') = (handled_by IS NULL)),
  CONSTRAINT flags_two_people CHECK (user_id <> other_user_id)
);
CREATE UNIQUE INDEX flags_one_open ON flags (kind, user_id, other_user_id) NULLS NOT DISTINCT WHERE status = 'open';
CREATE INDEX flags_user_id_idx ON flags (user_id);

-- Something a user complained about: the other side of a booking, or a listing.
CREATE TABLE reports (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  reporter_id uuid NOT NULL REFERENCES users,
  reported_id uuid NOT NULL REFERENCES users,
  lot_id      uuid REFERENCES lots,
  listing_id  uuid REFERENCES listings,
  kind        text NOT NULL CHECK (kind IN ('abuse', 'unsafe_food', 'contact_sharing', 'false_listing', 'trade_outside', 'visit', 'other')),
  text        text NOT NULL CHECK (length(text) BETWEEN 1 AND 1000),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'acted_on')),
  handled_by  uuid REFERENCES users,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reports_not_yourself CHECK (reporter_id <> reported_id),
  CONSTRAINT reports_about CHECK (num_nonnulls(lot_id, listing_id) >= 1),
  CONSTRAINT reports_handled CHECK ((status = 'open') = (handled_by IS NULL))
);
-- Pressing the button twice is one report.
CREATE UNIQUE INDEX reports_one_open ON reports (reporter_id, lot_id, listing_id, kind) NULLS NOT DISTINCT WHERE status = 'open';
CREATE INDEX reports_reported_id_idx ON reports (reported_id);
CREATE INDEX reports_listing_id_idx ON reports (listing_id) WHERE status = 'open';

GRANT SELECT, INSERT, UPDATE ON strikes, strike_appeals, flags, reports TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  ('strike_months', '6'),
  ('limit_days', '7'),
  ('suspension_days', '30'),
  ('strike_appeal_days', '14'),
  ('reports_per_day', '10'),
  -- The system looks back this far, and does not raise the same flag again within it.
  ('flag_days', '90'),
  ('flag_pair_orders', '5'),
  ('flag_cancellations', '3'),
  ('flag_requests', '5');

-- Strikes that count now make someone come later in search. What a new column says is for the system and
-- staff only: the API reads the other columns for what everyone may see. It can only go at the end.
CREATE OR REPLACE VIEW user_records AS
SELECT u.id AS user_id, l.kept, l.broken, r.ratings, r.average, s.strikes
FROM users u
CROSS JOIN LATERAL (
  SELECT count(*) FILTER (WHERE status = 'completed' AND NOT at_fault)::int AS kept,
         count(*) FILTER (WHERE at_fault)::int AS broken
  FROM (
    SELECT status, coalesce(broken_by IN ('farmer', 'both'), false) AS at_fault FROM lots WHERE farmer_id = u.id
    UNION ALL
    SELECT status, coalesce(broken_by IN ('buyer', 'both'), false) FROM lots WHERE buyer_id = u.id
  ) AS own
) AS l
CROSS JOIN LATERAL (
  SELECT count(*)::int AS ratings, round(avg(score), 1)::float8 AS average FROM shown_ratings WHERE rated_id = u.id
) AS r
CROSS JOIN LATERAL (
  SELECT count(*)::int AS strikes FROM strikes
  WHERE user_id = u.id AND severity <> 'minor' AND removed_at IS NULL AND expires_at > now()
) AS s;
