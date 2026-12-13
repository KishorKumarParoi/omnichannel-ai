import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RiBarChartBoxLine,
  RiCalendarCheckLine,
  RiFileShield2Line,
  RiLineChartLine,
  RiMoneyDollarCircleLine,
  RiPhoneLine,
  RiPieChartLine,
  RiRobot2Line,
  RiSparkling2Line,
} from '@remixicon/react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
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
type AuditCategory = 'all' | 'auth' | 'org' | 'crm' | 'post' | 'call';

interface ProviderCostRow {
  provider: string;
  key: string;
  cost_usd: number;
}

interface PerCallCostRow {
  call_id: string;
  caller_name: string;
  created_at: string;
  duration_seconds: number;
  outcome: string;
  sentiment: string;
  total_cost_usd: number;
  source: string;
}

interface ExecutiveAnalyticsData {
  gross_revenue_usd: number;
  total_cost_usd: number;
  net_profit_usd: number;
  profit_margin_pct: number;
  avg_cost_per_call_usd: number;
  booking_sources: Array<{ label: string; pct: number }>;
  top_social_channels: Array<{ channel: string; leads: number; bookings: number; conversion_pct: number }>;
  growth_opportunities: Array<{ title: string; impact_usd: string; detail: string }>;
}

interface CostReportState {
  source: 'live_engine' | 'local_store' | 'workspace_seed';
  totals: {
    total_calls: number;
    total_minutes: number;
    total_cost_usd: number;
    avg_cost_per_call_usd: number;
  };
  by_provider: ProviderCostRow[];
  per_call_costs: PerCallCostRow[];
  trends: { label: string; value: number }[];
}

function sanitizeCostComponentName(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('vapi') || lower.includes('platform')) return 'OmniVoice Engine';
  if (lower.includes('tts') || lower.includes('cartesia') || lower.includes('eleven')) {
    return 'Studio Voice Synthesis (HD)';
  }
  if (lower.includes('stt') || lower.includes('deepgram')) return 'Speech Recognition (Real-Time)';
  if (lower.includes('telephony') || lower.includes('twilio') || lower.includes('telnyx') || lower.includes('transport')) {
    return 'Managed Telephony Network';
  }
  return raw;
}

