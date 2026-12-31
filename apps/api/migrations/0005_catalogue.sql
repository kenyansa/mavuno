-- What can be traded. Products are rows, not code, so that an admin can add one without a release.

CREATE TABLE products (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug            text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_en         text NOT NULL CHECK (length(name_en) BETWEEN 1 AND 60),
  name_sw         text NOT NULL CHECK (length(name_sw) BETWEEN 1 AND 60),
  menu_group      text,
  status          text NOT NULL CHECK (status IN ('active', 'coming_soon', 'hidden')),
  max_distance_km integer CHECK (max_distance_km > 0),
  questions       jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(questions) = 'array'),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE varieties (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id integer NOT NULL REFERENCES products,
  name_en    text NOT NULL CHECK (length(name_en) BETWEEN 1 AND 60),
  name_sw    text NOT NULL CHECK (length(name_sw) BETWEEN 1 AND 60),
  needs_note boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, name_en),
  -- id alone is unique already. This pair is what a listing will point at, to prove that its variety
  -- and its product belong together.
  UNIQUE (id, product_id)
);

CREATE TABLE units (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id integer NOT NULL REFERENCES products,
  code       text NOT NULL CHECK (code ~ '^[a-z0-9_]+$'),
  name_en    text NOT NULL CHECK (length(name_en) BETWEEN 1 AND 60),
  name_sw    text NOT NULL CHECK (length(name_sw) BETWEEN 1 AND 60),
  -- Empty when it differs from farm to farm, and the farmer must estimate it.
  grams      integer CHECK (grams > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, code),
  UNIQUE (id, product_id)
);

CREATE TABLE product_interest (
  user_id    uuid NOT NULL REFERENCES users,
  product_id integer NOT NULL REFERENCES products,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);
CREATE INDEX product_interest_product_id_idx ON product_interest (product_id);

CREATE TABLE product_suggestions (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id         uuid NOT NULL REFERENCES users,
  name            text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  notes           text CHECK (length(notes) <= 300),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'merged', 'declined')),
  product_id      integer REFERENCES products,
  decided_by      uuid REFERENCES users,
  decision_reason text CHECK (length(decision_reason) <= 300),
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- Each outcome has what it needs, and nothing that contradicts it.
  CONSTRAINT product_suggestions_decided CHECK ((status = 'pending') = (decided_by IS NULL)),
  CONSTRAINT product_suggestions_product CHECK ((status IN ('approved', 'merged')) = (product_id IS NOT NULL)),
  CONSTRAINT product_suggestions_reason CHECK (status <> 'declined' OR decision_reason IS NOT NULL)
);
CREATE INDEX product_suggestions_user_id_idx ON product_suggestions (user_id);
CREATE INDEX product_suggestions_pending_idx ON product_suggestions (created_at) WHERE status = 'pending';

GRANT SELECT, INSERT, UPDATE ON products, varieties, units, product_suggestions TO mavuno_app;
GRANT SELECT, INSERT, DELETE ON product_interest TO mavuno_app;

INSERT INTO settings (key, value) VALUES ('pending_suggestions_per_user', '5');

-- The starting catalogue. From here on an admin looks after it.

