'use client';

/**
 * Patient 360 timeline (spec §4.7.2) on Apache ECharts: disease activity over years with activity
 * bands, CRP, flags at their onset, a swimlane per drug (dose regimens, reduced doses lighter), and
 * visit / patient-reported ticks. One zoom drives every lane. Clicking a point scrolls to its
 * record in the event list (#e-<id>), the same anchor every citation links to.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import * as echarts from 'echarts/core';
import { LineChart, ScatterChart, CustomChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, DataZoomComponent, MarkAreaComponent, MarkLineComponent, LegendComponent, AxisPointerComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([LineChart, ScatterChart, CustomChart, GridComponent, TooltipComponent, DataZoomComponent, MarkAreaComponent, MarkLineComponent, LegendComponent, AxisPointerComponent, CanvasRenderer]);

export type TimelinePoint = { t: string; v: number; id: string };
export type TimelineMed = { id: string; drug: string; cls: string; label: string; start: string; end: string | null; reduced: boolean };
export type TimelineData = {
  das: TimelinePoint[];
  cdai: TimelinePoint[];
  crp: TimelinePoint[];
  haq: TimelinePoint[];
  meds: TimelineMed[];
  flags: { id: string; ruleId: string; severity: 'RED' | 'AMBER' | 'INFO'; title: string; onset: string }[];
  visits: { id: string; t: string; kind: string }[];
  reported: { id: string; t: string; label: string }[];
  today: string;
};

const CLASS_COLOR: Record<string, string> = { csDMARD: '#0284c7', bDMARD: '#7c3aed', tsDMARD: '#c026d3', glucocorticoid: '#ea580c' };
const SEV_COLOR = { RED: '#dc2626', AMBER: '#d97706', INFO: '#2563eb' };
const BANDS = [
  { from: 0, to: 2.6, color: 'rgba(5,150,105,0.09)', label: 'Remission' },
  { from: 2.6, to: 3.2, color: 'rgba(2,132,199,0.08)', label: 'Low' },
  { from: 3.2, to: 5.1, color: 'rgba(217,119,6,0.08)', label: 'Moderate' },
  { from: 5.1, to: 9, color: 'rgba(220,38,38,0.08)', label: 'High' },
];

function cssVar(name: string, fallback: string) {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * Replay mode (journey demo): a fixed time range that the data fills in as the date advances,
 * ongoing treatments drawn up to the replay date, no animation between frames, the date marker
 * labelled with the date, and the simulated (latent) disease activity as a faint reference line.
 */
export type TimelineReplay = { min: string; max: string; latent?: { t: string; v: number }[]; /** Drug lanes, fixed for the whole replay so the chart does not jump. */ drugs?: string[] };

