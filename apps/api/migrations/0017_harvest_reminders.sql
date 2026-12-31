-- What a farmer has been asked about a harvest. All three start again when the harvest date changes.
ALTER TABLE listings
  ADD COLUMN reminders_sent smallint NOT NULL DEFAULT 0 CHECK (reminders_sent >= 0),
  ADD COLUMN reminded_on    date,
  -- When the buyers were told that the farmer has not confirmed.
  ADD COLUMN late_told_at   timestamptz;

-- For the timers. Only harvests that still have to be confirmed are in it.
CREATE INDEX listings_unconfirmed_idx ON listings (harvest_from) WHERE status = 'active' AND harvest_confirmed_at IS NULL;

INSERT INTO settings (key, value) VALUES ('harvest_reminders', '2');
