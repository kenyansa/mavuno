-- What we ask M-Pesa to do, and a ledger of what really moved.

-- So that a payout can prove whose lot it is for.
ALTER TABLE lots ADD UNIQUE (id, farmer_id);

CREATE TABLE payments (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id           uuid NOT NULL REFERENCES orders,
  -- Made before M-Pesa is called, so that we can ask about it even if the answer never came.
  our_reference      text NOT NULL UNIQUE,
  provider_reference text UNIQUE,
  mpesa_receipt      text UNIQUE,
  phone              text NOT NULL CHECK (phone ~ '^\+254[17][0-9]{8}$'),
  amount_cents       bigint NOT NULL CHECK (amount_cents > 0 AND amount_cents % 100 = 0),
  status             text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'pending', 'succeeded', 'failed')),
  -- When to do the next step, and how often M-Pesa has been asked so far.
  check_at           timestamptz NOT NULL DEFAULT now(),
  checks             integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_receipt CHECK ((status = 'succeeded') = (mpesa_receipt IS NOT NULL))
);
-- Only one prompt at a time on the buyer's phone.
CREATE UNIQUE INDEX payments_one_open ON payments (order_id) WHERE status IN ('created', 'pending');
CREATE INDEX payments_order_id_idx ON payments (order_id);
CREATE INDEX payments_check_at_idx ON payments (check_at) WHERE status IN ('created', 'pending');

CREATE TABLE payouts (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  lot_id             uuid NOT NULL,
  farmer_id          uuid NOT NULL,
  our_reference      text NOT NULL UNIQUE,
  provider_reference text UNIQUE,
  mpesa_receipt      text UNIQUE,
  phone              text NOT NULL CHECK (phone ~ '^\+254[17][0-9]{8}$'),
  amount_cents       bigint NOT NULL CHECK (amount_cents > 0 AND amount_cents % 100 = 0),
  status             text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'pending', 'succeeded', 'failed')),
  -- Later than now when the farmer has just changed their number.
  check_at           timestamptz NOT NULL DEFAULT now(),
  checks             integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lot_id, farmer_id) REFERENCES lots (id, farmer_id),
  CONSTRAINT payouts_receipt CHECK ((status = 'succeeded') = (mpesa_receipt IS NOT NULL))
);
-- A lot is never paid out twice. After a failure, a new try is a new row.
CREATE UNIQUE INDEX payouts_one_for_each_lot ON payouts (lot_id) WHERE status <> 'failed';
CREATE INDEX payouts_lot_id_idx ON payouts (lot_id);
CREATE INDEX payouts_farmer_id_idx ON payouts (farmer_id, created_at);
CREATE INDEX payouts_check_at_idx ON payouts (check_at) WHERE status IN ('queued', 'pending');

CREATE TABLE refunds (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  payment_id         uuid NOT NULL REFERENCES payments,
  -- Empty when a whole payment goes back.
  lot_id             uuid REFERENCES lots,
  reason             text NOT NULL
                     CHECK (reason IN ('farmer_cancelled', 'buyer_cancelled', 'smaller_harvest', 'dispute', 'late_payment')),
  -- Empty when the system does it by rule.
  requested_by       uuid REFERENCES users,
  approved_by        uuid REFERENCES users,
  -- The failed refund that this one tries again.
  retry_of           uuid UNIQUE REFERENCES refunds,
  our_reference      text NOT NULL UNIQUE,
  provider_reference text UNIQUE,
  mpesa_receipt      text UNIQUE,
  phone              text NOT NULL CHECK (phone ~ '^\+254[17][0-9]{8}$'),
  amount_cents       bigint NOT NULL CHECK (amount_cents > 0 AND amount_cents % 100 = 0),
  status             text NOT NULL DEFAULT 'queued'
                     CHECK (status IN ('waiting_for_approval', 'queued', 'pending', 'succeeded', 'failed')),
  check_at           timestamptz NOT NULL DEFAULT now(),
  checks             integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  -- Rule S4.
  CONSTRAINT refunds_two_people CHECK (approved_by <> requested_by),
  CONSTRAINT refunds_receipt CHECK ((status = 'succeeded') = (mpesa_receipt IS NOT NULL))
);
CREATE INDEX refunds_payment_id_idx ON refunds (payment_id);
CREATE INDEX refunds_lot_id_idx ON refunds (lot_id);
CREATE INDEX refunds_check_at_idx ON refunds (check_at) WHERE status IN ('queued', 'pending');

CREATE TABLE ledger_entries (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Names the event, such as "payment:<id>:succeeded", so that it cannot be recorded twice.
  event_key         text NOT NULL UNIQUE,
  description       text NOT NULL,
  payment_id        uuid REFERENCES payments,
  payout_id         uuid REFERENCES payouts,
  refund_id         uuid REFERENCES refunds,
  corrects_entry_id bigint REFERENCES ledger_entries,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_entries_one_cause CHECK (num_nonnulls(payment_id, payout_id, refund_id) <= 1)
);
CREATE INDEX ledger_entries_payment_id_idx ON ledger_entries (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX ledger_entries_payout_id_idx ON ledger_entries (payout_id) WHERE payout_id IS NOT NULL;
CREATE INDEX ledger_entries_refund_id_idx ON ledger_entries (refund_id) WHERE refund_id IS NOT NULL;
CREATE INDEX ledger_entries_corrects_idx ON ledger_entries (corrects_entry_id) WHERE corrects_entry_id IS NOT NULL;

CREATE TABLE ledger_lines (
  entry_id     bigint NOT NULL REFERENCES ledger_entries,
  line_no      smallint NOT NULL,
  account      text NOT NULL
               CHECK (account IN ('mpesa', 'deposits_held', 'owed_to_farmers', 'owed_to_buyers', 'fee_income', 'mpesa_charges')),
  -- Plus is into the account, minus is out of it.
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  lot_id       uuid REFERENCES lots,
  PRIMARY KEY (entry_id, line_no)
);
CREATE INDEX ledger_lines_account_idx ON ledger_lines (account, entry_id);
CREATE INDEX ledger_lines_lot_id_idx ON ledger_lines (lot_id);

-- An entry is only right as a whole, so this looks once all its lines are there: at the end of the transaction.
CREATE FUNCTION refuse_unbalanced_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry bigint := CASE TG_TABLE_NAME WHEN 'ledger_entries' THEN (to_jsonb(NEW) ->> 'id')::bigint ELSE (to_jsonb(NEW) ->> 'entry_id')::bigint END;
BEGIN
  IF (SELECT count(*) < 2 OR sum(amount_cents) <> 0 FROM ledger_lines WHERE entry_id = entry) THEN
    RAISE EXCEPTION 'Ledger entry % does not balance', entry USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_entries_balance';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER ledger_entries_balance AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_unbalanced_entry();
CREATE CONSTRAINT TRIGGER ledger_lines_balance AFTER INSERT ON ledger_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_unbalanced_entry();

GRANT SELECT, INSERT, UPDATE ON payments, payouts, refunds TO mavuno_app;
-- Rows can only be added. A mistake is corrected with a new entry.
GRANT SELECT, INSERT ON ledger_entries, ledger_lines TO mavuno_app;

INSERT INTO settings (key, value) VALUES ('contact_days', '30');
