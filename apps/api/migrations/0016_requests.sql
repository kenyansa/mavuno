-- What buyers need, and what farmers offer for it.

CREATE TABLE requests (
  id                       uuid PRIMARY KEY DEFAULT uuidv7(),
  buyer_id                 uuid NOT NULL REFERENCES users,
  product_id               integer NOT NULL REFERENCES products,
  -- Empty when any variety will do.
  variety_id               integer,
  unit_id                  integer NOT NULL,
  quantity                 integer NOT NULL CHECK (quantity > 0),
  -- Where the produce will go. Farmers see it, so it is a ward and never an address.
  ward_id                  smallint NOT NULL REFERENCES wards,
  needed_from              date NOT NULL,
  needed_by                date NOT NULL,
  max_price_per_unit_cents bigint CHECK (max_price_per_unit_cents > 0),
  notes                    text CHECK (length(notes) BETWEEN 1 AND 300),
  status                   text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'expired', 'withdrawn')),
  created_at               timestamptz NOT NULL DEFAULT now(),

  FOREIGN KEY (variety_id, product_id) REFERENCES varieties (id, product_id),
  FOREIGN KEY (unit_id, product_id) REFERENCES units (id, product_id),
  -- So that an order can prove that it answers its own buyer's request.
  UNIQUE (id, buyer_id),
  CONSTRAINT requests_dates CHECK (needed_from <= needed_by)
);
-- For matching and for the timer. Only the few that are still open are in it.
CREATE INDEX requests_open_idx ON requests (product_id, needed_by) WHERE status = 'open';
CREATE INDEX requests_buyer_id_idx ON requests (buyer_id, status);

CREATE TABLE offers (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  request_id           uuid NOT NULL REFERENCES requests,
  listing_id           uuid NOT NULL,
  farmer_id            uuid NOT NULL,
  -- In the unit of the listing.
  quantity             integer NOT NULL CHECK (quantity > 0),
  price_per_unit_cents bigint NOT NULL CHECK (price_per_unit_cents > 0),
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn', 'expired')),
  created_at           timestamptz NOT NULL DEFAULT now(),

  FOREIGN KEY (listing_id, farmer_id) REFERENCES listings (id, farmer_id),
  -- So that a lot can prove which harvest was offered.
  UNIQUE (id, listing_id)
);
-- One live offer at a time from each harvest. Those that have ended do not count.
CREATE UNIQUE INDEX offers_one_pending_idx ON offers (request_id, listing_id) WHERE status = 'pending';
CREATE INDEX offers_request_id_idx ON offers (request_id);
CREATE INDEX offers_farmer_id_idx ON offers (farmer_id);
CREATE INDEX offers_listing_id_idx ON offers (listing_id);

GRANT SELECT, INSERT, UPDATE ON requests, offers TO mavuno_app;

-- An order that began as a request, and a lot that began as an offer.
ALTER TABLE orders
  ADD COLUMN request_id uuid,
  ADD FOREIGN KEY (request_id, buyer_id) REFERENCES requests (id, buyer_id);
CREATE INDEX orders_request_id_idx ON orders (request_id) WHERE request_id IS NOT NULL;
ALTER TABLE lots
  -- Unique: an offer becomes one lot at most.
  ADD COLUMN offer_id uuid UNIQUE,
  ADD FOREIGN KEY (offer_id, listing_id) REFERENCES offers (id, listing_id);

-- Which requests a farmer may answer: one row for each farmer and request. A farmer with two farms is
-- measured from the nearer one. As in searchable_listings, distances are between the centres of wards.
CREATE VIEW requests_near_farmers AS
SELECT f.owner_id AS farmer_id, r.id AS request_id, min(ST_Distance(here.centre, there.centre)) AS metres
FROM requests r
JOIN products p  ON p.id = r.product_id
JOIN users b     ON b.id = r.buyer_id
JOIN wards there ON there.id = r.ward_id
-- Rule G3: nobody sells to themselves.
JOIN farms f     ON f.owner_id <> r.buyer_id
JOIN wards here  ON here.id = f.ward_id
WHERE r.status = 'open'
  AND r.needed_by >= (now() AT TIME ZONE 'Africa/Nairobi')::date
  AND p.status = 'active'
  AND b.status IN ('active', 'limited')
  AND (p.max_distance_km IS NULL OR ST_DWithin(here.centre, there.centre, p.max_distance_km * 1000))
GROUP BY f.owner_id, r.id;

GRANT SELECT ON requests_near_farmers TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  ('open_requests_per_buyer', '5'),
  -- How many farmers get an SMS about one request: the best matches.
  ('request_farmers_told', '30');
