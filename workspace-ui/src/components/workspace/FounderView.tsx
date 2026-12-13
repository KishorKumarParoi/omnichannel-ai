import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Brain,
  CheckCircle2,
  Crown,
  DollarSign,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Unlock,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';

interface FounderProfitLoss {
  total_revenue_usd: number;
  booking_gmv_usd: number;
  subscription_revenue_usd: number;
  total_cost_usd: number;
  voice_ai_cost_usd: number;
  provider_cost_usd: number;
  net_profit_usd: number;
  profit_margin_pct: number;
  is_profit: boolean;
  total_bookings: number;
  completed_bookings: number;
  total_calls: number;
  total_call_minutes: number;
  ledger_entries: Array<{
    id: string;
    category: string;
    cost_basis: string;
    amount_usd: number;
    bookings_count: number;
    calls_count: number;
    note: string;
    created_at: string;
  }>;
}

interface FounderMemberReportRow {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string;
  status: string;
  last_active: string;
  tasks_assigned: number;
  tasks_todo: number;
  tasks_in_progress: number;
  tasks_review: number;
  tasks_done: number;
  points_total: number;
  points_completed: number;
  completion_rate_pct: number;
  work_assignments_count: number;
}

interface FounderAgentReportRow {
  id: string;
  name: string;
  role_title: string;
  status: string;
  channels: string[];
  voice_model: string;
  calls_handled: number;
  answered_calls: number;
  missed_calls: number;
  escalated_calls: number;
  appointments_booked: number;
  resolution_rate_pct: number;
  avg_duration_sec: number;
  estimated_cost_usd: number;
  tasks_total: number;
  tasks_completed: number;
  csat: number;
}

interface FounderAgentBrainPolicy {
  agent_brain_unlocked: boolean;
  agent_brain_mode: 'centralized' | 'byo_ai';
  allowed_providers: string[];
  connected_byo_accounts?: number;
  updated_by?: string;
  updated_at?: string;
}

interface FounderOverviewData {
  tenant_id: string;
  generated_at: string;
  profit_loss: FounderProfitLoss;
  members_report: FounderMemberReportRow[];
  ai_agents_report: FounderAgentReportRow[];
  agent_brain_policy: FounderAgentBrainPolicy;
  summary_counts: {
    total_members: number;
    total_tasks: number;
    completed_tasks: number;
    active_ai_agents: number;
    total_ai_agents: number;
  };
}

