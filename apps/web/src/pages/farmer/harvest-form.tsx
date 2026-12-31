import {
  formatCents,
  MAX_QUANTITY,
  parseShillings,
  saveListingSchema,
  wrongAnswers,
  type Answers,
  type Farm,
  type MyListing,
  type Product,
  type Question,
} from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, farmsQuery, listingsQuery, productsQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle } from '../../parts/form.tsx';
import { useByName, useName, useWords } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { foundByApi, foundHere, type Problems } from '../../parts/problems.ts';
import { Choices, StepPage } from '../../parts/steps.tsx';
import { NotFound } from '../not-found.tsx';

/** What has been typed so far. Text stays text until it is checked. */
interface Typed {
  farmId: string | null;
  /** Products that share an item in the menu are chosen in two steps. */
  menuItem: string | null;
  productId: number | null;
  varietyId: number | null;
  varietyNote: string;
  unitId: number | null;
  kilos: string;
  quantity: string;
  price: string;
  answers: Record<string, string>;
  harvestFrom: string;
  harvestTo: string;
  lastPickupDate: string;
  notes: string;
}

const menuItemOf = (product: Product) => product.menuGroup ?? product.slug;

function startWith(listing: MyListing | undefined, farms: Farm[], products: Product[]): Typed {
  const product = products.find((one) => one.id === listing?.productId);
  return {
    // One farm needs no question.
    farmId: listing?.farmId ?? (farms.length === 1 ? (farms[0]?.id ?? null) : null),
    menuItem: product ? menuItemOf(product) : null,
    productId: listing?.productId ?? null,
    varietyId: listing?.varietyId ?? null,
    varietyNote: listing?.varietyNote ?? '',
    unitId: listing?.unitId ?? null,
    kilos: listing ? String(listing.unitGrams / 1000) : '',
    quantity: listing ? String(listing.quantityEstimated) : '',
    price: listing ? formatCents(listing.pricePerUnitCents).slice(4) : '',
    answers: Object.fromEntries(Object.entries(listing?.answers ?? {}).map(([key, value]) => [key, String(value)])),
    harvestFrom: listing?.harvestFrom ?? '',
    harvestTo: listing?.harvestTo ?? '',
    lastPickupDate: listing?.lastPickupDate ?? '',
    notes: listing?.notes ?? '',
  };
}

const wholeNumber = (text: string): number | null => (/^\d{1,9}$/.test(text.replaceAll(',', '').trim()) ? Number(text.replaceAll(',', '')) : null);
const toGrams = (kilos: string): number | null => {
  const typed = kilos.trim().replace(',', '.');
  return /^\d{1,4}(\.\d{1,3})?$/.test(typed) ? Math.round(Number(typed) * 1000) || null : null;
};

function toAnswers(questions: Question[], typed: Record<string, string>): Answers {
  const given = questions.flatMap((question): [string, string | number][] => {
    const text = typed[question.key]?.trim();
    if (!text) return [];
    return [[question.key, question.type === 'number' ? Number(text.replace(',', '.')) : text]];
  });
  return Object.fromEntries(given);
}

/** Lists a harvest, or changes the listing in the address. */
export function EditHarvest() {
  const { t } = useTranslation();
  const { id } = useParams();
  const farms = useQuery(farmsQuery);
  const products = useQuery(productsQuery);
  const listings = useQuery(listingsQuery);
  const error = farms.error ?? products.error ?? listings.error;
  if (error) return <Page title={t('harvest.add')}><Failure error={error} /></Page>;
  if (!farms.data || !products.data || !listings.data) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;

  const listing = listings.data.find((one) => one.id === id);
  if (id && (!listing || (listing.status !== 'draft' && listing.status !== 'active'))) return <NotFound />;
  if (farms.data.length === 0) {
    return (
      <Page title={t('harvest.add')}>
        <p>{t('farm.none')}</p>
        <Link to="/farms/new" className="mt-6 inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
          {t('farm.add')}
        </Link>
      </Page>
    );
  }
  return <Questions listing={listing} farms={farms.data} products={products.data} />;
}

interface Step {
  /** The name of the field that this step fills, as the API calls it. */
  key: string;
  also?: string[];
  title: string;
  /** Why the answer will not do, or undefined. */
  check: () => string | undefined;
  body: (error: string | undefined) => ReactNode;
}

