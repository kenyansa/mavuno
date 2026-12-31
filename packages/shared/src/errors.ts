import { z } from 'zod';

/** Each has a message in every language in the web app. */
export const ERROR_CODES = [
  'invalid_input',
  'contact_details',
  'not_found',
  'server_error',
  'not_signed_in',
  'not_allowed',
  'too_many_codes',
  'code_wrong',
  'code_expired',
  'sign_up_expired',
  'phone_taken',
  'email_taken',
  'account_blocked',
  'too_many_suggestions',
  'too_many_farms',
  'pin_too_far',
  'too_many_listings',
  'listing_fixed',
  'listing_not_open',
  'quantity_promised',
  'too_early_to_confirm',
  'too_many_photos',
  'photo_unreadable',
  'already_decided',
  'name_taken',
  'product_needs_unit',
  'price_changed',
  'not_enough_left',
  'too_far',
  'pickup_wrong',
  'own_harvest',
  'too_many_unpaid',
  'order_too_large',
  'lot_changed',
  'too_many_requests',
  'request_ended',
  'offer_ended',
  'already_offered',
  'harvest_does_not_fit',
  'price_too_high',
  'payment_open',
  'handover_code_wrong',
  'handover_locked',
  'too_late_to_change',
  'pickup_promised',
  'authenticator_wrong',
  'authenticator_expired',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const apiErrorSchema = z.object({
  error: z.object({ code: z.enum(ERROR_CODES), fields: z.array(z.string()).optional() }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
