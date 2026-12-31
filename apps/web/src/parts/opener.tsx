import { useState, type ReactNode } from 'react';
import { TextButton } from './form.tsx';

/** Something that is not often needed: only its name, until someone asks for it. */
export function Opener({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <TextButton aria-expanded={open} onClick={() => setOpen(!open)}>
        {title}
      </TextButton>
      {open && <div className="mb-4 border-l-4 border-maize pl-4">{children}</div>}
    </div>
  );
}
