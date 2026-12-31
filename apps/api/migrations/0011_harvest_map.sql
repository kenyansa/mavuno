-- The harvest map adds up by county, so the view gives that too. A new column can only go at the end.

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
       c.county_id
FROM listings l
JOIN products p       ON p.id = l.product_id
JOIN farms f          ON f.id = l.farm_id
JOIN wards w          ON w.id = f.ward_id
JOIN constituencies c ON c.id = w.constituency_id
JOIN users u          ON u.id = l.farmer_id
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

INSERT INTO settings (key, value) VALUES
  ('harvest_map_weeks', '8'),
  -- A figure from fewer farmers would say too much about each of them.
  ('harvest_map_fewest_farmers', '5');
