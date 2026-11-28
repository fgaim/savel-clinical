'use client';

/**
 * A generic Apache ECharts chart: the option is built on the server (plain JSON), and this
 * component applies the theme (text, grid lines, tooltip) from the CSS tokens, so charts follow the
 * light and dark themes.
 */
import { useEffect, useRef } from 'react';
import { useTheme } from 'next-themes';
import * as echarts from 'echarts/core';
import { LineChart, BarChart, PieChart, ScatterChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, DatasetComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([LineChart, BarChart, PieChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, DatasetComponent, CanvasRenderer]);

const v = (name: string, fb: string) => (typeof window === 'undefined' ? fb : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb);

export function EChart({ option, height = 280, label }: { option: Record<string, unknown>; height?: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    if (!ref.current) return;
    chart.current = echarts.init(ref.current);
    const r = () => chart.current?.resize();
    window.addEventListener('resize', r);
    return () => { window.removeEventListener('resize', r); chart.current?.dispose(); };
  }, []);
  useEffect(() => {
    const fg = v('--foreground', '#0f172a'), muted = v('--muted-foreground', '#64748b'), border = v('--border', '#e2e8f0'), card = v('--card', '#fff');
    const axis = (a: unknown) => (Array.isArray(a) ? a : a ? [a] : []).map((x: Record<string, unknown>) => ({ axisLabel: { color: muted, fontSize: 11 }, axisLine: { lineStyle: { color: border } }, splitLine: { lineStyle: { color: border, opacity: 0.6 } }, nameTextStyle: { color: muted, fontSize: 11 }, ...x }));
    chart.current?.setOption({
      textStyle: { fontFamily: 'inherit', color: fg },
      ...option,
      ...(option.legend ? { legend: { textStyle: { color: muted, fontSize: 11 }, itemWidth: 12, itemHeight: 8, ...(option.legend as object) } } : {}),
      tooltip: { backgroundColor: card, borderColor: border, textStyle: { color: fg, fontSize: 12 }, ...(option.tooltip as object) },
      ...(option.xAxis ? { xAxis: axis(option.xAxis) } : {}),
      ...(option.yAxis ? { yAxis: axis(option.yAxis) } : {}),
    }, true);
  }, [option, resolvedTheme]);
  return <div ref={ref} style={{ height }} className="w-full" role="img" aria-label={label} />;
}
