import { useEffect, useRef, type ReactNode } from 'react';

/** One column with a heading. Moves focus to the heading, so screen readers hear that the page changed. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | Mavuno`;
  }, [title]);
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="mx-auto max-w-xl px-4 py-8 sm:py-12">
      <h1 ref={heading} tabIndex={-1} className="mb-3 text-3xl font-bold tracking-tight text-balance outline-none">
        {title}
      </h1>
      {children}
    </div>
  );
}
