import { Fragment } from 'react';
import { Check, Minus } from 'lucide-react';
import { ROLES, ROLE_MATRIX, roleHas } from '@/lib/roles';
import type { Role } from '@/generated/prisma/client';

/** Who can do what (lib/roles.ts): the full matrix, shown to admins in the Guide. */
export function RolesMatrix() {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {ROLES.map((r) => (
          <div key={r.role} className="rounded-lg border border-border p-3">
            <div className="text-sm font-semibold">{r.label}</div>
            <p className="mt-0.5 text-xs text-muted-foreground">{r.summary}</p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left">
              <th className="p-3 font-medium">Can…</th>
              {ROLES.map((r) => <th key={r.role} className="w-24 p-3 text-center font-medium">{r.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {ROLE_MATRIX.map((g) => (
              <Fragment key={g.area}>
                <tr className="border-b border-border"><td colSpan={ROLES.length + 1} className="label bg-muted/20 px-3 pt-3 pb-1.5">{g.area}</td></tr>
                {g.rows.map((row) => (
                  <tr key={row.can} className="border-b border-border last:border-0">
                    <td className="p-3">{row.can}{row.note && <div className="text-xs text-muted-foreground">{row.note}</div>}</td>
                    {ROLES.map((r) => (
                      <td key={r.role} className="p-3 text-center">
                        {roleHas(r.role, row.min) ? <Check aria-label="yes" className="mx-auto h-4 w-4 text-primary" /> : <Minus aria-label="no" className="mx-auto h-4 w-4 text-muted-foreground/50" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Everyone manages their own profile, theme, password and two-factor sign-in under Settings.</p>
    </div>
  );
}

/** For members: what their own role can do, and who can grant more. The full matrix is for admins. */
export function YourRole({ role, leads, admins }: { role: Role; leads: string[]; admins: string[] }) {
  const r = ROLES.find((x) => x.role === role)!;
  const can = ROLE_MATRIX.flatMap((g) => g.rows.filter((row) => roleHas(role, row.min)).map((row) => ({ ...row, area: g.area })));
  const next = ROLES[ROLES.findIndex((x) => x.role === role) + 1];
  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
        <div className="text-sm text-muted-foreground">You are signed in as</div>
        <div className="mt-0.5 text-lg font-semibold">{r.label}</div>
        <p className="mt-1 text-sm">{r.summary}</p>
      </div>
      <div>
        <h2 className="mb-2 text-sm font-semibold">What you can do</h2>
        <ul className="space-y-1.5 text-sm">
          {can.map((row) => (
            <li key={row.can} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span>{row.can}{row.note && <span className="block text-xs text-muted-foreground">{row.note}</span>}</span></li>
          ))}
        </ul>
      </div>
      {next && (
        <div className="rounded-lg border border-border p-4 text-sm">
          <h2 className="font-semibold">Need something your role does not allow?</h2>
          <p className="mt-1 text-muted-foreground">
            {role === 'CLINICIAN' || role === 'NURSE' ? 'Approving rule versions for clinical use is for clinical leads' : 'Configuration, data and people are for admins'}
            {(role === 'CLINICIAN' || role === 'NURSE' ? leads : admins).length ? <>: ask {(role === 'CLINICIAN' || role === 'NURSE' ? leads : admins).join(', ')}.</> : '.'}
            {' '}Only an admin can change a role{admins.length && role !== 'ADMIN' ? ` (${admins.join(', ')})` : ''}.
          </p>
        </div>
      )}
    </div>
  );
}
