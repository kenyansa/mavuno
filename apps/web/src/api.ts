import {
  demoSchema,
  demoStorySchema,
  adminProductSchema,
  agentSchema,
  apiErrorSchema,
  bookingSchema,
  conductQueueSchema,
  disputeQueueSchema,
  farmDetailsSchema,
  farmSchema,
  farmToVerifySchema,
  harvestMapSchema,
  identityDetailsSchema,
  identityQueueSchema,
  listingPageSchema,
  meSchema,
  moneyAttentionSchema,
  myDisputeSchema,
  myListingSchema,
  myRatingsSchema,
  myRequestSchema,
  myStandingSchema,
  myTrustSchema,
  nearbyRequestSchema,
  orderSchema,
  orderTermsSchema,
  payoutSchema,
  personDetailsSchema,
  personSchema,
  placeSchema,
  pointSchema,
  productSchema,
  searchResultSchema,
  signInResultSchema,
  staffDisputeSchema,
  suggestionSchema,
  wardPlaceSchema,
  type AcceptOffers,
  type AddUnit,
  type AddVariety,
  type ConfirmHarvest,
  type DecideAppeal,
  type DemoPart,
  type DecideDispute,
  type Decision,
  type EditProduct,
  type ErrorCode,
  type FarmerReason,
  type GiveStrike,
  type Handled,
  type Handover,
  type Language,
  type MakeOffer,
  type Me,
  type Order,
  type Pickup,
  type PlaceOrder,
  type Rate,
  type RegisterFarmer,
  type RegisterInput,
  type ReportProblem,
  type SaveFarm,
  type SaveListing,
  type SaveRequest,
  type SendReport,
  type Side,
  type SuggestInput,
  type VerifyFarm,
} from '@mavuno/shared';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

export class ApiFailure extends Error {
  readonly code: ErrorCode | 'offline';
  readonly fields: string[];

  constructor(code: ErrorCode | 'offline', fields: string[] = []) {
    super(code);
    this.code = code;
    this.fields = fields;
  }
}