INSERT INTO products (slug, name_en, name_sw, menu_group, status, max_distance_km, questions) VALUES
  ('mangoes', 'Mangoes', 'Maembe', NULL, 'active', 500, '[
    {"key": "ripeness", "type": "choice", "required": true, "en": "How ripe will they be?", "sw": "Yatakuwa yameiva kiasi gani?",
     "options": [{"value": "firm", "en": "Green and firm", "sw": "Mabichi na magumu"},
                 {"value": "turning", "en": "Starting to ripen", "sw": "Yanaanza kuiva"},
                 {"value": "ripe", "en": "Ripe", "sw": "Yameiva"}]}]'),
  ('maize-dry', 'Maize, dry', 'Mahindi makavu', 'maize', 'active', NULL, '[
    {"key": "drying", "type": "choice", "required": true, "en": "How is it dried?", "sw": "Yamekaushwa vipi?",
     "options": [{"value": "sun", "en": "In the sun", "sw": "Juani"},
                 {"value": "machine", "en": "With a machine", "sw": "Kwa mashine"},
                 {"value": "field", "en": "On the plant", "sw": "Shambani kwenye mmea"}]},
    {"key": "moisture", "type": "number", "required": false, "en": "Moisture, if you measured it (%)", "sw": "Unyevu, kama umepima (%)",
     "min": 5, "max": 40}]'),
  ('maize-green', 'Maize, green', 'Mahindi mabichi', 'maize', 'active', 300, '[
    {"key": "picked_on", "type": "date", "required": true, "en": "When was it picked, or when will it be?", "sw": "Yalichumwa lini, au yatachumwa lini?"}]'),
  ('beans', 'Beans', 'Maharagwe', NULL, 'active', NULL, '[
    {"key": "crop_age", "type": "choice", "required": true, "en": "How old is the crop?", "sw": "Ni ya msimu gani?",
     "options": [{"value": "this_season", "en": "This season", "sw": "Msimu huu"},
                 {"value": "last_season", "en": "Last season", "sw": "Msimu uliopita"},
                 {"value": "older", "en": "Older", "sw": "Ya zamani zaidi"}]}]'),
  ('oranges', 'Oranges', 'Machungwa', NULL, 'active', 500, '[
    {"key": "ripeness", "type": "choice", "required": true, "en": "How ripe will they be?", "sw": "Yatakuwa yameiva kiasi gani?",
     "options": [{"value": "firm", "en": "Green and firm", "sw": "Mabichi na magumu"},
                 {"value": "turning", "en": "Starting to ripen", "sw": "Yanaanza kuiva"},
                 {"value": "ripe", "en": "Ripe", "sw": "Yameiva"}]}]'),
  ('matoke', 'Matoke', 'Matoke', NULL, 'active', 400, '[
    {"key": "bunch_size", "type": "choice", "required": true, "en": "How big are the bunches?", "sw": "Mikungu ni mikubwa kiasi gani?",
     "options": [{"value": "small", "en": "Small", "sw": "Midogo"},
                 {"value": "medium", "en": "Medium", "sw": "Ya wastani"},
                 {"value": "large", "en": "Large", "sw": "Mikubwa"}]}]');

INSERT INTO varieties (product_id, name_en, name_sw, needs_note)
SELECT products.id, kinds.name_en, kinds.name_sw, kinds.name_en = 'Other'
FROM (VALUES
  ('mangoes', 'Apple', 'Apple'), ('mangoes', 'Ngowe', 'Ngowe'), ('mangoes', 'Kent', 'Kent'),
  ('mangoes', 'Tommy Atkins', 'Tommy Atkins'), ('mangoes', 'Other', 'Nyingine'),
  ('maize-dry', 'White', 'Meupe'), ('maize-dry', 'Yellow', 'Ya njano'), ('maize-dry', 'Other', 'Nyingine'),
  ('beans', 'Rosecoco', 'Rosecoco'), ('beans', 'Mwitemania', 'Mwitemania'), ('beans', 'Yellow', 'Ya njano'),
  ('beans', 'Wairimu', 'Wairimu'), ('beans', 'Other', 'Nyingine'),
  ('oranges', 'Normal', 'Ya kawaida'), ('oranges', 'Pixie', 'Pixie')
) AS kinds (slug, name_en, name_sw)
JOIN products USING (slug)
ORDER BY products.id, kinds.name_en = 'Other', kinds.name_en;

INSERT INTO units (product_id, code, name_en, name_sw, grams)
SELECT products.id, measures.code, measures.name_en, measures.name_sw, measures.grams
FROM (VALUES
  ('mangoes', 'crate', 'Crate', 'Kreti', NULL), ('mangoes', 'piece', 'Piece', 'Moja moja', NULL),
  ('oranges', 'crate', 'Crate', 'Kreti', NULL), ('oranges', 'piece', 'Piece', 'Moja moja', NULL),
  ('maize-dry', 'sack_90kg', '90 kg sack', 'Gunia la kilo 90', 90000),
  ('beans', 'sack_90kg', '90 kg sack', 'Gunia la kilo 90', 90000),
  ('maize-green', 'piece', 'Piece', 'Moja moja', NULL), ('maize-green', 'sack', 'Sack', 'Gunia', NULL),
  ('matoke', 'bunch', 'Bunch', 'Mkungu', NULL),
  ('mangoes', 'kg', 'Kilogram', 'Kilo', 1000), ('oranges', 'kg', 'Kilogram', 'Kilo', 1000),
  ('maize-dry', 'kg', 'Kilogram', 'Kilo', 1000), ('beans', 'kg', 'Kilogram', 'Kilo', 1000),
  ('matoke', 'kg', 'Kilogram', 'Kilo', 1000)
) AS measures (slug, code, name_en, name_sw, grams)
JOIN products USING (slug)
-- Units are shown in the order of their IDs: the usual one first, kilograms last.
ORDER BY products.id, measures.code = 'kg', measures.code = 'piece' AND products.slug <> 'maize-green', measures.code;

