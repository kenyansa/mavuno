-- When the buyer and the farmer do not agree about a pickup.

ALTER TABLE lots
  ADD COLUMN pickup_asked_at timestamptz,
  ADD COLUMN disputed_at timestamptz,
  -- So that a dispute can prove who the two sides are.
  ADD UNIQUE (id, buyer_id, farmer_id),
  ADD CONSTRAINT lots_disputed CHECK (status NOT IN ('disputed', 'refunded', 'split') OR disputed_at IS NOT NULL),
  DROP CONSTRAINT lots_collected,
  -- A dispute may end for the farmer although nobody knows how much was collected, or the buyer never came.
  ADD CONSTRAINT lots_collected CHECK (
    quantity_collected BETWEEN 1 AND quantity AND (status <> 'completed' OR quantity_collected IS NOT NULL OR disputed_at IS NOT NULL)
  );

CREATE TABLE disputes (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  lot_id             uuid NOT NULL UNIQUE,
  buyer_id           uuid NOT NULL,
  farmer_id          uuid NOT NULL,
  -- Empty when it was opened because nobody said how the pickup went.
  opened_by          uuid,
  kind               text NOT NULL
                     CHECK (kind IN ('not_there', 'not_as_described', 'price_changed', 'unsafe', 'no_show', 'price_pushed', 'other', 'no_answer')),
  reason             text CHECK (length(reason) BETWEEN 1 AND 1000),
  answer             text CHECK (length(answer) BETWEEN 1 AND 1000),
  answered_at        timestamptz,
  answer_due_at      timestamptz,
  decision_due_at    timestamptz,
  status             text NOT NULL
                     CHECK (status IN ('waiting_for_answer', 'waiting_for_decision', 'waiting_for_second', 'decided', 'appealed', 'closed')),
  appeal_until       timestamptz,
  buyer_accepted_at  timestamptz,
  farmer_accepted_at timestamptz,
  closed_at          timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lot_id, buyer_id, farmer_id) REFERENCES lots (id, buyer_id, farmer_id),
  CONSTRAINT disputes_opened_by_a_side CHECK (opened_by IN (buyer_id, farmer_id)),
  CONSTRAINT disputes_reason CHECK ((opened_by IS NULL) = (reason IS NULL)),
  CONSTRAINT disputes_answer CHECK ((answer IS NULL) = (answered_at IS NULL)),
  CONSTRAINT disputes_closed CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  CONSTRAINT disputes_deadlines CHECK (
    (status <> 'waiting_for_answer' OR answer_due_at IS NOT NULL)
    AND (status NOT IN ('waiting_for_decision', 'appealed') OR decision_due_at IS NOT NULL)
    AND (status <> 'decided' OR appeal_until IS NOT NULL)
  )
);
CREATE INDEX disputes_queue_idx ON disputes (decision_due_at) WHERE status <> 'closed';
CREATE INDEX disputes_buyer_id_idx ON disputes (buyer_id);
CREATE INDEX disputes_farmer_id_idx ON disputes (farmer_id);

CREATE TABLE dispute_photos (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  dispute_id   uuid NOT NULL REFERENCES disputes,
  submitted_by uuid NOT NULL REFERENCES users,
  storage_key  text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dispute_photos_dispute_id_idx ON dispute_photos (dispute_id);

-- Round 1 is the decision, and round 2 the decision after an appeal.
CREATE TABLE dispute_decisions (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  dispute_id         uuid NOT NULL REFERENCES disputes,
  round              smallint NOT NULL CHECK (round IN (1, 2)),
  outcome            text NOT NULL CHECK (outcome IN ('completed', 'refunded', 'split')),
  -- The farmer's part of the deposit. The rest goes back to the buyer.
  farmer_share_cents bigint NOT NULL CHECK (farmer_share_cents >= 0 AND farmer_share_cents % 100 = 0),
  reason             text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  decided_by         uuid NOT NULL REFERENCES users,
  -- Rule S4: a large refund needs a second person.
  needs_check        boolean NOT NULL,
  checked_by         uuid REFERENCES users,
  check_result       text CHECK (check_result IN ('approved', 'sent_back')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dispute_decisions_two_people CHECK (checked_by <> decided_by),
  CONSTRAINT dispute_decisions_check CHECK ((checked_by IS NULL) = (check_result IS NULL) AND (needs_check OR checked_by IS NULL)),
  CONSTRAINT dispute_decisions_share CHECK (outcome <> 'refunded' OR farmer_share_cents = 0)
);
-- One decision in each round, not counting those that the second person sent back.
CREATE UNIQUE INDEX dispute_decisions_one_each_round ON dispute_decisions (dispute_id, round) WHERE check_result IS DISTINCT FROM 'sent_back';

-- A check sees only its own row, and this rule is about two: whoever decides an appeal had no part in the first decision.
CREATE FUNCTION refuse_same_decider() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.round = 2 AND EXISTS (
    SELECT 1 FROM dispute_decisions AS earlier
    WHERE earlier.dispute_id = NEW.dispute_id AND earlier.round = 1
      AND (NEW.decided_by IN (earlier.decided_by, earlier.checked_by) OR NEW.checked_by = earlier.decided_by)
  ) THEN
    RAISE EXCEPTION 'An appeal needs a different person'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'dispute_decisions_other_person';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER dispute_decisions_other_person BEFORE INSERT OR UPDATE ON dispute_decisions
  FOR EACH ROW EXECUTE FUNCTION refuse_same_decider();

CREATE TABLE appeals (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  dispute_id   uuid NOT NULL REFERENCES disputes,
  appellant_id uuid NOT NULL REFERENCES users,
  reason       text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- Once each.
  UNIQUE (dispute_id, appellant_id)
);

CREATE INDEX lots_pickup_asked_at_idx ON lots (pickup_asked_at) WHERE status = 'booked' AND pickup_asked_at IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ON disputes, dispute_decisions TO mavuno_app;
GRANT SELECT, INSERT ON dispute_photos, appeals TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  -- From this long before the pickup a problem can be reported. Earlier, either side can still cancel.
  ('report_hours_before', '6'),
  -- After this long without a word, both are asked how the pickup went.
  ('report_hours_after', '24'),
  -- And after this long without an answer, support takes it.
  ('pickup_answer_hours', '48'),
  ('dispute_answer_hours', '24'),
  ('dispute_decision_days', '3'),
  ('appeal_days', '7'),
  ('dispute_photos_per_person', '4'),
  ('large_refund_cents', '1000000');
