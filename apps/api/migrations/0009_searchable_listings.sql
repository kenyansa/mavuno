-- What buyers may find, in one place. Search, the page of one listing and the harvest map all read this
-- view and no other table, so none of them can forget a rule. The farm's pin is not in it, so none of
-- them can give it away either: distances are measured from the centre of the ward.

CREATE VIEW searchable_listings AS
SELECT l.id, l.farmer_id, l.product_id, l.variety_id, l.variety_note, l.unit_id, l.unit_grams,
       l.price_per_unit_cents,
       l.quantity_bookable - l.quantity_held - l.quantity_booked AS quantity_free,
       l.harvest_from, l.harvest_to, l.last_pickup_date,
       l.harvest_confirmed_at IS NOT NULL AS harvest_confirmed,
       l.answers, l.notes,
       f.ward_id, w.centre AS ward_centre,
       f.verified_at IS NOT NULL AS farm_verified,
       u.trust_level
FROM listings l
JOIN products p ON p.id = l.product_id
JOIN farms f    ON f.id = l.farm_id
JOIN wards w    ON w.id = f.ward_id
JOIN users u    ON u.id = l.farmer_id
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

GRANT SELECT ON searchable_listings TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  -- How much each reason counts when results are ranked.
  ('match_weight_distance', '40'),
  ('match_weight_price', '30'),
  ('match_weight_reliability', '20'),
  ('match_weight_quantity', '10'),
  -- For products without a distance limit: from here on, further away makes no difference to the rank.
  ('match_far_km', '500'),
  ('search_results', '50');
