import { UserRound, Mail, Save, Shield, CalendarDays, LogIn, Plus, X, Target, IdCard, Clock } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { currentDatePrefs, requireAuth } from '@/lib/require-auth';
import { updateProfile, updateExpertise, updateDatePrefs } from '@/app/actions';
import { DATE_FORMATS, TIME_FORMATS, formatDateTime, timeZoneList } from '@/lib/datetime';
import { When } from '@/components/when';
import { PhotoField } from '@/components/photo-field';
import { Toast } from '@/components/toast';
import { SectionPanel } from '@/components/ui';
import { TOPICS, topicLabel } from '@/lib/topics';

const ROLE_CLS: Record<string, string> = { ADMIN: 'bg-purple-500/10 text-purple-700 dark:text-purple-400', EDITOR: 'bg-sky-500/10 text-sky-700 dark:text-sky-400', ANALYST: 'bg-muted text-muted-foreground' };
const chip = 'inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-sm peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring';

/** Laid out as on Savel: the identity card (photo beside name and email), then focus areas, then account information. */
export default async function ProfileSettings({ searchParams }: { searchParams: Promise<{ saved?: string; photoError?: string; error?: string }> }) {
  const [sp, user, prefs] = await Promise.all([searchParams, requireAuth(), currentDatePrefs()]);
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { createdAt: true, lastLoginAt: true, expertise: true, timezone: true } });
  const zones = timeZoneList();
  // With no zone chosen, prefs.timeZone is the one the browser reported (UTC until it has).
  const detected = row.timezone ? null : prefs.timeZone;
  const now = new Date();
  const builtIn = TOPICS.filter((t) => t !== 'other') as readonly string[];
  const own = row.expertise.filter((t) => !builtIn.includes(t));
  return (
    <>
      {sp.saved && <Toast>{sp.saved === 'expertise' ? 'Focus areas saved.' : sp.saved === 'datetime' ? 'Date & time settings saved.' : 'Profile saved.'}</Toast>}
      {sp.photoError && <Toast variant="error">{sp.photoError}</Toast>}
      {sp.error && <Toast variant="error">{sp.error}</Toast>}

      <section className="panel p-5">
        <div className="flex items-start gap-4">
          <PhotoField user={user} />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="relative">
              <UserRound className="absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <input form="profile" name="name" defaultValue={user.name ?? ''} placeholder="Your full name" aria-label="Name" maxLength={80}
                className="w-full rounded-lg border border-input bg-background py-2 pr-4 pl-10 text-foreground focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
            <div className="relative">
              <Mail className="absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <input value={user.email} disabled aria-label="Email" className="w-full rounded-lg border border-input bg-muted py-2 pr-4 pl-10 text-muted-foreground" />
            </div>
          </div>
        </div>
        <form id="profile" action={updateProfile} className="mt-4">
          <button className="btn btn-primary"><Save className="h-4 w-4" />Save changes</button>
        </form>
      </section>

      <SectionPanel icon={Target} title="Focus areas" text="The topics you follow closely. When someone looks for a teammate to bring in on an item, people whose focus areas match it are suggested first.">
        <form action={updateExpertise} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {builtIn.map((t) => (
              <label key={t} className="cursor-pointer">
                <input type="checkbox" name="expertise" value={t} defaultChecked={row.expertise.includes(t)} className="peer sr-only" />
                <span className={chip}>{topicLabel(t)}</span>
              </label>
            ))}
            {own.map((t) => (
              <label key={t} className="cursor-pointer" title="Click to remove, then save">
                <input type="checkbox" name="expertise" value={t} defaultChecked className="peer sr-only" />
                <span className={chip}>{t}<X className="h-3 w-3 opacity-60" /></span>
              </label>
            ))}
          </div>
          <div className="flex max-w-md gap-2">
            <input name="add" placeholder="Add your own, e.g. Assab, Badme, the 1993 referendum" maxLength={40}
              className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none" aria-label="Add a topic" />
            <button className="btn" name="intent" value="add"><Plus className="h-4 w-4" />Add</button>
          </div>
          <button className="btn btn-primary"><Save className="h-4 w-4" />Save focus areas</button>
        </form>
      </SectionPanel>

      <SectionPanel icon={Clock} title="Date & time" text="How dates and times show across erena. The team is spread over many timezones, so each person sees times in their own.">
        <form action={updateDatePrefs} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Timezone</span>
              <select name="timezone" defaultValue={row.timezone ?? ''} className="input h-10 w-full">
                <option value="">Automatic{detected ? ` (${detected.replace(/_/g, ' ')})` : ''}</option>
                {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Date format</span>
              <select name="dateFormat" defaultValue={prefs.dateFormat} className="input h-10 w-full">
                {DATE_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label} ({f.example})</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Clock</span>
              <select name="timeFormat" defaultValue={prefs.timeFormat} className="input h-10 w-full">
                {TIME_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label} ({f.example})</option>)}
              </select>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">Now: {formatDateTime(now, prefs)}{prefs.timeZone !== 'UTC' ? ` (${prefs.timeZone.replace(/_/g, ' ')})` : ''}</p>
          <button className="btn btn-primary"><Save className="h-4 w-4" />Save date &amp; time</button>
        </form>
      </SectionPanel>

      <SectionPanel icon={IdCard} title="Account information" text="Your role sets what you can do in erena; an admin can change it.">
        <div className="-mt-2 divide-y divide-border">
          <Row icon={Shield} title="Role" value={<span className={`rounded-full px-3 py-1 text-sm font-medium capitalize ${ROLE_CLS[user.role]}`}>{user.role.toLowerCase()}</span>} />
          <Row icon={CalendarDays} title="Member since" value={<When date={row.createdAt} />} />
          <Row icon={LogIn} title="Last sign-in" value={<When date={row.lastLoginAt} time />} />
        </div>
      </SectionPanel>
    </>
  );
}

function Row({ icon: Icon, title, value }: { icon: typeof Shield; title: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <span className="flex items-center text-sm font-medium"><Icon className="mr-3 h-5 w-5 text-muted-foreground" />{title}</span>
      <span className="text-sm text-muted-foreground">{value}</span>
    </div>
  );
}
