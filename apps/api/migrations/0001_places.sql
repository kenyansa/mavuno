-- Counties contain constituencies, which contain wards. The IDs are the electoral commission's own
-- codes. The rows come from data/places, loaded after the migrations.

CREATE TABLE counties (
  id         smallint PRIMARY KEY,
  name       text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE constituencies (
  id         smallint PRIMARY KEY,
  county_id  smallint NOT NULL REFERENCES counties,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Also the index for "constituencies in this county".
  UNIQUE (county_id, name)
);

CREATE TABLE wards (
  id              smallint PRIMARY KEY,
  constituency_id smallint NOT NULL REFERENCES constituencies,
  name            text NOT NULL,
  centre          geography(Point, 4326) NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- Also the index for "wards in this constituency".
  UNIQUE (constituency_id, name)
);

CREATE INDEX wards_centre_idx ON wards USING gist (centre);

GRANT SELECT ON counties, constituencies, wards TO mavuno_app;
