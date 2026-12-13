import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Building2,
  Crown,
  Globe,
  History,
  KeyRound,
  Link2,
  LogIn,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import {
  FounderWhiteGlovePanel,
  type ImpersonationSessionInfo,
} from './FounderWhiteGlovePanel';
import { CentralAiControlPanel } from './CentralAiControlPanel';
import { FounderNumberPoolPanel } from './FounderNumberPoolPanel';
import { FounderProviderKeysPanel } from './FounderProviderKeysPanel';

interface PlatformOverviewStats {
  founder_email: string;
  total_users: number;
  total_businesses: number;
  plan_breakdown: {
    free: number;
    standard: number;
    advanced: number;
    premium: number;
  };
  connected_models_total: number;
  connected_socials_total: number;
  active_impersonations: number;
  active_trial_links: number;
}

interface CustomerBusinessRow {
  tenant_id: string;
  workspace_name: string;
  customer_email: string;
  phone_number?: string;
  plan_tier: string;
  source: string;
  website_url?: string;
  connected_models_count?: number;
  connected_socials_count?: number;
  provider_keys_status?: {
    vapi_configured?: boolean;
    telnyx_configured?: boolean;
    codex_configured?: boolean;
    claude_configured?: boolean;
    antigravity_configured?: boolean;
    any_custom_configured?: boolean;
  };
  created_at?: string;
}

interface AuditLogRow {
  id: string;
  founder_email: string;
  target_tenant_id: string;
  target_customer_email: string;
  target_workspace_name: string;
  reason: string;
  status: string;
  started_at: string;
  ended_at?: string;
}

interface FounderMasterConsoleProps {
  workspace: WorkspaceTenant;
  isPlatformFounder: boolean;
  onNavigate: (section: WorkspaceSection) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
  onStartImpersonation: (session: ImpersonationSessionInfo) => void;
}

