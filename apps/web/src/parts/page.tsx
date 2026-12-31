import { useEffect, useRef, type ReactNode } from 'react';

/** One column with a heading, wide enough to read, or wider for a map. Moves focus to the heading, so screen readers hear that the page changed. */
export function Page({ title, wide = false, children }: { title: string; wide?: boolean; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | Mavuno`;
  }, [title]);
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className={`mx-auto px-4 py-8 sm:py-12 ${wide ? 'max-w-4xl' : 'max-w-xl'}`}>
      <h1 ref={heading} tabIndex={-1} className="mb-3 text-3xl font-bold tracking-tight text-balance outline-none">
        {title}
      </h1>
      {children}
    </div>
  );
}
