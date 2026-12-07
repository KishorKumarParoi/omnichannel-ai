import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import {
  ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { Progress, ProgressIndicator, ProgressTrack } from '@/components/ui/progress';
import { BoardStatusTile } from './BoardSurface';

export interface DualBarPoint {
  label: string;
  primary: number;
  secondary?: number;
}

interface DualBarTrendChartProps {
  data: DualBarPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  height?: number;
  unitSuffix?: string;
}

export function DualBarTrendChart({
  data,
  primaryLabel,
  secondaryLabel,
  height = 210,
}: DualBarTrendChartProps) {
  if (data.length === 0) {
    return (
      <div className="rounded-xl border border-separator-border/60 bg-background-primary-default p-3 shadow-card">
        <Empty className="border-0 p-4" style={{ height }}>
          <EmptyHeader>
            <BoardStatusTile icon={BarChart3} tone="neutral" size="md" />
            <EmptyTitle>No activity data available</EmptyTitle>
            <EmptyDescription>Call volume will appear here once calls arrive.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const chartConfig: ChartConfig = {
    primary: {
      label: primaryLabel,
      color: 'var(--chart-1)',
    },
    ...(secondaryLabel
      ? {
          secondary: {
            label: secondaryLabel,
            color: 'var(--chart-4)',
          },
        }
      : {}),
  };

  return (
    <div className="min-w-0 rounded-xl border border-separator-border/60 bg-background-primary-default p-3 shadow-card">
      <ChartContainer config={chartConfig} className="w-full" style={{ height }}>
        <BarChart accessibilityLayer data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} tickMargin={8} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="primary" stackId="a" fill="var(--color-primary)" radius={[0, 0, 4, 4]} />
          {secondaryLabel && (
            <Bar
              dataKey="secondary"
              stackId="a"
              fill="var(--color-secondary)"
              radius={[4, 4, 0, 0]}
            />
          )}
        </BarChart>
      </ChartContainer>
    </div>
  );
}

interface SparkAreaPoint {
  label: string;
  value: number;
}

interface SparkAreaTrendChartProps {
  data: SparkAreaPoint[];
  strokeColor?: string;
  valueSuffix?: string;
  height?: number;
}

export function SparkAreaTrendChart({
  data,
  strokeColor = 'var(--chart-1)',
  valueSuffix = '',
  height = 210,
}: SparkAreaTrendChartProps) {
  if (data.length === 0) {
    return (
      <div className="rounded-xl border border-separator-border/60 bg-background-primary-default p-3 shadow-card">
        <Empty className="border-0 p-4" style={{ height }}>
          <EmptyHeader>
            <BoardStatusTile icon={BarChart3} tone="neutral" size="md" />
            <EmptyTitle>No trend data available</EmptyTitle>
            <EmptyDescription>Trends populate automatically from activity logs.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const chartConfig: ChartConfig = {
    value: {
      label: valueSuffix.trim() || 'Volume',
      color: strokeColor,
    },
  };

  return (
    <div className="min-w-0 rounded-xl border border-separator-border/60 bg-background-primary-default p-3 shadow-card">
      <ChartContainer config={chartConfig} className="w-full" style={{ height }}>
        <AreaChart accessibilityLayer data={data} margin={{ top: 10, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} tickMargin={8} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
          <Area
            dataKey="value"
            type="monotone"
            fill="var(--color-value)"
            fillOpacity={0.16}
            stroke="var(--color-value)"
            strokeWidth={2}
          />
        </AreaChart>
      </ChartContainer>
    </div>
  );
}

interface HourlyPoint {
  hour: string;
  calls: number;
}

export function HourlyDistributionChart({ data }: { data: HourlyPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="rounded-xl border border-separator-border/60 bg-background-primary-default p-3 shadow-card">
        <Empty className="h-36 border-0 p-4">
          <EmptyHeader>
            <BoardStatusTile icon={BarChart3} tone="neutral" size="sm" />
            <EmptyTitle>No hourly call data</EmptyTitle>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const chartConfig: ChartConfig = {
    calls: {
      label: 'Calls',
      color: 'var(--chart-1)',
    },
  };

  return (
    <div className="min-w-0 rounded-xl border border-separator-border/60 bg-background-primary-default p-3 shadow-card">
      <ChartContainer config={chartConfig} className="h-44 w-full">
        <BarChart accessibilityLayer data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="hour" tickLine={false} tickMargin={6} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="calls" fill="var(--color-calls)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ChartContainer>
    </div>
  );
}

export interface BreakdownItem {
  label: string;
  value: number;
  total: number;
  colorClass?: string;
}

export function ProgressBreakdown({ items }: { items: BreakdownItem[] }) {
  return (
    <div className="flex flex-col gap-3">
      {items.map((item) => {
        const rawPct = item.total > 0 ? Math.round((item.value / item.total) * 100) : 0;
        const pct = Math.min(100, Math.max(0, rawPct));
        return (
          <Progress key={item.label} value={pct} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate font-medium text-text-primary">{item.label}</span>
              <span className="shrink-0 rounded-full bg-background-secondary-default px-2 py-0.5 text-caption-1-medium text-text-secondary tabular-nums">
                {item.value.toLocaleString()} ({rawPct}%)
              </span>
            </div>
            <ProgressTrack className="h-2 bg-background-secondary-default">
              <ProgressIndicator
                className={
                  item.colorClass
                    ? `${item.colorClass} transition-[width,transform] duration-300 ease-[var(--ease-out-ui)] motion-reduce:transition-none`
                    : 'bg-primary transition-[width,transform] duration-300 ease-[var(--ease-out-ui)] motion-reduce:transition-none'
                }
              />
            </ProgressTrack>
          </Progress>
        );
      })}
    </div>
  );
}
