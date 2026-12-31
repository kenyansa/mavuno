-- One purchase by one buyer, and one lot in it for each harvest that it takes from.

CREATE TABLE orders (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  reference         text NOT NULL UNIQUE CHECK (reference ~ '^MV-[2-9A-HJKMNP-Z]{5}$'),
  buyer_id          uuid NOT NULL REFERENCES users,
  -- The rates of that day, so that a later change does not touch old orders.
  fee_rate_bps      integer NOT NULL CHECK (fee_rate_bps BETWEEN 0 AND 10000),
  fee_minimum_cents bigint NOT NULL CHECK (fee_minimum_cents >= 0),
  deposit_rate_bps  integer NOT NULL CHECK (deposit_rate_bps BETWEEN 1 AND 10000),
  -- Set once every farmer has answered and at least one accepted.
  payment_due_at    timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  -- So that a lot can prove who the buyer is.
  UNIQUE (id, buyer_id)
);
CREATE INDEX orders_buyer_id_idx ON orders (buyer_id, created_at);

CREATE TABLE lots (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id             uuid NOT NULL,
  buyer_id             uuid NOT NULL,
  listing_id           uuid NOT NULL,
  farmer_id            uuid NOT NULL,
  quantity             integer NOT NULL CHECK (quantity > 0),
  unit_grams           integer NOT NULL CHECK (unit_grams > 0),
  -- Copied, so that the price is fixed from now on (rule F4).
  price_per_unit_cents bigint NOT NULL CHECK (price_per_unit_cents > 0),
  -- This lot's share, so that one lot can be paid back alone. M-Pesa moves whole shillings only.
  deposit_cents        bigint NOT NULL CHECK (deposit_cents > 0 AND deposit_cents % 100 = 0),
  fee_cents            bigint NOT NULL CHECK (fee_cents >= 0 AND fee_cents % 100 = 0),
  pickup_at            timestamptz NOT NULL,
  respond_by           timestamptz NOT NULL,
  accepted_at          timestamptz,
  handover_code_hash   bytea,
  handover_attempts    smallint NOT NULL DEFAULT 0,
  quantity_collected   integer,
  status               text NOT NULL DEFAULT 'offered'
                       CHECK (status IN ('offered', 'accepted', 'booked', 'completed', 'declined', 'expired', 'cancelled',
                                         'cancelled_by_buyer', 'cancelled_by_farmer', 'disputed', 'refunded', 'split')),
  ended_at             timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),

  -- Two columns together: the buyer is the one of the order, and the farmer the one of the listing.
  FOREIGN KEY (order_id, buyer_id) REFERENCES orders (id, buyer_id),
  FOREIGN KEY (listing_id, farmer_id) REFERENCES listings (id, farmer_id),
  UNIQUE (order_id, listing_id),

  -- Rule G3. A check sees only its own row, which is why both people are copied here.
  CONSTRAINT lots_not_from_yourself CHECK (buyer_id <> farmer_id),
  CONSTRAINT lots_accepted CHECK (status NOT IN ('accepted', 'booked', 'completed') OR accepted_at IS NOT NULL),
  CONSTRAINT lots_ended CHECK ((ended_at IS NULL) = (status IN ('offered', 'accepted', 'booked', 'disputed'))),
  CONSTRAINT lots_code CHECK (status <> 'booked' OR handover_code_hash IS NOT NULL),
  CONSTRAINT lots_collected CHECK (quantity_collected BETWEEN 1 AND quantity AND (status <> 'completed' OR quantity_collected IS NOT NULL))
);
CREATE INDEX lots_farmer_id_idx ON lots (farmer_id, status);
CREATE INDEX lots_buyer_id_idx ON lots (buyer_id, status);
CREATE INDEX lots_listing_id_idx ON lots (listing_id);
-- For the timers. Only the few lots still waiting are in these.
CREATE INDEX lots_respond_by_idx ON lots (respond_by) WHERE status = 'offered';
CREATE INDEX lots_pickup_at_idx ON lots (pickup_at) WHERE status = 'booked';

GRANT SELECT, INSERT, UPDATE ON orders, lots TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  ('booking_fee_bps', '300'),
  ('booking_fee_min_cents', '5000'),
  ('deposit_bps', '1000'),
  ('farmer_answer_hours', '12'),
  ('payment_minutes', '120'),
  -- The farmer needs time to answer, and the buyer to pay, before the pickup.
  ('pickup_hours_ahead', '6'),
  ('lots_per_order', '8'),
  ('unpaid_orders_per_buyer', '3'),
  ('open_order_cents_new', '5000000'),
  ('open_order_cents_verified', '30000000'),
  ('open_order_cents_trusted', '100000000');