export function FounderMasterConsole({
  workspace,
  isPlatformFounder,
  onNavigate,
  onShowToast,
  onStartImpersonation,
}: FounderMasterConsoleProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [platform, setPlatform] = useState<PlatformOverviewStats | null>(null);
  const [customers, setCustomers] = useState<CustomerBusinessRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [search, setSearch] = useState('');
  const [impersonatingId, setImpersonatingId] = useState<string | null>(null);
  const [assigningTenantId, setAssigningTenantId] = useState<string | null>(null);
  const [selectedKeyTenantId, setSelectedKeyTenantId] = useState<string>('');
  const providerKeysSectionRef = useRef<HTMLDivElement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAutoAssignCustomerNumber = async (c: CustomerBusinessRow) => {
    setAssigningTenantId(c.tenant_id);
    try {
      const res = await fetch('/api/provisioning/pool/auto-assign-tenant', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          target_tenant_id: c.tenant_id,
          business_name: c.workspace_name || c.tenant_id,
          country: 'US',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        assigned?: boolean;
        already_assigned?: boolean;
        phone_number?: string;
        assigned_agent?: string;
        reason?: string;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(json.detail || `Auto-assign failed (HTTP ${res.status}).`, 'warning');
        return;
      }
      if (!json.assigned) {
        onShowToast(
          json.reason || 'Number Pool is empty. Add numbers in the Auto-Assign Number Pool below.',
          'warning'
        );
        return;
      }
      onShowToast(
        json.already_assigned
          ? `${c.workspace_name} already owns ${json.phone_number}.`
          : `Assigned ${json.phone_number} to ${c.workspace_name} & linked ${json.assigned_agent || 'AI Receptionist'}.`,
        'success'
      );
      void loadMasterData(false);
    } catch {
      onShowToast('Network error auto-assigning number.', 'warning');
    } finally {
      setAssigningTenantId(null);
    }
  };

  const loadMasterData = useCallback(
    async (showSpinner = false) => {
      if (!isPlatformFounder) {
        setLoading(false);
        return;
      }
      if (showSpinner) setRefreshing(true);
      setErrorMsg(null);
      try {
        const headers = getWorkspaceAuthHeaders(workspace.id, false);
        const [platRes, custRes, auditRes] = await Promise.all([
          fetch('/api/workspace/founder/platform-overview', { headers }),
          fetch(`/api/workspace/founder/customers?q=${encodeURIComponent(search)}`, { headers }),
          fetch('/api/workspace/founder/impersonate/audit', { headers }),
        ]);

        if (platRes.status === 403 || custRes.status === 403) {
          setErrorMsg('Platform Founder master access is restricted exclusively to OmniVoice super-admins.');
          return;
        }
        if (platRes.status === 401 || custRes.status === 401) {
          setErrorMsg('Session token is still syncing — click Refresh or Search in a moment.');
          return;
        }
        if (!custRes.ok) {
          setErrorMsg(`Unable to load customer directory (HTTP ${custRes.status}). Click Refresh to retry.`);
          return;
        }

        if (platRes.ok) {
          const pj = (await platRes.json()) as { platform?: PlatformOverviewStats };
          if (pj.platform) setPlatform(pj.platform);
        }
        if (custRes.ok) {
          const cj = (await custRes.json()) as { customers?: CustomerBusinessRow[] };
          setCustomers(cj.customers ?? []);
        }
        if (auditRes.ok) {
          const aj = (await auditRes.json()) as { logs?: AuditLogRow[] };
          setAuditLogs(aj.logs ?? []);
        }
      } catch {
        setErrorMsg('Network error loading Platform Founder Master Console.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isPlatformFounder, search, workspace.id]
  );

  useEffect(() => {
    void loadMasterData(false);
  }, [loadMasterData]);

  async function handleImpersonateAndJump(
    customer: CustomerBusinessRow,
    targetSection: WorkspaceSection = 'launch-builder'
  ) {
    setImpersonatingId(customer.tenant_id);
    try {
      const res = await fetch('/api/workspace/founder/impersonate', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          target_tenant_id: customer.tenant_id,
          target_customer_email: customer.customer_email,
          target_workspace_name: customer.workspace_name,
          reason: `Founder master setup (${targetSection}) on behalf of ${customer.workspace_name}`,
        }),
      });
      const json = (await res.json()) as ImpersonationSessionInfo & { detail?: string };
      if (!res.ok || !json.impersonation_token) {
        onShowToast(json.detail || 'Could not start master login session.', 'warning');
        return;
      }
      onStartImpersonation(json);
      onShowToast(
        `Master access active for ${customer.workspace_name} (${customer.tenant_id}). All edits now apply directly to their account.`,
        'success'
      );
      onNavigate(targetSection);
    } catch {
      onShowToast('Network error starting master login session.', 'warning');
    } finally {
      setImpersonatingId(null);
    }
  }

  if (!isPlatformFounder) {
    return (
      <div className="mx-auto max-w-xl py-12 text-center">
        <BoardInnerCard className="space-y-3 p-6">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500">
            <ShieldCheck className="size-6" />
          </div>
          <h2 className="text-lg font-semibold">Platform Founder Master Console Only</h2>
          <p className="text-xs text-muted-foreground">
            This section is exclusively restricted to the OmniVoice.chat Platform Founder. To manage
            your own business operations, Cost &amp; Profit (P&amp;L), team reports, and AI receptionist
            settings, open the <strong>Owner</strong> section.
          </p>
          <Button size="sm" onClick={() => onNavigate('owner')}>
            Go to Business Owner Section
          </Button>
        </BoardInnerCard>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Platform Founder Master Console"
        description="Super-admin master control across all OmniVoice.chat customer businesses. Log into any customer workspace with 1 click to connect their website, AI models, social channels, and voice agents on their behalf."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="border border-amber-500/40 bg-amber-500/15 font-mono text-[10px] text-amber-600 dark:text-amber-300">
              <Crown className="mr-1 h-3 w-3" />
              PLATFORM FOUNDER ONLY
            </Badge>
            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={RefreshCw}
              disabled={refreshing}
              onClick={() => void loadMasterData(true)}
            >
              {refreshing ? 'Refreshing...' : 'Refresh All Businesses'}
            </BoardPillAction>
          </div>
        }
      />

      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      {/* Platform-Wide Master KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Customer Businesses</span>
            <Building2 className="size-4 text-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold">
            {loading ? '—' : (platform?.total_businesses ?? customers.length)}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {platform?.total_users ?? 0} total registered users
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Plan Distribution</span>
            <Sparkles className="size-4 text-purple-500" />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-mono">
            <Badge variant="outline">Free: {platform?.plan_breakdown.free ?? 0}</Badge>
            <Badge variant="outline">Std: {platform?.plan_breakdown.standard ?? 0}</Badge>
            <Badge variant="outline">Adv: {platform?.plan_breakdown.advanced ?? 0}</Badge>
            <Badge variant="info">Pro: {platform?.plan_breakdown.premium ?? 0}</Badge>
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {platform?.active_trial_links ?? 0} active 1h trial links
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Connected AI Models</span>
            <Link2 className="size-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold">
            {loading ? '—' : (platform?.connected_models_total ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {platform?.connected_socials_total ?? 0} social channels connected
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Active Master Sessions</span>
            <Users className="size-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold">
            {loading ? '—' : (platform?.active_impersonations ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            Signed HMAC · 100% audited
          </div>
        </BoardInnerCard>
      </div>

      {/* Master Customer Businesses Directory with 1-Click White-Glove Setup */}
      <BoardTrayCard
        title="All Customer Businesses — Master Access Directory"
        description="Click any action button to log directly into that customer's workspace with full Owner permissions and configure their website, AI models, voice agents, or socials."
        icon={Building2}
        iconTone="info"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer business name, email, or tenant ID..."
                className="h-9 pl-8 text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-9 text-xs"
              onClick={() => void loadMasterData(true)}
            >
              <RefreshCw className="mr-1.5 size-3.5" />
              Search
            </Button>
          </div>

          <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
            {customers.length === 0 ? (
              <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                No customer businesses match your search yet.
              </div>
            ) : (
              customers.map((c) => {
                const busy = impersonatingId === c.tenant_id;
                return (
                  <BoardInnerCard
                    key={c.tenant_id}
                    className="flex flex-col gap-3 p-3.5 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold">{c.workspace_name}</span>
                        <Badge variant="outline" className="font-mono text-[10px] uppercase">
                          {c.plan_tier}
                        </Badge>
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {c.tenant_id}
                        </code>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                        <span>{c.customer_email || 'No email recorded'}</span>
                        {c.website_url && (
                          <span className="inline-flex items-center gap-1 text-foreground/80">
                            <Globe className="size-3" />
                            {c.website_url}
                          </span>
                        )}
                        <span>Models: {c.connected_models_count ?? 0}</span>
                        <span>Socials: {c.connected_socials_count ?? 0}</span>
                        {c.provider_keys_status?.vapi_configured && (
                          <Badge variant="success" className="font-mono text-[9px]">
                            Vapi Custom
                          </Badge>
                        )}
                        {c.provider_keys_status?.telnyx_configured && (
                          <Badge variant="success" className="font-mono text-[9px]">
                            Telnyx Custom
                          </Badge>
                        )}
                        {c.provider_keys_status?.codex_configured && (
                          <Badge variant="success" className="font-mono text-[9px]">
                            Codex Custom
                          </Badge>
                        )}
                        {c.provider_keys_status?.claude_configured && (
                          <Badge variant="success" className="font-mono text-[9px]">
                            Claude Custom
                          </Badge>
                        )}
                        {c.provider_keys_status?.antigravity_configured && (
                          <Badge variant="success" className="font-mono text-[9px]">
                            Antigravity Custom
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() => void handleImpersonateAndJump(c, 'launch-builder')}
                      >
                        <Globe className="mr-1 size-3" />
                        Connect Website
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() => void handleImpersonateAndJump(c, 'connections')}
                      >
                        <Link2 className="mr-1 size-3" />
                        Models &amp; Socials
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() => void handleImpersonateAndJump(c, 'agents')}
                      >
                        <Bot className="mr-1 size-3" />
                        Voice Agent
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() => void handleImpersonateAndJump(c, 'crm')}
                      >
                        <Users className="mr-1 size-3" />
                        CRM
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 text-[11px]"
                        disabled={busy || assigningTenantId === c.tenant_id}
                        onClick={() => void handleAutoAssignCustomerNumber(c)}
                      >
                        <Phone className="mr-1 size-3" />
                        {assigningTenantId === c.tenant_id ? 'Assigning...' : 'Auto-Assign Line'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 text-[11px]"
                        onClick={() => {
                          setSelectedKeyTenantId(c.tenant_id);
                          providerKeysSectionRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          });
                        }}
                      >
                        <KeyRound className="mr-1 size-3" />
                        API Keys Setup
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() => void handleImpersonateAndJump(c, 'dashboard')}
                      >
                        <LogIn className="mr-1 size-3" />
                        Full Login
                      </Button>
                    </div>
                  </BoardInnerCard>
                );
              })
            )}
          </div>
        </div>
      </BoardTrayCard>

      {/* Per-User Custom AI Receptionist API Keys Setup (Vapi, Telnyx, Antigravity) */}
      <div ref={providerKeysSectionRef}>
        <FounderProviderKeysPanel
          workspace={workspace}
          customers={customers}
          selectedTenantId={selectedKeyTenantId}
          onSelectTenantId={setSelectedKeyTenantId}
          onShowToast={onShowToast}
          onKeysUpdated={() => void loadMasterData(false)}
        />
      </div>

      {/* OmniVoice Auto-Assign Number Pool Manager */}
      <FounderNumberPoolPanel workspace={workspace} onShowToast={onShowToast} />

      {/* Central Master AI Pool (Claude / Codex / Antigravity) & Global Kill-Switch */}
      <CentralAiControlPanel workspace={workspace} onShowToast={onShowToast} />

      {/* Existing Manual Tenant Impersonation & 1-Hour Premium Trial Links */}
      <FounderWhiteGlovePanel
        workspace={workspace}
        onNavigate={onNavigate}
        onShowToast={onShowToast}
        onStartImpersonation={onStartImpersonation}
      />

      {/* Audited Impersonation Log */}
      <BoardTrayCard
        title="Master Access Audit Log"
        description="Every Founder login into a customer business is cryptographically signed and recorded here."
        icon={History}
        iconTone="neutral"
      >
        <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-muted-foreground">No master login sessions recorded yet.</p>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{log.target_workspace_name || log.target_tenant_id}</span>
                    <Badge
                      variant={log.status === 'active' ? 'info' : 'outline'}
                      className="font-mono text-[10px] uppercase"
                    >
                      {log.status}
                    </Badge>
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {log.founder_email} → {log.target_customer_email || log.target_tenant_id} · {log.reason}
                  </p>
                </div>
                <span className="font-mono text-[10px] text-muted-foreground">{log.started_at}</span>
              </div>
            ))
          )}
        </div>
      </BoardTrayCard>
    </div>
  );
}
