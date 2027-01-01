-- The demo: each visitor plays with people of their own, called a cast. Everyone in this table is made up.
-- Outside the demo it stays empty, and then nothing below makes any difference.

CREATE TABLE demo_people (
  user_id    uuid PRIMARY KEY REFERENCES users,
  cast_id    uuid NOT NULL,
  part       text NOT NULL CHECK (part IN ('farmer', 'buyer', 'support', 'neighbour', 'other_neighbour')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cast_id, part)
);
CREATE INDEX demo_people_created_at_idx ON demo_people (created_at) WHERE part = 'farmer';
GRANT SELECT, INSERT ON demo_people TO mavuno_app;

-- Which cast someone is in. Empty for everybody else.
CREATE FUNCTION cast_of(person uuid) RETURNS uuid LANGUAGE sql STABLE
  RETURN (SELECT cast_id FROM demo_people WHERE user_id = person);

-- So that search can leave out the harvests of other visitors. A new column can only go at the end.
CREATE OR REPLACE VIEW searchable_listings AS
SELECT l.id, l.farmer_id, l.product_id, l.variety_id, l.variety_note, l.unit_id, l.unit_grams,
       l.price_per_unit_cents,
       l.quantity_bookable - l.quantity_held - l.quantity_booked AS quantity_free,
       l.harvest_from, l.harvest_to, l.last_pickup_date,
       l.harvest_confirmed_at IS NOT NULL AS harvest_confirmed,
       l.answers, l.notes,
       f.ward_id, w.centre AS ward_centre,
       f.verified_at IS NOT NULL AS farm_verified,
       u.trust_level,
       c.county_id,
       d.cast_id
FROM listings l
JOIN products p       ON p.id = l.product_id
JOIN farms f          ON f.id = l.farm_id
JOIN wards w          ON w.id = f.ward_id
JOIN constituencies c ON c.id = w.constituency_id
JOIN users u          ON u.id = l.farmer_id
LEFT JOIN demo_people d ON d.user_id = l.farmer_id
WHERE l.status = 'active'
  AND l.hidden_at IS NULL
  AND p.status = 'active'
  -- A limited account may not add listings, but the ones it has go on.
  AND u.status IN ('active', 'limited')
  AND l.quantity_bookable > l.quantity_held + l.quantity_booked
  -- The day is the one in Kenya, wherever the server is.
  AND l.last_pickup_date >= (now() AT TIME ZONE 'Africa/Nairobi')::date
  -- A harvest that should have begun, but that the farmer has not confirmed, may not exist.
  AND (l.harvest_confirmed_at IS NOT NULL OR l.harvest_from >= (now() AT TIME ZONE 'Africa/Nairobi')::date);

-- And so that nobody is asked to answer the request of another visitor.
CREATE OR REPLACE VIEW requests_near_farmers AS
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
  AND cast_of(f.owner_id) IS NOT DISTINCT FROM cast_of(r.buyer_id)
GROUP BY f.owner_id, r.id;

INSERT INTO settings (key, value) VALUES
  ('demo_hours', '24'),
  ('demo_visitors_per_hour', '60');
