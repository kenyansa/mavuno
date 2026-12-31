import { useSearchParams } from 'react-router';

/** Where to go after signing in. Only a page of our own: a link must not lead people to another site. */
export function useNextPage(): { next: string; query: string } {
  const [asked] = useSearchParams();
  const next = asked.get('next') ?? '';
  const isOurs = /^\/(?![/\\])/.test(next);
  return isOurs ? { next, query: `?next=${encodeURIComponent(next)}` } : { next: '/account', query: '' };
}

/** The address of the sign-in page, which comes back to this one. */
export const signInFrom = (page: { pathname: string; search: string }): string =>
  `/sign-in?next=${encodeURIComponent(page.pathname + page.search)}`;
