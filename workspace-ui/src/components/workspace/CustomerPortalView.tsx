import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coins,
  PhoneCall,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  bookAppointmentApi,
  cancelAppointmentApi,
  type CustomerAppointment,
  dispatchBookingConfirmationApi,
  type EnterprisePaymentsSummary,
  type EnterpriseVoiceSquad,
  getEnterprisePayments,
  getEnterpriseVoiceSquad,
  lookupAppointments,
  requestCallbackApi,
  rescheduleAppointmentApi,
} from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { ClerkUserProfile, WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardStatusTile,
  BoardTrayCard,
} from './BoardSurface';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

interface CustomerPortalViewProps {
  workspace: WorkspaceTenant;
  clerkUser?: ClerkUserProfile | null;
  onOpenClerkSignIn?: () => void;
  onOpenRealtimeCall?: () => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const RESCHEDULE_SLOTS = ['10:00 AM', '11:30 AM', '2:00 PM', '3:30 PM', '4:45 PM'];
const SERVICE_OPTIONS = [
  '15m Discovery & Custom Quote',
  '30m Live Practice Demo',
  '45m Multi Channel Setup',
  'Hair & Styling Consultation',
];

interface RealtimeTrendPoint {
  time: string;
  confirmations: number;
  handoffs: number;
  latencyMs: number;
}

interface ChannelBreakdownPoint {
  channel: 'WhatsApp' | 'Voice Call' | 'Web Portal' | 'Instagram';
  bookings: number;
  interactions: number;
}

function formatClockLabel(date = new Date()): string {
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function buildInitialTrend(baseLatencyMs = 415): RealtimeTrendPoint[] {
  const now = Date.now();
  const offsets = [-6, -5, -4, -3, -2, -1, 0];
  const confirmationsSeries = [2, 4, 3, 5, 4, 6, 5];
  const handoffsSeries = [1, 2, 2, 3, 2, 4, 3];
  const latencyOffsets = [-18, 10, -8, 14, -12, 6, 0];

  return offsets.map((step, idx) => ({
    time: formatClockLabel(new Date(now + step * 5000)),
    confirmations: confirmationsSeries[idx],
    handoffs: handoffsSeries[idx],
    latencyMs: Math.max(260, baseLatencyMs + latencyOffsets[idx]),
  }));
}

function normalizeChannel(raw: string): ChannelBreakdownPoint['channel'] {
  const lower = raw.toLowerCase();
  if (lower.includes('whatsapp')) return 'WhatsApp';
  if (lower.includes('voice') || lower.includes('phone') || lower.includes('call')) {
    return 'Voice Call';
  }
  if (lower.includes('instagram') || lower.includes('ig')) return 'Instagram';
  return 'Web Portal';
}

function computeAvgLatencyMs(squad: EnterpriseVoiceSquad | null): number {
  const members = Array.isArray(squad?.members) ? squad.members : [];
  if (members.length === 0) return 415;
  const sum = members.reduce((acc, m) => acc + (m.avgLatencyMs || 415), 0);
  return Math.round(sum / members.length);
}

export function CustomerPortalView({
  workspace,
  clerkUser,
  onOpenClerkSignIn,
  onOpenRealtimeCall,
  onShowToast,
}: CustomerPortalViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [appointments, setAppointments] = useState<CustomerAppointment[]>([]);
  const [searching, setSearching] = useState(false);

  // Reschedule inline state
  const [rescheduleTargetId, setRescheduleTargetId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('Fri, Dec 11');
  const [rescheduleSlot, setRescheduleSlot] = useState('3:30 PM');

  // New Booking form
  const [bookName, setBookName] = useState('');
  const [bookPhone, setBookPhone] = useState('');
  const [bookEmail, setBookEmail] = useState('');
  const [bookService, setBookService] = useState(SERVICE_OPTIONS[1]);
  const [bookDate, setBookDate] = useState('Tomorrow');
  const [bookTime, setBookTime] = useState('2:00 PM');
  const [bookingBusy, setBookingBusy] = useState(false);

  // Callback request form
  const [cbName, setCbName] = useState('');
  const [cbPhone, setCbPhone] = useState('');
  const [cbEmail, setCbEmail] = useState('');
  const [cbWindow, setCbWindow] = useState('Within 15 minutes');
  const [cbNotes, setCbNotes] = useState('');
  const [cbBusy, setCbBusy] = useState(false);

  // Realtime Dashboard Charts state
  const [liveRefresh, setLiveRefresh] = useState(true);
  const [refreshingCharts, setRefreshingCharts] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState(() => formatClockLabel());
  const [squadData, setSquadData] = useState<EnterpriseVoiceSquad | null>(null);
  const [paymentsData, setPaymentsData] = useState<EnterprisePaymentsSummary | null>(null);
  const [telemetrySource, setTelemetrySource] = useState<'api' | 'fallback'>('fallback');
  const [trendData, setTrendData] = useState<RealtimeTrendPoint[]>(() => buildInitialTrend(415));
  const [refreshTick, setRefreshTick] = useState(0);
  const [loyaltyDeltaPts, setLoyaltyDeltaPts] = useState(0);

  useEffect(() => {
    if (!clerkUser) return;
    const fullName = `${clerkUser.firstName} ${clerkUser.lastName}`.trim();
    if (fullName) {
      setBookName((prev) => prev || fullName);
      setCbName((prev) => prev || fullName);
    }
    if (clerkUser.email) {
      setBookEmail((prev) => prev || clerkUser.email);
      setCbEmail((prev) => prev || clerkUser.email);
    }
  }, [clerkUser]);

  const appendTrendPoint = useCallback(
    (opts: {
      confirmDelta?: number;
      handoffDelta?: number;
      latencyOverride?: number;
      activeCount?: number;
    }) => {
      setTrendData((prev) => {
        const last = prev[prev.length - 1] ?? {
          time: formatClockLabel(),
          confirmations: 0,
          handoffs: 0,
          latencyMs: 0,
        };
        const nextLatency = Math.max(0, Math.round(opts.latencyOverride ?? last.latencyMs));
        const baseConfirm =
          typeof opts.activeCount === 'number'
            ? Math.max(0, opts.activeCount)
            : last.confirmations;
        const nextPoint: RealtimeTrendPoint = {
          time: formatClockLabel(),
          confirmations: Math.max(0, baseConfirm + (opts.confirmDelta ?? 0)),
          handoffs: Math.max(0, last.handoffs + (opts.handoffDelta ?? 0)),
          latencyMs: nextLatency,
        };
        return [...prev.slice(-7), nextPoint];
      });
    },
    []
  );

  const refreshRealtimeDashboard = useCallback(
    async (showToast = false) => {
      setRefreshingCharts(true);
      const [squadRes, apptRes, payRes] = await Promise.all([
        getEnterpriseVoiceSquad(workspace.id),
        lookupAppointments(searchQuery, workspace.id),
        getEnterprisePayments(workspace.id),
      ]);
      const rawAppts = apptRes.data as unknown;
      const safeAppts: CustomerAppointment[] = Array.isArray(rawAppts)
        ? (rawAppts as CustomerAppointment[])
        : Array.isArray((rawAppts as { appointments?: CustomerAppointment[] })?.appointments)
          ? (rawAppts as { appointments: CustomerAppointment[] }).appointments
          : [];
      setSquadData(squadRes.data);
      setPaymentsData(payRes.data);
      setAppointments(safeAppts);
      setTelemetrySource(
        squadRes.source === 'live' || apptRes.source === 'live' ? 'api' : 'fallback'
      );
      setLastUpdatedLabel(formatClockLabel());
      setRefreshTick((t) => t + 1);

      const avgLat = computeAvgLatencyMs(squadRes.data);
      const activeCnt = safeAppts.filter((a) => a.status !== 'Cancelled').length;
      appendTrendPoint({
        latencyOverride: avgLat,
        activeCount: activeCnt,
        handoffDelta: squadRes.data.activeCalls > 0 ? 1 : 0,
      });

      setRefreshingCharts(false);
      if (showToast) {
        onShowToast(
          `Dashboard refreshed (${squadRes.source === 'live' ? 'live API' : 'live fallback'}).`,
          'info'
        );
      }
    },
    [appendTrendPoint, onShowToast, searchQuery, workspace.id]
  );

  useEffect(() => {
    void refreshRealtimeDashboard(false);
  }, [refreshRealtimeDashboard]);

  useEffect(() => {
    if (!liveRefresh) return;
    const timer = window.setInterval(() => {
      void refreshRealtimeDashboard(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [liveRefresh, refreshRealtimeDashboard]);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    setSearching(true);
    const { data, source } = await lookupAppointments(searchQuery, workspace.id);
    const rawAppts = data as unknown;
    const safeAppts: CustomerAppointment[] = Array.isArray(rawAppts)
      ? (rawAppts as CustomerAppointment[])
      : Array.isArray((rawAppts as { appointments?: CustomerAppointment[] })?.appointments)
        ? (rawAppts as { appointments: CustomerAppointment[] }).appointments
        : [];
    setAppointments(safeAppts);
    setSearching(false);
    onShowToast(
      `Found ${safeAppts.length} appointment${safeAppts.length === 1 ? '' : 's'} (${source}).`,
      'info'
    );
  }

  async function handleConfirmReschedule(apt: CustomerAppointment) {
    const { data, source } = await rescheduleAppointmentApi({
      tenantId: workspace.id,
      appointmentId: apt.id,
      token: apt.token,
      phone: apt.phone,
      dateLabel: rescheduleDate,
      timeSlot: rescheduleSlot,
    });
    setAppointments((prev) =>
      prev.map((item) =>
        item.id === apt.id
          ? {
              ...item,
              dateLabel: data.dateLabel,
              timeSlot: data.timeSlot,
              status: 'Rescheduled',
            }
          : item
      )
    );
    setRescheduleTargetId(null);
    setLoyaltyDeltaPts((pts) => pts + 50);
    setRefreshTick((t) => t + 1);
    setLastUpdatedLabel(formatClockLabel());
    appendTrendPoint({ confirmDelta: 1, handoffDelta: 0 });
    onShowToast(
      `Rescheduled ${apt.token} to ${data.dateLabel} at ${data.timeSlot} (${source}).`,
      'success'
    );
  }

  async function handleCancel(apt: CustomerAppointment) {
    const { source } = await cancelAppointmentApi({
      tenantId: workspace.id,
      appointmentId: apt.id,
      token: apt.token,
      phone: apt.phone,
      reason: 'Customer self-serve cancellation',
    });
    setAppointments((prev) =>
      prev.map((item) =>
        item.id === apt.id ? { ...item, status: 'Cancelled' } : item
      )
    );
    setLoyaltyDeltaPts((pts) => Math.max(-1800, pts - 150));
    setRefreshTick((t) => t + 1);
    setLastUpdatedLabel(formatClockLabel());
    appendTrendPoint({ confirmDelta: -1, handoffDelta: 1 });
    onShowToast(`Appointment ${apt.token} cancelled (${source}).`, 'warning');
  }

  async function handleBookNew(e: FormEvent) {
    e.preventDefault();
    if (!bookName.trim() || !bookPhone.trim() || !bookEmail.trim()) {
      onShowToast('Please fill in name, phone, and email.', 'warning');
      return;
    }
    setBookingBusy(true);
    const { data, source } = await bookAppointmentApi({
      tenantId: workspace.id,
      customerName: bookName.trim(),
      phone: bookPhone.trim(),
      email: bookEmail.trim(),
      service: bookService,
      dateLabel: bookDate,
      timeSlot: bookTime,
      channels: ['Customer Portal'],
    });
    await dispatchBookingConfirmationApi({
      tenantId: workspace.id,
      bookingId: data.id,
      token: data.token,
      customerName: bookName.trim(),
      firstName: clerkUser?.firstName,
      lastName: clerkUser?.lastName,
      email: bookEmail.trim(),
      clerkEmail: clerkUser?.email,
      phone: bookPhone.trim(),
      service: bookService,
      dateLabel: bookDate,
      timeSlot: bookTime,
    });
    setAppointments((prev) => [data, ...prev]);
    setBookName('');
    setBookPhone('');
    setBookEmail('');
    setBookingBusy(false);
    setLoyaltyDeltaPts((pts) => pts + 250);
    setRefreshTick((t) => t + 1);
    setLastUpdatedLabel(formatClockLabel());
    appendTrendPoint({ confirmDelta: 1, handoffDelta: 0 });
    onShowToast(
      `Booked ${data.token} for ${data.dateLabel} at ${data.timeSlot} — WhatsApp, email & calendar invite dispatched to ${clerkUser?.email ?? bookEmail.trim()} (${source}).`,
      'success'
    );
  }

  async function handleRequestCallback(e: FormEvent) {
    e.preventDefault();
    if (!cbName.trim() || !cbPhone.trim()) {
      onShowToast('Enter your name and phone number for a callback.', 'warning');
      return;
    }
    setCbBusy(true);
    const { data, source } = await requestCallbackApi({
      name: cbName.trim(),
      phone: cbPhone.trim(),
      email: cbEmail.trim() || undefined,
      preferredWindow: cbWindow,
      notes: cbNotes.trim() || undefined,
    });
    setCbBusy(false);
    setCbNotes('');
    setRefreshTick((t) => t + 1);
    setLastUpdatedLabel(formatClockLabel());
    appendTrendPoint({ confirmDelta: 0, handoffDelta: 1 });
    onShowToast(
      `Callback queued (${data.requestId}) for ${cbPhone.trim()} (${source}).`,
      'success'
    );
  }

  const activeAppointments = useMemo(
    () => appointments.filter((a) => a.status !== 'Cancelled'),
    [appointments]
  );
  const confirmedCount = useMemo(
    () => appointments.filter((a) => a.status === 'Confirmed').length,
    [appointments]
  );
  const rescheduledCount = useMemo(
    () => appointments.filter((a) => a.status === 'Rescheduled').length,
    [appointments]
  );
  const nextConfirmedSlot = useMemo(
    () => activeAppointments[0] ?? null,
    [activeAppointments]
  );

  const avgResponseMs = useMemo(() => {
    const latestPoint = trendData[trendData.length - 1];
    if (latestPoint) return latestPoint.latencyMs;
    return computeAvgLatencyMs(squadData);
  }, [squadData, trendData]);

  const onlineSquadCount = useMemo(
    () =>
      Array.isArray(squadData?.members)
        ? squadData.members.filter((m) => m.status === 'Online').length
        : 2,
    [squadData]
  );
  const activeVoiceCalls = squadData?.activeCalls ?? 2;

  const loyaltyPoints = useMemo(
    () => Math.max(0, activeAppointments.length * 300 + loyaltyDeltaPts),
    [activeAppointments.length, loyaltyDeltaPts]
  );
  const loyaltyCreditDollars = useMemo(
    () => (loyaltyPoints * 0.05).toFixed(2),
    [loyaltyPoints]
  );

  const channelBreakdown = useMemo<ChannelBreakdownPoint[]>(() => {
    const counts: Record<ChannelBreakdownPoint['channel'], number> = {
      WhatsApp: 0,
      'Voice Call': 0,
      'Web Portal': 0,
      Instagram: 0,
    };
    for (const apt of activeAppointments) {
      const ch = normalizeChannel(apt.channel || 'Web Portal');
      counts[ch] += 1;
    }
    return [
      {
        channel: 'WhatsApp',
        bookings: counts.WhatsApp,
        interactions: counts.WhatsApp,
      },
      {
        channel: 'Voice Call',
        bookings: counts['Voice Call'],
        interactions: counts['Voice Call'] + activeVoiceCalls,
      },
      {
        channel: 'Web Portal',
        bookings: counts['Web Portal'],
        interactions: counts['Web Portal'],
      },
      {
        channel: 'Instagram',
        bookings: counts.Instagram,
        interactions: counts.Instagram,
      },
    ];
  }, [activeAppointments, activeVoiceCalls]);

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Customer Self-Serve Portal"
        description={`Two-sided booking experience for ${workspace.name}: customers can look up, book, reschedule, cancel, or call the AI receptionist live.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenClerkSignIn && (
              <BoardPillAction
                variant="secondary"
                size="sm"
                onClick={onOpenClerkSignIn}
              >
                {clerkUser
                  ? `Clerk: ${clerkUser.firstName} (${clerkUser.email})`
                  : 'Clerk Email Sign In'}
              </BoardPillAction>
            )}
            {onOpenRealtimeCall && (
              <BoardPillAction
                variant="primary"
                size="sm"
                leadingIcon={PhoneCall}
                onClick={onOpenRealtimeCall}
              >
                Call AI Receptionist Realtime
              </BoardPillAction>
            )}
          </div>
        }
      />

      {/* Realtime Dashboard Charts */}
      <BoardTrayCard
        title="Realtime Dashboard Charts"
        description="Live customer activity, AI receptionist latency, and omnichannel booking telemetry"
        icon={Activity}
        iconTone="purple"
        bodyVariant="tray"
        bodyClassName="flex flex-col gap-4"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-[10px]">
              {telemetrySource === 'api' ? 'Live API' : 'Live Sync'} · {lastUpdatedLabel}
            </Badge>
            <BoardPillAction
              type="button"
              variant={liveRefresh ? 'primary' : 'secondary'}
              size="xs"
              leadingIcon={Radio}
              onClick={() => {
                setLiveRefresh((prev) => {
                  const next = !prev;
                  onShowToast(
                    next ? 'Live Auto-Refresh enabled (5s).' : 'Live Auto-Refresh paused.',
                    'info'
                  );
                  return next;
                });
              }}
            >
              {liveRefresh ? 'Live Auto-Refresh: ON' : 'Live Auto-Refresh: OFF'}
            </BoardPillAction>
            <BoardPillAction
              type="button"
              variant="secondary"
              size="xs"
              leadingIcon={RefreshCw}
              disabled={refreshingCharts}
              onClick={() => void refreshRealtimeDashboard(true)}
            >
              {refreshingCharts ? 'Refreshing...' : 'Refresh'}
            </BoardPillAction>
          </div>
        }
      >
        {/* 4 Live KPI Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <BoardInnerCard className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-muted-foreground">
                Active Appointments
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-foreground">
                {activeAppointments.length}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {confirmedCount} confirmed · {rescheduledCount} rescheduled
              </p>
            </div>
            <BoardStatusTile icon={Calendar} tone="info" size="sm" />
          </BoardInnerCard>

          <BoardInnerCard className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-muted-foreground">
                Avg AI Response Time
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-foreground">
                {avgResponseMs} ms
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {activeVoiceCalls} active voice · {onlineSquadCount} agents online
              </p>
            </div>
            <BoardStatusTile icon={Activity} tone="success" size="sm" />
          </BoardInnerCard>

          <BoardInnerCard className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-muted-foreground">
                Payments &amp; Net Profit
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-foreground">
                ${((paymentsData?.totalReconciledCents ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Net Payout: ${((paymentsData?.insights?.netPayoutCents ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} · {loyaltyPoints.toLocaleString()} pts
              </p>
            </div>
            <BoardStatusTile icon={Coins} tone="warning" size="sm" />
          </BoardInnerCard>

          <BoardInnerCard className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-muted-foreground">
                Next Confirmed Slot
              </p>
              <p className="mt-1 truncate font-mono text-base font-semibold tracking-tight text-foreground">
                {nextConfirmedSlot
                  ? `${nextConfirmedSlot.dateLabel} · ${nextConfirmedSlot.timeSlot}`
                  : 'No upcoming slot'}
              </p>
              <p className="mt-1 truncate text-[11px] text-muted-foreground">
                {nextConfirmedSlot ? nextConfirmedSlot.service : 'Book a new slot below'}
              </p>
            </div>
            <BoardStatusTile icon={Clock} tone="purple" size="sm" />
          </BoardInnerCard>
        </div>

        {/* 2 Responsive Recharts Charts */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <BoardInnerCard className="flex min-w-0 flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-foreground">
                  Realtime Booking &amp; Voice Activity (Live Trend)
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Live appointment confirmations, AI voice call handoffs, and response latency (ms)
                </p>
              </div>
              <Badge variant="outline" className="font-mono text-[10px]">
                {liveRefresh ? 'Streaming' : 'Paused'}
              </Badge>
            </div>
            <div className="h-[240px] w-full min-w-0">
              <ResponsiveContainer width="100%" height={240} minWidth={0}>
                <AreaChart data={trendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="portalConfirmFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-1, #2563eb)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--chart-1, #2563eb)" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="portalHandoffFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-2, #10b981)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--chart-2, #10b981)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border, #e5e7eb)" />
                  <XAxis
                    dataKey="time"
                    tick={{ fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    allowDecimals={false}
                    tick={{ fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[240, 560]}
                    tick={{ fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    unit="ms"
                  />
                  <Tooltip
                    contentStyle={{
                      fontSize: '11px',
                      borderRadius: '10px',
                      borderColor: 'var(--border, #e5e7eb)',
                      backgroundColor: 'var(--background, #ffffff)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="confirmations"
                    name="Confirmations"
                    stroke="var(--chart-1, #2563eb)"
                    fill="url(#portalConfirmFill)"
                    strokeWidth={2}
                  />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="handoffs"
                    name="Voice Handoffs"
                    stroke="var(--chart-2, #10b981)"
                    fill="url(#portalHandoffFill)"
                    strokeWidth={2}
                  />
                  <Area
                    yAxisId="right"
                    type="monotone"
                    dataKey="latencyMs"
                    name="Latency (ms)"
                    stroke="var(--chart-4, #8b5cf6)"
                    fillOpacity={0}
                    strokeWidth={2}
                    strokeDasharray="4 2"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </BoardInnerCard>

          <BoardInnerCard className="flex min-w-0 flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-foreground">
                  Omnichannel &amp; Service Breakdown
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Bookings and customer interactions across WhatsApp, Voice Call, Web Portal, and Instagram
                </p>
              </div>
              <BoardStatusTile icon={BarChart3} tone="info" size="sm" />
            </div>
            <div className="h-[240px] w-full min-w-0">
              <ResponsiveContainer width="100%" height={240} minWidth={0}>
                <BarChart data={channelBreakdown} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border, #e5e7eb)" />
                  <XAxis
                    dataKey="channel"
                    tick={{ fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      fontSize: '11px',
                      borderRadius: '10px',
                      borderColor: 'var(--border, #e5e7eb)',
                      backgroundColor: 'var(--background, #ffffff)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar
                    dataKey="bookings"
                    name="Bookings"
                    fill="var(--chart-1, #2563eb)"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="interactions"
                    name="Interactions"
                    fill="var(--chart-3, #10b981)"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </BoardInnerCard>
        </div>
      </BoardTrayCard>

      {/* Lookup & Manage Existing Appointments */}
      <BoardTrayCard
        title="Lookup & Manage Appointment"
        description="Search by booking token (e.g. OV-8841), email, phone number, or customer name"
        icon={Search}
        iconTone="info"
        bodyVariant="tray"
        bodyClassName="flex flex-col gap-3"
      >
        <form onSubmit={handleLookup} className="flex flex-wrap gap-2">
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="OV-8841, email, phone, or name..."
            className="max-w-md text-xs"
          />
          <BoardPillAction type="submit" variant="primary" size="sm" leadingIcon={Search} disabled={searching}>
            {searching ? 'Searching...' : 'Find Appointment'}
          </BoardPillAction>
        </form>

        <div className="flex flex-col gap-2">
          {appointments.length === 0 ? (
            <BoardInnerCard className="p-4 text-xs text-muted-foreground">
              No appointments matched that lookup. Try <span className="font-mono">OV-8841</span> or book a new slot below.
            </BoardInnerCard>
          ) : (
            appointments.map((apt) => {
              const isRescheduling = rescheduleTargetId === apt.id;
              return (
                <BoardInnerCard key={apt.id} className="flex flex-col gap-3 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {apt.token}
                      </Badge>
                      <span className="font-semibold text-foreground">{apt.customerName}</span>
                      <span className="text-muted-foreground">· {apt.service}</span>
                    </div>
                    <Badge
                      variant={
                        apt.status === 'Confirmed'
                          ? 'success'
                          : apt.status === 'Rescheduled'
                            ? 'info'
                            : 'destructive'
                      }
                      className="font-mono text-[10px]"
                    >
                      {apt.status}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 text-muted-foreground">
                    <div className="font-mono text-[11px]">
                      {apt.dateLabel} at {apt.timeSlot} · {apt.phone} · {apt.email}
                    </div>
                    {apt.status !== 'Cancelled' && (
                      <div className="flex gap-2">
                        <BoardPillAction
                          variant="secondary"
                          size="xs"
                          leadingIcon={CalendarClock}
                          onClick={() =>
                            setRescheduleTargetId(isRescheduling ? null : apt.id)
                          }
                        >
                          {isRescheduling ? 'Close' : 'Reschedule'}
                        </BoardPillAction>
                        <BoardPillAction
                          variant="danger-ghost"
                          size="xs"
                          leadingIcon={XCircle}
                          onClick={() => handleCancel(apt)}
                        >
                          Cancel
                        </BoardPillAction>
                      </div>
                    )}
                  </div>

                  {isRescheduling && (
                    <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-muted/40 p-3">
                      <Field className="min-w-[140px]">
                        <FieldLabel>New Date</FieldLabel>
                        <Input
                          value={rescheduleDate}
                          onChange={(e) => setRescheduleDate(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </Field>
                      <Field className="min-w-[140px]">
                        <FieldLabel>New Time</FieldLabel>
                        <Select
                          value={rescheduleSlot}
                          onValueChange={(v) => {
                            if (v) setRescheduleSlot(v);
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {RESCHEDULE_SLOTS.map((slot) => (
                                <SelectItem key={slot} value={slot}>
                                  {slot}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleConfirmReschedule(apt)}
                      >
                        <CheckCircle2 className="mr-1.5 size-3.5" />
                        Confirm Reschedule
                      </Button>
                    </div>
                  )}
                </BoardInnerCard>
              );
            })
          )}
        </div>
      </BoardTrayCard>

      {/* Book New Appointment + Request AI Callback */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <BoardTrayCard
          title="Book New Appointment"
          description="Instant self-serve slot booking with WhatsApp & Email confirmation"
          icon={Calendar}
          iconTone="success"
          bodyVariant="tray"
          className="lg:col-span-6"
        >
          <BoardInnerCard className="p-4">
            <form onSubmit={handleBookNew} className="text-xs">
              <FieldGroup className="gap-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="portal-book-name">Customer Name</FieldLabel>
                    <Input
                      id="portal-book-name"
                      required
                      value={bookName}
                      onChange={(e) => setBookName(e.target.value)}
                      placeholder="Alex Rivera"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="portal-book-phone">WhatsApp / Phone</FieldLabel>
                    <Input
                      id="portal-book-phone"
                      type="tel"
                      required
                      value={bookPhone}
                      onChange={(e) => setBookPhone(e.target.value)}
                      placeholder="+1 (555) 234-5678"
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="portal-book-email">Email</FieldLabel>
                  <Input
                    id="portal-book-email"
                    type="email"
                    required
                    value={bookEmail}
                    onChange={(e) => setBookEmail(e.target.value)}
                    placeholder="alex@example.com"
                  />
                </Field>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field>
                    <FieldLabel>Service</FieldLabel>
                    <Select
                      value={bookService}
                      onValueChange={(v) => {
                        if (v) setBookService(v);
                      }}
                    >
                      <SelectTrigger className="w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {SERVICE_OPTIONS.map((svc) => (
                            <SelectItem key={svc} value={svc}>
                              {svc}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="portal-book-date">Date</FieldLabel>
                    <Input
                      id="portal-book-date"
                      value={bookDate}
                      onChange={(e) => setBookDate(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Time</FieldLabel>
                    <Select
                      value={bookTime}
                      onValueChange={(v) => {
                        if (v) setBookTime(v);
                      }}
                    >
                      <SelectTrigger className="w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {RESCHEDULE_SLOTS.map((slot) => (
                            <SelectItem key={slot} value={slot}>
                              {slot}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <BoardPillAction
                  type="submit"
                  variant="primary"
                  size="sm"
                  leadingIcon={Sparkles}
                  disabled={bookingBusy}
                >
                  {bookingBusy ? 'Booking...' : 'Book Appointment'}
                </BoardPillAction>
              </FieldGroup>
            </form>
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="Request Instant AI Callback"
          description="Trigger an adaptive outbound voice callback via /api/appointments/inbound-email-call-request"
          icon={PhoneCall}
          iconTone="purple"
          bodyVariant="tray"
          className="lg:col-span-6"
        >
          <BoardInnerCard className="p-4">
            <form onSubmit={handleRequestCallback} className="text-xs">
              <FieldGroup className="gap-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="portal-cb-name">Your Name</FieldLabel>
                    <Input
                      id="portal-cb-name"
                      required
                      value={cbName}
                      onChange={(e) => setCbName(e.target.value)}
                      placeholder="Jordan Lee"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="portal-cb-phone">Phone Number</FieldLabel>
                    <Input
                      id="portal-cb-phone"
                      type="tel"
                      required
                      value={cbPhone}
                      onChange={(e) => setCbPhone(e.target.value)}
                      placeholder="+1 (555) 890-1234"
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="portal-cb-email">Email (Optional)</FieldLabel>
                    <Input
                      id="portal-cb-email"
                      type="email"
                      value={cbEmail}
                      onChange={(e) => setCbEmail(e.target.value)}
                      placeholder="jordan@example.com"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="portal-cb-window">Preferred Window</FieldLabel>
                    <Input
                      id="portal-cb-window"
                      value={cbWindow}
                      onChange={(e) => setCbWindow(e.target.value)}
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="portal-cb-notes">What should the AI receptionist help with?</FieldLabel>
                  <Textarea
                    id="portal-cb-notes"
                    rows={2}
                    value={cbNotes}
                    onChange={(e) => setCbNotes(e.target.value)}
                    placeholder="Reschedule my color appointment or ask about pricing..."
                  />
                </Field>
                <BoardPillAction
                  type="submit"
                  variant="primary"
                  size="sm"
                  leadingIcon={PhoneCall}
                  disabled={cbBusy}
                >
                  {cbBusy ? 'Requesting...' : 'Request Callback'}
                </BoardPillAction>
              </FieldGroup>
            </form>
          </BoardInnerCard>
        </BoardTrayCard>
      </div>
    </div>
  );
}
