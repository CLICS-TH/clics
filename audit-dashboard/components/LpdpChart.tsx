'use client';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import { useChartColors } from '@/lib/chart-colors';
import { oversight } from '@/lib/i18n/messages/oversight';
import { useT } from '@/lib/i18n/use-t';

const m = oversight.lpdp;

interface Props { data: { label: string; composite_score: number }[]; }
export function LpdpChart({ data }: Props) {
  const CHART = useChartColors();
  const { t } = useT();
  return (
    <div className="border rounded-xl p-5">
      <h2 className="text-lg font-semibold mb-3">{t(m.chartTitle)}</h2>
      {/* text-muted-foreground sets `color`, so the chart's currentColor grid/ticks track the theme
          (recharts renders these as SVG attributes where a var() would not resolve). */}
      <div className="text-muted-foreground">
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={data}>
          <CartesianGrid stroke="currentColor" strokeOpacity={0.18} />
          <XAxis dataKey="label" tick={{ fill: 'currentColor', fontSize: 12 }} />
          <YAxis domain={[0,100]} label={{ value: t(m.chartAxis), angle:-90, position:'insideLeft', fill: 'currentColor' }} tick={{ fill: 'currentColor', fontSize: 12 }} />
          <Tooltip />
          {/* Labels ride currentColor too: a bare-string label takes recharts' #808080, 3.75:1 here. */}
          <ReferenceLine y={75} stroke={CHART.threshold} strokeDasharray="4 4" label={{ value: t(m.chartTarget), fill: 'currentColor' }} />
          <Line type="monotone" dataKey="composite_score" stroke={CHART.human} strokeWidth={2} dot={{ r:4 }} />
        </LineChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
}
