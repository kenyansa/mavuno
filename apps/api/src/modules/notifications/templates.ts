import { clockInKenya, dayInKenya, formatCents, type Consequence, type Language } from '@mavuno/shared';

interface ProductNames {
  nameEn: string;
  nameSw: string;
}

/** What each SMS needs. `secret` values are encrypted while they wait, and never kept. */
export interface Messages {
  sign_in_code: { params: { minutes: number }; secret: { code: string } };
  suggestion_approved: { params: { name: string }; secret: null };
  suggestion_merged: { params: { name: string } & ProductNames; secret: null };
  suggestion_declined: { params: { name: string }; secret: null };
  product_opened: { params: ProductNames; secret: null };
  lot_offered: { params: Sold & { pickupAt: string; respondBy: string }; secret: null };
  order_to_pay: { params: { reference: string; farmers: number; asked: number; cents: number; dueAt: string }; secret: null };
  order_refused: { params: { reference: string }; secret: null };
  order_not_paid: { params: { reference: string }; secret: null };
  hold_ended: { params: Sold; secret: null };
  /** Phone numbers and names go with the code: they are for one person, and are not kept. */
  lot_booked_farmer: { params: Sold & { pickupAt: string; balanceCents: number }; secret: { name: string; phone: string } };
  lot_booked_buyer: {
    params: Sold & { pickupAt: string; balanceCents: number; ward: string };
    secret: { name: string; phone: string; code: string };
  };
  payment_late: { params: { reference: string; cents: number }; secret: null };
  money_returned: { params: { reference: string; cents: number }; secret: null };
  payout_sent: { params: Sold & { cents: number }; secret: null };
  lot_completed: { params: Sold; secret: null };
  /** depositCents is what the farmer gets, which is nothing when the buyer was early. */
  buyer_cancelled: { params: Sold & { depositCents: number }; secret: null };
  farmer_cancelled: { params: Sold & { cents: number }; secret: null };
  lot_reduced: { params: Sold & { before: number; cents: number }; secret: null };
  pickup_changed: { params: Sold & { pickupAt: string }; secret: null };
  /** To a farmer whose harvest would suit. The name of the county says how far it is, and not who asks. */
  request_posted: { params: Asked; secret: null };
  offer_made: { params: ProductNames & { quantity: number; pricePerUnitCents: number }; secret: null };
  offer_accepted: { params: Sold & { pickupAt: string }; secret: null };
  offer_refused: { params: Asked; secret: null };
  /** harvestFrom is the first day of the harvest. */
  confirm_harvest: { params: ProductNames & { quantity: number; harvestFrom: string }; secret: null };
  harvest_hidden: { params: ProductNames & { quantity: number; harvestFrom: string }; secret: null };
  harvest_not_confirmed: { params: Sold & { pickupAt: string }; secret: null };
  how_was_pickup_farmer: { params: Sold; secret: null };
  how_was_pickup_buyer: { params: Sold; secret: null };
  /** Empty answerBy: nobody said how the pickup went, and support takes it. */
  problem_reported: { params: Sold & { answerBy: string | null }; secret: null };
  /** Empty appealUntil: it is final. */
  dispute_decided: { params: { reference: string; farmerCents: number; buyerCents: number; appealUntil: string | null }; secret: null };
  dispute_appealed: { params: { reference: string }; secret: null };
  strike_given: { params: { rule: string; consequence: Consequence; until: string | null }; secret: null };
  strike_removed: { params: { rule: string }; secret: null };
  strike_upheld: { params: { rule: string }; secret: null };
  listing_hidden: { params: ProductNames; secret: null };
  /** phone is that of our support, and not secret. */
  farmer_registered: { params: { phone: string }; secret: null };
}
/** What a buyer asked for. */
type Asked = ProductNames & { quantity: number; county: string; neededBy: string };
/** What a farmer sold, and in which order. */
type Sold = ProductNames & { reference: string; quantity: number };
export type Template = keyof Messages;

