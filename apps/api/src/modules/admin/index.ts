import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../lib/db.ts';
import { settings } from './tables.ts';

const count = z.number().int().positive();
/** How much one reason counts, next to the others. 0 leaves it out. */
const weight = z.number().int().nonnegative();

const wholeShillings = z.number().int().nonnegative().multipleOf(100);

/** Every setting and what it may be. The starting values are in the migrations. */
const schemas = {
  sign_in_code_minutes: count,
  sign_in_code_tries: count,
  sign_in_codes_per_phone_per_hour: count,
  sign_in_codes_per_address_per_hour: count,
  sign_up_minutes: count,
  session_days: count,
  staff_sign_in_minutes: count,
  staff_session_hours: count,
  message_tries: count,
  pending_suggestions_per_user: count,
  farms_per_user: count,
  pin_max_km_from_ward: count,
  open_listings_per_user: count,
  listing_max_days_ahead: count,
  unconfirmed_bookable_percent: count.max(100),
  harvest_confirm_days_before: count,
  harvest_reminders: count,
  match_weight_distance: weight,
  match_weight_price: weight,
  match_weight_reliability: weight,
  match_weight_quantity: weight,
  match_far_km: count,
  search_results: count.max(200),
  combine_most_harvests: count.max(20),
  combine_within_km: count,
  combine_candidates: count.max(1000),
  booking_fee_bps: z.number().int().min(0).max(10_000),
  booking_fee_min_cents: wholeShillings,
  deposit_bps: count.max(10_000),
  farmer_answer_hours: count,
  payment_minutes: count,
  pickup_hours_ahead: count,
  lots_per_order: count.max(20),
  unpaid_orders_per_buyer: count,
  open_requests_per_buyer: count,
  request_farmers_told: count.max(200),
  ussd_continue_hours: count,
  ussd_sessions_per_phone_per_hour: count,
  ussd_screen_letters: count.min(100),
  contact_days: count,
  free_change_hours: count,
  handover_tries: count.max(20),
  report_hours_before: count,
  report_hours_after: count,
  pickup_answer_hours: count,
  dispute_answer_hours: count,
  dispute_decision_days: count,
  appeal_days: count,
  dispute_photos_per_person: count.max(10),
  large_refund_cents: wholeShillings,
  rating_days: count,
  identity_years: count,
  trusted_bookings: count,
  trusted_reliability_percent: count.max(100),
  support_phone: z.string().regex(/^0[17]\d{8}$/),
  strike_months: count,
  limit_days: count,
  suspension_days: count,
  strike_appeal_days: count,
  reports_per_day: count,
  flag_days: count,
  flag_pair_orders: count,
  flag_cancellations: count,
  flag_requests: count,
  open_order_cents_new: wholeShillings,
  open_order_cents_verified: wholeShillings,
  open_order_cents_trusted: wholeShillings,
  harvest_map_weeks: count.max(26),
  harvest_map_fewest_farmers: count.min(5),
  demo_hours: count,
  demo_visitors_per_hour: count,
};

type Settings = { [Key in keyof typeof schemas]: z.infer<(typeof schemas)[Key]> };

/** Read each time, so that a change by an admin works at once. */
export async function readSettings<Key extends keyof Settings>(db: Db, ...keys: Key[]): Promise<Pick<Settings, Key>> {
  const rows = await db.select().from(settings).where(inArray(settings.key, keys));
  const values = new Map(rows.map((row) => [row.key, row.value]));
  return Object.fromEntries(keys.map((key) => [key, schemas[key].parse(values.get(key))])) as Pick<Settings, Key>;
}
