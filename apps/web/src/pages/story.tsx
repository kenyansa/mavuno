import { DEMO_STEPS, type DemoPart, type DemoStep, type DemoStory } from '@mavuno/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, demoQuery } from '../api.ts';
import { Failure, TextButton } from '../parts/form.tsx';
import { Page } from '../parts/page.tsx';
import { currentLanguage } from '../text/index.ts';
import { NotFound } from './not-found.tsx';

const WHO: Record<DemoStep, DemoPart> = {
  publish: 'farmer', order: 'buyer', accept: 'farmer', pay: 'buyer', hand_over: 'farmer', report: 'buyer', decide: 'support',
};
const PARTS = ['farmer', 'buyer', 'support'] as const;
const CHAPTERS: { title: 'good' | 'bad'; steps: DemoStep[] }[] = [
  { title: 'good', steps: ['publish', 'order', 'accept', 'pay', 'hand_over'] },
  { title: 'bad', steps: ['report', 'decide'] },
];

function placeOf(step: DemoStep, story: DemoStory): string {
  const search = new URLSearchParams(Object.entries(story.search).map(([key, value]) => [key, String(value)]));
  return {
    publish: `/harvests/${story.harvestId}`,
    order: `/search/results?${search}`,
    accept: '/bookings',
    pay: `/orders/${story.orderId ?? ''}`,
    hand_over: '/bookings',
    report: `/problems/${story.problemLotId}`,
    decide: `/admin/disputes/${story.disputeId ?? ''}`,
  }[step];
}

const button =
  'mt-4 inline-flex min-h-12 cursor-pointer items-center rounded-md bg-leaf px-6 py-3 font-semibold text-white hover:bg-leaf-dark disabled:cursor-wait disabled:opacity-70';

/** The demo: one order from the first listing to the last code, and a second one that goes wrong. */
export function Story() {
  const { t } = useTranslation();
  // The farmers and M-Pesa do their part while the visitor looks at this page.
  const { data: demo, error, isFetchedAfterMount } = useQuery({ ...demoQuery, refetchOnMount: 'always', refetchInterval: 4000 });
  const start = useMutation({
    mutationFn: () => api.startDemo(currentLanguage()),
    // A new page, so that nothing of the last story stays.
    onSuccess: () => window.location.reload(),
  });
  const be = useMutation({
    mutationFn: (next: { part: DemoPart; to: string }) => api.be(next.part),
    // A new page, so that nothing of one person is shown to the next.
    onSuccess: (_, { to }) => window.location.assign(to),
  });

  // What is remembered from before the last step would show that step again.
  if (!demo || !isFetchedAfterMount) return <Page title={t('story.title')}>{error ? <Failure error={error} /> : <p>{t('loading')}</p>}</Page>;
  if (!demo.isOn) return <NotFound />;
  const { story } = demo;
  const next = story && DEMO_STEPS.find((step) => !story.done.includes(step));
  const busy = be.isPending || be.isSuccess || start.isPending || start.isSuccess;

  return (
    <Page title={t('story.title')}>
      <p>{t('story.intro')}</p>
      <p className="mt-3 text-soft">{t('story.time')}</p>
      {!story && (
        <button type="button" disabled={busy} onClick={() => start.mutate()} className={button}>
          {t('story.start')}
        </button>
      )}
      <Failure error={start.error ?? be.error} />
      {story && !next && <p role="status" className="mt-6 border-l-4 border-maize pl-4 text-xl font-semibold">{t('story.finished')}</p>}
      {CHAPTERS.map((chapter) => (
        <section key={chapter.title}>
          <h2 className="mt-10 text-2xl font-bold">{t(`story.${chapter.title}`)}</h2>
          <ol className="mt-4 divide-y divide-line/40 border-y border-line/40">
            {chapter.steps.map((step) => {
              const isNext = step === next;
              const isDone = story?.done.includes(step);
              const waits = step === 'report' && story?.canReport === false;
              return (
                <li key={step} aria-current={isNext ? 'step' : undefined} className={`py-4 ${isNext ? 'border-l-4 border-l-maize pl-4' : ''}`}>
                  <h3 className="text-xl font-semibold">
                    {DEMO_STEPS.indexOf(step) + 1}. {t(`story.steps.${step}.title`)}
                  </h3>
                  {(isNext || isDone) && <p className="font-semibold text-leaf">{t(isNext ? 'story.next' : 'story.done')}</p>}
                  {!isDone && <p className="mt-1">{t(`story.steps.${step}.text`)}</p>}
                  {isNext && step === 'hand_over' && story?.code && (
                    <p className="mt-3">
                      {t('story.steps.hand_over.code')} <strong className="text-2xl tracking-widest">{story.code}</strong>
                    </p>
                  )}
                  {isNext && waits && <p role="status" className="mt-3 text-soft">{t('story.steps.report.wait')}</p>}
                  {story && isNext && !waits && (
                    <button type="button" disabled={busy} onClick={() => be.mutate({ part: WHO[step], to: placeOf(step, story) })} className={button}>
                      {t('story.continue', { name: t(`story.names.${WHO[step]}`) })}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {story && (
        <section>
          <h2 className="mt-10 text-2xl font-bold">{t('story.look')}</h2>
          <p className="mt-2 flex flex-wrap gap-x-6">
            {PARTS.map((part) => (
              <TextButton key={part} disabled={busy} onClick={() => be.mutate({ part, to: '/account' })}>
                {t('story.lookAs', { name: t(`story.names.${part}`) })}
              </TextButton>
            ))}
          </p>
          <p className="mt-6 text-soft">{t('story.againHint')}</p>
          <TextButton disabled={busy} onClick={() => start.mutate()}>{t('story.again')}</TextButton>
        </section>
      )}
    </Page>
  );
}