type Writer<Name extends Template> = (
  values: Messages[Name]['params'] & (Messages[Name]['secret'] extends null ? unknown : Messages[Name]['secret']),
) => string;

const CONSEQUENCE: Record<Language, Record<Consequence, string>> = {
  en: {
    warning: 'This is a warning', limited: 'You cannot list or order', strike: 'You have a strike, and come later in search',
    suspended: 'Your account is suspended', banned: 'Your account is closed for good',
  },
  sw: {
    warning: 'Hili ni onyo', limited: 'Huwezi kuuza au kuagiza kipya', strike: 'Utaonekana chini kwenye utafutaji',
    suspended: 'Akaunti yako imesimamishwa', banned: 'Akaunti yako imefungwa kabisa',
  },
};

// Under 160 plain characters, so each is one SMS. A code comes with a reminder not to share it (rule G7).
export const templates: { [Name in Template]: Record<Language, Writer<Name>> } = {
  sign_in_code: {
    en: ({ code, minutes }) =>
      `Mavuno: your code is ${code}. It works for ${minutes} minutes. Never tell it to anyone, even someone who says they are from Mavuno.`,
    sw: ({ code, minutes }) =>
      `Mavuno: nambari yako ni ${code}. Itatumika kwa dakika ${minutes}. Usimwambie mtu yeyote, hata akisema anatoka Mavuno.`,
  },
  suggestion_approved: {
    en: ({ name }) => `Mavuno: thank you. Your suggestion "${name}" is now on our list of products.`,
    sw: ({ name }) => `Mavuno: asante. Pendekezo lako "${name}" sasa liko kwenye orodha yetu ya mazao.`,
  },
  suggestion_merged: {
    en: ({ name, nameEn }) => `Mavuno: thank you. "${name}" is on our list already, as "${nameEn}".`,
    sw: ({ name, nameSw }) => `Mavuno: asante. "${name}" tayari iko kwenye orodha yetu, kama "${nameSw}".`,
  },
  suggestion_declined: {
    en: ({ name }) => `Mavuno: we cannot add "${name}" for now. Sign in to Mavuno to see why.`,
    sw: ({ name }) => `Mavuno: hatuwezi kuongeza "${name}" kwa sasa. Ingia Mavuno uone sababu.`,
  },
  product_opened: {
    en: ({ nameEn }) => `Mavuno: you asked us to tell you. ${nameEn} can now be sold and bought on Mavuno.`,
    sw: ({ nameSw }) => `Mavuno: ulituomba tukujulishe. ${nameSw} sasa inaweza kuuzwa na kununuliwa Mavuno.`,
  },
  lot_offered: {
    en: ({ reference, quantity, nameEn, pickupAt, respondBy }) =>
      `Mavuno: a buyer wants ${quantity} x ${nameEn}, pickup ${clockInKenya(pickupAt, 'en')}. Order ${reference}. Answer on Mavuno by ${clockInKenya(respondBy, 'en')}.`,
    sw: ({ reference, quantity, nameSw, pickupAt, respondBy }) =>
      `Mavuno: mnunuzi anataka ${quantity} x ${nameSw}, kuchukua ${clockInKenya(pickupAt, 'sw')}. Oda ${reference}. Jibu Mavuno kabla ya ${clockInKenya(respondBy, 'sw')}.`,
  },
  order_to_pay: {
    en: ({ reference, farmers, asked, cents, dueAt }) =>
      `Mavuno: ${farmers} of ${asked} farmers accepted order ${reference}. Pay ${formatCents(cents)} on Mavuno by ${clockInKenya(dueAt, 'en')} to keep it.`,
    sw: ({ reference, farmers, asked, cents, dueAt }) =>
      `Mavuno: wakulima ${farmers} kati ya ${asked} wamekubali oda ${reference}. Lipa ${formatCents(cents)} kwenye Mavuno kabla ya ${clockInKenya(dueAt, 'sw')}.`,
  },
  order_refused: {
    en: ({ reference }) => `Mavuno: no farmer could take order ${reference}. You have paid nothing. Look on Mavuno for other harvests.`,
    sw: ({ reference }) => `Mavuno: hakuna mkulima aliyekubali oda ${reference}. Hujalipa chochote. Tafuta mavuno mengine kwenye Mavuno.`,
  },
  order_not_paid: {
    en: ({ reference }) => `Mavuno: order ${reference} has ended, because it was not paid in time. If you did pay, we will sort it out or send it back.`,
    sw: ({ reference }) => `Mavuno: oda ${reference} imeisha kwa sababu haikulipwa kwa wakati. Kama ulilipa, tutashughulikia au kukurudishia.`,
  },
  hold_ended: {
    en: ({ reference, quantity, nameEn }) => `Mavuno: the buyer did not go on with order ${reference}. Your ${quantity} x ${nameEn} can be booked by others again.`,
    sw: ({ reference, quantity, nameSw }) => `Mavuno: mnunuzi hakuendelea na oda ${reference}. ${quantity} x ${nameSw} zako zinaweza kuagizwa na wengine tena.`,
  },
  lot_booked_farmer: {
    en: ({ reference, quantity, nameEn, pickupAt, balanceCents, name, phone }) =>
      `Mavuno ${reference}: ${name}, ${phone}, collects ${quantity} x ${nameEn} on ${clockInKenya(pickupAt, 'en')} and pays you ${formatCents(balanceCents)}. Then ask for the code.`,
    sw: ({ reference, quantity, nameSw, pickupAt, balanceCents, name, phone }) =>
      `Mavuno ${reference}: ${name}, ${phone}, atachukua ${quantity} x ${nameSw} tarehe ${clockInKenya(pickupAt, 'sw')} na kukulipa ${formatCents(balanceCents)}. Kisha omba nambari.`,
  },
  lot_booked_buyer: {
    en: ({ reference, quantity, nameEn, ward, pickupAt, balanceCents, name, phone, code }) =>
      `Mavuno ${reference}: ${quantity} x ${nameEn} from ${name}, ${phone}, ${ward}, ${clockInKenya(pickupAt, 'en')}. Check it, pay ${formatCents(balanceCents)}, then give code ${code}. Never tell the code by phone.`,
    sw: ({ reference, quantity, nameSw, ward, pickupAt, balanceCents, name, phone, code }) =>
      `Mavuno ${reference}: ${quantity} x ${nameSw} kwa ${name}, ${phone}, ${ward}, ${clockInKenya(pickupAt, 'sw')}. Kagua, lipa ${formatCents(balanceCents)}, kisha toa nambari ${code}. Usiitaje kwa simu.`,
  },
  payment_late: {
    en: ({ reference, cents }) => `Mavuno: your ${formatCents(cents)} for order ${reference} came too late, and the produce is gone. We are sending all of it back.`,
    sw: ({ reference, cents }) => `Mavuno: ${formatCents(cents)} zako za oda ${reference} zilichelewa, na mazao yameshachukuliwa. Tunakurudishia zote.`,
  },
  money_returned: {
    en: ({ reference, cents }) => `Mavuno: we have sent ${formatCents(cents)} back to your M-Pesa for order ${reference}.`,
    sw: ({ reference, cents }) => `Mavuno: tumekurudishia ${formatCents(cents)} kwenye M-Pesa yako kwa oda ${reference}.`,
  },
  payout_sent: {
    en: ({ reference, quantity, nameEn, cents }) => `Mavuno: we have sent you ${formatCents(cents)} by M-Pesa, the deposit for ${quantity} x ${nameEn} in order ${reference}.`,
    sw: ({ reference, quantity, nameSw, cents }) => `Mavuno: tumekutumia ${formatCents(cents)} kwa M-Pesa, amana ya ${quantity} x ${nameSw} ya oda ${reference}.`,
  },
  lot_completed: {
    en: ({ reference, quantity, nameEn }) => `Mavuno ${reference}: the farmer entered your code. You have collected ${quantity} x ${nameEn}.`,
    sw: ({ reference, quantity, nameSw }) => `Mavuno ${reference}: mkulima ameweka nambari yako. Umechukua ${quantity} x ${nameSw}.`,
  },
  buyer_cancelled: {
    en: ({ reference, quantity, nameEn, depositCents }) =>
      `Mavuno ${reference}: the buyer cancelled ${quantity} x ${nameEn}. Others can book it again.${depositCents ? ` It was late, so you get the deposit of ${formatCents(depositCents)}.` : ''}`,
    sw: ({ reference, quantity, nameSw, depositCents }) =>
      `Mavuno ${reference}: mnunuzi ameghairi ${quantity} x ${nameSw}. Wengine wanaweza kuagiza.${depositCents ? ` Amechelewa, hivyo unapata amana ya ${formatCents(depositCents)}.` : ''}`,
  },
  farmer_cancelled: {
    en: ({ reference, quantity, nameEn, cents }) =>
      `Mavuno ${reference}: the farmer cannot deliver ${quantity} x ${nameEn}. Do not travel. We are sending back your ${formatCents(cents)}.`,
    sw: ({ reference, quantity, nameSw, cents }) =>
      `Mavuno ${reference}: mkulima hawezi kutoa ${quantity} x ${nameSw}. Usisafiri. Tunakurudishia ${formatCents(cents)} zako.`,
  },
  lot_reduced: {
    en: ({ reference, quantity, before, nameEn, cents }) =>
      `Mavuno ${reference}: the harvest is smaller. You get ${quantity} x ${nameEn}, not ${before}. We are sending back ${formatCents(cents)}.`,
    sw: ({ reference, quantity, before, nameSw, cents }) =>
      `Mavuno ${reference}: mavuno ni machache. Utapata ${quantity} x ${nameSw}, si ${before}. Tunakurudishia ${formatCents(cents)}.`,
  },
  pickup_changed: {
    en: ({ reference, quantity, nameEn, pickupAt }) => `Mavuno ${reference}: the buyer will now collect ${quantity} x ${nameEn} on ${clockInKenya(pickupAt, 'en')}. Call them if that does not suit you.`,
    sw: ({ reference, quantity, nameSw, pickupAt }) => `Mavuno ${reference}: mnunuzi sasa atachukua ${quantity} x ${nameSw} tarehe ${clockInKenya(pickupAt, 'sw')}. Mpigie kama haikufai.`,
  },
  request_posted: {
    en: ({ quantity, nameEn, county, neededBy }) => `Mavuno: a buyer in ${county} needs ${quantity} x ${nameEn} by ${dayInKenya(neededBy, 'en')}. To offer yours, open "Requests near me" on Mavuno.`,
    sw: ({ quantity, nameSw, county, neededBy }) => `Mavuno: mnunuzi wa ${county} anahitaji ${quantity} x ${nameSw} kufikia ${dayInKenya(neededBy, 'sw')}. Kutoa yako, fungua "Maombi karibu nami".`,
  },
  offer_made: {
    en: ({ quantity, nameEn, pricePerUnitCents }) => `Mavuno: a farmer offers you ${quantity} x ${nameEn} at ${formatCents(pricePerUnitCents)} each. See "My requests" on Mavuno.`,
    sw: ({ quantity, nameSw, pricePerUnitCents }) => `Mavuno: mkulima anakupa ${quantity} x ${nameSw} kwa ${formatCents(pricePerUnitCents)} kila moja. Ona "Maombi yangu" kwenye Mavuno.`,
  },
  offer_accepted: {
    en: ({ reference, quantity, nameEn, pickupAt }) => `Mavuno ${reference}: the buyer takes your ${quantity} x ${nameEn}, pickup ${clockInKenya(pickupAt, 'en')}. Keep it: we will tell you when the deposit is paid.`,
    sw: ({ reference, quantity, nameSw, pickupAt }) => `Mavuno ${reference}: mnunuzi amekubali ${quantity} x ${nameSw} zako, kuchukua ${clockInKenya(pickupAt, 'sw')}. Ziweke: tutakujulisha amana ikilipwa.`,
  },
  offer_refused: {
    en: ({ quantity, nameEn, county }) => `Mavuno: the request for ${quantity} x ${nameEn} in ${county} has ended, and your offer was not taken. You can sell yours to others.`,
    sw: ({ quantity, nameSw, county }) => `Mavuno: ombi la ${quantity} x ${nameSw}, ${county}, limeisha na toleo lako halikuchukuliwa. Unaweza kuwauzia wengine.`,
  },
  confirm_harvest: {
    en: ({ quantity, nameEn, harvestFrom }) => `Mavuno: will your ${quantity} x ${nameEn} be ready on ${dayInKenya(harvestFrom, 'en')}? Confirm the day and quantity on Mavuno. Until you do, buyers cannot book all of it.`,
    sw: ({ quantity, nameSw, harvestFrom }) => `Mavuno: je, ${quantity} x ${nameSw} zako zitakuwa tayari ${dayInKenya(harvestFrom, 'sw')}? Thibitisha siku na kiasi kwenye Mavuno, ili wanunuzi waagize zote.`,
  },
  harvest_hidden: {
    en: ({ quantity, nameEn, harvestFrom }) => `Mavuno: you did not confirm your ${quantity} x ${nameEn} for ${dayInKenya(harvestFrom, 'en')}, so new buyers cannot see it. Confirm it on Mavuno to show it again.`,
    sw: ({ quantity, nameSw, harvestFrom }) => `Mavuno: hukuthibitisha ${quantity} x ${nameSw} za ${dayInKenya(harvestFrom, 'sw')}, hivyo wanunuzi wapya hawazioni. Thibitisha kwenye Mavuno zionekane tena.`,
  },
  harvest_not_confirmed: {
    en: ({ reference, quantity, nameEn, pickupAt }) => `Mavuno ${reference}: the farmer has not confirmed your ${quantity} x ${nameEn} for ${clockInKenya(pickupAt, 'en')} yet. Ask before you travel. The number is in your order.`,
    sw: ({ reference, quantity, nameSw, pickupAt }) => `Mavuno ${reference}: mkulima bado hajathibitisha ${quantity} x ${nameSw} zako za ${clockInKenya(pickupAt, 'sw')}. Uliza kabla ya kusafiri. Nambari iko kwenye oda yako.`,
  },
  how_was_pickup_farmer: {
    en: ({ reference, quantity, nameEn }) => `Mavuno ${reference}: did the buyer collect ${quantity} x ${nameEn}? Enter the buyer's code to be paid, or report a problem within 48 hours.`,
    sw: ({ reference, quantity, nameSw }) => `Mavuno ${reference}: je, mnunuzi alichukua ${quantity} x ${nameSw}? Weka nambari yake ulipwe, au ripoti tatizo ndani ya saa 48.`,
  },
  how_was_pickup_buyer: {
    en: ({ reference, quantity, nameEn }) => `Mavuno ${reference}: did you collect ${quantity} x ${nameEn}? Give the farmer your code, or report a problem within 48 hours.`,
    sw: ({ reference, quantity, nameSw }) => `Mavuno ${reference}: je, ulichukua ${quantity} x ${nameSw}? Mpe mkulima nambari yako, au ripoti tatizo ndani ya saa 48.`,
  },
  problem_reported: {
    en: ({ reference, answerBy }) => answerBy
      ? `Mavuno ${reference}: a problem was reported. The deposit is on hold. Give your side on Mavuno by ${clockInKenya(answerBy, 'en')}.`
      : `Mavuno ${reference}: nobody told us how the pickup went. The deposit is on hold, and our support will decide.`,
    sw: ({ reference, answerBy }) => answerBy
      ? `Mavuno ${reference}: tatizo limeripotiwa. Amana imezuiwa. Toa maelezo yako kwenye Mavuno kufikia ${clockInKenya(answerBy, 'sw')}.`
      : `Mavuno ${reference}: hakuna aliyetuambia jinsi uchukuaji ulivyokwenda. Amana imezuiwa, na wahudumu wetu wataamua.`,
  },
  dispute_decided: {
    en: ({ reference, farmerCents, buyerCents, appealUntil }) =>
      `Mavuno ${reference}: decided. Farmer gets ${formatCents(farmerCents)}, buyer gets back ${formatCents(buyerCents)}. ${appealUntil ? `Not fair? Appeal by ${clockInKenya(appealUntil, 'en')}.` : 'This is final.'}`,
    sw: ({ reference, farmerCents, buyerCents, appealUntil }) =>
      `Mavuno ${reference}: uamuzi: mkulima ${formatCents(farmerCents)}, mnunuzi arudishiwe ${formatCents(buyerCents)}. ${appealUntil ? `Hukubali? Kata rufaa kufikia ${clockInKenya(appealUntil, 'sw')}.` : 'Ni wa mwisho.'}`,
  },
  dispute_appealed: {
    en: ({ reference }) => `Mavuno ${reference}: the other side has appealed. Someone else at Mavuno will look at it again. The deposit stays on hold.`,
    sw: ({ reference }) => `Mavuno ${reference}: upande wa pili umekata rufaa. Mhudumu mwingine wa Mavuno ataangalia upya. Amana bado imezuiwa.`,
  },
  strike_given: {
    en: ({ rule, consequence, until }) =>
      `Mavuno: you broke rule ${rule}. ${CONSEQUENCE.en[consequence]}${until ? ` until ${clockInKenya(until, 'en')}` : ''}. See why, or appeal, under "My standing" on Mavuno.`,
    sw: ({ rule, consequence, until }) =>
      `Mavuno: umevunja kanuni ${rule}. ${CONSEQUENCE.sw[consequence]}${until ? ` hadi ${clockInKenya(until, 'sw')}` : ''}. Ona sababu au kata rufaa: "Hali yangu", Mavuno.`,
  },
  strike_removed: {
    en: ({ rule }) => `Mavuno: we looked again, and took back what we said about rule ${rule}. It no longer counts against you.`,
    sw: ({ rule }) => `Mavuno: tumeangalia upya na kufuta tulichosema kuhusu kanuni ${rule}. Hakihesabiwi tena dhidi yako.`,
  },
  strike_upheld: {
    en: ({ rule }) => `Mavuno: someone else looked at your appeal about rule ${rule}. The decision stays. See why under "My standing" on Mavuno.`,
    sw: ({ rule }) => `Mavuno: mhudumu mwingine ameangalia rufaa yako kuhusu kanuni ${rule}. Uamuzi haubadiliki. Ona sababu: "Hali yangu", Mavuno.`,
  },
  farmer_registered: {
    en: ({ phone }) => `Mavuno: our agent has signed you up. It is free, and so is checking your farm. Never pay an agent. If one asks for money, call ${phone}.`,
    sw: ({ phone }) => `Mavuno: wakala wetu amekusajili. Ni bure, na kukaguliwa shamba pia ni bure. Usimlipe wakala. Akiomba pesa, piga ${phone}.`,
  },
  listing_hidden: {
    en: ({ nameEn }) => `Mavuno: someone reported that your ${nameEn} may not be safe to eat. New buyers cannot see it until we have looked into it.`,
    sw: ({ nameSw }) => `Mavuno: mtu ameripoti kwamba ${nameSw} yako huenda si salama kuliwa. Wanunuzi wapya hawataiona hadi tuchunguze.`,
  },
};
