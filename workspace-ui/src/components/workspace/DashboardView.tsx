import { useCallback, useEffect, useMemo, useState } from 'react';
import { getLocalTimeZone } from '@internationalized/date';
import {
  RiBarChartBoxLine,
  RiChat3Line,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiEmotionHappyLine,
  RiFileShield2Line,
  RiLineChartLine,
  RiMoneyDollarCircleLine,
  RiPhoneLine,
  RiRobot2Line,
  RiSparkling2Line,
  RiTimeLine,
  RiUserHeartLine,
} from '@remixicon/react';
import {
  ArrowUpRight,
  Bot,
  CalendarClock,
  Download,
  Headphones,
  Plus,
  RefreshCw,
  Rocket,
  UserCheck,
} from 'lucide-react';
import {
  type EnrichedVoiceCallRecord,
  type LiveAppointmentRecord,
  getWorkspaceAuthHeaders,
  getWorkspaceDashboardLive,
  importWorkspaceVapiAccount,
} from '../../data/apiClient';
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
  AdminDashboardView,
  ManagerDashboardView,
  MemberDashboardView,
} from './RoleDashboards';
import type { ToastType } from '../../types/omnibook';

import {
  DualBarTrendChart,
  HourlyDistributionChart,
  SparkAreaTrendChart,
} from './Charts';

type DateRangeKey = '7d' | '30d' | '90d';

interface DashboardViewProps {
  workspace: WorkspaceTenant;
  activeRole: WorkspaceRole;
  currentUserEmail?: string;
  currentUserName?: string;
  onNavigate: (section: WorkspaceSection) => void;
  onInspectCall: (callId: string) => void;
  onInspectCustomer: (customerId: string) => void;
  onShowToast?: (msg: string, type?: ToastType) => void;
}

const RANGE_MULTIPLIER: Record<DateRangeKey, number> = {
  '7d': 1,
  '30d': 4.1,
  '90d': 12.2,
};

function sanitizeProviderLabel(raw?: string): string {
  if (!raw) return 'OmniVoice Engine';
  const lower = raw.toLowerCase();
  if (lower.includes('vapi') || lower.includes('platform')) return 'OmniVoice Engine';
  if (lower.includes('tts') || lower.includes('cartesia') || lower.includes('eleven')) {
    return 'Studio Voice HD';
  }
  if (lower.includes('stt') || lower.includes('deepgram')) return 'Neural Speech HD';
  if (lower.includes('telephony') || lower.includes('twilio') || lower.includes('telnyx') || lower.includes('transport')) {
    return 'Cloud Telephony';
  }
  return raw;
}

