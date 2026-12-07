import { useState } from 'react';
import { getLocalTimeZone } from '@internationalized/date';
import {
  RiBarChartBoxLine,
  RiChat3Line,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiEmotionHappyLine,
  RiLineChartLine,
  RiPhoneLine,
  RiRobot2Line,
  RiSparkling2Line,
  RiTimeLine,
  RiUserHeartLine,
} from '@remixicon/react';
import { ArrowUpRight, Bot, Plus } from 'lucide-react';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import {
  DateRangePicker,
  type DateRangeValue,
} from '@/components/base/date-picker/date-range-picker';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Badge } from '@/components/ui/badge';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';
import { ROLE_PERMISSIONS } from '../../data/workspaceData';
import {
  WorkspaceRole,
  WorkspaceSection,
  WorkspaceTenant,
} from '../../types/workspace';
import { formatNumber, getInitials, pluralize } from '../../utils/formatters';
import {
  BoardInnerButtonCard,
  BoardInnerCard,
  BoardPillAction,
  BoardStatusTile,
  BoardTrayCard,
} from './BoardSurface';
import {
  DualBarTrendChart,
  HourlyDistributionChart,
  SparkAreaTrendChart,
} from './Charts';

type DateRangeKey = '7d' | '30d' | '90d';

interface DashboardViewProps {
  workspace: WorkspaceTenant;
  activeRole: WorkspaceRole;
  onNavigate: (section: WorkspaceSection) => void;
  onInspectCall: (callId: string) => void;
  onInspectCustomer: (customerId: string) => void;
}

const RANGE_MULTIPLIER: Record<DateRangeKey, number> = {
  '7d': 1,
  '30d': 4.1,
  '90d': 12.2,
};

