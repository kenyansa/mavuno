-- One harvest that a farmer offers. Bookings, in phase 3, count up quantity_held and quantity_booked.

CREATE TABLE listings (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  farmer_id            uuid NOT NULL REFERENCES users,
  farm_id              uuid NOT NULL,
  product_id           integer NOT NULL REFERENCES products,
  variety_id           integer,
  variety_note         text CHECK (length(variety_note) BETWEEN 1 AND 60),
  unit_id              integer NOT NULL,
  unit_grams           integer NOT NULL CHECK (unit_grams > 0),
  price_per_unit_cents bigint NOT NULL CHECK (price_per_unit_cents > 0),
  quantity_estimated   integer NOT NULL CHECK (quantity_estimated > 0),
  quantity_bookable    integer NOT NULL,
  quantity_held        integer NOT NULL DEFAULT 0 CHECK (quantity_held >= 0),
  quantity_booked      integer NOT NULL DEFAULT 0 CHECK (quantity_booked >= 0),
  harvest_from         date NOT NULL,
  harvest_to           date NOT NULL,
  last_pickup_date     date NOT NULL,
  harvest_confirmed_at timestamptz,
  answers              jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(answers) = 'object'),
  notes                text CHECK (length(notes) BETWEEN 1 AND 300),
  declared_at          timestamptz,
  status               text NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'active', 'closed', 'expired', 'withdrawn', 'suspended')),
  hidden_at            timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),

  -- Two columns together, so that the farm is the farmer's own, and a maize listing cannot have a
  -- mango's variety or unit.
  FOREIGN KEY (farm_id, farmer_id) REFERENCES farms (id, owner_id),
  FOREIGN KEY (variety_id, product_id) REFERENCES varieties (id, product_id),
  FOREIGN KEY (unit_id, product_id) REFERENCES units (id, product_id),
  -- A lot, in phase 3, will point at this pair to prove who the seller is.
  UNIQUE (id, farmer_id),

  CONSTRAINT listings_bookable CHECK (quantity_bookable BETWEEN 0 AND quantity_estimated),
  CONSTRAINT listings_never_oversell CHECK (quantity_held + quantity_booked <= quantity_bookable),
  CONSTRAINT listings_dates CHECK (harvest_from <= harvest_to AND harvest_from <= last_pickup_date),
  CONSTRAINT listings_declared CHECK (status = 'draft' OR declared_at IS NOT NULL)
);
CREATE INDEX listings_search_idx ON listings (product_id, harvest_from) WHERE status = 'active';
CREATE INDEX listings_farmer_id_idx ON listings (farmer_id);
CREATE INDEX listings_farm_id_idx ON listings (farm_id);

GRANT SELECT, INSERT, UPDATE ON listings TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  ('open_listings_per_user', '50'),
  ('listing_max_days_ahead', '365'),
  ('unconfirmed_bookable_percent', '80'),
  ('harvest_confirm_days_before', '3');