interface FounderViewProps {
  workspace: WorkspaceTenant;
  onNavigate: (section: WorkspaceSection) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const AI_PROVIDER_CHOICES = [
  { id: 'claude', label: 'Claude (Anthropic)' },
  { id: 'codex', label: 'Codex (OpenAI)' },
  { id: 'antigravity', label: 'Antigravity (Google)' },
  { id: 'gemini', label: 'Gemini' },
] as const;

export function FounderView({
  workspace,
  onNavigate,
  onShowToast,
}: FounderViewProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [overview, setOverview] = useState<FounderOverviewData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Agent Brain Governance state
  const [brainUnlocked, setBrainUnlocked] = useState(false);
  const [brainMode, setBrainMode] = useState<'centralized' | 'byo_ai'>('centralized');
  const [allowedProviders, setAllowedProviders] = useState<string[]>([
    'claude',
    'codex',
    'antigravity',
    'gemini',
  ]);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Ledger quick-entry form for P&L recording
  const [ledgerCategory, setLedgerCategory] = useState<
    'salon_gmv' | 'omnivoice_subscription' | 'vapi_prepaid_usage' | 'provider_cost'
  >('salon_gmv');
  const [ledgerAmountUsd, setLedgerAmountUsd] = useState('');
  const [ledgerNote, setLedgerNote] = useState('');
  const [savingLedger, setSavingLedger] = useState(false);

  const loadOverview = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setRefreshing(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/workspace/owner/overview?tenant_id=${encodeURIComponent(workspace.id)}`,
          { headers: getWorkspaceAuthHeaders(workspace.id) }
        );
        const json = (await res.json().catch(() => ({}))) as {
          founder?: FounderOverviewData;
          detail?: string;
        };
        if (!res.ok || !json.founder) {
          setErrorMsg(json.detail || 'Unable to load Business Owner operations report.');
          return;
        }
        setOverview(json.founder);
        const pol = json.founder.agent_brain_policy;
        setBrainUnlocked(Boolean(pol.agent_brain_unlocked));
        setBrainMode(pol.agent_brain_mode === 'byo_ai' ? 'byo_ai' : 'centralized');
        setAllowedProviders(
          Array.isArray(pol.allowed_providers) && pol.allowed_providers.length > 0
            ? pol.allowed_providers
            : ['claude', 'codex', 'antigravity', 'gemini']
        );
      } catch {
        setErrorMsg('Network error loading Founder executive report.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [workspace.id]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  async function handleSaveAgentBrainPolicy(
    nextUnlocked = brainUnlocked,
    nextMode: 'centralized' | 'byo_ai' = brainMode,
    nextProviders = allowedProviders
  ) {
    setSavingPolicy(true);
    try {
      const effectiveMode = nextUnlocked ? nextMode : 'centralized';
      const res = await fetch(
        `/api/workspace/owner/agent-brain-policy?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            agent_brain_unlocked: nextUnlocked,
            agent_brain_mode: effectiveMode,
            allowed_providers: nextProviders,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        policy?: FounderAgentBrainPolicy;
        detail?: string;
      };
      if (!res.ok || !json.policy) {
        onShowToast(json.detail || 'Could not update Founder Agent Brain policy.', 'warning');
        return;
      }
      setBrainUnlocked(Boolean(json.policy.agent_brain_unlocked));
      setBrainMode(json.policy.agent_brain_mode === 'byo_ai' ? 'byo_ai' : 'centralized');
      setAllowedProviders(json.policy.allowed_providers || nextProviders);
      onShowToast(
        json.policy.agent_brain_unlocked && json.policy.agent_brain_mode === 'byo_ai'
          ? 'Agent Brain unlocked — connect your own Claude, Codex, or Antigravity account!'
          : 'Workspace set to Centralized OmniVoice AI Agent mode.',
        'success'
      );
      void loadOverview(false);
    } finally {
      setSavingPolicy(false);
    }
  }

  async function handleRecordLedgerEntry(e: FormEvent) {
    e.preventDefault();
    const parsedUsd = Number.parseFloat(ledgerAmountUsd);
    if (!Number.isFinite(parsedUsd) || parsedUsd <= 0) {
      onShowToast('Enter a positive USD amount for the P&L entry.', 'warning');
      return;
    }
    setSavingLedger(true);
    try {
      const res = await fetch('/api/platform/billing/ledger', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          category: ledgerCategory,
          cost_basis: 'measured',
          amount_cents: Math.round(parsedUsd * 100),
          note: ledgerNote.trim() || `Founder P&L entry (${ledgerCategory})`,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { detail?: string };
        onShowToast(err.detail || 'Failed to record P&L entry.', 'warning');
        return;
      }
      setLedgerAmountUsd('');
      setLedgerNote('');
      onShowToast('Recorded P&L ledger entry and refreshed Founder financial report.', 'success');
      await loadOverview(false);
    } finally {
      setSavingLedger(false);
    }
  }

  function toggleProvider(providerId: string) {
    setAllowedProviders((prev) => {
      if (prev.includes(providerId)) {
        return prev.length > 1 ? prev.filter((p) => p !== providerId) : prev;
      }
      return [...prev, providerId];
    });
  }

  const pl = overview?.profit_loss;
  const membersReport = overview?.members_report ?? [];
  const agentsReport = overview?.ai_agents_report ?? [];

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Business Owner Operations & Cost / Profit"
        description={`Detailed business operations, Cost & Profit/Loss (P&L) statement, team working report, AI receptionist report, and Agent Brain governance for ${workspace.name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info" className="font-mono text-[10px]">
              <Crown className="mr-1 h-3 w-3" />
              Business Owner Suite
            </Badge>
            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={RefreshCw}
              disabled={refreshing}
              onClick={() => void loadOverview(true)}
            >
              {refreshing ? 'Refreshing...' : 'Refresh Live Report'}
            </BoardPillAction>
          </div>
        }
      />

      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      {/* 1. Detailed Business Profit & Loss (P&L) */}
      <BoardTrayCard
        title="Business Profit & Loss (P&L) Statement"
        description="Real-time revenue, AI voice & infrastructure expenses, net profit/loss, and operating margin"
        icon={DollarSign}
        iconTone={pl && !pl.is_profit ? 'warning' : 'success'}
        action={
          pl ? (
            <Badge variant={pl.is_profit ? 'success' : 'destructive'} className="font-mono text-xs">
              {pl.is_profit ? (
                <TrendingUp className="mr-1 h-3 w-3" />
              ) : (
                <TrendingDown className="mr-1 h-3 w-3" />
              )}
              {pl.is_profit ? 'Net Profit' : 'Net Loss'}: ${Math.abs(pl.net_profit_usd).toFixed(2)} (
              {pl.profit_margin_pct.toFixed(1)}%)
            </Badge>
          ) : null
        }
        bodyVariant="tray"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <BoardInnerCard className="p-4">
            <div className="text-[11px] font-medium text-muted-foreground uppercase">Total Revenue</div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              ${(pl?.total_revenue_usd ?? 0).toFixed(2)}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              Bookings GMV: ${(pl?.booking_gmv_usd ?? 0).toFixed(2)} · Subs: $
              {(pl?.subscription_revenue_usd ?? 0).toFixed(2)}
            </div>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="text-[11px] font-medium text-muted-foreground uppercase">Operating Costs</div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              ${(pl?.total_cost_usd ?? 0).toFixed(2)}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              Voice AI: ${(pl?.voice_ai_cost_usd ?? 0).toFixed(2)} · Providers: $
              {(pl?.provider_cost_usd ?? 0).toFixed(2)}
            </div>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="text-[11px] font-medium text-muted-foreground uppercase">
              Net Profit / Loss
            </div>
            <div
              className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                (pl?.net_profit_usd ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-destructive'
              }`}
            >
              {(pl?.net_profit_usd ?? 0) >= 0 ? '+' : '-'}$
              {Math.abs(pl?.net_profit_usd ?? 0).toFixed(2)}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              Margin: {(pl?.profit_margin_pct ?? 0).toFixed(1)}%
            </div>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="text-[11px] font-medium text-muted-foreground uppercase">
              Operations Volume
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-foreground tabular-nums">
              {pl?.total_calls ?? 0} calls
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              {(pl?.total_call_minutes ?? 0).toFixed(1)} mins · {pl?.completed_bookings ?? 0}/
              {pl?.total_bookings ?? 0} bookings
            </div>
          </BoardInnerCard>
        </div>

        {/* Quick P&L Ledger Recording + History */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <BoardInnerCard className="p-4 lg:col-span-5">
            <div className="mb-3 text-xs font-semibold text-foreground uppercase tracking-wider">
              Record P&amp;L Revenue or Expense
            </div>
            <form onSubmit={handleRecordLedgerEntry} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="founder-pl-cat" className="text-[11px]">
                    Category
                  </Label>
                  <Select
                    value={ledgerCategory}
                    onValueChange={(v) => {
                      if (
                        v === 'salon_gmv' ||
                        v === 'omnivoice_subscription' ||
                        v === 'vapi_prepaid_usage' ||
                        v === 'provider_cost'
                      ) {
                        setLedgerCategory(v);
                      }
                    }}
                  >
                    <SelectTrigger id="founder-pl-cat" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="salon_gmv">Revenue — Booking GMV</SelectItem>
                        <SelectItem value="omnivoice_subscription">Revenue — Subscription</SelectItem>
                        <SelectItem value="vapi_prepaid_usage">Expense — Voice AI Usage</SelectItem>
                        <SelectItem value="provider_cost">Expense — Provider Cost</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="founder-pl-amt" className="text-[11px]">
                    Amount (USD)
                  </Label>
                  <Input
                    id="founder-pl-amt"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={ledgerAmountUsd}
                    onChange={(e) => setLedgerAmountUsd(e.target.value)}
                    placeholder="250.00"
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="founder-pl-note" className="text-[11px]">
                  Description / Note
                </Label>
                <Input
                  id="founder-pl-note"
                  value={ledgerNote}
                  onChange={(e) => setLedgerNote(e.target.value)}
                  placeholder="e.g. Monthly client retainers or telephony invoice"
                  className="h-8 text-xs"
                />
              </div>
              <Button type="submit" size="sm" disabled={savingLedger} className="w-full">
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                {savingLedger ? 'Recording...' : 'Add to Profit & Loss Ledger'}
              </Button>
            </form>
          </BoardInnerCard>

          <BoardInnerCard className="p-4 lg:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground uppercase tracking-wider">
                Recent Profit &amp; Loss Entries
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {pl?.ledger_entries.length ?? 0} recorded
              </span>
            </div>
            {(pl?.ledger_entries ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No P&amp;L ledger entries recorded yet. Add your first revenue or expense item on the left.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y text-xs">
                {(pl?.ledger_entries ?? []).map((entry) => {
                  const isRev =
                    entry.category === 'salon_gmv' || entry.category === 'omnivoice_subscription';
                  return (
                    <div key={entry.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">
                          {entry.note || entry.category.replace(/_/g, ' ')}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          {entry.category
                            .replace(/vapi/gi, 'voice')
                            .replace(/telnyx|twilio/gi, 'telephony')
                            .replace(/_/g, ' ')}{' '}
                          · {entry.cost_basis} · {entry.created_at.slice(0, 16)}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-mono font-semibold tabular-nums ${
                          isRev ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
                        }`}
                      >
                        {isRev ? '+' : '-'}${entry.amount_usd.toFixed(2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </BoardInnerCard>
        </div>
      </BoardTrayCard>

      {/* 2. Agent Brain Unlock Control: Own Claude/Codex/Antigravity vs Centralized AI Agent */}
      <BoardTrayCard
        title="Agent Brain Governance — Own AI (Claude / Codex / Antigravity) vs Centralized AI"
        description="As Business Owner, choose whether to unlock Agent Brain to connect your own Claude, Codex, Antigravity, or Gemini accounts or run on OmniVoice's Centralized AI Agent"
        icon={Brain}
        iconTone={brainUnlocked && brainMode === 'byo_ai' ? 'success' : 'purple'}
        action={
          <Badge
            variant={brainUnlocked && brainMode === 'byo_ai' ? 'success' : 'secondary'}
            className="font-mono text-xs"
          >
            {brainUnlocked && brainMode === 'byo_ai' ? (
              <>
                <Unlock className="mr-1 h-3 w-3" />
                BYO Agent Brain Unlocked
              </>
            ) : (
              <>
                <Lock className="mr-1 h-3 w-3" />
                Centralized AI Mode
              </>
            )}
          </Badge>
        }
        bodyVariant="tray"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-foreground">
                Unlock Agent Brain External AI Connections
              </div>
              <p className="text-xs text-muted-foreground">
                Enable this toggle to allow connecting your own Claude, Codex, Antigravity, or Gemini accounts via live MCP. Keep it off to stay strictly on the Centralized AI Agent.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">
                {brainUnlocked ? 'Unlocked' : 'Locked'}
              </span>
              <Switch
                checked={brainUnlocked}
                onCheckedChange={(checked) => {
                  const nextMode = checked ? 'byo_ai' : 'centralized';
                  setBrainUnlocked(checked);
                  setBrainMode(nextMode);
                  void handleSaveAgentBrainPolicy(checked, nextMode, allowedProviders);
                }}
                aria-label="Unlock Agent Brain Option"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setBrainMode('centralized');
                void handleSaveAgentBrainPolicy(false, 'centralized', allowedProviders);
              }}
              className={`rounded-xl border p-4 text-left transition-colors ${
                !brainUnlocked || brainMode === 'centralized'
                  ? 'border-brand bg-brand/5 ring-1 ring-brand/30'
                  : 'bg-card hover:bg-accent/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
                  <Sparkles className="h-4 w-4 text-brand" />
                  <span>Use Centralized AI Agent</span>
                </div>
                {(!brainUnlocked || brainMode === 'centralized') && (
                  <Badge variant="info" className="font-mono text-[10px]">
                    Active
                  </Badge>
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Managed OmniVoice AI brain handles receptionist routing, shared memory, and analytics centrally with zero external API keys required.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setBrainUnlocked(true);
                setBrainMode('byo_ai');
                void handleSaveAgentBrainPolicy(true, 'byo_ai', allowedProviders);
              }}
              className={`rounded-xl border p-4 text-left transition-colors ${
                brainUnlocked && brainMode === 'byo_ai'
                  ? 'border-emerald-500/60 bg-emerald-500/5 ring-1 ring-emerald-500/30'
                  : 'bg-card hover:bg-accent/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
                  <Unlock className="h-4 w-4 text-emerald-600" />
                  <span>Connect Own Claude / Codex / Antigravity</span>
                </div>
                {brainUnlocked && brainMode === 'byo_ai' && (
                  <Badge variant="success" className="font-mono text-[10px]">
                    Unlocked
                  </Badge>
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Unlock Agent Brain MCP bridge so you can connect your own Claude, Codex, Antigravity, or Gemini accounts with live shared memory &amp; usage controls.
              </p>
            </button>
          </div>

          {brainUnlocked && brainMode === 'byo_ai' && (
            <BoardInnerCard className="flex flex-wrap items-center justify-between gap-3 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-foreground">Allowed Providers:</span>
                {AI_PROVIDER_CHOICES.map((p) => {
                  const active = allowedProviders.includes(p.id);
                  return (
                    <Button
                      key={p.id}
                      type="button"
                      size="xs"
                      variant={active ? 'default' : 'outline'}
                      onClick={() => toggleProvider(p.id)}
                    >
                      {active ? '✓ ' : '+ '}
                      {p.label}
                    </Button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={savingPolicy}
                  onClick={() => void handleSaveAgentBrainPolicy(true, 'byo_ai', allowedProviders)}
                >
                  {savingPolicy ? 'Saving...' : 'Save Providers'}
                </Button>
                <Button type="button" size="sm" onClick={() => onNavigate('agent-brain')}>
                  Open Agent Brain
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </div>
            </BoardInnerCard>
          )}
        </div>
      </BoardTrayCard>

      {/* 3. Detailed Members Working Report */}
      <BoardTrayCard
        title={`Detailed Members Working Report (${membersReport.length} Members)`}
        description="Per-member Jira task throughput, story points completed, assigned role, and work completion rate"
        icon={Users}
        iconTone="info"
        action={
          <div className="flex items-center gap-2">
            <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('team')}>
              Manage Roles &amp; Invites
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('jira-kanban')}>
              Open Jira Board
            </Button>
          </div>
        }
        bodyVariant="tray"
      >
        {loading ? (
          <p className="py-6 text-center text-xs text-muted-foreground">Loading member working report...</p>
        ) : membersReport.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-xs text-muted-foreground">
              No invited team members recorded yet. Invite Admins, Managers, or Members in Team Management.
            </p>
            <Button type="button" size="sm" onClick={() => onNavigate('team')}>
              Invite Members &amp; Assign Roles
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b font-mono text-[10px] text-muted-foreground uppercase">
                  <th className="py-2 pr-3">Member</th>
                  <th className="py-2 px-2">Role</th>
                  <th className="py-2 px-2">Department</th>
                  <th className="py-2 px-2">To-Do</th>
                  <th className="py-2 px-2">In Progress</th>
                  <th className="py-2 px-2">Review</th>
                  <th className="py-2 px-2">Done</th>
                  <th className="py-2 px-2">Points</th>
                  <th className="py-2 pl-2">Completion</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {membersReport.map((m) => (
                  <tr key={m.id} className="hover:bg-muted/30">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-foreground">{m.name}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{m.email}</div>
                    </td>
                    <td className="py-2.5 px-2">
                      <Badge
                        variant={m.role === 'FOUNDER' || m.role === 'Owner' ? 'info' : 'outline'}
                        className="font-mono text-[10px]"
                      >
                        {m.role}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-2 text-muted-foreground">{m.department}</td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">{m.tasks_todo}</td>
                    <td className="py-2.5 px-2 font-mono tabular-nums text-blue-600">{m.tasks_in_progress}</td>
                    <td className="py-2.5 px-2 font-mono tabular-nums text-amber-600">{m.tasks_review}</td>
                    <td className="py-2.5 px-2 font-mono tabular-nums font-semibold text-emerald-600">
                      {m.tasks_done}
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">
                      {m.points_completed}/{m.points_total} pts
                    </td>
                    <td className="py-2.5 pl-2 min-w-[130px]">
                      <div className="flex items-center gap-2">
                        <Progress value={m.completion_rate_pct} className="h-2 flex-1" />
                        <span className="font-mono text-[10px] tabular-nums w-9 text-right">
                          {m.completion_rate_pct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </BoardTrayCard>

      {/* 4. Detailed AI Receptionist Agent Working Report */}
      <BoardTrayCard
        title={`Detailed AI Receptionist Agent Working Report (${agentsReport.length} Agents)`}
        description="Call handling volume, answer/escalation breakdown, appointments booked, AI resolution rate, CSAT, and estimated voice cost per AI agent"
        icon={Bot}
        iconTone="purple"
        action={
          <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('agents')}>
            Manage AI Agents
          </Button>
        }
        bodyVariant="tray"
      >
        {loading ? (
          <p className="py-6 text-center text-xs text-muted-foreground">Loading AI agent working report...</p>
        ) : agentsReport.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-xs text-muted-foreground">
              No AI Receptionist Agents provisioned yet. Create an AI agent to start tracking live call performance here.
            </p>
            <Button type="button" size="sm" onClick={() => onNavigate('agents')}>
              Create AI Receptionist Agent
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b font-mono text-[10px] text-muted-foreground uppercase">
                  <th className="py-2 pr-3">AI Agent</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2">Channels</th>
                  <th className="py-2 px-2">Calls Handled</th>
                  <th className="py-2 px-2">Ans / Miss / Esc</th>
                  <th className="py-2 px-2">Bookings</th>
                  <th className="py-2 px-2">Resolution</th>
                  <th className="py-2 px-2">Tasks Done</th>
                  <th className="py-2 px-2">CSAT</th>
                  <th className="py-2 pl-2 text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {agentsReport.map((ag) => (
                  <tr key={ag.id} className="hover:bg-muted/30">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-foreground">{ag.name}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {ag.role_title} · {ag.voice_model}
                      </div>
                    </td>
                    <td className="py-2.5 px-2">
                      <Badge
                        variant={ag.status.toLowerCase() === 'active' ? 'success' : 'secondary'}
                        className="font-mono text-[10px]"
                      >
                        {ag.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="flex flex-wrap gap-1">
                        {ag.channels.map((ch) => (
                          <Badge key={ch} variant="outline" className="text-[10px]">
                            {ch}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 font-mono font-semibold tabular-nums">
                      {ag.calls_handled}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-600">{ag.answered_calls}</span> /{' '}
                      <span className="text-muted-foreground">{ag.missed_calls}</span> /{' '}
                      <span className="text-amber-600">{ag.escalated_calls}</span>
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">{ag.appointments_booked}</td>
                    <td className="py-2.5 px-2 font-mono tabular-nums text-emerald-600">
                      {ag.resolution_rate_pct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">
                      {ag.tasks_completed}/{ag.tasks_total}
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3 w-3 text-brand" />
                        {ag.csat.toFixed(1)}
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono tabular-nums">
                      ${ag.estimated_cost_usd.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </BoardTrayCard>
    </div>
  );
}