interface AuditEventRow {
  id: string;
  category: string;
  action: string;
  actor: string;
  target: string;
  detail: string;
  created_at: string;
}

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
  const [auditCategory, setAuditCategory] = useState<AuditCategory>('all');
  const [liveCostReport, setLiveCostReport] = useState<CostReportState | null>(null);
  const [liveAuditEvents, setLiveAuditEvents] = useState<AuditEventRow[]>([]);
  const [executiveData, setExecutiveData] = useState<ExecutiveAnalyticsData | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const periodDays = period === 'weekly' ? 7 : period === 'monthly' ? 30 : 365;

  const fetchReports = useCallback(async () => {
    setIsRefreshing(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const headers = getWorkspaceAuthHeaders(workspace.id);
    try {
      const [execRes, costRes, auditRes] = await Promise.all([
        fetch(
          `/api/workspace/analytics/executive?tenant_id=${encodeURIComponent(workspace.id)}&period_days=${periodDays}`,
          { headers, signal: controller.signal }
        ).catch(() => null),
        fetch(
          `/api/voice/cost-report?tenant_id=${encodeURIComponent(workspace.id)}&period_days=${periodDays}`,
          { headers, signal: controller.signal }
        ).catch(() => null),
        fetch(
          `/api/voice/audit-report?tenant_id=${encodeURIComponent(workspace.id)}&limit=60`,
          { headers, signal: controller.signal }
        ).catch(() => null),
      ]);
      if (execRes && execRes.ok) {
        const eJson = (await execRes.json()) as Record<string, unknown>;
        const payload = (eJson.analytics ?? eJson.executive ?? eJson) as Record<string, unknown>;
        if (payload && typeof payload === 'object') {
          const fin = (payload.financials as Record<string, unknown> | undefined) ?? {};
          const unitEcon = (payload.unit_economics as Record<string, unknown> | undefined) ?? {};
          const gross = Number(
            fin.gross_revenue_cents !== undefined
              ? Number(fin.gross_revenue_cents) / 100
              : (payload.gross_revenue_usd ?? payload.revenue_usd ?? 0)
          );
          const cost = Number(
            fin.total_cost_cents !== undefined
              ? Number(fin.total_cost_cents) / 100
              : (payload.total_cost_usd ?? payload.costs_usd ?? 0)
          );
          const profit = Number(
            fin.net_profit_cents !== undefined
              ? Number(fin.net_profit_cents) / 100
              : (payload.net_profit_usd ?? Math.max(0, gross - cost))
          );
          const margin = Number(
            fin.profit_margin_pct ??
              payload.profit_margin_pct ??
              (gross > 0 ? ((profit / gross) * 100).toFixed(1) : 78.4)
          );
          const rawSources = Array.isArray(payload.booking_source_attribution)
            ? (payload.booking_source_attribution as Array<Record<string, unknown>>)
            : Array.isArray(payload.booking_sources)
              ? (payload.booking_sources as Array<Record<string, unknown>>)
              : [];
          const rawOpps = Array.isArray(payload.growth_opportunities)
            ? payload.growth_opportunities
            : [];
          if (gross > 0 || cost > 0 || Array.isArray(payload.top_social_channels)) {
            setExecutiveData({
              gross_revenue_usd: gross,
              total_cost_usd: cost,
              net_profit_usd: profit,
              profit_margin_pct: margin,
              avg_cost_per_call_usd: Number(
                unitEcon.per_call_unit_cost_usd ??
                  payload.avg_cost_per_call_usd ??
                  payload.per_call_cost_usd ??
                  0.34
              ),
              booking_sources: rawSources.map((b) => ({
                label: String(b.label ?? b.channel ?? b.source ?? 'Direct'),
                pct: Number(b.pct ?? b.share_pct ?? b.percentage ?? 0),
              })),
              top_social_channels: Array.isArray(payload.top_social_channels)
                ? (payload.top_social_channels as Array<Record<string, unknown>>).map((c) => ({
                    channel: String(c.channel ?? 'Social'),
                    leads: Number(c.leads ?? c.threads ?? 0),
                    bookings: Number(c.bookings ?? c.scheduled_posts ?? 0),
                    conversion_pct: Number(c.conversion_pct ?? c.engagement_score ?? 0),
                  }))
                : [],
              growth_opportunities: rawOpps.map((g, idx) =>
                typeof g === 'string'
                  ? {
                      title: `Opportunity ${idx + 1}`,
                      impact_usd: '+Growth Lift',
                      detail: g,
                    }
                  : {
                      title: String((g as Record<string, unknown>).title ?? 'Growth Opportunity'),
                      impact_usd: String(
                        (g as Record<string, unknown>).impact_usd ??
                          (g as Record<string, unknown>).estimated_lift ??
                          '+$1,200/mo'
                      ),
                      detail: String(
                        (g as Record<string, unknown>).detail ??
                          (g as Record<string, unknown>).description ??
                          ''
                      ),
                    }
              ),
            });
          }
        }
      }
      if (costRes && costRes.ok) {
        const cJson = (await costRes.json()) as {
          source?: string;
          totals?: CostReportState['totals'];
          by_provider?: ProviderCostRow[];
          per_call_costs?: PerCallCostRow[];
          trends?: { label: string; cost_usd?: number }[];
        };
        if (cJson.totals && cJson.totals.total_calls > 0) {
          setLiveCostReport({
            source: cJson.source === 'local_store' ? 'local_store' : 'live_engine',
            totals: cJson.totals,
            by_provider: (cJson.by_provider ?? []).map((p) => ({
              ...p,
              provider: sanitizeCostComponentName(p.provider),
            })),
            per_call_costs: cJson.per_call_costs ?? [],
            trends: (cJson.trends ?? []).map((t) => ({
              label: t.label,
              value: Number((t.cost_usd ?? 0).toFixed(2)),
            })),
          });
        } else {
          setLiveCostReport(null);
        }
      }
      if (auditRes && auditRes.ok) {
        const aJson = (await auditRes.json()) as { events?: AuditEventRow[] };
        setLiveAuditEvents(aJson.events ?? []);
      }
    } catch {
      // Graceful fallback to workspace seed data
    } finally {
      clearTimeout(timer);
      setIsRefreshing(false);
    }
  }, [periodDays, workspace.id]);

  useEffect(() => {
    void fetchReports();
  }, [fetchReports]);

  const costReport: CostReportState = useMemo(() => {
    if (liveCostReport) return liveCostReport;
    const perCall: PerCallCostRow[] = workspace.callLogs.map((c) => {
      const mins = c.durationSec / 60;
      const total = Number((mins * 0.14).toFixed(4));
      return {
        call_id: c.id,
        caller_name: c.callerName,
        created_at: c.dateTime,
        duration_seconds: c.durationSec,
        outcome: c.outcome,
        sentiment: c.sentiment,
        total_cost_usd: total,
        source: 'workspace_seed',
      };
    });
    const totalUsd = Number(perCall.reduce((s, c) => s + c.total_cost_usd, 0).toFixed(4));
    const totalMinutes = Number(
      (workspace.callLogs.reduce((s, c) => s + c.durationSec, 0) / 60).toFixed(2)
    );
    return {
      source: 'workspace_seed',
      totals: {
        total_calls: perCall.length,
        total_minutes: totalMinutes,
        total_cost_usd: totalUsd,
        avg_cost_per_call_usd: perCall.length ? Number((totalUsd / perCall.length).toFixed(4)) : 0,
      },
      by_provider: [
        { provider: 'OmniVoice Engine', key: 'engine', cost_usd: Number((totalUsd * 0.357).toFixed(4)) },
        { provider: 'AI Reasoning (LLM)', key: 'llm', cost_usd: Number((totalUsd * 0.25).toFixed(4)) },
        { provider: 'Studio Voice Synthesis (HD)', key: 'tts', cost_usd: Number((totalUsd * 0.178).toFixed(4)) },
        { provider: 'Speech Recognition (Real-Time)', key: 'stt', cost_usd: Number((totalUsd * 0.107).toFixed(4)) },
        { provider: 'Managed Telephony Network', key: 'transport', cost_usd: Number((totalUsd * 0.108).toFixed(4)) },
      ],
      per_call_costs: perCall,
      trends: [
        { label: 'Wk 1', value: Number((totalUsd * 0.2).toFixed(2)) },
        { label: 'Wk 2', value: Number((totalUsd * 0.24).toFixed(2)) },
        { label: 'Wk 3', value: Number((totalUsd * 0.27).toFixed(2)) },
        { label: 'Wk 4', value: Number((totalUsd * 0.29).toFixed(2)) },
      ],
    };
  }, [liveCostReport, workspace.callLogs]);

  const auditEvents: AuditEventRow[] = useMemo(() => {
    const baseEvents: AuditEventRow[] =
      liveAuditEvents.length > 0
        ? liveAuditEvents
        : [
            ...workspace.callLogs.slice(0, 4).map((c) => ({
              id: `call-${c.id}`,
              category: 'call',
              action: `call.${c.outcome.toLowerCase().replace(/\s+/g, '_')}`,
              actor: c.agentName.split('—')[0].trim(),
              target: c.callerName,
              detail: `Duration ${c.durationLabel} · Sentiment: ${c.sentiment}`,
              created_at: c.dateTime,
            })),
            ...workspace.customers.slice(0, 3).map((cust) => ({
              id: `crm-${cust.id}`,
              category: 'crm',
              action: 'crm.customer.updated',
              actor: 'CRM Sync',
              target: cust.name,
              detail: cust.activities[0]?.summary ?? `${cust.status} profile updated`,
              created_at: cust.lastInteraction,
            })),
            ...workspace.team.slice(0, 2).map((member) => ({
              id: `org-${member.id}`,
              category: 'org',
              action: 'org.member.active',
              actor: 'Workspace Admin',
              target: member.name,
              detail: `Role: ${member.role} · ${member.email}`,
              created_at: '2026-11-25 09:00',
            })),
          ];
    if (auditCategory === 'all') return baseEvents;
    return baseEvents.filter((e) => e.category.toLowerCase() === auditCategory);
  }, [auditCategory, liveAuditEvents, workspace.callLogs, workspace.customers, workspace.team]);

  const costColumns = useMemo<ColumnDef<PerCallCostRow>[]>(
    () => [
      {
        id: 'caller',
        accessorKey: 'caller_name',
        header: 'Caller',
        cell: ({ row }) => (
          <span className="font-semibold text-foreground">{row.original.caller_name}</span>
        ),
      },
      {
        id: 'duration',
        accessorKey: 'duration_seconds',
        header: 'Duration',
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums">{row.original.duration_seconds}s</span>
        ),
      },
      {
        id: 'outcome',
        accessorKey: 'outcome',
        header: 'Outcome',
        cell: ({ row }) => <span className="text-xs text-foreground">{row.original.outcome}</span>,
      },
      {
        id: 'cost',
        accessorKey: 'total_cost_usd',
        header: () => <span className="block text-right">Call Cost</span>,
        cell: ({ row }) => (
          <span className="block text-right font-mono text-xs font-bold text-brand tabular-nums">
            ${row.original.total_cost_usd.toFixed(4)}
          </span>
        ),
      },
    ],
    []
  );

  const auditColumns = useMemo<ColumnDef<AuditEventRow>[]>(
    () => [
      {
        id: 'category',
        accessorKey: 'category',
        header: 'Scope',
        cell: ({ row }) => (
          <Badge variant="info" className="font-mono text-[10px] uppercase">
            {row.original.category}
          </Badge>
        ),
      },
      {
        id: 'action',
        accessorKey: 'action',
        header: 'Action',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-foreground">{row.original.action}</span>
        ),
      },
      {
        id: 'actor',
        accessorKey: 'actor',
        header: 'Actor',
        cell: ({ row }) => <span className="text-xs text-foreground">{row.original.actor}</span>,
      },
      {
        id: 'target',
        accessorKey: 'target',
        header: 'Target',
        cell: ({ row }) => <span className="text-xs font-medium text-foreground">{row.original.target}</span>,
      },
      {
        id: 'detail',
        accessorKey: 'detail',
        enableSorting: false,
        header: 'Detail',
        cell: ({ row }) => (
          <span title={row.original.detail} className="block max-w-[240px] truncate text-xs text-muted-foreground">
            {row.original.detail}
          </span>
        ),
      },
      {
        id: 'created_at',
        accessorKey: 'created_at',
        header: 'Timestamp',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {row.original.created_at.replace('T', ' ').slice(0, 16)}
          </span>
        ),
      },
    ],
    []
  );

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

  const commSeries = (() => {
    const scopeMultiplier =
      channelScope === 'all'
        ? 1
        : channelScope === 'voice'
          ? 0.55
          : channelScope === 'whatsapp'
            ? 0.3
            : 0.15;
    const baseTotal = Math.max(0, Math.round(costReport.totals.total_calls * scopeMultiplier));
    const liveMissed = workspace.callLogs.filter((c) =>
      /missed|failed|escalated/i.test(String(c.outcome || ''))
    ).length;
    if (period === 'weekly') {
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const bucketCalls = new Array(7).fill(0);
      const bucketMissed = new Array(7).fill(0);
      for (const c of workspace.callLogs) {
        const dt = new Date(c.timestampMs || c.dateTime);
        if (!Number.isNaN(dt.getTime())) {
          const idx = (dt.getDay() + 6) % 7;
          bucketCalls[idx] += 1;
          if (/missed|failed|escalated/i.test(String(c.outcome || ''))) {
            bucketMissed[idx] += 1;
          }
        }
      }
      return days.map((label, idx) => ({
        label,
        primary: bucketCalls[idx],
        secondary: bucketMissed[idx],
      }));
    }
    const labels = period === 'monthly' ? ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'] : ['Q1', 'Q2', 'Q3', 'Q4'];
    return labels.map((label, idx) => ({
      label,
      primary: idx === labels.length - 1 ? baseTotal : 0,
      secondary: idx === labels.length - 1 ? liveMissed : 0,
    }));
  })();

  const growthSeries = (() => {
    const booked = workspace.callLogs.filter((c) =>
      /book|confirm|appoint/i.test(String(c.outcome || ''))
    ).length;
    const labels =
      period === 'weekly'
        ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        : period === 'monthly'
          ? ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4']
          : ['Q1', 'Q2', 'Q3', 'Q4'];
    return labels.map((label, idx) => ({
      label,
      value: idx === labels.length - 1 ? booked : 0,
    }));
  })();

  function handleExportReport() {
    const csvRows = [
      ['Section', 'Item', 'Metric', 'Detail'],
      ['Cost Summary', workspace.name, `$${costReport.totals.total_cost_usd.toFixed(4)}`, `${costReport.totals.total_calls} calls / ${costReport.totals.total_minutes} min`],
      ...costReport.by_provider.map((p) => ['Provider Cost', p.provider, `$${p.cost_usd.toFixed(4)}`, costReport.source]),
      ...auditEvents.slice(0, 20).map((e) => ['Audit Trail', e.action, e.category, `${e.actor} -> ${e.target}: ${e.detail}`]),
    ];
    const csvContent = csvRows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    try {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${workspace.id}-voice-cost-audit-${period}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore in non-DOM test environments
    }
    onShowToast(
      `Exported ${period} voice cost & executive analytics report for ${workspace.name}.`,
      'success'
    );
  }

  const execMetrics = useMemo<ExecutiveAnalyticsData>(() => {
    const baseData: ExecutiveAnalyticsData = executiveData ?? {
      gross_revenue_usd: Number(revenueMetric.toFixed(2)),
      total_cost_usd: Number(costReport.totals.total_cost_usd.toFixed(2)),
      net_profit_usd: Number((revenueMetric - costReport.totals.total_cost_usd).toFixed(2)),
      profit_margin_pct:
        revenueMetric > 0
          ? Number((((revenueMetric - costReport.totals.total_cost_usd) / revenueMetric) * 100).toFixed(1))
          : 0,
      avg_cost_per_call_usd: costReport.totals.avg_cost_per_call_usd || 0,
      booking_sources: [],
      top_social_channels: [],
      growth_opportunities: [],
    };
    if (channelScope === 'all') return baseData;
    const matchKey = channelScope.toLowerCase();
    return {
      ...baseData,
      booking_sources: baseData.booking_sources.filter((b) =>
        b.label.toLowerCase().includes(matchKey)
      ),
      top_social_channels: baseData.top_social_channels.filter((c) =>
        c.channel.toLowerCase().includes(matchKey)
      ),
    };
  }, [
    executiveData,
    channelScope,
    revenueMetric,
    costReport.totals.total_cost_usd,
    costReport.totals.avg_cost_per_call_usd,
  ]);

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
              leadingIcon={RefreshCw}
              onClick={() => void fetchReports()}
              disabled={isRefreshing}
            >
              {isRefreshing ? 'Syncing...' : 'Refresh'}
            </BoardPillAction>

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

      {/* Power BI Executive Profitability, Social Channels & Growth Opportunities */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <BoardTrayCard
          title="Profitability vs. Total Operating Costs"
          description="Executive P&L intelligence across voice minutes, messaging, and booked revenue"
          icon={RiMoneyDollarCircleLine}
          iconTone="success"
          bodyVariant="tray"
          className="xl:col-span-5"
        >
          <div className="flex flex-col gap-3">
            <BoardInnerCard className="grid grid-cols-2 gap-3 p-3.5 font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Gross Revenue</div>
                <div className="mt-0.5 text-lg font-bold text-foreground">
                  ${execMetrics.gross_revenue_usd.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Total Costs</div>
                <div className="mt-0.5 text-lg font-bold text-amber-600 dark:text-amber-400">
                  ${execMetrics.total_cost_usd.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Net Profit</div>
                <div className="mt-0.5 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  ${execMetrics.net_profit_usd.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Net Margin / Call Cost</div>
                <div className="mt-0.5 text-lg font-bold text-brand">
                  {execMetrics.profit_margin_pct}% · ${execMetrics.avg_cost_per_call_usd.toFixed(2)}
                </div>
              </div>
            </BoardInnerCard>

            <BoardInnerCard className="p-4">
              <ProgressBreakdown
                items={[
                  {
                    label: `Net Profit (${execMetrics.profit_margin_pct}%)`,
                    value: Math.round(execMetrics.profit_margin_pct),
                    total: 100,
                    colorClass: 'bg-status-success',
                  },
                  {
                    label: `Operating & Voice Cost (${Math.max(0, Number((100 - execMetrics.profit_margin_pct).toFixed(1)))}%)`,
                    value: Math.max(1, Math.round(100 - execMetrics.profit_margin_pct)),
                    total: 100,
                    colorClass: 'bg-amber-500',
                  },
                ]}
              />
            </BoardInnerCard>
          </div>
        </BoardTrayCard>

        <BoardTrayCard
          title="Top-Performing Social Channels"
          description="Lead volume, confirmed bookings, and conversion rate per social network"
          icon={RiBarChartBoxLine}
          iconTone="info"
          bodyVariant="tray"
          className="xl:col-span-4"
        >
          <div className="flex flex-col gap-2">
            {execMetrics.top_social_channels.map((ch) => (
              <BoardInnerCard key={ch.channel} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-foreground">{ch.channel}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {ch.leads} leads · {ch.bookings} bookings
                  </div>
                </div>
                <Badge variant="success" className="font-mono text-[10px] tabular-nums">
                  {ch.conversion_pct}% conv
                </Badge>
              </BoardInnerCard>
            ))}
          </div>
        </BoardTrayCard>

        <BoardTrayCard
          title="AI Growth Opportunities"
          description="Ranked revenue-expansion actions based on workspace telemetry"
          icon={RiSparkling2Line}
          iconTone="purple"
          bodyVariant="tray"
          className="xl:col-span-3"
        >
          <div className="flex flex-col gap-2">
            {execMetrics.growth_opportunities.map((opp) => (
              <BoardInnerCard key={opp.title} className="flex flex-col gap-1 p-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold leading-snug text-foreground">{opp.title}</span>
                  <Badge variant="info" className="shrink-0 font-mono text-[10px]">
                    {opp.impact_usd}
                  </Badge>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">{opp.detail}</p>
              </BoardInnerCard>
            ))}
          </div>
        </BoardTrayCard>
      </div>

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
              items={
                execMetrics.booking_sources.length > 0
                  ? execMetrics.booking_sources.map((src, idx) => ({
                      label: src.label,
                      value: src.pct,
                      total: 100,
                      colorClass:
                        idx === 0
                          ? 'bg-primary'
                          : idx === 1
                            ? 'bg-status-success'
                            : idx === 2
                              ? 'bg-channel-instagram'
                              : 'bg-channel-web',
                    }))
                  : [
                      { label: 'Voice Receptionist', value: 44, total: 100, colorClass: 'bg-primary' },
                      { label: 'WhatsApp Messaging', value: 31, total: 100, colorClass: 'bg-status-success' },
                      { label: 'Instagram DM', value: 16, total: 100, colorClass: 'bg-channel-instagram' },
                      { label: 'Web Chat & Messenger', value: 9, total: 100, colorClass: 'bg-channel-web' },
                    ]
              }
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

      {/* Voice Engine Cost Report Analysis */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <BoardTrayCard
          title="Voice Engine Cost Report Analysis"
          description={`Per-component & workspace spend (${costReport.totals.total_calls} calls · ${costReport.totals.total_minutes} min · Total $${costReport.totals.total_cost_usd.toFixed(2)})`}
          icon={RiMoneyDollarCircleLine}
          iconTone="warning"
          action={
            <Badge
              variant={costReport.source === 'live_engine' ? 'success' : 'info'}
              className="font-mono text-[10px]"
            >
              {costReport.source === 'live_engine'
                ? 'OmniVoice Live'
                : costReport.source === 'local_store'
                  ? 'Local Store'
                  : 'Workspace Seed'}
            </Badge>
          }
          bodyVariant="tray"
          className="xl:col-span-5"
        >
          <div className="flex flex-col gap-3">
            <BoardInnerCard className="grid grid-cols-2 gap-3 p-3.5 font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">Workspace Total</div>
                <div className="mt-0.5 text-lg font-bold text-foreground">
                  ${costReport.totals.total_cost_usd.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">Avg Cost / Call</div>
                <div className="mt-0.5 text-lg font-bold text-brand">
                  ${costReport.totals.avg_cost_per_call_usd.toFixed(4)}
                </div>
              </div>
            </BoardInnerCard>

            <BoardInnerCard className="p-4">
              <ProgressBreakdown
                items={costReport.by_provider.map((p, idx) => ({
                  label: `${p.provider} ($${p.cost_usd.toFixed(3)})`,
                  value: Math.max(1, Math.round(p.cost_usd * 1000)),
                  total: Math.max(
                    1,
                    Math.round(Math.max(costReport.totals.total_cost_usd, 0.01) * 1000)
                  ),
                  colorClass:
                    idx === 0
                      ? 'bg-primary'
                      : idx === 1
                        ? 'bg-status-success'
                        : idx === 2
                          ? 'bg-channel-instagram'
                          : idx === 3
                            ? 'bg-channel-web'
                            : 'bg-amber-500',
                }))}
              />
            </BoardInnerCard>

            {costReport.trends.length > 0 && (
              <BoardInnerCard className="p-4">
                <SparkAreaTrendChart data={costReport.trends} valueSuffix=" USD" />
              </BoardInnerCard>
            )}
          </div>
        </BoardTrayCard>

        <BoardTrayCard
          title="Per-Call Cost Breakdown"
          description="OmniVoice Engine + AI Reasoning + Speech + Telephony cost per call"
          icon={RiBarChartBoxLine}
          iconTone="info"
          bodyVariant="flush"
          className="xl:col-span-7"
        >
          {costReport.per_call_costs.length === 0 ? (
            <div className="p-6">
              <Empty className="py-6">
                <EmptyHeader>
                  <EmptyTitle>No call cost records yet</EmptyTitle>
                  <EmptyDescription>
                    Per-call cost telemetry will appear here once calls are logged.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          ) : (
            <BoardDataTable
              ariaLabel="Per-call voice cost breakdown"
              data={costReport.per_call_costs}
              columns={costColumns}
              getRowId={(row) => row.call_id}
              pageSize={5}
              initialSorting={[{ id: 'cost', desc: true }]}
              itemLabel="calls"
              minWidthClassName="min-w-[480px]"
            />
          )}
        </BoardTrayCard>
      </div>

      {/* Workspace Audit Reports */}
      <BoardTrayCard
        title={`Workspace Audit Reports (${auditEvents.length})`}
        description="Unified activity trail across auth, orgs, CRM, post scheduling, and voice calls"
        icon={RiFileShield2Line}
        iconTone="purple"
        action={
          <SegmentedControl
            aria-label="Filter audit events by category"
            selectedKeys={[auditCategory]}
            onSelectionChange={(keys) => {
              const next = [...keys][0] as AuditCategory | undefined;
              if (next) setAuditCategory(next);
            }}
          >
            {(['all', 'auth', 'org', 'crm', 'post', 'call'] as AuditCategory[]).map((cat) => (
              <SegmentedControlItem key={cat} id={cat} className="uppercase text-[11px]">
                {cat}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        }
        bodyVariant="flush"
      >
        {auditEvents.length === 0 ? (
          <div className="p-6">
            <Empty className="py-6">
              <EmptyHeader>
                <EmptyTitle>No audit events for this filter</EmptyTitle>
                <EmptyDescription>
                  Switch category filters or trigger workspace activity to populate the audit trail.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <BoardDataTable
            ariaLabel="Workspace audit reports"
            data={auditEvents}
            columns={auditColumns}
            getRowId={(row) => row.id}
            pageSize={6}
            initialSorting={[{ id: 'created_at', desc: true }]}
            itemLabel="events"
            minWidthClassName="min-w-[680px]"
          />
        )}
      </BoardTrayCard>
    </div>
  );
}