function contentOf(body: unknown): RequestInit {
  if (body === undefined) return {};
  // A photo goes as it is, and names its own type.
  if (body instanceof Blob) return { body };
  return { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

async function call<Schema extends z.ZodType>(schema: Schema, method: string, url: string, body?: unknown): Promise<z.output<Schema>> {
  let response: Response;
  try {
    response = await fetch(`/api${url}`, {
      method,
      ...contentOf(body),
    });
  } catch {
    throw new ApiFailure('offline');
  }
  const answer: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (response.ok) return schema.parse(answer);
  const failure = apiErrorSchema.safeParse(answer);
  throw failure.success ? new ApiFailure(failure.data.error.code, failure.data.error.fields) : new ApiFailure('server_error');
}

const sendPhoto = (url: string, photo: Blob) =>
  call(z.object({ id: z.string() }), 'POST', url, photo).catch((error: unknown) => {
    // Too large, or of a type we do not take: for the sender it is all "try another photo".
    if (error instanceof ApiFailure && error.code === 'invalid_input') throw new ApiFailure('photo_unreadable');
    throw error;
  });

export const api = {
  startDemo: (language: Language) => call(demoStorySchema, 'POST', '/demo/start', { language }),
  be: (part: DemoPart) => call(z.null(), 'POST', '/demo/be', { part }),
  sendCode: (phone: string, language: Language) => call(z.null(), 'POST', '/auth/codes', { phone, language }),
  signIn: (phone: string, code: string) => call(signInResultSchema, 'POST', '/auth/sign-in', { phone, code }),
  authenticator: (code: string) => call(meSchema, 'POST', '/auth/authenticator', { code }),
  register: (input: RegisterInput) => call(meSchema, 'POST', '/auth/register', input),
  wantProduct: (id: number) => call(z.null(), 'PUT', `/products/${id}/interest`),
  unwantProduct: (id: number) => call(z.null(), 'DELETE', `/products/${id}/interest`),
  suggest: (input: SuggestInput) => call(z.null(), 'POST', '/suggestions', input),
  decide: (id: string, input: Decision) => call(z.null(), 'POST', `/admin/suggestions/${id}/decision`, input),
  editProduct: (id: number, input: EditProduct) => call(z.null(), 'PUT', `/admin/products/${id}`, input),
  addVariety: (id: number, input: AddVariety) => call(z.null(), 'POST', `/admin/products/${id}/varieties`, input),
  addUnit: (id: number, input: AddUnit) => call(z.null(), 'POST', `/admin/products/${id}/units`, input),
  addFarm: (input: SaveFarm) => call(z.object({ id: z.string() }), 'POST', '/me/farms', input),
  changeFarm: (id: string, input: SaveFarm) => call(z.null(), 'PUT', `/me/farms/${id}`, input),
  addListing: (input: SaveListing) => call(z.object({ id: z.string() }), 'POST', '/me/listings', input),
  changeListing: (id: string, input: SaveListing) => call(z.null(), 'PUT', `/me/listings/${id}`, input),
  publishListing: (id: string) => call(z.null(), 'POST', `/me/listings/${id}/publish`, { declared: true }),
  confirmHarvest: (id: string, input: ConfirmHarvest) => call(z.null(), 'POST', `/me/listings/${id}/confirm`, input),
  withdrawListing: (id: string) => call(z.null(), 'POST', `/me/listings/${id}/withdraw`),
  addPhoto: (listingId: string, photo: Blob) => sendPhoto(`/me/listings/${listingId}/photos`, photo),
  removePhoto: (listingId: string, id: string) => call(z.null(), 'DELETE', `/me/listings/${listingId}/photos/${id}`),
  placeOrder: (input: PlaceOrder) => call(z.object({ id: z.string() }), 'POST', '/me/orders', input),
  payOrder: (id: string) => call(z.null(), 'POST', `/me/orders/${id}/pay`),
  cancelOrder: (id: string) => call(z.null(), 'POST', `/me/orders/${id}/cancel`),
  changePickup: (id: string, lotId: string, pickup: Pickup) => call(z.null(), 'POST', `/me/orders/${id}/lots/${lotId}/pickup`, pickup),
  cancelLot: (id: string, lotId: string, refund: boolean) => call(z.null(), 'POST', `/me/orders/${id}/lots/${lotId}/cancel`, { refund }),
  handOver: (id: string, input: Handover) => call(z.null(), 'POST', `/me/bookings/${id}/handover`, input),
  reduceLot: (id: string, quantity: number) => call(z.null(), 'POST', `/me/bookings/${id}/reduce`, { quantity }),
  cancelBooking: (id: string, reason: FarmerReason) => call(z.null(), 'POST', `/me/bookings/${id}/cancel`, { reason }),
  retryTransfer: (kind: 'payout' | 'refund', id: string) => call(z.null(), 'POST', `/admin/${kind}s/${id}/retry`),
  unlockLot: (id: string) => call(z.null(), 'POST', `/admin/lots/${id}/unlock`),
  reportProblem: (lotId: string, input: ReportProblem) => call(z.null(), 'POST', `/me/lots/${lotId}/dispute`, input),
  answerProblem: (lotId: string, answer: string) => call(z.null(), 'POST', `/me/lots/${lotId}/dispute/answer`, { answer }),
  appealProblem: (lotId: string, reason: string) => call(z.null(), 'POST', `/me/lots/${lotId}/dispute/appeal`, { reason }),
  acceptDecision: (lotId: string) => call(z.null(), 'POST', `/me/lots/${lotId}/dispute/accept`),
  addProblemPhoto: (lotId: string, photo: Blob) => sendPhoto(`/me/lots/${lotId}/dispute/photos`, photo),
  decideDispute: (id: string, input: DecideDispute) => call(z.null(), 'POST', `/admin/disputes/${id}/decision`, input),
  checkDecision: (id: string, approve: boolean) => call(z.null(), 'POST', `/admin/disputes/${id}/check`, { approve }),
  rate: (lotId: string, input: Rate) => call(z.null(), 'POST', `/me/lots/${lotId}/rating`, input),
  sendReport: (input: SendReport) => call(z.null(), 'POST', '/me/reports', input),
  appealStrike: (id: string, reason: string) => call(z.null(), 'POST', `/me/strikes/${id}/appeal`, { reason }),
  giveStrike: (userId: string, input: GiveStrike) => call(z.null(), 'POST', `/admin/people/${userId}/strikes`, input),
  reviewStrike: (id: string, ban: boolean) => call(z.null(), 'POST', `/admin/strikes/${id}/review`, { ban }),
  decideAppeal: (id: string, input: DecideAppeal) => call(z.null(), 'POST', `/admin/strikes/${id}/appeal`, input),
  handle: (what: 'reports' | 'flags', id: string, result: Handled) => call(z.null(), 'POST', `/admin/${what}/${id}`, { result }),
  openDetails: (userId: string, reason: string) => call(personDetailsSchema, 'POST', `/admin/people/${userId}/details`, { reason }),
  personOfLot: (lotId: string, side: Side) => call(z.object({ id: z.string() }), 'GET', `/admin/lots/${lotId}/people/${side}`),
  sendIdentity: (idNumber: string) => call(z.null(), 'POST', '/me/identity', { idNumber }),
  openIdentity: (id: string, reason: string) => call(identityDetailsSchema, 'POST', `/admin/identity/${id}/details`, { reason }),
  checkIdentity: (id: string, passed: boolean) => call(z.null(), 'POST', `/admin/identity/${id}`, { passed }),
  registerFarmer: (input: RegisterFarmer) => call(z.null(), 'POST', '/agent/farmers', input),
  openFarm: (id: string, reason: string) => call(farmDetailsSchema, 'POST', `/agent/farms/${id}/details`, { reason }),
  verifyFarm: (id: string, input: VerifyFarm) => call(z.null(), 'POST', `/agent/farms/${id}/verify`, input),
  assignCounties: (id: string, countyIds: number[]) => call(z.null(), 'PUT', `/admin/agents/${id}/counties`, { countyIds }),
  postRequest: (input: SaveRequest) => call(z.object({ id: z.string() }), 'POST', '/me/requests', input),
  withdrawRequest: (id: string) => call(z.null(), 'POST', `/me/requests/${id}/withdraw`),
  acceptOffers: (id: string, input: AcceptOffers) => call(z.object({ id: z.string() }), 'POST', `/me/requests/${id}/accept`, input),
  makeOffer: (id: string, input: MakeOffer) => call(z.object({ id: z.string() }), 'POST', `/requests/${id}/offers`, input),
  withdrawOffer: (id: string) => call(z.null(), 'POST', `/me/offers/${id}/withdraw`),
  answerLot: (id: string, accept: boolean) => call(z.null(), 'POST', `/me/bookings/${id}/answer`, { accept }),
  signOut: () => call(z.null(), 'POST', '/auth/sign-out'),
  saveLanguage: (language: Language) => call(z.null(), 'PUT', '/me/language', { language }),
};

/** Whether this is the demo, and how far this visitor's story has come. */
export const demoQuery = queryOptions({ queryKey: ['demo'], queryFn: () => call(demoSchema, 'GET', '/demo') });

/** Who is signed in, or null. */
export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async (): Promise<Me | null> => {
    try {
      return await call(meSchema, 'GET', '/me');
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'not_signed_in') return null;
      throw error;
    }
  },
});

