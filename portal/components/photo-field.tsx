'use client';

import { useRef } from 'react';
import { useFormStatus } from 'react-dom';
import { Camera, Loader2, X } from 'lucide-react';
import { uploadPhoto, removePhoto } from '@/app/actions';
import { Avatar } from '@/components/avatar';
import { PHOTO_TYPES } from '@/lib/photo-types';

function Overlay() {
  const { pending } = useFormStatus();
  return (
    <span className={`absolute inset-0 flex items-center justify-center rounded-full transition-colors ${pending ? 'bg-black/40' : 'bg-black/0 group-hover:bg-black/40'}`}>
      {pending ? <Loader2 className="h-5 w-5 animate-spin text-white" /> : <Camera className="h-5 w-5 text-white opacity-0 transition-opacity group-hover:opacity-100" />}
    </span>
  );
}

/** Profile photo, as on Savel: click (or hover) the avatar to change it; × removes it. Uploads on choose. */
export function PhotoField({ user }: { user: { name: string | null; email: string; image: string | null } }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="group relative shrink-0">
      <form action={uploadPhoto}>
        <label className="relative flex h-[86px] w-[86px] cursor-pointer rounded-full focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2" title="Change photo">
          <Avatar user={user} size={86} />
          <Overlay />
          <input ref={input} type="file" name="photo" accept={PHOTO_TYPES.join(',')} className="sr-only" aria-label="Upload a profile photo" onChange={(e) => e.currentTarget.form?.requestSubmit()} />
        </label>
      </form>
      {user.image && (
        <form action={removePhoto} className="absolute -top-1 -right-1">
          <button className="flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" title="Remove photo" aria-label="Remove photo"><X className="h-3 w-3" /></button>
        </form>
      )}
    </div>
  );
}
