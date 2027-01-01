-- What the two sides of a booking say about each other, and how reliable people are.

ALTER TABLE lots
  -- Who did not keep to what was agreed. Empty when both did, or when it was nobody's fault.
  ADD COLUMN broken_by text CHECK (broken_by IN ('buyer', 'farmer', 'both')),
  ADD CONSTRAINT lots_broken_by CHECK (broken_by IS NULL OR ended_at IS NOT NULL);

CREATE TABLE ratings (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  lot_id     uuid NOT NULL,
  buyer_id   uuid NOT NULL,
  farmer_id  uuid NOT NULL,
  rater_id   uuid NOT NULL,
  rated_id   uuid NOT NULL,
  score      smallint NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment    text CHECK (length(comment) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The two sides are those of the lot, and one of them rates the other. Nobody else can.
  FOREIGN KEY (lot_id, buyer_id, farmer_id) REFERENCES lots (id, buyer_id, farmer_id),
  CONSTRAINT ratings_between_the_sides CHECK (
    (rater_id = buyer_id AND rated_id = farmer_id) OR (rater_id = farmer_id AND rated_id = buyer_id)
  ),
  CONSTRAINT ratings_once UNIQUE (lot_id, rater_id)
);
CREATE INDEX ratings_rated_id_idx ON ratings (rated_id);
-- Never changed or deleted: a rating that could be changed could be traded for a better one.
GRANT SELECT, INSERT ON ratings TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  -- So long after the end both sides can rate. Then, or once both have, the ratings are shown.
  ('rating_days', '7');

-- Ratings that may be shown. The rule is here and nowhere else, so that nothing can show one too early.
CREATE VIEW shown_ratings AS
SELECT r.id, r.lot_id, r.rater_id, r.rated_id, r.score, r.comment, r.created_at
FROM ratings r
JOIN lots l ON l.id = r.lot_id
WHERE l.ended_at <= now() - make_interval(days => (SELECT value::int FROM settings WHERE key = 'rating_days'))
   OR EXISTS (SELECT FROM ratings other WHERE other.lot_id = r.lot_id AND other.rater_id = r.rated_id);

-- How well everyone keeps to what they agree. A booking that the other side broke counts for nobody else.
CREATE VIEW user_records AS
SELECT u.id AS user_id, l.kept, l.broken, r.ratings, r.average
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
) AS r;

GRANT SELECT ON shown_ratings, user_records TO mavuno_app;
