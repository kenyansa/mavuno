-- Limits for putting several farmers together in one order.

INSERT INTO settings (key, value) VALUES
  ('combine_most_harvests', '8'),
  ('combine_within_km', '30'),
  -- How many of the best results are considered.
  ('combine_candidates', '500');