export function DashboardView({
  workspace,
  activeRole,
  currentUserEmail,
  currentUserName,
  onNavigate,
  onInspectCall,
  onInspectCustomer,
  onShowToast,
}: DashboardViewProps) {
  const [dateRange, setDateRange] = useState<DateRangeKey>('30d');
  const [customRange, setCustomRange] = useState<DateRangeValue | null>(null);
  const [activityGranularity, setActivityGranularity] = useState<'daily' | 'weekly'>('daily');
  const [liveCostSnapshot, setLiveCostSnapshot] = useState<{
    source: string;
    total_cost_usd: number;
    avg_cost_per_call_usd: number;
    total_minutes: number;
    total_calls: number;
    top_provider: string;
  } | null>(null);
  const [liveAuditEvents, setLiveAuditEvents] = useState<
    Array<{ id: string; category: string; action: string; actor: string; target: string; created_at: string }>
  >([]);
  const [liveCalls, setLiveCalls] = useState<EnrichedVoiceCallRecord[]>([]);
  const [liveAppointments, setLiveAppointments] = useState<LiveAppointmentRecord[]>([]);
  const [liveSource, setLiveSource] = useState<'live_voice' | 'local_store' | 'workspace_seed'>('workspace_seed');
  const [liveSyncedAt, setLiveSyncedAt] = useState<string>('');
  const [liveAutoSync, setLiveAutoSync] = useState<boolean>(true);
  const [isImportingVapi, setIsImportingVapi] = useState<boolean>(false);
  const [isRefreshingLive, setIsRefreshingLive] = useState<boolean>(false);

  const fallbackAgentName = workspace.agents[0]?.name ?? 'OmniVoice Concierge';

  const loadDashboardTelemetry = useCallback(
    async (signal?: AbortSignal) => {
      const tid = encodeURIComponent(workspace.id);
      const days = dateRange === '7d' ? 7 : dateRange === '90d' ? 90 : 30;
      const headers = getWorkspaceAuthHeaders(workspace.id);
      setIsRefreshingLive(true);
      try {
        const [liveRes, costRes, auditRes] = await Promise.all([
          getWorkspaceDashboardLive(workspace.id, fallbackAgentName, 200),
          fetch(`/api/voice/cost-report?tenant_id=${tid}&period_days=${days}`, {
            headers,
            signal,
          }).catch(() => null),
          fetch(`/api/voice/audit-report?tenant_id=${tid}&limit=5`, {
            headers,
            signal,
          }).catch(() => null),
        ]);

        if (liveRes.source === 'live') {
          setLiveCalls(liveRes.data.callLogs);
          setLiveAppointments(liveRes.data.appointments);
          setLiveSource(liveRes.data.source);
          if (liveRes.data.syncedAt) {
            setLiveSyncedAt(liveRes.data.syncedAt);
          }
        }
        if (costRes && costRes.ok) {
          const costData = (await costRes.json()) as {
            source?: string;
            totals?: {
              total_cost_usd?: number;
              avg_cost_per_call_usd?: number;
              total_minutes?: number;
              total_calls?: number;
            };
            by_provider?: Array<{ provider: string; cost_usd: number }>;
          };
          if (costData.totals && (costData.totals.total_calls ?? 0) > 0) {
            const top = [...(costData.by_provider ?? [])].sort((a, b) => b.cost_usd - a.cost_usd)[0];
            setLiveCostSnapshot({
              source: costData.source ?? 'local_store',
              total_cost_usd: Number(costData.totals.total_cost_usd ?? 0),
              avg_cost_per_call_usd: Number(costData.totals.avg_cost_per_call_usd ?? 0),
              total_minutes: Number(costData.totals.total_minutes ?? 0),
              total_calls: Number(costData.totals.total_calls ?? 0),
              top_provider: sanitizeProviderLabel(top?.provider),
            });
          } else {
            setLiveCostSnapshot(null);
          }
        }
        if (auditRes && auditRes.ok) {
          const aData = (await auditRes.json()) as {
            events?: Array<{
              id: string;
              category: string;
              action: string;
              actor: string;
              target: string;
              created_at: string;
            }>;
          };
          setLiveAuditEvents(aData.events ?? []);
        }
      } catch {
        // Fallback to workspace seed props
      } finally {
        setIsRefreshingLive(false);
      }
    },
    [dateRange, fallbackAgentName, workspace.id]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDashboardTelemetry(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadDashboardTelemetry]);

  useEffect(() => {
    if (!liveAutoSync) return undefined;
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadDashboardTelemetry();
    }, 10_000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [liveAutoSync, loadDashboardTelemetry]);

  async function handleImportAllFromVapi() {
    setIsImportingVapi(true);
    try {
      const res = await importWorkspaceVapiAccount(workspace.id, fallbackAgentName, 250);
      if (res.source === 'live' && res.data.vapiConnected) {
        setLiveCalls(res.data.callLogs);
        setLiveAppointments(res.data.appointments);
        setLiveSource('live_voice');
        if (res.data.syncedAt) setLiveSyncedAt(res.data.syncedAt);
        onShowToast?.(
          `Imported ${res.data.importedCalls} Vapi calls, ${res.data.importedAssistants} agents & ${res.data.importedAppointments} appointments.`,
          'success'
        );
      } else {
        onShowToast?.(
          res.data.errors?.[0] || 'Configure or save your Vapi API key first to import account logs.',
          'warning'
        );
      }
      await loadDashboardTelemetry();
    } catch {
      onShowToast?.('Failed importing Vapi account logs.', 'warning');
    } finally {
      setIsImportingVapi(false);
    }
  }

  // Distinct role-specific dashboards for Admin, Manager, and Member
  if (activeRole === 'Admin') {
    return (
      <AdminDashboardView
        workspace={workspace}
        currentUserEmail={currentUserEmail}
        currentUserName={currentUserName}
        onNavigate={onNavigate}
        onInspectCall={onInspectCall}
        onShowToast={onShowToast}
      />
    );
  }
  if (activeRole === 'Manager') {
    return (
      <ManagerDashboardView
        workspace={workspace}
        currentUserEmail={currentUserEmail}
        currentUserName={currentUserName}
        onNavigate={onNavigate}
        onInspectCall={onInspectCall}
        onShowToast={onShowToast}
      />
    );
  }
  if (activeRole === 'Member') {
    return (
      <MemberDashboardView
        workspace={workspace}
        currentUserEmail={currentUserEmail}
        currentUserName={currentUserName}
        onNavigate={onNavigate}
        onInspectCall={onInspectCall}
        onShowToast={onShowToast}
      />
    );
  }

  const activeCallFeed: EnrichedVoiceCallRecord[] = useMemo(() => {
    if (liveCalls.length === 0) return workspace.callLogs;
    const seen = new Set(liveCalls.map((c) => c.id));
    return [...liveCalls, ...workspace.callLogs.filter((c) => !seen.has(c.id))];
  }, [liveCalls, workspace.callLogs]);

  const combinedAppointments: LiveAppointmentRecord[] = useMemo(() => {
    const byKey = new Map<string, LiveAppointmentRecord>();
    for (const appt of liveAppointments) {
      byKey.set(appt.id || `${appt.callerName}:${appt.bookingTime}`, appt);
    }
    for (const call of activeCallFeed) {
      if (!call.appointmentTime) continue;
      const existingMatch = Array.from(byKey.values()).some(
        (a) =>
          (a.callId && a.callId === call.id) ||
          (a.callerName.toLowerCase() === call.callerName.toLowerCase() &&
            a.bookingTime === call.appointmentTime)
      );
      if (!existingMatch) {
        byKey.set(`call-appt-${call.id}`, {
          id: `call-appt-${call.id}`,
          callerName: call.callerName,
          callerPhone: call.phoneNumber,
          callerEmail: '',
          serviceName: call.serviceName || 'AI Voice Booking',
          bookingTime: call.appointmentTime,
          startTime: call.appointmentTime,
          endTime: call.appointmentEndTime || '',
          status: call.appointmentStatus || 'confirmed',
          channel: 'voice',
          stylistName: call.assignedTeammate || call.assignedAgent || call.agentName,
          assignedAgent: call.assignedAgent || call.agentName,
          assignedTeammate: call.assignedTeammate || '',
          callId: call.id,
          notes: '',
          createdAt: call.dateTime,
        });
      }
    }
    return Array.from(byKey.values());
  }, [activeCallFeed, liveAppointments]);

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

  const liveCallCount = activeCallFeed.length;
  const baseCalls = workspace.agents.reduce((sum, a) => sum + a.callsHandled, 0);
  const totalCalls = liveCallCount > 0 ? liveCallCount : Math.round((baseCalls / 4) * mult);
  const liveMissedCount = activeCallFeed.filter((c) =>
    c.status === 'Missed' || /missed|failed|escalated/i.test(String(c.outcome || ''))
  ).length;
  const missedCalls =
    liveCallCount > 0
      ? liveMissedCount
      : totalCalls === 0
        ? 0
        : Math.min(totalCalls, Math.round(totalCalls * 0.068));
  const answeredCalls = Math.max(0, totalCalls - missedCalls);
  const totalConversations =
    workspace.conversations.length > 0
      ? workspace.conversations.length
      : totalCalls;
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
  const bookedCallsCount = Math.max(
    combinedAppointments.length,
    activeCallFeed.filter((c) =>
      Boolean(c.appointmentTime) || /book|confirm|appoint/i.test(String(c.outcome || ''))
    ).length
  );
  const conversionRate =
    totalCalls === 0
      ? '0%'
      : liveCallCount > 0
        ? `${((bookedCallsCount / Math.max(1, liveCallCount)) * 100).toFixed(1)}%`
        : `${Math.min(100, Math.round(answerRate * 0.35))}%`;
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

  const peakHours = (() => {
    const slots = [
      { label: '8a', hour: 8 },
      { label: '9a', hour: 9 },
      { label: '10a', hour: 10 },
      { label: '11a', hour: 11 },
      { label: '12p', hour: 12 },
      { label: '1p', hour: 13 },
      { label: '2p', hour: 14 },
      { label: '3p', hour: 15 },
      { label: '4p', hour: 16 },
      { label: '5p', hour: 17 },
      { label: '6p', hour: 18 },
      { label: '7p', hour: 19 },
    ];
    const counts = new Map<number, number>();
    for (const call of workspace.callLogs) {
      const dt = new Date(call.timestampMs || call.dateTime);
      if (!Number.isNaN(dt.getTime())) {
        const h = dt.getHours();
        counts.set(h, (counts.get(h) ?? 0) + 1);
      }
    }
    return slots.map((s) => ({ hour: s.label, calls: counts.get(s.hour) ?? 0 }));
  })();

  const isFreshEmptyWorkspace =
    workspace.id !== 'ws-sample' &&
    totalCalls === 0 &&
    workspace.callLogs.length === 0 &&
    workspace.agents.length === 0;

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
          <BoardPillAction
            variant="secondary"
            size="xs"
            onClick={() => setLiveAutoSync((v) => !v)}
            className={
              liveAutoSync
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : undefined
            }
          >
            <span
              className={cn(
                'mr-1.5 inline-block size-2 rounded-full',
                liveAutoSync ? 'animate-pulse bg-emerald-400' : 'bg-muted-foreground'
              )}
            />
            {liveAutoSync
              ? `Realtime ON${liveSyncedAt ? ` · ${liveSyncedAt.slice(11, 19)}` : ''}`
              : 'Realtime Paused'}
          </BoardPillAction>

          <BoardPillAction
            variant="secondary"
            size="xs"
            leadingIcon={RefreshCw}
            disabled={isRefreshingLive}
            onClick={() => void loadDashboardTelemetry()}
          >
            {isRefreshingLive ? 'Syncing...' : 'Refresh'}
          </BoardPillAction>

          <BoardPillAction
            variant="secondary"
            size="xs"
            leadingIcon={Download}
            disabled={isImportingVapi}
            onClick={() => void handleImportAllFromVapi()}
          >
            {isImportingVapi ? 'Importing Vapi...' : 'Import Vapi Account'}
          </BoardPillAction>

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
        {isFreshEmptyWorkspace && (
          <BoardTrayCard
            title="Build Your Business From Scratch"
            description="Your workspace is ready. Launch your personalized website, connect a domain & phone number, and assemble a 1–10 agent Voice Squad."
            icon={Rocket}
            iconTone="info"
            action={
              <BoardPillAction
                variant="primary"
                size="sm"
                leadingIcon={Rocket}
                onClick={() => onNavigate('launch-builder')}
              >
                Launch Your Business From Scratch
              </BoardPillAction>
            }
            bodyVariant="tray"
          >
            <BoardInnerCard className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="text-xs text-muted-foreground">
                0 calls · 0 bookings · Start with Step 1 (Website Builder) or jump straight to your AI Voice Squad.
              </div>
              <BoardPillAction
                variant="secondary"
                size="xs"
                trailingIcon={ArrowUpRight}
                onClick={() => onNavigate('launch-builder')}
              >
                Open 4-Step Launchpad
              </BoardPillAction>
            </BoardInnerCard>
          </BoardTrayCard>
        )}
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
          title={`Realtime Vapi Call Logs (${activeCallFeed.length})`}
          description={
            liveSource === 'live_voice'
              ? 'Live & imported calls from your connected Vapi account with booking time & assignments'
              : 'Latest AI & operator call handoffs, booking times, and assignments'
          }
          icon={RiPhoneLine}
          iconTone="info"
          action={
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={liveSource === 'live_voice' ? 'success' : 'secondary'}
                className="font-mono text-[10px]"
              >
                {liveSource === 'live_voice' ? 'Vapi Live' : liveSource === 'local_store' ? 'Imported' : 'Seed'}
              </Badge>
              <BoardPillAction
                variant="secondary"
                size="xs"
                leadingIcon={Download}
                disabled={isImportingVapi}
                onClick={() => void handleImportAllFromVapi()}
              >
                {isImportingVapi ? 'Importing...' : 'Import All'}
              </BoardPillAction>
              <BoardPillAction
                variant="secondary"
                size="xs"
                trailingIcon={ArrowUpRight}
                onClick={() => onNavigate('call-logs')}
              >
                Full Logs
              </BoardPillAction>
            </div>
          }
          bodyVariant="tray"
        >
          {activeCallFeed.length === 0 ? (
            <BoardInnerCard className="py-6">
              <Empty className="border-0 py-4">
                <EmptyHeader>
                  <EmptyTitle>No call logs recorded yet</EmptyTitle>
                  <EmptyDescription>
                    Click Import All to fetch existing calls from your connected Vapi account.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </BoardInnerCard>
          ) : (
            <div className="flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-1">
              {activeCallFeed.map((call) => (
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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-text-primary">
                          {call.callerName}
                        </span>
                        <span className="font-mono text-[10px] text-text-tertiary">
                          {call.phoneNumber}
                        </span>
                        <Badge variant="outline" className="h-4 px-1.5 font-mono text-[9px]">
                          {call.outcome}
                        </Badge>
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[11px] text-text-secondary">
                        {call.summary}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {call.appointmentTime && (
                          <Badge variant="info" className="h-4 gap-1 px-1.5 font-mono text-[9px]">
                            <CalendarClock className="size-2.5" />
                            Booked: {call.appointmentTime}
                          </Badge>
                        )}
                        <Badge variant="secondary" className="h-4 gap-1 px-1.5 font-mono text-[9px]">
                          <Bot className="size-2.5" />
                          Agent: {(call.assignedAgent || call.agentName || 'OmniVoice AI').split('—')[0].trim()}
                        </Badge>
                        {call.assignedTeammate && (
                          <Badge variant="success" className="h-4 gap-1 px-1.5 font-mono text-[9px]">
                            <UserCheck className="size-2.5" />
                            Teammate: {call.assignedTeammate}
                          </Badge>
                        )}
                        {call.recordingUrl && (
                          <Badge variant="outline" className="h-4 gap-1 px-1.5 font-mono text-[9px]">
                            <Headphones className="size-2.5" />
                            Audio
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-[10px] text-text-tertiary tabular-nums">
                      {call.dateTime}
                    </div>
                    <div className="font-mono text-[10px] text-text-secondary tabular-nums">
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
          title={`Appointments & Assignments (${combinedAppointments.length})`}
          description="All scheduled booking times with assigned AI receptionist and teammate"
          icon={RiTimeLine}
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
          {combinedAppointments.length === 0 ? (
            <BoardInnerCard className="py-6">
              <Empty className="border-0 py-4">
                <EmptyHeader>
                  <EmptyTitle>No appointments booked yet</EmptyTitle>
                  <EmptyDescription>
                    Bookings created during live calls or imported from Vapi appear here automatically with booking time and assignee.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </BoardInnerCard>
          ) : (
            <div className="flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-1">
              {combinedAppointments.map((appt) => (
                <BoardInnerCard
                  key={appt.id}
                  className="flex flex-col gap-2 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-xs font-semibold text-text-primary">
                          {appt.callerName}
                        </span>
                        <span className="font-mono text-[10px] text-text-tertiary">
                          {appt.callerPhone}
                        </span>
                        <Badge
                          variant={
                            appt.status.toLowerCase().includes('cancel')
                              ? 'destructive'
                              : appt.status.toLowerCase().includes('pend')
                                ? 'warning'
                                : 'success'
                          }
                          className="h-4 px-1.5 font-mono text-[9px] uppercase"
                        >
                          {appt.status}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-text-secondary">
                        {appt.serviceName} · <span className="font-mono uppercase">{appt.channel}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="inline-flex items-center gap-1 rounded-md border border-brand/25 bg-brand/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-brand tabular-nums">
                        <CalendarClock className="size-3" />
                        <span>
                          {appt.bookingTime || 'TBD'}
                          {appt.endTime && appt.endTime !== appt.bookingTime ? ` – ${appt.endTime}` : ''}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-1.5">
                    <Badge variant="secondary" className="h-4 gap-1 px-1.5 font-mono text-[9px]">
                      <Bot className="size-2.5 text-brand" />
                      AI Agent: {appt.assignedAgent}
                    </Badge>
                    <Badge
                      variant={appt.assignedTeammate ? 'info' : 'outline'}
                      className="h-4 gap-1 px-1.5 font-mono text-[9px]"
                    >
                      <UserCheck className="size-2.5" />
                      Teammate: {appt.assignedTeammate || 'AI Receptionist Direct'}
                    </Badge>
                    {appt.callId && (
                      <button
                        type="button"
                        onClick={() => onInspectCall(appt.callId)}
                        className="ml-auto font-mono text-[10px] font-medium text-brand hover:underline"
                      >
                        Inspect Call →
                      </button>
                    )}
                  </div>
                </BoardInnerCard>
              ))}
            </div>
          )}
        </BoardTrayCard>
      </div>

      <BoardTrayCard
        title="Recent Customer Interactions"
        description="Latest omnichannel CRM profiles & intake updates"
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
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {workspace.customers.slice(0, 6).map((cust) => (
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

      {/* Voice Cost Snapshot & Workspace Audit Trail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BoardTrayCard
          title="Voice Cost Report Snapshot"
          description="Real-time voice & provider spend scoped to this workspace"
          icon={RiMoneyDollarCircleLine}
          iconTone="warning"
          action={
            allowed.includes('analytics') ? (
              <BoardPillAction
                variant="secondary"
                size="xs"
                trailingIcon={ArrowUpRight}
                onClick={() => onNavigate('analytics')}
              >
                Full Cost Report
              </BoardPillAction>
            ) : undefined
          }
          bodyVariant="tray"
        >
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <BoardInnerCard className="p-3 font-mono tabular-nums">
              <div className="text-[10px] text-text-tertiary uppercase">Total Spend</div>
              <div className="mt-1 text-base font-bold text-text-primary">
                $
                {(
                  liveCostSnapshot?.total_cost_usd ??
                  workspace.callLogs.reduce((s, c) => s + (c.durationSec / 60) * 0.14, 0)
                ).toFixed(2)}
              </div>
            </BoardInnerCard>
            <BoardInnerCard className="p-3 font-mono tabular-nums">
              <div className="text-[10px] text-text-tertiary uppercase">Avg / Call</div>
              <div className="mt-1 text-base font-bold text-brand">
                $
                {(
                  liveCostSnapshot?.avg_cost_per_call_usd ??
                  (workspace.callLogs.length > 0
                    ? workspace.callLogs.reduce((s, c) => s + (c.durationSec / 60) * 0.14, 0) /
                      workspace.callLogs.length
                    : 0)
                ).toFixed(3)}
              </div>
            </BoardInnerCard>
            <BoardInnerCard className="p-3 font-mono tabular-nums">
              <div className="text-[10px] text-text-tertiary uppercase">Minutes</div>
              <div className="mt-1 text-base font-bold text-text-primary">
                {(
                  liveCostSnapshot?.total_minutes ??
                  workspace.callLogs.reduce((s, c) => s + c.durationSec / 60, 0)
                ).toFixed(1)}
              </div>
            </BoardInnerCard>
            <BoardInnerCard className="p-3 font-mono">
              <div className="text-[10px] text-text-tertiary uppercase">Top Engine</div>
              <div className="mt-1 truncate text-xs font-bold text-text-primary">
                {liveCostSnapshot?.top_provider ?? 'OmniVoice Engine'}
              </div>
            </BoardInnerCard>
          </div>
        </BoardTrayCard>

        <BoardTrayCard
          title="Workspace Audit Trail"
          description="Recent auth, org, CRM, post & call audit events"
          icon={RiFileShield2Line}
          iconTone="purple"
          action={
            allowed.includes('analytics') ? (
              <BoardPillAction
                variant="secondary"
                size="xs"
                trailingIcon={ArrowUpRight}
                onClick={() => onNavigate('analytics')}
              >
                Audit Reports
              </BoardPillAction>
            ) : undefined
          }
          bodyVariant="tray"
        >
          {(liveAuditEvents.length > 0
            ? liveAuditEvents
            : workspace.callLogs.slice(0, 3).map((c) => ({
                id: c.id,
                category: 'call',
                action: `call.${c.outcome.toLowerCase().replace(/\s+/g, '_')}`,
                actor: c.agentName.split('—')[0].trim(),
                target: c.callerName,
                created_at: c.dateTime,
              }))
          ).length === 0 ? (
            <BoardInnerCard className="py-6">
              <Empty className="border-0 py-4">
                <EmptyHeader>
                  <EmptyTitle>No audit events recorded yet</EmptyTitle>
                </EmptyHeader>
              </Empty>
            </BoardInnerCard>
          ) : (
            <div className="flex flex-col gap-2">
              {(liveAuditEvents.length > 0
                ? liveAuditEvents
                : workspace.callLogs.slice(0, 3).map((c) => ({
                    id: c.id,
                    category: 'call',
                    action: `call.${c.outcome.toLowerCase().replace(/\s+/g, '_')}`,
                    actor: c.agentName.split('—')[0].trim(),
                    target: c.callerName,
                    created_at: c.dateTime,
                  }))
              )
                .slice(0, 4)
                .map((ev) => (
                  <BoardInnerCard
                    key={ev.id}
                    className="flex items-center justify-between gap-2.5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Badge variant="info" className="shrink-0 font-mono text-[10px] uppercase">
                        {ev.category}
                      </Badge>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-[11px] font-semibold text-text-primary">
                          {ev.action}
                        </div>
                        <div className="truncate text-[11px] text-text-secondary">
                          {ev.actor} → {ev.target}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-text-tertiary tabular-nums">
                      {ev.created_at.replace('T', ' ').slice(0, 16)}
                    </span>
                  </BoardInnerCard>
                ))}
            </div>
          )}
        </BoardTrayCard>
      </div>
    </div>
  );
}
