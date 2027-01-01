import { confirmHarvestSchema, formatCents, isWaitingToBeConfirmed, todayInKenya, type ConfirmHarvest, type MyListing } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { api, farmsQuery, listingsQuery } from '../../api.ts';
import { FactList, useAnswers, type Fact } from '../../parts/facts.tsx';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit, TextButton, typedIn } from '../../parts/form.tsx';
import { useDay, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';
import { NotFound } from '../not-found.tsx';
import { Photos } from './photos.tsx';

/** One harvest of the farmer's own: to check and publish, or to look after once buyers can see it. */
export function Harvest() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { data: listings, error } = useQuery(listingsQuery);
  if (error) return <Page title={t('harvest.list')}><Failure error={error} /></Page>;
  if (!listings) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  const listing = listings.find((one) => one.id === id);
  if (!listing) return <NotFound />;
  return <Details listing={listing} />;
}

const link = 'inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4';

function Details({ listing }: { listing: MyListing }) {
  const { t } = useTranslation();
  const name = useName();
  const isOpen = listing.status === 'draft' || listing.status === 'active';
  return (
    <Page title={name(listing.names.product)}>
      <p className="font-semibold">{t(`harvest.status.${listing.status}`)}</p>
      {listing.isHidden && <p className="mt-4 rounded-md border-2 border-alert bg-white px-4 py-3 font-semibold">{t('harvest.hidden')}</p>}
      {listing.status === 'draft' && <p>{t('harvest.checkFirst')}</p>}
      {listing.status === 'active' && isWaitingToBeConfirmed(listing, todayInKenya()) && (
        <p className="mt-4 rounded-md border-2 border-alert bg-white px-4 py-3 font-semibold">{t('harvest.waiting')}</p>
      )}
      <Facts listing={listing} />
      <Photos key={listing.id} listing={listing} canChange={isOpen} />
      {isOpen && (
        <Link to={`/harvests/${listing.id}/change`} className={link}>
          {t('harvest.change')}
        </Link>
      )}
      {listing.status === 'draft' && <Publish listing={listing} />}
      {listing.status === 'active' && (
        <>
          <Confirm listing={listing} />
          <Withdraw listing={listing} />
        </>
      )}
    </Page>
  );
}

function Facts({ listing }: { listing: MyListing }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const { data: farms } = useQuery(farmsQuery);
  const farm = farms?.find((one) => one.id === listing.farmId);
  const answers = useAnswers(listing.productId, listing.answers);
  const count = (quantity: number) => `${quantity.toLocaleString('en-KE')} × ${name(listing.names.unit)}`;

  const facts: Fact[] = [
    ...(listing.names.variety
      ? [[t('harvest.variety'), listing.varietyNote ?? name(listing.names.variety)] satisfies Fact]
      : []),
    [t('harvest.expected'), count(listing.quantityEstimated)],
    [
      t('harvest.canBook'),
      listing.harvestConfirmed ? count(listing.quantityBookable) : `${count(listing.quantityBookable)}. ${t('harvest.keptBack')}`,
    ],
    [t('harvest.weight'), `${listing.unitGrams / 1000} kg`],
    [t('harvest.pricePerUnit'), formatCents(listing.pricePerUnitCents)],
    ...answers,
    [t('harvest.when'), `${day(listing.harvestFrom)} – ${day(listing.harvestTo)}`],
    [t('harvest.lastDay'), day(listing.lastPickupDate)],
    ...(farm ? [[t('harvest.farm'), farm.name ?? t('farm.unnamed', farm.place)] satisfies Fact] : []),
    ...(listing.notes ? [[t('harvest.notes'), listing.notes] satisfies Fact] : []),
  ];
  return <FactList facts={facts} />;
}

/** Sends a change, then reads the listings again, also after a refusal: something else may have changed. */
function useChange<Input>(send: (input: Input) => Promise<unknown>) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSettled: () => queries.invalidateQueries({ queryKey: listingsQuery.queryKey }),
  });
}

