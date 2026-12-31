-- Up to 5 photos for each listing. The pictures themselves are files; this says which belong where.

CREATE TABLE listing_photos (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  listing_id   uuid NOT NULL REFERENCES listings,
  position     smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
  storage_key  text NOT NULL UNIQUE,
  -- A fingerprint of what the picture shows, not of the file, so that a copy saved again still matches.
  content_hash bytea NOT NULL CHECK (length(content_hash) = 8),
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- With the CHECK on position, a sixth photo has nowhere to go.
  UNIQUE (listing_id, position)
);
CREATE INDEX listing_photos_content_hash_idx ON listing_photos (content_hash);

GRANT SELECT, INSERT, DELETE ON listing_photos TO mavuno_app;