export const productsQuery = queryOptions({
  queryKey: ['products'],
  queryFn: () => call(z.array(productSchema), 'GET', '/products'),
});
export const interestsQuery = queryOptions({
  queryKey: ['interests'],
  queryFn: () => call(z.array(z.number()), 'GET', '/me/interests'),
});
export const mySuggestionsQuery = queryOptions({
  queryKey: ['my-suggestions'],
  queryFn: () => call(z.array(suggestionSchema), 'GET', '/me/suggestions'),
});
export const adminProductsQuery = queryOptions({
  queryKey: ['admin', 'products'],
  queryFn: () => call(z.array(adminProductSchema), 'GET', '/admin/products'),
});
export const pendingSuggestionsQuery = queryOptions({
  queryKey: ['admin', 'suggestions'],
  queryFn: () => call(z.array(suggestionSchema), 'GET', '/admin/suggestions'),
});

export const farmsQuery = queryOptions({
  queryKey: ['farms'],
  queryFn: () => call(z.array(farmSchema), 'GET', '/me/farms'),
});
export const listingsQuery = queryOptions({
  queryKey: ['listings'],
  queryFn: () => call(z.array(myListingSchema), 'GET', '/me/listings'),
});
/** M-Pesa has been asked, and we do not know the answer yet. */
export const isPaying = (order: Order | undefined): boolean => order?.payment === 'created' || order?.payment === 'pending';

/** Someone else may answer or pay at any moment, so these are read again while the page is open. */
const WATCHED = { refetchInterval: 10_000, staleTime: 0 };
export const orderTermsQuery = queryOptions({
  queryKey: ['order-terms'],
  queryFn: () => call(orderTermsSchema, 'GET', '/order-terms'),
});
export const ordersQuery = queryOptions({
  queryKey: ['orders'],
  queryFn: () => call(z.array(orderSchema), 'GET', '/me/orders'),
  ...WATCHED,
});
export const orderQuery = (id: string) =>
  queryOptions({
    queryKey: ['orders', id],
    queryFn: () => call(orderSchema, 'GET', `/me/orders/${id}`),
    ...WATCHED,
    // The buyer is waiting for the phone to ring, and then for the farmer's number.
    refetchInterval: (query) => (isPaying(query.state.data) ? 2000 : WATCHED.refetchInterval),
  });
export const bookingsQuery = queryOptions({
  queryKey: ['bookings'],
  queryFn: () => call(z.array(bookingSchema), 'GET', '/me/bookings'),
  ...WATCHED,
});
export const requestsQuery = queryOptions({
  queryKey: ['requests'],
  queryFn: () => call(z.array(myRequestSchema), 'GET', '/me/requests'),
  ...WATCHED,
});
export const requestQuery = (id: string) =>
  queryOptions({ queryKey: ['requests', id], queryFn: () => call(myRequestSchema, 'GET', `/me/requests/${id}`), ...WATCHED });
