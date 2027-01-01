import { todayInKenya } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, useLocation } from 'react-router';
import { demoQuery, meQuery } from '../api.ts';
import { LanguageSwitch } from './language-switch.tsx';

export function Layout() {
  const { t } = useTranslation();
  const { data: me } = useQuery(meQuery);
  const { data: demo } = useQuery(demoQuery);
  const { pathname } = useLocation();
  const link = 'inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline';

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#content" className="sr-only bg-maize p-3 focus:not-sr-only focus:absolute focus:z-10">
        {t('nav.skip')}
      </a>
      <header className="on-dark bg-leaf text-white">
        <div className="flex items-center gap-x-2 px-4 py-2 sm:gap-x-6 sm:px-8">
          <Link to="/" aria-label={t('nav.home')} className="mr-auto inline-flex min-h-11 shrink-0 items-center">
            <img src="/logo-on-dark.svg" alt="" width="149" height="36" className="h-6 w-auto max-w-none min-[22rem]:h-7 sm:h-9" />
          </Link>
          <LanguageSwitch />
          <Link to={me ? '/account' : '/sign-in'} className={`${link} whitespace-nowrap`}>
            {me ? t('nav.account') : t('nav.signIn')}
          </Link>
        </div>
      </header>
      {demo?.story && pathname !== '/demo' && (
        <aside aria-label={t('story.home')} className="border-b border-line/40 bg-maize px-4 pt-2 text-ink sm:px-8 sm:pt-0">
          <div className="flex flex-wrap items-center justify-between gap-x-6">
            <span>{demo.story.current ? t('story.now', { name: t(`story.names.${demo.story.current}`) }) : t('story.watching')}</span>
            <Link to="/demo" className={`${link} underline`}>{t('story.back')}</Link>
          </div>
        </aside>
      )}
      <main id="content" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>
      <footer className="border-t border-line/40 text-base text-soft">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-y-1 px-4 py-4 text-center">
          <p>{t('demo')}</p>
          <div className="flex flex-wrap justify-center gap-x-6">
            <Link to="/search" className={`${link} text-leaf`}>
              {t('search.title')}
            </Link>
            <Link to="/harvest-map" className={`${link} text-leaf`}>
              {t('map.title')}
            </Link>
            <Link to="/products" className={`${link} text-leaf`}>
              {t('nav.products')}
            </Link>
            <Link to="/rules" className={`${link} text-leaf`}>
              {t('nav.rules')}
            </Link>
          </div>
          <p>{t('copyright', { year: todayInKenya().slice(0, 4) })}</p>
        </div>
      </footer>
    </div>
  );
}
