'use client';

import { useState } from 'react';

/** A long passage shown in part, fading out, with a button to read all of it. */
export function Expandable({ children, label = 'Show more', className = 'max-h-96' }: { children: React.ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div className={open ? '' : `relative overflow-hidden ${className}`}>
        {children}
        {!open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[var(--panel-2)] to-transparent" />}
      </div>
      <button type="button" className="disclosure mt-2 text-xs font-medium text-primary hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Show less' : label}
      </button>
    </div>
  );
}
