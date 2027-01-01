import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { demoQuery, meQuery } from '../api.ts';

const outlined = 'inline-flex min-h-12 items-center rounded-md border-2 border-white px-6 py-3 font-semibold hover:bg-leaf-dark';

export function Home() {
  const { t } = useTranslation();
  const { data: me } = useQuery(meQuery);
  const { data: demo } = useQuery(demoQuery);
  useEffect(() => {
    document.title = 'Mavuno';
  }, []);

  return (
    <>
      <section className="on-dark relative overflow-hidden bg-leaf text-white">
        <Rows />
        <div className="relative mx-auto max-w-5xl px-4 pt-12 pb-40 sm:pt-20 sm:pb-52">
          <h1 className="max-w-2xl text-4xl leading-tight font-bold tracking-tight text-balance sm:text-6xl">{t('home.title')}</h1>
          <p className="mt-5 max-w-xl text-xl">{t('home.lead')}</p>
          <p className="mt-8 flex flex-wrap gap-4">
            {demo?.isOn && (
              <Link to="/demo" className="inline-flex min-h-12 items-center rounded-md bg-maize px-6 py-3 font-semibold text-ink hover:bg-white">
                {t('story.home')}
              </Link>
            )}
            <Link
              to="/search"
              className={demo?.isOn ? outlined : 'inline-flex min-h-12 items-center rounded-md bg-maize px-6 py-3 font-semibold text-ink hover:bg-white'}
            >
              {t('search.title')}
            </Link>
            <Link
              to={me ? '/account' : '/sign-in'}
              className={outlined}
            >
              {me ? t('nav.account') : t('home.start')}
            </Link>
          </p>
        </div>
      </section>
      <section className="mx-auto max-w-5xl px-4 py-12">
        <h2 className="text-2xl font-bold">{t('home.howTitle')}</h2>
        <ol className="mt-6 grid gap-8 sm:grid-cols-3">
          {(['list', 'reserve', 'collect'] as const).map((step, index) => (
            <li key={step} className="border-t-4 border-maize pt-3">
              <h3 className="text-xl font-semibold">
                {index + 1}. {t(`home.steps.${step}.title`)}
              </h3>
              <p className="mt-1 text-soft">{t(`home.steps.${step}.text`)}</p>
            </li>
          ))}
        </ol>
        <p className="mt-10">
          <Link to="/harvest-map" className="font-semibold text-leaf underline underline-offset-4">
            {t('map.homeLink')}
          </Link>
        </p>
      </section>
    </>
  );
}

/** Planted rows that meet at the horizon, under a low sun. */
function Rows() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1200 200"
      preserveAspectRatio="xMidYMax slice"
      className="absolute inset-x-0 bottom-0 h-32 w-full overflow-visible sm:h-44"
    >
      <circle cx="800" cy="58" r="46" fill="var(--color-maize)" />
      <path d="M-600 134Q600 -26 1800 134V200H-600Z" fill="var(--color-leaf-dark)" />
      <g fill="#4f8a5f">
        {Array.from({ length: 23 }, (_, index) => index - 11).map((row) => {
          const top = 600 + row * 64;
          const bottom = 600 + row * 190;
          // Follows the curve of the horizon above.
          const horizon = 60 + 80 * ((top - 600) / 1200) ** 2;
          return <polygon key={row} points={`${top - 1},${horizon} ${top + 1},${horizon} ${bottom + 7},200 ${bottom - 7},200`} />;
        })}
      </g>
    </svg>
  );
}