function Publish({ listing }: { listing: MyListing }) {
  const { t } = useTranslation();
  const [missing, setMissing] = useState(false);
  const publish = useChange(() => api.publishListing(listing.id));
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const declared = typedIn(form, 'declared') === 'yes';
    setMissing(!declared);
    if (declared) publish.mutate();
    else focusFirstError(form);
  }
  return (
    <form onSubmit={submit} noValidate className="mt-6">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          name="declared"
          value="yes"
          aria-invalid={missing ? true : undefined}
          aria-describedby={missing ? 'declared-error' : undefined}
          className="mt-1 size-6 shrink-0 accent-leaf"
        />
        <span>{t('harvest.declare')}</span>
      </label>
      <FieldError id="declared-error" error={missing ? t('harvest.declareNeeded') : undefined} />
      <Failure error={publish.error} />
      <Submit busy={publish.isPending}>{t('harvest.publish')}</Submit>
    </form>
  );
}

function Confirm({ listing }: { listing: MyListing }) {
  const { t } = useTranslation();
  const day = useDay();
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const confirm = useChange((input: ConfirmHarvest) => api.confirmHarvest(listing.id, input));
  const heading = <h2 className="mt-10 text-xl font-bold">{t('harvest.confirmTitle')}</h2>;
  if (listing.harvestConfirmed) {
    return (
      <>
        {heading}
        <p role="status">{t('harvest.confirmed')}</p>
      </>
    );
  }
  if (todayInKenya() < listing.confirmFrom) {
    return (
      <>
        {heading}
        <p>{t('harvest.confirmLater', { day: day(listing.confirmFrom) })}</p>
      </>
    );
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = confirmHarvestSchema.safeParse({
      quantity: Number(typedIn(form, 'quantity').replaceAll(',', '')),
      harvestFrom: typedIn(form, 'harvestFrom'),
      harvestTo: typedIn(form, 'harvestTo'),
      lastPickupDate: typedIn(form, 'lastPickupDate'),
    });
    setProblems(foundHere(checked.error));
    if (checked.success) {
      confirm.mutate(checked.data, {
        onError: (error) => {
          setProblems(foundByApi(error));
          focusFirstError(form);
        },
      });
    } else focusFirstError(form);
  }
  const dates = [
    ['harvestFrom', t('harvest.from')],
    ['harvestTo', t('harvest.to')],
    ['lastPickupDate', t('harvest.lastDay')],
  ] as const;
  return (
    <>
      {heading}
      <p>{t('harvest.confirmIntro')}</p>
      <form onSubmit={submit} noValidate>
        <Field
          label={t('harvest.confirmQuantity')}
          error={problems.has('quantity') ? t('harvest.quantityNeeded') : undefined}
        >
          {(props) => (
            <input {...props} name="quantity" inputMode="numeric" defaultValue={listing.quantityEstimated} className={inputStyle} />
          )}
        </Field>
        {dates.map(([field, label]) => (
          <Field key={field} label={label} error={problems.has(field) ? t('harvest.datesOrder') : undefined}>
            {(props) => <input {...props} type="date" name={field} defaultValue={listing[field]} className={inputStyle} />}
          </Field>
        ))}
        <Failure error={confirm.error} />
        <Submit busy={confirm.isPending}>{t('harvest.confirm')}</Submit>
      </form>
    </>
  );
}

function Withdraw({ listing }: { listing: MyListing }) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState(false);
  const withdraw = useChange(() => api.withdrawListing(listing.id));
  return (
    <div className="mt-10 border-t border-line/40 pt-4">
      {asked ? (
        <div role="alert">
          <p className="font-semibold">{t('harvest.withdrawSure')}</p>
          <p className="flex flex-wrap gap-6">
            <TextButton onClick={() => withdraw.mutate()}>{t('harvest.withdrawYes')}</TextButton>
            <TextButton onClick={() => setAsked(false)}>{t('harvest.withdrawNo')}</TextButton>
          </p>
        </div>
      ) : (
        <TextButton onClick={() => setAsked(true)}>{t('harvest.withdraw')}</TextButton>
      )}
      <Failure error={withdraw.error} />
    </div>
  );
}
