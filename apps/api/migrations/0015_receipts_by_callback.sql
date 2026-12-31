-- M-Pesa answers "did it succeed?" without the receipt. That comes only in the callback, which may be
-- early, late or never. So a payment can succeed without one, and get it before or after.
ALTER TABLE payments
  DROP CONSTRAINT payments_receipt,
  ADD CONSTRAINT payments_receipt CHECK (mpesa_receipt IS NULL OR status IN ('pending', 'succeeded'));
