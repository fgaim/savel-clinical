/**
 * Longitudinal Disease-Activity & Medication Timeline Chart (Section 4.7).
 * Pure SVG server-rendered chart — zero eval, strict CSP compliant, responsive.
 */

export interface TimelinePoint {
  id: string;
  date: string;
  das28: number;
  cdai?: number | null;
}

export interface TimelineMedBar {
  id: string;
  drugName: string;
  drugClass: string;
  doseLabel: string;
  status: string;
  startDate: string;
  endDate?: string | null;
}

export function TimelineChart({
  points,
  medications,
}: {
  points: TimelinePoint[];
  medications: TimelineMedBar[];
}) {
  if (points.length === 0) {
    return <div className="p-6 text-sm text-muted-foreground">No structured disease-activity scores recorded.</div>;
  }

  const width = 820;
  const height = 260;
  const padL = 44;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const times = points.map((p) => new Date(p.date).getTime());
  const minT = Math.min(...times);
  const maxT = Math.max(...times, minT + 86_400_000 * 30);
  const maxY = Math.max(6.5, ...points.map((p) => p.das28 + 0.5));

  const xOf = (iso: string) => {
    const t = Math.max(minT, Math.min(maxT, new Date(iso).getTime()));
    return padL + ((t - minT) / (maxT - minT)) * plotW;
  };
  const yOf = (val: number) => padT + plotH - (Math.max(0, Math.min(maxY, val)) / maxY) * plotH;

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.date).toFixed(1)} ${yOf(p.das28).toFixed(1)}`)
    .join(' ');

  const bands = [
    { label: 'High (>5.1)', from: 5.1, to: maxY, fill: 'rgba(239, 68, 68, 0.08)' },
    { label: 'Moderate', from: 3.2, to: 5.1, fill: 'rgba(245, 158, 11, 0.08)' },
    { label: 'Low', from: 2.6, to: 3.2, fill: 'rgba(59, 130, 246, 0.07)' },
    { label: 'Remission (<2.6)', from: 0, to: 2.6, fill: 'rgba(16, 185, 129, 0.09)' },
  ];

  const medColors: Record<string, string> = {
    csDMARD: 'bg-sky-500/20 border-sky-500/40 text-sky-800 dark:text-sky-200',
    bDMARD: 'bg-violet-500/20 border-violet-500/40 text-violet-800 dark:text-violet-200',
    tsDMARD: 'bg-indigo-500/20 border-indigo-500/40 text-indigo-800 dark:text-indigo-200',
    glucocorticoid: 'bg-amber-500/20 border-amber-500/40 text-amber-800 dark:text-amber-200',
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full min-w-[560px]" role="img" aria-label="Longitudinal DAS28-CRP trajectory">
          {bands.map((b) => (
            <rect
              key={b.label}
              x={padL}
              y={yOf(b.to)}
              width={plotW}
              height={Math.max(0, yOf(b.from) - yOf(b.to))}
              fill={b.fill}
            />
          ))}

          {[0, 2.6, 3.2, 5.1].map((tick) => (
            <g key={tick}>
              <line
                x1={padL}
                x2={width - padR}
                y1={yOf(tick)}
                y2={yOf(tick)}
                stroke="currentColor"
                strokeOpacity={0.18}
                strokeDasharray={tick === 2.6 || tick === 3.2 ? '4 4' : undefined}
              />
              <text x={padL - 8} y={yOf(tick) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]">
                {tick.toFixed(1)}
              </text>
            </g>
          ))}

          <path d={pathD} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeLinejoin="round" />

          {points.map((p) => {
            const cx = xOf(p.date);
            const cy = yOf(p.das28);
            const dotColor = p.das28 >= 5.1 ? '#dc2626' : p.das28 > 3.2 ? '#d97706' : p.das28 >= 2.6 ? '#2563eb' : '#059669';
            return (
              <g key={p.id}>
                <circle cx={cx} cy={cy} r={4.5} fill={dotColor} stroke="var(--card)" strokeWidth={1.5} />
                <text x={cx} y={cy - 9} textAnchor="middle" className="fill-foreground text-[10px] font-semibold">
                  {p.das28.toFixed(1)}
                </text>
                <text x={cx} y={height - 10} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                  {p.date.slice(0, 7)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />Remission (&lt;2.6)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-blue-600" />Low (2.6–3.2)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-600" />Moderate (3.2–5.1)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-600" />High (&gt;5.1)</span>
      </div>

      {medications.length > 0 && (
        <div className="space-y-1.5 border-t border-border pt-3">
          <div className="label">Medication Timeline</div>
          <div className="space-y-1.5">
            {medications.map((m) => (
              <div key={m.id} id={`med-${m.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold border ${medColors[m.drugClass] ?? 'bg-muted'}`}>
                    {m.drugClass}
                  </span>
                  <span className="font-medium capitalize">{m.drugName}</span>
                  <span className="text-muted-foreground">{m.doseLabel}</span>
                  {m.status === 'tapered' && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">tapered</span>
                  )}
                  {m.status === 'stopped' && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">stopped</span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {m.startDate.slice(0, 10)} → {m.endDate ? m.endDate.slice(0, 10) : 'ongoing'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
