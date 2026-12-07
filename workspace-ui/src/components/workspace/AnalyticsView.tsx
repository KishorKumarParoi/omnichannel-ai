import { useMemo, useState } from 'react';
import {
  RiBarChartBoxLine,
  RiCalendarCheckLine,
  RiLineChartLine,
  RiMoneyDollarCircleLine,
  RiPhoneLine,
  RiPieChartLine,
  RiRobot2Line,
  RiSparkling2Line,
} from '@remixicon/react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download } from 'lucide-react';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToastType } from '../../types/omnibook';
import { AIAgent, WorkspaceTenant } from '../../types/workspace';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import {
  DualBarTrendChart,
  ProgressBreakdown,
  SparkAreaTrendChart,
} from './Charts';

type PeriodKey = 'weekly' | 'monthly' | 'yearly';

interface AnalyticsViewProps {
  workspace: WorkspaceTenant;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const CHANNEL_SCOPE_ITEMS = [
  { label: 'All Channels', value: 'All Channels' },
  { label: 'Voice Telephony', value: 'Voice Telephony' },
  { label: 'WhatsApp', value: 'WhatsApp' },
  { label: 'Instagram & Meta', value: 'Instagram & Meta' },
];

export function AnalyticsView({ workspace, onShowToast }: AnalyticsViewProps) {
  const [period, setPeriod] = useState<PeriodKey>('monthly');
  const [channelScope, setChannelScope] = useState('All Channels');

  const factor = period === 'weekly' ? 1 : period === 'monthly' ? 4.2 : 48;
  const totalBaseCalls = workspace.agents.reduce((s, a) => s + a.callsHandled, 0);
  const callsMetric = Math.round((totalBaseCalls / 3) * factor);
  const bookingsMetric = Math.round(callsMetric * 0.34);
  const revenueMetric = bookingsMetric * 145;
  const resolutionRate =
    workspace.agents.length > 0
      ? Number(
          (
            workspace.agents.reduce((s, a) => s + a.aiResolutionRate, 0) /
            workspace.agents.length
          ).toFixed(1),
        )
      : 91.0;

  const analyticsStats: Stat[] = [
    {
      icon: RiPhoneLine,
      label: `Inbound Calls (${channelScope})`,
      value: callsMetric.toLocaleString(),
      delta: '+14.8%',
      deltaColor: 'lime',
      tone: 'blue',
      caption: period === 'weekly' ? 'Prior week' : period === 'monthly' ? 'Prior month' : 'Prior year',
      hint: 'Inbound call volume normalized for the selected reporting interval and channel filter.',
    },
    {
      icon: RiSparkling2Line,
      label: 'AI Resolution Rate',
      value: `${resolutionRate}%`,
      delta: '+3.1 pts',
      deltaColor: 'lime',
      tone: 'emerald',
      caption: 'Auto-resolved',
      hint: 'Percentage of inquiries completed autonomously without live agent transfer.',
    },
    {
      icon: RiCalendarCheckLine,
      label: 'Booked Consultations',
      value: bookingsMetric.toLocaleString(),
      delta: '+19.2%',
      deltaColor: 'lime',
      tone: 'purple',
      caption: 'Booked leads',
      hint: 'Confirmed calendar appointments booked directly inside voice and messaging flows.',
    },
    {
      icon: RiMoneyDollarCircleLine,
      label: 'Est. Revenue Captured',
      value: new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 0,
      }).format(revenueMetric),
      delta: 'Active',
      deltaColor: 'lime',
      tone: 'orange',
      caption: 'Auto-reminded',
      hint: 'Estimated booking pipeline value protected with automated WhatsApp & Email reminders.',
    },
  ];

  const agentColumns = useMemo<ColumnDef<AIAgent>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'AI Agent',
        cell: ({ row }) => (
          <span title={row.original.name} className="block max-w-[200px] truncate font-semibold text-foreground">
            {row.original.name}
          </span>
        ),
      },
      {
        id: 'calls',
        accessorKey: 'callsHandled',
        header: 'Calls',
        cell: ({ row }) => (
          <span className="font-mono tabular-nums">{row.original.callsHandled.toLocaleString()}</span>
        ),
      },
      {
        id: 'resolution',
        accessorKey: 'aiResolutionRate',
        header: 'AI Resolution',
        cell: ({ row }) => (
          <span className="font-mono font-semibold text-status-success tabular-nums">
            {row.original.aiResolutionRate}%
          </span>
        ),
      },
      {
        id: 'handleTime',
        accessorKey: 'avgHandleTime',
        header: 'Avg Handle',
        cell: ({ row }) => (
          <span className="font-mono text-muted-foreground tabular-nums">
            {row.original.avgHandleTime}
          </span>
        ),
      },
      {
        id: 'csat',
        accessorKey: 'csat',
        header: () => <span className="block text-right">CSAT</span>,
        cell: ({ row }) => (
          <span className="block text-right font-mono font-bold text-brand tabular-nums">
            {row.original.csat}
          </span>
        ),
      },
    ],
    [],
  );

  const commSeries =
    period === 'weekly'
      ? [
          { label: 'Mon', primary: 68, secondary: 5 },
          { label: 'Tue', primary: 84, secondary: 4 },
          { label: 'Wed', primary: 92, secondary: 6 },
          { label: 'Thu', primary: 88, secondary: 5 },
          { label: 'Fri', primary: 95, secondary: 7 },
          { label: 'Sat', primary: 64, secondary: 4 },
          { label: 'Sun', primary: 51, secondary: 3 },
        ]
      : period === 'monthly'
        ? [
            { label: 'Wk 1', primary: 420, secondary: 28 },
            { label: 'Wk 2', primary: 465, secondary: 24 },
            { label: 'Wk 3', primary: 510, secondary: 22 },
            { label: 'Wk 4', primary: 548, secondary: 19 },
          ]
        : [
            { label: 'Q1', primary: 4120, secondary: 310 },
            { label: 'Q2', primary: 4890, secondary: 280 },
            { label: 'Q3', primary: 5640, secondary: 245 },
            { label: 'Q4', primary: 6320, secondary: 210 },
          ];

  const growthSeries =
    period === 'weekly'
      ? [
          { label: 'Mon', value: 21 },
          { label: 'Tue', value: 29 },
          { label: 'Wed', value: 33 },
          { label: 'Thu', value: 31 },
          { label: 'Fri', value: 36 },
          { label: 'Sat', value: 24 },
          { label: 'Sun', value: 19 },
        ]
      : period === 'monthly'
        ? [
            { label: 'Wk 1', value: 142 },
            { label: 'Wk 2', value: 168 },
            { label: 'Wk 3', value: 194 },
            { label: 'Wk 4', value: 218 },
          ]
        : [
            { label: 'Q1', value: 1410 },
            { label: 'Q2', value: 1790 },
            { label: 'Q3', value: 2140 },
            { label: 'Q4', value: 2560 },
          ];

  function handleExportReport() {
    onShowToast(
      `Exported ${period} communication & business analytics report (CSV mock) for ${workspace.name}.`,
      'success'
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Communication & Business Analytics"
        description="Deep performance breakdown across AI receptionist handling, channel conversion, and business growth."
        actions={
          <>
            <SegmentedControl
              aria-label="Analytics period"
              selectedKeys={[period]}
              onSelectionChange={(keys) => {
                const next = [...keys][0] as PeriodKey | undefined;
                if (next) setPeriod(next);
              }}
            >
              {(['weekly', 'monthly', 'yearly'] as PeriodKey[]).map((p) => (
                <SegmentedControlItem key={p} id={p} className="capitalize">
                  {p}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>

            <Select
              items={CHANNEL_SCOPE_ITEMS}
              value={channelScope}
              onValueChange={(val) => {
                if (val) setChannelScope(val);
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter analytics by channel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectGroup>
                  {CHANNEL_SCOPE_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={Download}
              onClick={handleExportReport}
            >
              Export Report
            </BoardPillAction>
          </>
        }
      />

      <StatCards variant="footer" stats={analyticsStats} columns={4} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <BoardTrayCard
          title="Communication Analytics — Answered vs. Missed"
          description={`Call handling reliability across ${period} intervals`}
          icon={RiBarChartBoxLine}
          iconTone="info"
          bodyVariant="tray"
          className="xl:col-span-6"
        >
          <BoardInnerCard className="p-4">
            <DualBarTrendChart
              data={commSeries}
              primaryLabel="AI Answered"
              secondaryLabel="Missed / Dropped"
            />
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="Business Analytics — Customer Growth & Bookings"
          description="Confirmed appointments generated from inbound inquiries"
          icon={RiLineChartLine}
          iconTone="success"
          bodyVariant="tray"
          className="xl:col-span-6"
        >
          <BoardInnerCard className="p-4">
            <SparkAreaTrendChart data={growthSeries} valueSuffix=" bookings" />
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title="Booking Source Attribution"
          description="Conversion mix across inbound telephony & messaging"
          icon={RiPieChartLine}
          iconTone="purple"
          bodyVariant="tray"
          className="lg:col-span-5"
        >
          <BoardInnerCard className="p-4">
            <ProgressBreakdown
              items={[
                { label: 'Voice Receptionist', value: 44, total: 100, colorClass: 'bg-primary' },
                {
                  label: 'WhatsApp Messaging',
                  value: 31,
                  total: 100,
                  colorClass: 'bg-status-success',
                },
                {
                  label: 'Instagram DM',
                  value: 16,
                  total: 100,
                  colorClass: 'bg-channel-instagram',
                },
                {
                  label: 'Web Chat & Messenger',
                  value: 9,
                  total: 100,
                  colorClass: 'bg-channel-web',
                },
              ]}
            />
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="Agent Performance Comparison"
          description="Autonomous resolution rate & call throughput per agent"
          icon={RiRobot2Line}
          iconTone="info"
          bodyVariant="flush"
          className="lg:col-span-7"
        >
          {workspace.agents.length === 0 ? (
            <div className="p-6">
              <Empty className="py-6">
                <EmptyHeader>
                  <EmptyTitle>No AI agents available</EmptyTitle>
                  <EmptyDescription>
                    Add an AI receptionist agent to compare performance metrics.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          ) : (
            <BoardDataTable
              ariaLabel="Agent performance comparison"
              data={workspace.agents}
              columns={agentColumns}
              getRowId={(row) => row.id}
              pageSize={5}
              initialSorting={[{ id: 'calls', desc: true }]}
              itemLabel="agents"
              minWidthClassName="min-w-[560px]"
            />
          )}
        </BoardTrayCard>
      </div>
    </div>
  );
}
