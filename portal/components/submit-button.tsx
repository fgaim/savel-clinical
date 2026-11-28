'use client';

import { useFormStatus } from 'react-dom';
import { Loader2 } from 'lucide-react';
import clsx from 'clsx';

export function SubmitButton({
  children,
  pendingText,
  className = 'btn',
  name,
  value,
  title,
  disabled,
}: {
  children: React.ReactNode;
  pendingText?: React.ReactNode;
  className?: string;
  name?: string;
  value?: string;
  title?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      title={title}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={clsx(className, pending && 'cursor-wait opacity-75')}
    >
      {pending && <Loader2 aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin" />}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