export function DashboardView({
  workspace,
  activeRole,
  onNavigate,
  onInspectCall,
  onInspectCustomer,
}: DashboardViewProps) {
  const [dateRange, setDateRange] = useState<DateRangeKey>('30d');
  const [customRange, setCustomRange] = useState<DateRangeValue | null>(null);
  const [activityGranularity, setActivityGranularity] = useState<'daily' | 'weekly'>('daily');

  const allowed = ROLE_PERMISSIONS[activeRole];
  const mult = customRange
    ? Math.max(
        1,
        Math.round(
          (customRange.end.toDate(getLocalTimeZone()).getTime() -
            customRange.start.toDate(getLocalTimeZone()).getTime()) /
            86_400_000,
        ) + 1,
      ) / 7
    : RANGE_MULTIPLIER[dateRange];

  const baseCalls = workspace.agents.reduce((sum, a) => sum + a.callsHandled, 0);
  const totalCalls = Math.round((baseCalls / 4) * mult);
  const missedCalls =
    totalCalls === 0 ? 0 : Math.min(totalCalls, Math.round(totalCalls * 0.068));
  const answeredCalls = Math.max(0, totalCalls - missedCalls);
  const totalConversations = Math.round(totalCalls * 1.42);
  const answerRate =
    totalCalls === 0 ? 0 : Math.round((answeredCalls / totalCalls) * 100);
  const avgResolution =
    workspace.agents.length > 0
      ? (
          workspace.agents.reduce((sum, a) => sum + a.aiResolutionRate, 0) /
          workspace.agents.length
        ).toFixed(1)
      : '0.0';
  const avgCsat =
    workspace.agents.length > 0
      ? (
          workspace.agents.reduce((sum, a) => sum + a.csat, 0) /
          workspace.agents.length
        ).toFixed(1)
      : '0.0';
  const conversionRate =
    totalCalls === 0
      ? '0%'
      : workspace.id === 'ws-vertex'
        ? '34.8%'
        : workspace.id === 'ws-solace'
          ? '29.4%'
          : '32.6%';
  const avgDuration = workspace.agents[0]?.avgHandleTime ?? '—';

  const primaryStats: Stat[] = [
    {
      icon: RiPhoneLine,
      label: 'Total Calls',
      value: totalCalls.toLocaleString(),
      delta: '+12.4%',
      deltaColor: 'lime',
      tone: 'blue',
      caption: customRange ? 'Selected range' : `Last ${dateRange.toUpperCase()}`,
      hint: 'Inbound calls handled across all provisioned phone numbers in this tenant.',
    },
    {
      icon: RiCheckboxCircleLine,
      label: 'Answered Calls',
      value: answeredCalls.toLocaleString(),
      delta: `${answerRate}%`,
      deltaColor: 'lime',
      tone: 'emerald',
      caption: 'Answer rate',
      hint: 'Calls answered instantaneously by an AI receptionist with zero hold queue.',
    },
    {
      icon: RiCloseCircleLine,
      label: 'Missed Calls',
      value: missedCalls.toLocaleString(),
      delta: '-18.2%',
      deltaColor: 'lime',
      tone: 'orange',
      caption: 'Vs prior period',
      hint: 'Caller hangups or carrier drops prior to AI greeting completion.',
    },
    {
      icon: RiChat3Line,
      label: 'Conversations',
      value: totalConversations.toLocaleString(),
      delta: '+16.1%',
      deltaColor: 'lime',
      tone: 'purple',
      caption: 'Active threads',
      hint: 'Combined WhatsApp, Instagram, Messenger, and Web Chat sessions.',
    },
  ];

  const secondaryStats: Stat[] = [
    {
      icon: RiSparkling2Line,
      label: 'AI Handling Rate',
      value: `${avgResolution}%`,
      delta: 'Autonomous',
      deltaColor: 'lime',
      tone: 'emerald',
    },
    {
      icon: RiTimeLine,
      label: 'Avg Call Duration',
      value: avgDuration,
      delta: '-14s speed',
      deltaColor: 'lime',
      tone: 'blue',
    },
    {
      icon: RiEmotionHappyLine,
      label: 'Customer Satisfaction',
      value: workspace.feedback.length > 0 || workspace.agents.length > 0 ? `${avgCsat} / 5` : '—',
      delta: pluralize(workspace.feedback.length, 'review'),
      deltaColor: 'neutral',
      tone: 'purple',
    },
    {
      icon: RiLineChartLine,
      label: 'Conversion Rate',
      value: conversionRate,
      delta: '+4.2 pts',
      deltaColor: 'lime',
      tone: 'orange',
    },
  ];

  const volumeData =
    activityGranularity === 'daily'
      ? [
          {
            label: 'Mon',
            primary: Math.round(totalCalls * 0.13),
            secondary: Math.round(missedCalls * 0.14),
          },
          {
            label: 'Tue',
            primary: Math.round(totalCalls * 0.16),
            secondary: Math.round(missedCalls * 0.12),
          },
          {
            label: 'Wed',
            primary: Math.round(totalCalls * 0.18),
            secondary: Math.round(missedCalls * 0.16),
          },
          {
            label: 'Thu',
            primary: Math.round(totalCalls * 0.17),
            secondary: Math.round(missedCalls * 0.15),
          },
          {
            label: 'Fri',
            primary: Math.round(totalCalls * 0.15),
            secondary: Math.round(missedCalls * 0.18),
          },
          {
            label: 'Sat',
            primary: Math.round(totalCalls * 0.11),
            secondary: Math.round(missedCalls * 0.13),
          },
          {
            label: 'Sun',
            primary: Math.round(totalCalls * 0.1),
            secondary: Math.round(missedCalls * 0.12),
          },
        ]
      : [
          {
            label: 'Wk 1',
            primary: Math.round(totalCalls * 0.21),
            secondary: Math.round(missedCalls * 0.28),
          },
          {
            label: 'Wk 2',
            primary: Math.round(totalCalls * 0.24),
            secondary: Math.round(missedCalls * 0.25),
          },
          {
            label: 'Wk 3',
            primary: Math.round(totalCalls * 0.26),
            secondary: Math.round(missedCalls * 0.24),
          },
          {
            label: 'Wk 4',
            primary: Math.round(totalCalls * 0.29),
            secondary: Math.round(missedCalls * 0.23),
          },
        ];

  const conversationTrend = [
    { label: 'Mon', value: Math.round(totalConversations * 0.12) },
    { label: 'Tue', value: Math.round(totalConversations * 0.15) },
    { label: 'Wed', value: Math.round(totalConversations * 0.17) },
    { label: 'Thu', value: Math.round(totalConversations * 0.16) },
    { label: 'Fri', value: Math.round(totalConversations * 0.18) },
    { label: 'Sat', value: Math.round(totalConversations * 0.11) },
    { label: 'Sun', value: Math.round(totalConversations * 0.11) },
  ];

  const peakHours = [
    { hour: '8a', calls: 18 },
    { hour: '9a', calls: 34 },
    { hour: '10a', calls: 52 },
    { hour: '11a', calls: 61 },
    { hour: '12p', calls: 44 },
    { hour: '1p', calls: 38 },
    { hour: '2p', calls: 56 },
    { hour: '3p', calls: 49 },
    { hour: '4p', calls: 42 },
    { hour: '5p', calls: 31 },
    { hour: '6p', calls: 24 },
    { hour: '7p', calls: 15 },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
            <h1 className="font-display text-2xl font-bold tracking-tight break-words text-foreground">
              {workspace.name}
            </h1>
            <Badge variant="info" className="font-mono text-[10px] tabular-nums">
              {workspace.phoneNumbers[0]?.number ?? 'Unassigned'}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {workspace.industry} ·{' '}
            {pluralize(
              workspace.agents.filter((a) => a.status === 'Active').length,
              'active AI receptionist'
            )}{' '}
            handling Voice, WhatsApp &amp; social channels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <DateRangePicker
            value={customRange}
            onChange={(next) => setCustomRange(next)}
            placeholder="Custom range"
            aria-label="Custom dashboard date range"
          />

          <SegmentedControl
            aria-label="Dashboard date range"
            allowEmpty
            selectedKeys={customRange ? [] : [dateRange]}
            onSelectionChange={(keys) => {
              const next = [...keys][0] as DateRangeKey | undefined;
              if (next) {
                setCustomRange(null);
                setDateRange(next);
              }
            }}
          >
            {(['7d', '30d', '90d'] as DateRangeKey[]).map((range) => (
              <SegmentedControlItem key={range} id={range} className="font-mono text-xs font-semibold">
                {range.toUpperCase()}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>

          {allowed.includes('agents') && (
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Plus}
              onClick={() => onNavigate('agents')}
            >
              AI Agents
            </BoardPillAction>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <StatCards variant="footer" stats={primaryStats} columns={4} />
        <StatCards variant="plain" stats={secondaryStats} columns={4} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <BoardTrayCard
          title="Call Volume & Answered vs. Missed"
          description={`${activityGranularity === 'daily' ? 'Daily activity breakdown' : 'Weekly activity rollup'} across provisioned numbers`}
          icon={RiBarChartBoxLine}
          iconTone="info"
          action={
            <SegmentedControl
              aria-label="Activity granularity"
              selectedKeys={[activityGranularity]}
              onSelectionChange={(keys) => {
                const next = [...keys][0] as 'daily' | 'weekly' | undefined;
                if (next) setActivityGranularity(next);
              }}
            >
              <SegmentedControlItem id="daily" className="text-xs font-medium">
                Daily
              </SegmentedControlItem>
              <SegmentedControlItem id="weekly" className="text-xs font-medium">
                Weekly
              </SegmentedControlItem>
            </SegmentedControl>
          }
          bodyVariant="tray"
          className="xl:col-span-7"
        >
          <BoardInnerCard className="p-4">
            <DualBarTrendChart
              data={volumeData}
              primaryLabel="Answered Calls"
              secondaryLabel="Missed Calls"
            />
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="Omnichannel Conversation Trends"
          description="WhatsApp, Instagram, Messenger & Web volume"
          icon={RiChat3Line}
          iconTone="purple"
          action={
            <BoardPillAction
              variant="secondary"
              size="xs"
              trailingIcon={ArrowUpRight}
              onClick={() => onNavigate('conversations')}
            >
              Inbox
            </BoardPillAction>
          }
          bodyVariant="tray"
          className="xl:col-span-5"
        >
          <BoardInnerCard className="p-4">
            <SparkAreaTrendChart data={conversationTrend} valueSuffix=" threads" />
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title="Peak Calling Hours"
          description={`Hourly inbound call distribution (${workspace.timezone})`}
          icon={RiTimeLine}
          iconTone="warning"
          bodyVariant="tray"
          className="lg:col-span-5"
        >
          <BoardInnerCard className="p-4">
            <HourlyDistributionChart data={peakHours} />
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="Active AI Receptionist Agents"
          description="Live resolution rate & assigned phone lines"
          icon={RiRobot2Line}
          iconTone="success"
          action={
            allowed.includes('agents') ? (
              <BoardPillAction
                variant="secondary"
                size="xs"
                trailingIcon={ArrowUpRight}
                onClick={() => onNavigate('agents')}
              >
                Manage All
              </BoardPillAction>
            ) : undefined
          }
          bodyVariant="tray"
          className="lg:col-span-7"
        >
          {workspace.agents.length === 0 ? (
            <BoardInnerCard className="py-6">
              <Empty className="border-0 py-4">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Bot />
                  </EmptyMedia>
                  <EmptyTitle>No AI receptionist agents yet</EmptyTitle>
                  <EmptyDescription>
                    Configure an AI agent to handle inbound calls and chats.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </BoardInnerCard>
          ) : (
            <div className="flex flex-col gap-2">
              {workspace.agents.slice(0, 5).map((agent) => (
                <BoardInnerCard
                  key={agent.id}
                  className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <BoardStatusTile
                      icon={Bot}
                      tone={agent.status === 'Active' ? 'info' : agent.status === 'Paused' ? 'warning' : 'neutral'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        title={agent.name}
                        className="truncate text-xs font-semibold text-text-primary"
                      >
                        {agent.name}
                      </div>
                      <div
                        title={`${agent.assignedNumber} · ${agent.channels.join(', ')}`}
                        className="truncate font-mono text-[11px] text-text-secondary"
                      >
                        {agent.assignedNumber} · {agent.channels.join(', ')}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] tabular-nums">
                    <span className="font-semibold text-text-primary">
                      {formatNumber(agent.aiResolutionRate)}% AI
                    </span>
                    <Badge
                      variant={
                        agent.status === 'Active'
                          ? 'success'
                          : agent.status === 'Paused'
                            ? 'warning'
                            : 'secondary'
                      }
                    >
                      {agent.status}
                    </Badge>
                  </div>
                </BoardInnerCard>
              ))}
            </div>
          )}
        </BoardTrayCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BoardTrayCard
          title="Recent Workspace Activity"
          description="Latest AI & operator call handoffs"
          icon={RiPhoneLine}
          iconTone="info"
          action={
            <BoardPillAction
              variant="secondary"
              size="xs"
              trailingIcon={ArrowUpRight}
              onClick={() => onNavigate('call-logs')}
            >
              View Call Logs
            </BoardPillAction>
          }
          bodyVariant="tray"
        >
          {workspace.callLogs.length === 0 ? (
            <BoardInnerCard className="py-6">
              <Empty className="border-0 py-4">
                <EmptyHeader>
                  <EmptyTitle>No recent call activity</EmptyTitle>
                </EmptyHeader>
              </Empty>
            </BoardInnerCard>
          ) : (
            <div className="flex flex-col gap-2">
              {workspace.callLogs.slice(0, 4).map((call) => (
                <BoardInnerButtonCard
                  key={call.id}
                  onClick={() => onInspectCall(call.id)}
                  className="flex items-start justify-between gap-3"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <BoardStatusTile
                      icon={RiPhoneLine}
                      tone={
                        call.status === 'Answered'
                          ? 'success'
                          : call.status === 'Escalated'
                            ? 'info'
                            : 'error'
                      }
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-text-primary">
                        {call.callerName} · {call.outcome}
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[11px] text-text-secondary">
                        {call.summary}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-[10px] text-text-tertiary tabular-nums">
                      {call.durationLabel}
                    </div>
                    <div
                      className={cn(
                        'font-mono text-[10px] font-semibold',
                        call.status === 'Answered'
                          ? 'text-status-success'
                          : call.status === 'Escalated'
                            ? 'text-brand'
                            : 'text-destructive'
                      )}
                    >
                      {call.status}
                    </div>
                  </div>
                </BoardInnerButtonCard>
              ))}
            </div>
          )}
        </BoardTrayCard>

        <BoardTrayCard
          title="Recent Customer Interactions"
          description="Latest omnichannel booking & intake updates"
          icon={RiUserHeartLine}
          iconTone="purple"
          action={
            <BoardPillAction
              variant="secondary"
              size="xs"
              trailingIcon={ArrowUpRight}
              onClick={() => onNavigate('crm')}
            >
              Open CRM
            </BoardPillAction>
          }
          bodyVariant="tray"
        >
          {workspace.customers.length === 0 ? (
            <BoardInnerCard className="py-6">
              <Empty className="border-0 py-4">
                <EmptyHeader>
                  <EmptyTitle>No customer interactions yet</EmptyTitle>
                </EmptyHeader>
              </Empty>
            </BoardInnerCard>
          ) : (
            <div className="flex flex-col gap-2">
              {workspace.customers.slice(0, 4).map((cust) => (
                <BoardInnerButtonCard
                  key={cust.id}
                  onClick={() => onInspectCustomer(cust.id)}
                  className="flex items-center justify-between gap-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <BoardStatusTile
                      initials={getInitials(cust.name)}
                      tone={cust.status === 'VIP' ? 'purple' : cust.status === 'Active' ? 'info' : 'neutral'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          title={cust.name}
                          className="truncate text-xs font-semibold text-text-primary"
                        >
                          {cust.name}
                        </span>
                        <Badge variant="info" className="h-4 shrink-0 px-1.5 font-mono text-[10px]">
                          {cust.status}
                        </Badge>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-text-secondary">
                        {cust.activities[0]?.summary ?? cust.companyOrSegment}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-[10px] text-text-tertiary tabular-nums">
                    {cust.lastInteraction}
                  </div>
                </BoardInnerButtonCard>
              ))}
            </div>
          )}
        </BoardTrayCard>
      </div>
    </div>
  );
}
