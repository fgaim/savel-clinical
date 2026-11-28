'use client';

import { useState } from 'react';

/**
 * A search box that keeps what you are typing. The search applies itself as you type (AutoForm),
 * which re-renders the page with the new `value`; the box only takes that value over while it is
 * not focused (a "Clear" link, back and forward), so the cursor and the text are never lost
 * mid-word. No effect: the prop change is handled during render.
 */
export function SearchInput({ value, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange'> & { value?: string }) {
  const incoming = value ?? '';
  const [text, setText] = useState(incoming);
  const [seen, setSeen] = useState(incoming);
  const [focused, setFocused] = useState(false);
  if (incoming !== seen) {
    setSeen(incoming);
    if (!focused) setText(incoming);
  }
  return <input {...props} value={text} onChange={(e) => setText(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />;
}