function Questions({ listing, farms, products }: { listing: MyListing | undefined; farms: Farm[]; products: Product[] }) {
  const { t } = useTranslation();
  const name = useName();
  const byName = useByName();
  const words = useWords();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [typed, setTyped] = useState(() => startWith(listing, farms, products));
  const [problem, setProblem] = useState<{ step: string; text: string } | null>(null);
  const set = (change: Partial<Typed>) => setTyped((before) => ({ ...before, ...change }));

  const product = products.find((one) => one.id === typed.productId);
  const variety = product?.varieties.find((one) => one.id === typed.varietyId);
  const unit = product?.units.find((one) => one.id === typed.unitId);
  const unitName = unit ? name(unit) : listing ? name(listing.names.unit) : '';
  // Buyers have seen what an active listing sells, so only the rest can change.
  const isFixed = listing?.status === 'active';
  const inMenu = products.filter((one) => one.status === 'active');
  const sameItem = byName(inMenu.filter((one) => menuItemOf(one) === typed.menuItem));

  const chooseProduct = (chosen: Product) => {
    if (chosen.id === typed.productId) return;
    set({ productId: chosen.id, varietyId: null, varietyNote: '', unitId: null, kilos: '', answers: {} });
  };
  const input = (field: 'quantity' | 'price' | 'kilos' | 'varietyNote' | 'notes' | 'harvestFrom' | 'harvestTo' | 'lastPickupDate') => ({
    name: field,
    value: typed[field],
    onChange: (event: { target: { value: string } }) => set({ [field]: event.target.value }),
    className: inputStyle,
  });

  const steps: Step[] = [];
  if (!isFixed) {
    if (farms.length > 1) {
      steps.push({
        key: 'farmId',
        title: t('harvest.whichFarm'),
        check: () => (typed.farmId ? undefined : t('fields.choose')),
        body: (error) => (
          <Choices
            legend={t('harvest.whichFarm')}
            options={farms.map((farm) => ({ value: farm.id, text: farm.name ?? t('farm.unnamed', farm.place), note: farm.place.ward }))}
            value={typed.farmId}
            error={error}
            onChange={(farmId) => set({ farmId })}
          />
        ),
      });
    }
    steps.push({
      key: 'menuItem',
      title: t('harvest.whichProduct'),
      check: () => (typed.menuItem ? undefined : t('fields.choose')),
      body: (error) => {
        const first = byName(inMenu).filter((one, index, all) => all.findIndex((other) => menuItemOf(other) === menuItemOf(one)) === index);
        return (
          <>
            <Choices
              legend={t('harvest.whichProduct')}
              options={first.map((one) => ({
                value: menuItemOf(one),
                // "Maize, dry" and "Maize, green" are "Maize" here.
                text: one.menuGroup === 'maize' ? t('harvest.maize') : name(one),
              }))}
              value={typed.menuItem}
              error={error}
              onChange={(menuItem) => {
                set({ menuItem });
                const [only, another] = inMenu.filter((one) => menuItemOf(one) === menuItem);
                if (only && !another) chooseProduct(only);
                else if (!product || menuItemOf(product) !== menuItem) set({ productId: null });
              }}
            />
            <p className="mt-4">
              <Link to="/products" className="font-semibold text-leaf underline underline-offset-4">
                {t('harvest.notHere')}
              </Link>
            </p>
          </>
        );
      },
    });
    if (sameItem.length > 1) {
      steps.push({
        key: 'productId',
        title: t('harvest.whichKind'),
        check: () => (product ? undefined : t('fields.choose')),
        body: (error) => (
          <Choices
            legend={t('harvest.whichKind')}
            options={sameItem.map((one) => ({ value: one.id, text: name(one) }))}
            value={typed.productId}
            error={error}
            onChange={(id) => {
              const chosen = sameItem.find((one) => one.id === id);
              if (chosen) chooseProduct(chosen);
            }}
          />
        ),
      });
    }
    if (product?.varieties.length) {
      steps.push({
        key: 'varietyId',
        also: ['varietyNote'],
        title: t('harvest.whichVariety'),
        check: () => {
          if (!variety) return t('fields.choose');
          return variety.needsNote && !typed.varietyNote.trim() ? t('harvest.varietyNoteNeeded') : undefined;
        },
        body: (error) => (
          <>
            <Choices
              legend={t('harvest.whichVariety')}
              options={product.varieties.map((one) => ({ value: one.id, text: name(one) }))}
              value={typed.varietyId}
              error={variety ? undefined : error}
              onChange={(varietyId) => set({ varietyId })}
            />
            {variety?.needsNote && (
              <Field label={t('harvest.varietyNote')} error={error}>
                {(props) => <input {...props} {...input('varietyNote')} maxLength={60} />}
              </Field>
            )}
          </>
        ),
      });
    }
    steps.push({
      key: 'unitId',
      also: ['unitGrams'],
      title: t('harvest.whichUnit'),
      check: () => {
        if (!unit) return t('fields.choose');
        return unit.grams === null && toGrams(typed.kilos) === null ? t('harvest.kilosNeeded') : undefined;
      },
      body: (error) => (
        <>
          <Choices
            legend={t('harvest.whichUnit')}
            options={(product?.units ?? []).map((one) => ({ value: one.id, text: name(one) }))}
            value={typed.unitId}
            error={unit ? undefined : error}
            onChange={(unitId) => set({ unitId, kilos: '' })}
          />
          {unit?.grams === null && (
            <Field label={t('harvest.kilos', { unit: name(unit) })} hint={t('harvest.kilosHint')} error={error}>
              {(props) => <input {...props} {...input('kilos')} inputMode="decimal" />}
            </Field>
          )}
        </>
      ),
    });
  }

  const quantity = wholeNumber(typed.quantity);
  const price = parseShillings(typed.price);
  steps.push(
    {
      key: 'quantity',
      title: t('harvest.howMany'),
      check: () => (quantity && quantity <= MAX_QUANTITY ? undefined : t('harvest.quantityNeeded')),
      body: (error) => (
        <Field label={t('harvest.quantity', { unit: unitName })} hint={t('harvest.quantityHint')} error={error}>
          {(props) => <input {...props} {...input('quantity')} inputMode="numeric" />}
        </Field>
      ),
    },
    {
      key: 'pricePerUnitCents',
      title: t('harvest.whatPrice'),
      check: () => (price ? undefined : t('harvest.priceNeeded')),
      body: (error) => (
        <>
          <Field label={t('harvest.price', { unit: unitName })} hint={t('harvest.priceHint')} error={error}>
            {(props) => <input {...props} {...input('price')} inputMode="decimal" />}
          </Field>
          {quantity && price ? <p className="mt-4">{t('harvest.total', { total: formatCents(quantity * price) })}</p> : null}
        </>
      ),
    },
    ...(product?.questions ?? []).map((question): Step => {
      const text = words(question);
      const value = typed.answers[question.key] ?? '';
      const answer = (next: string) => set({ answers: { ...typed.answers, [question.key]: next } });
      return {
        key: `answers.${question.key}`,
        title: text,
        check: () =>
          wrongAnswers([question], toAnswers([question], typed.answers)).length
            ? t(question.type === 'number' ? 'fields.number' : 'fields.choose')
            : undefined,
        body: (error) =>
          question.type === 'choice' ? (
            <Choices
              legend={text}
              options={question.options.map((option) => ({ value: option.value, text: words(option) }))}
              value={value}
              error={error}
              onChange={answer}
            />
          ) : (
            <Field label={t(question.type === 'date' ? 'harvest.date' : 'harvest.number')} optional={!question.required} error={error}>
              {(props) => (
                <input
                  {...props}
                  type={question.type === 'date' ? 'date' : 'text'}
                  inputMode={question.type === 'date' ? undefined : 'decimal'}
                  value={value}
                  onChange={(event) => answer(event.target.value)}
                  className={inputStyle}
                />
              )}
            </Field>
          ),
      };
    }),
    {
      key: 'harvestFrom',
      also: ['harvestTo'],
      title: t('harvest.when'),
      check: () => {
        if (!typed.harvestFrom || !typed.harvestTo) return t('harvest.datesNeeded');
        return typed.harvestTo < typed.harvestFrom ? t('harvest.datesOrder') : undefined;
      },
      body: (error) => (
        <>
          <Field label={t('harvest.from')} hint={t('harvest.fromHint')} error={typed.harvestFrom ? undefined : error}>
            {(props) => <input {...props} {...input('harvestFrom')} type="date" />}
          </Field>
          <Field label={t('harvest.to')} error={typed.harvestFrom ? error : undefined}>
            {(props) => <input {...props} {...input('harvestTo')} type="date" min={typed.harvestFrom} />}
          </Field>
        </>
      ),
    },
    {
      key: 'lastPickupDate',
      title: t('harvest.lastPickup'),
      check: () => (typed.lastPickupDate && typed.lastPickupDate >= typed.harvestFrom ? undefined : t('harvest.pickupNeeded')),
      body: (error) => (
        <Field label={t('harvest.lastDay')} hint={t('harvest.lastDayHint')} error={error}>
          {(props) => <input {...props} {...input('lastPickupDate')} type="date" min={typed.harvestFrom} />}
        </Field>
      ),
    },
    {
      key: 'notes',
      title: t('harvest.notes'),
      check: () => undefined,
      body: (error) => (
        <Field label={t('harvest.notesLabel')} hint={t('harvest.notesHint')} optional error={error}>
          {(props) => <textarea {...props} {...input('notes')} rows={3} maxLength={300} />}
        </Field>
      ),
    },
  );

  const save = useMutation({
    mutationFn: async (body: Parameters<typeof api.addListing>[0]) => {
      if (!listing) return (await api.addListing(body)).id;
      await api.changeListing(listing.id, body);
      return listing.id;
    },
    onSuccess: async (id) => {
      await queries.invalidateQueries({ queryKey: listingsQuery.queryKey });
      // In place of the questions, so that "back" does not list the harvest twice.
      await navigate(`/harvests/${id}`, { replace: true });
    },
    onError: (error) => showProblems(foundByApi(error)),
  });

  // The step is in the address, so that the phone's own "back" goes one question back. After a reload
  // nothing is typed any more, so never go further than the first question without an answer.
  const asked = Math.max(0, steps.findIndex((step) => step.key === params.get('q')));
  const unanswered = steps.findIndex((step) => step.check() !== undefined);
  const at = unanswered === -1 ? asked : Math.min(asked, unanswered);
  const step = steps[at];
  if (!step) return null;
  const goTo = (index: number) => setParams({ q: steps[index]?.key ?? '' });

  function showProblems(problems: Problems) {
    for (const [index, { key, also = [], check }] of steps.entries()) {
      const field = [key, ...also].find((one) => problems.has(one) || problems.has(one.split('.')[0] ?? one));
      if (!field) continue;
      setProblem({ step: key, text: problems.get(field) === 'contact' ? t('fields.contact') : (check() ?? t('harvest.notAccepted')) });
      goTo(index);
      return;
    }
  }

  function next() {
    const text = step?.check();
    if (step && text) {
      setProblem({ step: step.key, text });
      const form = document.querySelector('form');
      if (form) focusFirstError(form);
      return;
    }
    setProblem(null);
    if (at < steps.length - 1) {
      goTo(at + 1);
      return;
    }
    const checked = saveListingSchema.safeParse({
      farmId: typed.farmId,
      productId: typed.productId,
      varietyId: typed.varietyId,
      varietyNote: typed.varietyNote,
      unitId: typed.unitId,
      unitGrams: toGrams(typed.kilos),
      pricePerUnitCents: price,
      quantity,
      harvestFrom: typed.harvestFrom,
      harvestTo: typed.harvestTo,
      lastPickupDate: typed.lastPickupDate,
      // Without the product, which may have closed, the answers stay as they were.
      answers: product ? toAnswers(product.questions, typed.answers) : (listing?.answers ?? {}),
      notes: typed.notes,
    });
    if (checked.success) save.mutate(checked.data);
    else showProblems(foundHere(checked.error));
  }

  return (
    <StepPage
      key={step.key}
      title={step.title}
      number={at + 1}
      count={steps.length}
      onBack={at > 0 ? () => goTo(at - 1) : undefined}
      onNext={next}
    >
      {step.body(problem?.step === step.key ? problem.text : undefined)}
      <Failure error={save.error} />
    </StepPage>
  );
}
