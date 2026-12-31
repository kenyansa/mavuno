import { dayInKenya, formatCents, hasContact, saveListingSchema, todayInKenya, type Product } from '@mavuno/shared';
import { Refusal } from '../../lib/errors.ts';
import { publishNew } from '../listings/index.ts';
import { addFarm, ownFarms } from '../places/index.ts';
import { readCount, readDay, readPrice } from './read-input.ts';
import { inWords, type Answers, type Next, type Screen, type Step, type Visit } from './screens.ts';

const chosen = ({ products, answers }: Visit): Product => {
  const product = products.find((one) => one.id === answers.productId);
  // It may have closed since the farmer began.
  if (!product) throw new Refusal(409, 'listing_not_open');
  return product;
};

/** The questions of the web that must be answered. The others can be added there. */
const openQuestion = (visit: Visit) => chosen(visit).questions.find((one) => one.required && visit.answers.asked?.[one.key] === undefined);

/** Saves an answer and moves on. The page belongs to the list that was just used. */
function save(visit: Visit, step: string, change: Answers): Next {
  const { page: _page, ...answers } = visit.answers;
  return { step, answers: { ...answers, ...change } };
}

const typed = (title: string, read: (text: string) => Next): Screen => ({ title, read });

function count(visit: Visit, title: string, next: string, field: 'quantity'): Screen {
  return typed(title, (text) => {
    const value = readCount(text);
    return value ? save(visit, next, { [field]: value }) : { problem: visit.t.wrongNumber };
  });
}

function day(visit: Visit, title: string, next: string, field: 'harvestFrom' | 'harvestTo' | 'lastPickupDate', earliest: string): Screen {
  return typed(title, (text) => {
    const value = readDay(text, todayInKenya());
    if (!value) return { problem: visit.t.wrongDay };
    return value < earliest ? { problem: visit.t.dayTooEarly } : save(visit, next, { [field]: value });
  });
}

const afterFarm = (product: Product) => (product.varieties.length ? 'list.variety' : 'list.unit');
const afterVariety = (visit: Visit, change: Answers): Next => save(visit, 'list.unit', change);

