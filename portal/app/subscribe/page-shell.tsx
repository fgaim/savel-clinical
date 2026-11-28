import { Logo } from '@/components/logo';

/** The frame of the two public subscription pages (no sign-in, nothing indexed). */
export function SubscribeShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="panel w-full max-w-md space-y-4 p-6">
        <div className="flex items-center gap-3"><Logo size={36} /><h1 className="text-xl font-semibold leading-tight">{title}</h1></div>
        {children}
      </div>
    </main>
  );
}