export function PatientTimeline({ data, initialYears = 3, replay }: { data: TimelineData; initialYears?: number; replay?: TimelineReplay }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const { resolvedTheme } = useTheme();
  const router = useRouter();
  const [metric, setMetric] = useState<'das' | 'cdai'>('das');

  const drugs = useMemo(() => {
    if (replay?.drugs) return replay.drugs;
    const first = new Map<string, number>();
    for (const m of data.meds) first.set(m.drug, Math.min(first.get(m.drug) ?? Infinity, new Date(m.start).getTime()));
    return [...first.entries()].sort((a, b) => a[1] - b[1]).map(([d]) => d);
  }, [data.meds, replay?.drugs]);
  const lanes = useMemo(() => [...drugs, 'Visits'], [drugs]);
  const laneHeight = 26;
  const height = 330 + lanes.length * laneHeight + 70;

  useEffect(() => {
    if (!ref.current) return;
    chart.current = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    const onResize = () => chart.current?.resize();
    window.addEventListener('resize', onResize);
    chart.current.on('click', (p) => {
      const id = (p.data as { id?: string } | undefined)?.id ?? (Array.isArray(p.value) ? undefined : undefined);
      const target = id ?? (p.data as { value?: unknown[] })?.value?.[3];
      if (typeof target === 'string') {
        const el = document.getElementById(`e-${target}`);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); history.replaceState(null, '', `#e-${target}`); }
        else if (target.startsWith('flag:')) router.push(`/flags/${target.slice(5)}`);
      }
    });
    return () => { window.removeEventListener('resize', onResize); chart.current?.dispose(); chart.current = null; };
  }, [router]);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const fg = cssVar('--foreground', '#0f172a');
    const muted = cssVar('--muted-foreground', '#64748b');
    const border = cssVar('--border', '#e2e8f0');
    const card = cssVar('--card', '#ffffff');
    const primary = cssVar('--primary', '#0f766e');
    const series = metric === 'das' ? data.das : data.cdai;
    const yMax = metric === 'das' ? Math.max(7.5, ...series.map((p) => p.v + 0.4)) : Math.max(45, ...series.map((p) => p.v + 4));
    const bands = metric === 'das' ? BANDS : [
      { from: 0, to: 2.8, color: BANDS[0]!.color, label: 'Remission' }, { from: 2.8, to: 10, color: BANDS[1]!.color, label: 'Low' },
      { from: 10, to: 22, color: BANDS[2]!.color, label: 'Moderate' }, { from: 22, to: 80, color: BANDS[3]!.color, label: 'High' },
    ];
    const all = [...data.das, ...data.cdai, ...data.visits.map((v) => ({ t: v.t })), ...data.meds.map((m) => ({ t: m.start }))].map((p) => new Date(p.t).getTime());
    const todayT = new Date(data.today).getTime();
    const minT = replay ? new Date(replay.min).getTime() : Math.min(...all, Date.now() - 365 * 86_400_000);
    const maxT = replay ? new Date(replay.max).getTime() : Math.max(todayT + 30 * 86_400_000, ...all);
    const startPct = replay ? 0 : Math.max(0, 100 - ((initialYears * 365 * 86_400_000) / (maxT - minT)) * 100);
    const ongoingEnd = replay ? todayT : maxT;
    const latent = metric === 'das' ? (replay?.latent ?? []) : [];
    const topH = 250;
    const laneTop = 30 + topH + 40;
    const lanesH = lanes.length * laneHeight;

    c.setOption({
      animation: !replay,
      animationDuration: 500,
      textStyle: { fontFamily: 'inherit', color: fg },
      grid: [
        { left: 132, right: 56, top: 30, height: topH },
        { left: 132, right: 56, top: laneTop, height: lanesH },
      ],
      legend: { top: 0, right: 56, textStyle: { color: muted, fontSize: 11 }, itemWidth: 14, itemHeight: 8, data: [metric === 'das' ? 'DAS28-CRP' : 'CDAI', 'CRP (mg/L)', replay ? 'Flag opened' : 'Flag onset', ...(latent.length ? ['Simulated true activity'] : [])] },
      tooltip: {
        trigger: 'item', backgroundColor: card, borderColor: border, textStyle: { color: fg, fontSize: 12 }, confine: true,
        formatter: (p: { seriesName: string; data: { value: unknown[]; name?: string; label?: string } }) => {
          const v = p.data.value;
          if (p.seriesName === 'Medications') return `<b>${p.data.name}</b><br/>${p.data.label}<br/>${fmt(v[1] as number)} → ${v[4] ? 'ongoing' : fmt(v[2] as number)}`;
          if (p.seriesName === 'Visits' || p.seriesName === 'Patient-reported') return `<b>${p.data.label}</b><br/>${fmt(v[0] as number)}`;
          if (p.seriesName === 'Flag opened') return `<b>${p.data.label}</b><br/>opened ${fmt(v[0] as number)}`;
          if (p.seriesName === 'Flag onset') return `<b>${p.data.label}</b><br/>condition since ${fmt(v[0] as number)}<br/><span style="color:${muted}">click to open the flag</span>`;
          return `<b>${p.seriesName}</b> ${v[1]}<br/>${fmt(v[0] as number)}`;
        },
      },
      axisPointer: { link: [{ xAxisIndex: 'all' }], lineStyle: { color: muted, type: 'dashed' } },
      xAxis: [
        { type: 'time', gridIndex: 0, min: minT, max: maxT, axisLine: { lineStyle: { color: border } }, axisLabel: { show: false }, splitLine: { show: true, lineStyle: { color: border, opacity: 0.6 } } },
        { type: 'time', gridIndex: 1, min: minT, max: maxT, axisLine: { lineStyle: { color: border } }, axisLabel: { color: muted, fontSize: 11 }, splitLine: { show: true, lineStyle: { color: border, opacity: 0.6 } } },
      ],
      yAxis: [
        { type: 'value', gridIndex: 0, min: 0, max: Math.ceil(yMax), name: metric === 'das' ? 'DAS28-CRP' : 'CDAI', nameTextStyle: { color: muted, fontSize: 11, align: 'right' }, axisLabel: { color: muted, fontSize: 11 }, splitLine: { show: false } },
        { type: 'value', gridIndex: 0, position: 'right', min: 0, max: (v: { max: number }) => Math.max(40, Math.ceil(v.max / 10) * 10), name: 'CRP', nameTextStyle: { color: muted, fontSize: 11 }, axisLabel: { color: muted, fontSize: 10 }, splitLine: { show: false } },
        { type: 'category', gridIndex: 1, data: lanes, inverse: true, axisLabel: { color: fg, fontSize: 11, width: 118, overflow: 'truncate' }, axisTick: { show: false }, axisLine: { lineStyle: { color: border } }, splitLine: { show: true, lineStyle: { color: border, opacity: 0.5 } } },
      ],
      dataZoom: [
        { type: 'inside', xAxisIndex: [0, 1], start: startPct, end: 100, zoomOnMouseWheel: 'shift' },
        { type: 'slider', xAxisIndex: [0, 1], start: startPct, end: 100, bottom: 8, height: 22, borderColor: border, fillerColor: 'rgba(20,184,166,0.12)', handleStyle: { color: primary }, textStyle: { color: muted, fontSize: 10 }, dataBackground: { lineStyle: { color: primary, opacity: 0.5 }, areaStyle: { color: primary, opacity: 0.08 } } },
      ],
      series: [
        {
          name: metric === 'das' ? 'DAS28-CRP' : 'CDAI', type: 'line', xAxisIndex: 0, yAxisIndex: 0, symbol: 'circle', symbolSize: 7, lineStyle: { width: 2.2, color: primary }, itemStyle: { color: primary, borderColor: card, borderWidth: 1.5 },
          data: series.map((p) => ({ value: [new Date(p.t).getTime(), p.v], id: p.id })),
          markArea: { silent: true, data: bands.map((b) => [{ yAxis: b.from, itemStyle: { color: b.color }, label: { show: true, position: 'insideLeft', formatter: b.label, color: muted, fontSize: 10, offset: [-124, 0] } }, { yAxis: Math.min(b.to, Math.ceil(yMax)) }]) },
          markLine: { silent: true, symbol: 'none', lineStyle: { color: muted, type: 'dashed', opacity: 0.7 }, label: { formatter: replay ? fmt(todayT) : 'today', position: replay ? 'start' : 'end', color: replay ? fg : muted, fontSize: 10 }, data: [{ xAxis: todayT }] },
        },
        {
          name: 'CRP (mg/L)', type: 'line', xAxisIndex: 0, yAxisIndex: 1, symbol: 'emptyCircle', symbolSize: 4, lineStyle: { width: 1, type: 'dashed', color: '#94a3b8' }, itemStyle: { color: '#94a3b8' },
          data: data.crp.map((p) => ({ value: [new Date(p.t).getTime(), p.v], id: p.id })),
        },
        ...(latent.length ? [{
          name: 'Simulated true activity', type: 'line', xAxisIndex: 0, yAxisIndex: 0, symbol: 'none', smooth: true, silent: true, z: 1,
          lineStyle: { width: 6, color: '#c026d3', opacity: 0.18 }, itemStyle: { color: '#c026d3' },
          data: latent.filter((l) => new Date(l.t).getTime() <= todayT).map((l) => [new Date(l.t).getTime(), l.v]),
        }] : []),
        {
          name: replay ? 'Flag opened' : 'Flag onset', type: 'scatter', xAxisIndex: 0, yAxisIndex: 0, symbol: 'pin', symbolSize: 22, z: 5,
          data: data.flags.map((f) => ({ value: [new Date(f.onset).getTime(), Math.ceil(yMax) - 0.4], id: `flag:${f.id}`, label: `${f.ruleId} ${f.title}`, itemStyle: { color: SEV_COLOR[f.severity] } })),
          itemStyle: { color: SEV_COLOR.AMBER },
        },
        {
          name: 'Medications', type: 'custom', xAxisIndex: 1, yAxisIndex: 2,
          renderItem: (_p: unknown, api: { value: (i: number) => number; coord: (v: number[]) => number[]; size: (v: number[]) => number[]; style: () => object }) => {
            const lane = api.value(0);
            const start = api.coord([api.value(1), lane]);
            const end = api.coord([api.value(2), lane]);
            const h = (api.size([0, 1])[1] ?? 20) * 0.62;
            const x = start[0]!, w = Math.max(2, end[0]! - start[0]!);
            return { type: 'rect', shape: { x, y: start[1]! - h / 2, width: w, height: h, r: 3 }, style: api.style(), emphasis: { style: { stroke: fg, lineWidth: 1 } } };
          },
          encode: { x: [1, 2], y: 0 },
          label: { show: true, position: 'insideLeft', fontSize: 10, color: '#fff', formatter: (p: { data: { short: string } }) => p.data.short },
          labelLayout: { hideOverlap: true },
          data: data.meds.map((m) => ({
            name: m.drug, label: m.label, short: m.label.replace(/^\S+\s/, ''),
            value: [drugs.indexOf(m.drug), Math.max(new Date(m.start).getTime(), minT), m.end ? new Date(m.end).getTime() : ongoingEnd, m.id, m.end ? 0 : 1],
            id: m.id,
            itemStyle: { color: CLASS_COLOR[m.cls] ?? '#64748b', opacity: m.reduced ? 0.45 : 0.9 },
          })),
        },
        {
          name: 'Visits', type: 'scatter', xAxisIndex: 1, yAxisIndex: 2, symbol: 'rect', symbolSize: [3, 14], itemStyle: { color: muted },
          data: data.visits.map((v) => ({ value: [new Date(v.t).getTime(), 'Visits'], id: v.id, label: v.kind.replace(/_/g, ' ') })),
        },
        {
          name: 'Patient-reported', type: 'scatter', xAxisIndex: 1, yAxisIndex: 2, symbol: 'diamond', symbolSize: 10, itemStyle: { color: '#0ea5e9' },
          data: data.reported.map((r) => ({ value: [new Date(r.t).getTime(), 'Visits'], id: r.id, label: `Patient portal: ${r.label}` })),
        },
      ],
    }, true);
    c.resize({ height });
  }, [data, metric, resolvedTheme, drugs, lanes, height, initialYears, replay]);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <div className="inline-flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="Activity measure">
          {(['das', 'cdai'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMetric(m)} aria-pressed={metric === m} className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${metric === m ? 'bg-primary/10 text-primary' : 'hover:text-foreground'}`}>{m === 'das' ? 'DAS28-CRP' : 'CDAI'}</button>
          ))}
        </div>
        {Object.entries(CLASS_COLOR).map(([k, c]) => <span key={k} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm" style={{ background: c }} />{k}</span>)}
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-violet-600/45" />reduced dose</span>
        {replay?.latent?.length ? <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-4 rounded-sm bg-fuchsia-600/30" />simulated true activity (synthetic ground truth)</span> : null}
        <span className="ml-auto hidden sm:inline">Scroll the bar below to move in time · Shift + wheel to zoom · click a point to open its record</span>
      </div>
      <div ref={ref} style={{ height }} className="w-full" role="img" aria-label="Disease activity, medications, visits and flags over time" />
    </div>
  );
}