INSERT INTO products (slug, name_en, name_sw, status, max_distance_km) VALUES
  ('avocados', 'Avocados', 'Parachichi', 'coming_soon', NULL),
  ('bananas', 'Bananas, ripe', 'Ndizi mbivu', 'coming_soon', NULL),
  ('pawpaws', 'Pawpaws', 'Mapapai', 'coming_soon', NULL),
  ('pineapples', 'Pineapples', 'Mananasi', 'coming_soon', NULL),
  ('passion-fruit', 'Passion fruit', 'Karakara', 'coming_soon', NULL),
  ('watermelons', 'Watermelons', 'Matikiti maji', 'coming_soon', NULL),
  ('lemons', 'Lemons', 'Ndimu', 'coming_soon', NULL),
  ('guavas', 'Guavas', 'Mapera', 'coming_soon', NULL),
  ('potatoes', 'Potatoes', 'Viazi', 'coming_soon', NULL),
  ('sweet-potatoes', 'Sweet potatoes', 'Viazi vitamu', 'coming_soon', NULL),
  ('cassava', 'Cassava', 'Muhogo', 'coming_soon', NULL),
  ('arrowroot', 'Arrowroot', 'Nduma', 'coming_soon', NULL),
  ('yams', 'Yams', 'Viazi vikuu', 'coming_soon', NULL),
  ('green-grams', 'Green grams', 'Ndengu', 'coming_soon', NULL),
  ('peas', 'Peas', 'Njegere', 'coming_soon', NULL),
  ('cowpeas', 'Cowpeas', 'Kunde', 'coming_soon', NULL),
  ('pigeon-peas', 'Pigeon peas', 'Mbaazi', 'coming_soon', NULL),
  ('groundnuts', 'Groundnuts', 'Njugu karanga', 'coming_soon', NULL),
  ('sorghum', 'Sorghum', 'Mtama', 'coming_soon', NULL),
  ('millet', 'Millet', 'Wimbi', 'coming_soon', NULL),
  ('rice', 'Rice', 'Mchele', 'coming_soon', NULL),
  ('wheat', 'Wheat', 'Ngano', 'coming_soon', NULL),
  ('tomatoes', 'Tomatoes', 'Nyanya', 'coming_soon', NULL),
  ('onions', 'Onions', 'Vitunguu', 'coming_soon', NULL),
  ('cabbages', 'Cabbages', 'Kabichi', 'coming_soon', NULL),
  ('sukuma-wiki', 'Sukuma wiki', 'Sukuma wiki', 'coming_soon', NULL),
  ('spinach', 'Spinach', 'Spinachi', 'coming_soon', NULL),
  ('carrots', 'Carrots', 'Karoti', 'coming_soon', NULL),
  ('capsicum', 'Capsicum', 'Pilipili hoho', 'coming_soon', NULL),
  ('pumpkins', 'Pumpkins', 'Maboga', 'coming_soon', NULL),
  ('garlic', 'Garlic', 'Kitunguu saumu', 'coming_soon', NULL),
  ('ginger', 'Ginger', 'Tangawizi', 'coming_soon', NULL),
  ('macadamia', 'Macadamia', 'Makadamia', 'coming_soon', NULL),
  ('sugarcane', 'Sugarcane', 'Miwa', 'coming_soon', NULL),
  ('eggs', 'Eggs', 'Mayai', 'coming_soon', NULL),
  ('honey', 'Honey', 'Asali', 'coming_soon', NULL),
  ('milk', 'Milk', 'Maziwa', 'coming_soon', 100);

-- Every product can be sold by the kilogram, so that opening one never fails for want of a unit.
INSERT INTO units (product_id, code, name_en, name_sw, grams)
SELECT id, 'kg', 'Kilogram', 'Kilo', 1000 FROM products WHERE status = 'coming_soon';
