import QRCode from 'qrcode';
import { ShieldCheck, KeyRound } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { decryptSecret, otpauthUri } from '@/lib/mfa';
import { changePassword, startMfa, confirmMfa, disableMfa } from '@/app/actions';
import { Toast } from '@/components/toast';
import { Badge, SectionPanel } from '@/components/ui';

const PW: Record<string, ['success' | 'error', string]> = { ok: ['success', 'Password changed.'], wrong: ['error', 'Current password is wrong.'], short: ['error', 'Use at least 12 characters.'] };
const MFA: Record<string, ['success' | 'warning' | 'error', string]> = { on: ['success', 'Two-factor sign-in is on.'], off: ['warning', 'Two-factor sign-in is off.'], badcode: ['error', 'That code didn’t match. Use the current code.'] };

export default async function SecuritySettings({ searchParams }: { searchParams: Promise<{ pw?: string; mfa?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth('ANY')]);
  const sec = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaEnabled: true, mfaSecret: true } });
  const pending = !sec.mfaEnabled && sec.mfaSecret ? decryptSecret(sec.mfaSecret) : null;
  const qr = pending ? await QRCode.toDataURL(otpauthUri(pending, user.email), { margin: 1, width: 180 }) : null;
  return (
    <>
      <SectionPanel icon={ShieldCheck} title="Two-factor sign-in" text="A 6-digit code from an authenticator app after your password.">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium">Status {sec.mfaEnabled ? <Badge cls="bg-primary/15 text-primary">on</Badge> : <Badge cls="bg-amber-500/15 text-amber-600 dark:text-amber-300">off</Badge>}</div>
          {!sec.mfaEnabled && !pending && <form action={startMfa}><button className="btn btn-primary">Set up</button></form>}
        </div>
        {sp.mfa && MFA[sp.mfa] && <Toast variant={MFA[sp.mfa][0]}>{MFA[sp.mfa][1]}</Toast>}
        {!sec.mfaEnabled && !pending && <p className="mt-2 text-sm text-muted-foreground">Strongly recommended: this team and platform are likely targets.</p>}
        {sec.mfaEnabled && (
          <form action={disableMfa} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">To turn it off, confirm with a current code:</span>
            <input className="input max-w-[9rem]" name="code" inputMode="numeric" placeholder="123456" required />
            <button className="btn">Turn off</button>
          </form>
        )}
        {pending && (
          <div className="mt-3 flex flex-wrap gap-4 text-sm">
            {qr && <img src={qr} alt="QR code for your authenticator app" width={160} height={160} className="rounded-lg bg-white p-1" />}
            <div className="min-w-0 flex-1 space-y-2">
              <p>1. Scan the code with an authenticator app (Aegis, Google Authenticator, 1Password…), or enter this key:</p>
              <code className="block rounded bg-muted px-2 py-1 break-all">{pending}</code>
              <p>2. Enter the 6-digit code it shows:</p>
              <form action={confirmMfa} className="flex gap-2"><input className="input max-w-[9rem]" name="code" inputMode="numeric" placeholder="123456" required /><button className="btn btn-primary">Confirm</button></form>
            </div>
          </div>
        )}
      </SectionPanel>
      <SectionPanel icon={KeyRound} title="Password" text="At least 12 characters.">
        {sp.pw && PW[sp.pw] && <Toast variant={PW[sp.pw][0]}>{PW[sp.pw][1]}</Toast>}
        <form action={changePassword} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input className="input" type="password" name="current" placeholder="Current password" autoComplete="current-password" required />
          <input className="input" type="password" name="next" placeholder="New password (12+ characters)" autoComplete="new-password" minLength={12} required />
          <button className="btn btn-primary">Change</button>
        </form>
      </SectionPanel>
    </>
  );
}