export const nearbyQuery = queryOptions({
  queryKey: ['nearby'],
  queryFn: () => call(z.array(nearbyRequestSchema), 'GET', '/requests'),
  ...WATCHED,
});
export const nearbyRequestQuery = (id: string) =>
  queryOptions({ queryKey: ['nearby', id], queryFn: () => call(nearbyRequestSchema, 'GET', `/requests/${id}`), ...WATCHED });
export const earningsQuery = queryOptions({
  queryKey: ['earnings'],
  queryFn: () => call(z.array(payoutSchema), 'GET', '/me/earnings'),
  ...WATCHED,
});
export const myDisputeQuery = (lotId: string) =>
  queryOptions({ queryKey: ['dispute', lotId], queryFn: () => call(myDisputeSchema, 'GET', `/me/lots/${lotId}/dispute`), staleTime: 0 });
export const myRatingsQuery = queryOptions({ queryKey: ['ratings'], queryFn: () => call(myRatingsSchema, 'GET', '/me/ratings'), staleTime: 0 });
export const standingQuery = queryOptions({ queryKey: ['standing'], queryFn: () => call(myStandingSchema, 'GET', '/me/standing'), staleTime: 0 });
export const trustQuery = queryOptions({ queryKey: ['trust'], queryFn: () => call(myTrustSchema, 'GET', '/me/trust'), staleTime: 0 });
export const identityQuery = queryOptions({ queryKey: ['admin', 'identity'], queryFn: () => call(identityQueueSchema, 'GET', '/admin/identity'), staleTime: 0 });
export const agentsQuery = queryOptions({ queryKey: ['admin', 'agents'], queryFn: () => call(z.array(agentSchema), 'GET', '/admin/agents'), staleTime: 0 });
export const agentCountiesQuery = queryOptions({ queryKey: ['agent', 'counties'], queryFn: () => call(z.array(placeSchema), 'GET', '/agent/counties'), staleTime: 0 });
export const agentFarmsQuery = queryOptions({ queryKey: ['agent', 'farms'], queryFn: () => call(z.array(farmToVerifySchema), 'GET', '/agent/farms'), staleTime: 0 });
export const conductQuery = queryOptions({ queryKey: ['admin', 'conduct'], queryFn: () => call(conductQueueSchema, 'GET', '/admin/conduct'), staleTime: 0 });
export const personQuery = (id: string) =>
  queryOptions({ queryKey: [...conductQuery.queryKey, id], queryFn: () => call(personSchema, 'GET', `/admin/people/${id}`), staleTime: 0 });
export const disputesQuery = queryOptions({ queryKey: ['admin', 'disputes'], queryFn: () => call(disputeQueueSchema, 'GET', '/admin/disputes'), staleTime: 0 });
export const staffDisputeQuery = (id: string) =>
  queryOptions({ queryKey: [...disputesQuery.queryKey, id], queryFn: () => call(staffDisputeSchema, 'GET', `/admin/disputes/${id}`), staleTime: 0 });

export const moneyQuery = queryOptions({
  queryKey: ['admin', 'money'],
  queryFn: () => call(moneyAttentionSchema, 'GET', '/admin/money'),
  ...WATCHED,
});
/** The query is what the address of the page says, already checked. */
export const searchQuery = (query: string) =>
  queryOptions({ queryKey: ['search', query], queryFn: () => call(searchResultSchema, 'GET', `/search?${query}`) });
export const harvestMapQuery = (productId: number) =>
  queryOptions({ queryKey: ['harvest-map', productId], queryFn: () => call(harvestMapSchema, 'GET', `/harvest-map?productId=${productId}`) });
export const listingQuery = (id: string, wardId: string | null) =>
  queryOptions({
    queryKey: ['listing', id, wardId],
    queryFn: () => call(listingPageSchema, 'GET', `/listings/${id}${wardId ? `?wardId=${encodeURIComponent(wardId)}` : ''}`),
  });
export const wardQuery = (wardId: number) =>
  queryOptions({
    queryKey: ['ward', wardId],
    queryFn: () => call(wardPlaceSchema, 'GET', `/places/wards/${wardId}`),
    staleTime: Infinity,
  });
export const wardCentreQuery = (wardId: number) =>
  queryOptions({
    queryKey: ['ward-centre', wardId],
    queryFn: () => call(pointSchema, 'GET', `/places/wards/${wardId}/centre`),
    staleTime: Infinity,
  });

export const placesQuery = (url: string) =>
  queryOptions({
    queryKey: ['places', url],
    queryFn: () => call(z.array(placeSchema), 'GET', `/places/${url}`),
    staleTime: Infinity,
  });