/** One question on each screen, in the same order as on the web. */
export const listSteps: Record<string, Step> = {
  'list.product': (visit) => ({
    title: visit.t.whichProduct,
    choices: visit.products.map((product) => ({
      text: visit.name(product),
      pick: async () => {
        const farms = await ownFarms(visit.db, visit.farmer.id);
        const answers = { productId: product.id, varietyId: null };
        return { step: farms.length > 1 ? 'list.farm' : afterFarm(product), answers };
      },
    })),
  }),
  'list.farm': async (visit) => ({
    title: visit.t.whichFarm,
    choices: (await ownFarms(visit.db, visit.farmer.id)).map((farm) => ({
      text: farm.name ?? farm.place.ward,
      pick: () => save(visit, afterFarm(chosen(visit)), { farmId: farm.id }),
    })),
  }),
  'list.variety': (visit) => ({
    title: visit.t.whichVariety,
    choices: chosen(visit).varieties.map((variety) => ({
      text: visit.name(variety),
      pick: () => (variety.needsNote ? save(visit, 'list.varietyNote', { varietyId: variety.id }) : afterVariety(visit, { varietyId: variety.id })),
    })),
  }),
  'list.varietyNote': (visit) =>
    // Rule G4, like every text that others will see.
    typed(visit.t.varietyNote, (text) =>
      text.length < 1 || text.length > 60 || hasContact(text) ? { problem: visit.t.wrongText } : afterVariety(visit, { varietyNote: text }),
    ),
  'list.unit': (visit) => ({
    title: visit.t.whichUnit,
    choices: chosen(visit).units.map((unit) => ({
      text: visit.name(unit),
      pick: () => save(visit, unit.grams === null ? 'list.kilos' : 'list.quantity', { unitId: unit.id }),
    })),
  }),
  'list.kilos': (visit) =>
    typed(visit.t.unitKilos, (text) => {
      const kilos = readCount(text);
      // One crate of a tonne is a slip of the finger.
      return kilos && kilos <= 1000 ? save(visit, 'list.quantity', { unitGrams: kilos * 1000 }) : { problem: visit.t.wrongNumber };
    }),
  'list.quantity': (visit) => count(visit, visit.t.quantity, 'list.price', 'quantity'),
  'list.price': (visit) =>
    typed(visit.t.price, (text) => {
      const priceCents = readPrice(text);
      return priceCents ? save(visit, 'list.harvestFrom', { priceCents }) : { problem: visit.t.wrongPrice };
    }),
  'list.harvestFrom': (visit) => day(visit, visit.t.harvestFrom, 'list.harvestTo', 'harvestFrom', ''),
  'list.harvestTo': (visit) => day(visit, visit.t.harvestTo, 'list.lastPickup', 'harvestTo', visit.answers.harvestFrom ?? ''),
  'list.lastPickup': (visit) => {
    const { harvestFrom = '' } = visit.answers;
    const today = todayInKenya();
    const next = openQuestion(visit) ? 'list.question' : 'list.review';
    return day(visit, visit.t.lastPickup, next, 'lastPickupDate', harvestFrom > today ? harvestFrom : today);
  },
  'list.question': (visit) => {
    const { farmer, answers, t } = visit;
    const question = openQuestion(visit);
    if (!question) return listReview(visit);
    const keep = (value: string | number): Next => {
      const asked = { ...answers.asked, [question.key]: value };
      const hasMore = openQuestion({ ...visit, answers: { ...answers, asked } });
      return save(visit, hasMore ? 'list.question' : 'list.review', { asked });
    };
    const title = question[farmer.language];
    switch (question.type) {
      case 'choice':
        return { title, choices: question.options.map((option) => ({ text: option[farmer.language], pick: () => keep(option.value) })) };
      case 'number':
        return typed(title, (text) => {
          const value = /^\d{1,6}([.,]\d{1,2})?$/.test(text) ? Number(text.replace(',', '.')) : Number.NaN;
          return value >= question.min && value <= question.max ? keep(value) : { problem: t.wrongAnswer(question.min, question.max) };
        });
      case 'date':
        return typed(title, (text) => {
          const value = readDay(text, todayInKenya());
          return value ? keep(value) : { problem: t.wrongDay };
        });
    }
  },
  'list.review': (visit) => listReview(visit),
};

function listReview(visit: Visit): Screen {
  const { db, farmer, answers, t } = visit;
  const product = chosen(visit);
  const unit = product.units.find((one) => one.id === answers.unitId);
  const { quantity, priceCents, harvestFrom, harvestTo, lastPickupDate, unitId } = answers;
  if (!unit || !quantity || !priceCents || !harvestFrom || !harvestTo || !lastPickupDate || !unitId) throw new Refusal(400, 'invalid_input');
  const short = (date: string) => dayInKenya(date, farmer.language);
  return {
    title: t.review(`${inWords(visit, quantity, { product, unit })}, ${formatCents(priceCents)}`, `${short(harvestFrom)} - ${short(harvestTo)}`),
    choices: [
      {
        text: t.reviewItems[0] ?? '',
        pick: async () => {
          const input = saveListingSchema.parse({
            farmId: answers.farmId ?? (await ownFarms(db, farmer.id))[0]?.id ?? (await addFarm(db, farmer.id, { name: null, wardId: farmer.wardId, pin: null })),
            productId: product.id, varietyId: answers.varietyId ?? null, varietyNote: answers.varietyNote ?? null, unitId,
            unitGrams: answers.unitGrams ?? null, pricePerUnitCents: priceCents, quantity,
            harvestFrom, harvestTo, lastPickupDate, answers: answers.asked ?? {}, notes: null,
          });
          await publishNew(db, farmer.id, input);
          return { end: t.published };
        },
      },
    ],
  };
}
