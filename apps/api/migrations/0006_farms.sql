-- Where produce grows and is collected.

CREATE TABLE farms (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  owner_id    uuid NOT NULL REFERENCES users,
  ward_id     smallint NOT NULL REFERENCES wards,
  name        text CHECK (length(name) BETWEEN 1 AND 60),
  -- Private: sent to nobody but the owner before a deposit is paid.
  pin         geography(Point, 4326),
  verified_by uuid REFERENCES users,
  verified_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT farms_verified CHECK ((verified_by IS NULL) = (verified_at IS NULL)),
  -- A listing will point at this pair, to prove that the farm is the farmer's own.
  UNIQUE (id, owner_id)
);
CREATE INDEX farms_owner_id_idx ON farms (owner_id);
CREATE INDEX farms_ward_id_idx ON farms (ward_id);

-- Rule S3. A CHECK sees only its own row, and who registered the owner is in another table.
CREATE FUNCTION refuse_own_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM users
             WHERE id = NEW.owner_id AND (id = NEW.verified_by OR registered_by = NEW.verified_by)) THEN
    RAISE EXCEPTION 'An agent may not verify a farm of someone they registered'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'farms_verified_by_another';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER farms_verified_by_another
BEFORE INSERT OR UPDATE OF owner_id, verified_by ON farms
FOR EACH ROW WHEN (NEW.verified_by IS NOT NULL)
EXECUTE FUNCTION refuse_own_verification();

GRANT SELECT, INSERT, UPDATE ON farms TO mavuno_app;

INSERT INTO settings (key, value) VALUES
  ('farms_per_user', '10'),
  -- Some wards in the north are very large, so this only catches a pin in the wrong part of the country.
  ('pin_max_km_from_ward', '100');
