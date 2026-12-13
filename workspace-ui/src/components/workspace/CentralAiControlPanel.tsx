import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  PauseCircle,
  PlayCircle,
  Power,
  RefreshCw,
  ServerCog,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardTrayCard } from './BoardSurface';

interface CentralAiAccountItem {
  provider: 'antigravity' | 'codex' | 'claude';
  connected: boolean;
  account_email: string;
  auth_mode: string;
  default_model: string;
  has_secret: boolean;
  secret_masked: string;
  default_user_daily_limit: number;
  status: string;
  updated_at: string;
}

interface TenantAiPartitionItem {
  id: string;
  tenant_id: string;
  provider: 'antigravity' | 'codex' | 'claude';
  partition_key: string;
  memory_namespace: string;
  mcp_token_id: string;
  daily_limit: number;
  used_today: number;
  status: 'active' | 'paused';
}

interface CentralAiControlPanelProps {
  workspace: WorkspaceTenant;
  onShowToast: (message: string, type?: ToastType) => void;
}

const DEFAULT_DRAFT: Record<
  'antigravity' | 'codex' | 'claude',
  { email: string; authMode: string; model: string; apiKey: string; dailyCap: string }
> = {
  antigravity: {
    email: 'kishor.ruet.cse@gmail.com',
    authMode: 'mcp_bridge',
    model: 'gemini-2.5-pro',
    apiKey: '',
    dailyCap: '1000',
  },
  codex: {
    email: 'kishor.ruet.cse@gmail.com',
    authMode: 'mcp_bridge',
    model: 'codex-mini-latest',
    apiKey: '',
    dailyCap: '1000',
  },
  claude: {
    email: 'kishor.ruet.cse@gmail.com',
    authMode: 'mcp_bridge',
    model: 'claude-sonnet-4-20250514',
    apiKey: '',
    dailyCap: '1000',
  },
};

export function CentralAiControlPanel({ workspace, onShowToast }: CentralAiControlPanelProps) {
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [centralAccounts, setCentralAccounts] = useState<CentralAiAccountItem[]>([]);
  const [myPartitions, setMyPartitions] = useState<TenantAiPartitionItem[]>([]);
  const [allPartitions, setAllPartitions] = useState<TenantAiPartitionItem[]>([]);
  const [drafts, setDrafts] = useState(DEFAULT_DRAFT);
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [syncingPartitions, setSyncingPartitions] = useState(false);
  const [togglingPool, setTogglingPool] = useState(false);
  const [provisioningAll, setProvisioningAll] = useState(false);

  const anyCentralActive = centralAccounts.some((a) => a.connected);

  const authHeaders = useCallback(
    () => ({
      ...getWorkspaceAuthHeaders(workspace.id),
      'Content-Type': 'application/json',
      'X-Workspace-Owner-Email': workspace.businessEmail || '',
    }),
    [workspace.id, workspace.businessEmail]
  );

  const loadCentralState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/mcp/central-accounts?tenant_id=${encodeURIComponent(workspace.id)}`,
        { headers: authHeaders() }
      );
      if (!res.ok) return;
      const data = await res.json();
      setIsAdmin(Boolean(data.is_platform_admin));
      const accounts = (data.central_accounts || []) as CentralAiAccountItem[];
      setCentralAccounts(accounts);
      setMyPartitions(data.my_partitions || []);
      setAllPartitions(data.all_partitions || []);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const acc of accounts) {
          const p = acc.provider;
          if (p in next) {
            next[p] = {
              email: acc.account_email || workspace.businessEmail || prev[p].email,
              authMode: acc.auth_mode || prev[p].authMode,
              model: acc.default_model || prev[p].model,
              apiKey: '',
              dailyCap: String(acc.default_user_daily_limit || 1000),
            };
          }
        }
        return next;
      });
    } catch {
      // ignore offline preview
    } finally {
      setLoading(false);
    }
  }, [workspace.id, workspace.businessEmail, authHeaders]);

  useEffect(() => {
    void loadCentralState();
  }, [loadCentralState]);

  async function handleSaveCentralAccount(provider: 'antigravity' | 'codex' | 'claude') {
    const d = drafts[provider];
    if (!d.email.trim()) {
      onShowToast(`Enter master ${provider} account email.`, 'warning');
      return;
    }
    setSavingProvider(provider);
    try {
      const res = await fetch(
        `/api/mcp/central-accounts?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            provider,
            account_email: d.email.trim(),
            auth_mode: d.authMode,
            default_model: d.model.trim(),
            api_key: d.apiKey.trim(),
            default_user_daily_limit: Number(d.dailyCap) || 1000,
            status: 'active',
          }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(err.detail || `Failed saving central ${provider}.`, 'warning');
        return;
      }
      onShowToast(`Central ${provider} master connected & user partitions updated.`, 'success');
      await loadCentralState();
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleProvisionMyPartitions() {
    setSyncingPartitions(true);
    try {
      const res = await fetch(
        `/api/mcp/central-accounts/provision-me?tenant_id=${encodeURIComponent(workspace.id)}`,
        { method: 'POST', headers: authHeaders() }
      );
      if (res.ok) {
        await loadCentralState();
        onShowToast('Synced isolated Antigravity / Codex / Claude partitions.', 'success');
      }
    } finally {
      setSyncingPartitions(false);
    }
  }

  async function handleToggleCentralPool(enabled: boolean, provider?: 'antigravity' | 'codex' | 'claude') {
    setTogglingPool(true);
    try {
      const res = await fetch(
        `/api/mcp/central-accounts/toggle-all?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            enabled,
            provider: provider || null,
            account_email: workspace.businessEmail || 'kishor.ruet.cse@gmail.com',
          }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(err.detail || 'Failed updating central AI pool status.', 'warning');
        return;
      }
      const label = provider ? `Central ${provider}` : 'Central AI Pool (Claude, Codex, Antigravity)';
      onShowToast(
        enabled ? `${label} turned ON for all users.` : `${label} turned OFF for all users (BYOM users unaffected).`,
        enabled ? 'success' : 'warning'
      );
      await loadCentralState();
    } finally {
      setTogglingPool(false);
    }
  }

  async function handleProvisionAllTenants() {
    setProvisioningAll(true);
    try {
      const res = await fetch(
        `/api/mcp/central-accounts/provision-all?tenant_id=${encodeURIComponent(workspace.id)}`,
        { method: 'POST', headers: authHeaders() }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(err.detail || 'Failed backfilling user partitions.', 'warning');
        return;
      }
      const data = await res.json().catch(() => ({}));
      onShowToast(
        `Provisioned isolated Claude / Codex / Antigravity partitions across ${data.provisioned_tenants ?? 1} workspace(s).`,
        'success'
      );
      await loadCentralState();
    } finally {
      setProvisioningAll(false);
    }
  }

  async function handleTogglePartition(part: TenantAiPartitionItem) {
    const nextStatus = part.status === 'active' ? 'paused' : 'active';
    const res = await fetch(
      `/api/mcp/central-accounts/partitions/${encodeURIComponent(part.tenant_id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          provider: part.provider,
          status: nextStatus,
        }),
      }
    );
    if (res.ok) {
      onShowToast(`${part.tenant_id} (${part.provider}) -> ${nextStatus}`, 'success');
      await loadCentralState();
    }
  }

  return (
    <BoardTrayCard
      title="Central Master AI Pool & Per-User Isolated Partitions"
      description="Connect Antigravity, Codex, and Claude centrally once; every workspace user runs in an isolated memory namespace, partition key, and daily quota."
      icon={ServerCog}
      iconTone="info"
      action={
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1">
              <Power className={`size-3.5 ${anyCentralActive ? 'text-emerald-500' : 'text-amber-500'}`} />
              <span className="text-[11px] font-medium">
                {anyCentralActive ? 'Central Pool ON' : 'Central Pool OFF'}
              </span>
              <Switch
                checked={anyCentralActive}
                disabled={togglingPool || loading}
                onCheckedChange={(checked) => void handleToggleCentralPool(checked)}
                aria-label="Toggle Central AI Pool for all users"
              />
            </div>
          )}
          {isAdmin && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void handleProvisionAllTenants()}
              disabled={provisioningAll || loading}
            >
              {provisioningAll ? (
                <Loader2 className="mr-1 size-3 animate-spin" />
              ) : (
                <Users className="mr-1 size-3" />
              )}
              Provision All Users
            </Button>
          )}
          <Badge variant={isAdmin ? 'success' : 'outline'} className="font-mono text-[10px]">
            {isAdmin ? 'Platform Owner Control' : 'Isolated Tenant Partition'}
          </Badge>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={handleProvisionMyPartitions}
            disabled={syncingPartitions || loading}
          >
            {syncingPartitions ? (
              <Loader2 className="mr-1 size-3 animate-spin" />
            ) : (
              <RefreshCw className="mr-1 size-3" />
            )}
            Sync Partitions
          </Button>
        </div>
      }
      bodyVariant="tray"
    >
      <div className="flex flex-col gap-3">
        {/* Per-user isolated partition strip (visible to every tenant without exposing master keys) */}
        <BoardInnerCard className="p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Lock className="size-3.5 text-emerald-500" />
              My Isolated AI Partitions ({workspace.id})
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">
              Namespace: tenant:{workspace.id}:brain
            </span>
          </div>
          {myPartitions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No central partitions provisioned yet. Connect central Antigravity / Codex / Claude accounts below or click Sync Partitions.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {myPartitions.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-xs"
                >
                  <div>
                    <div className="font-semibold capitalize">{p.provider}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{p.partition_key}</div>
                  </div>
                  <div className="text-right">
                    <Badge variant={p.status === 'active' ? 'success' : 'outline'} className="text-[10px]">
                      {p.status}
                    </Badge>
                    <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                      {p.used_today}/{p.daily_limit}/day
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </BoardInnerCard>

        {/* Platform Owner Master Pool + User Partition Table */}
        {isAdmin && (
          <>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {(['antigravity', 'codex', 'claude'] as const).map((prov) => {
                const statusRow = centralAccounts.find((c) => c.provider === prov);
                const d = drafts[prov];
                return (
                  <BoardInnerCard key={prov} className="flex flex-col gap-2.5 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold capitalize">
                        <ShieldCheck className="size-4 text-primary" />
                        Master {prov}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={statusRow?.connected ? 'success' : 'outline'} className="text-[10px]">
                          {statusRow?.connected
                            ? 'ON'
                            : statusRow?.status === 'paused'
                              ? 'OFF'
                              : 'Not Set'}
                        </Badge>
                        <Switch
                          checked={Boolean(statusRow?.connected)}
                          disabled={togglingPool || loading}
                          onCheckedChange={(checked) => void handleToggleCentralPool(checked, prov)}
                          aria-label={`Toggle Central ${prov}`}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">Master Email</Label>
                      <Input
                        value={d.email}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [prov]: { ...prev[prov], email: e.target.value } }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px]">Mode</Label>
                        <Select
                          value={d.authMode}
                          onValueChange={(v) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [prov]: { ...prev[prov], authMode: v || 'mcp_bridge' },
                            }))
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="mcp_bridge">MCP Bridge</SelectItem>
                            <SelectItem value="api_key">Master Key</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">User Cap / Day</Label>
                        <Input
                          value={d.dailyCap}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [prov]: { ...prev[prov], dailyCap: e.target.value },
                            }))
                          }
                          className="h-8 font-mono text-xs"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">Default Model</Label>
                      <Input
                        value={d.model}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [prov]: { ...prev[prov], model: e.target.value } }))
                        }
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">
                        Master API Key {statusRow?.secret_masked ? `(${statusRow.secret_masked})` : '(Optional)'}
                      </Label>
                      <Input
                        type="password"
                        value={d.apiKey}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [prov]: { ...prev[prov], apiKey: e.target.value } }))
                        }
                        placeholder="Leave blank for MCP Bridge"
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingProvider === prov}
                      onClick={() => handleSaveCentralAccount(prov)}
                    >
                      {savingProvider === prov ? (
                        <Loader2 className="mr-1 size-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-1 size-3.5" />
                      )}
                      Save Central {prov}
                    </Button>
                  </BoardInnerCard>
                );
              })}
            </div>

            {allPartitions.length > 0 && (
              <BoardInnerCard className="p-3">
                <div className="mb-2 text-xs font-semibold">
                  All User Partitions ({allPartitions.length})
                </div>
                <div className="space-y-1.5">
                  {allPartitions.map((part) => (
                    <div
                      key={part.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center gap-2 font-mono">
                        <span className="font-semibold text-foreground">{part.tenant_id}</span>
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {part.provider}
                        </Badge>
                        <span className="text-muted-foreground">{part.partition_key}</span>
                        <span className="text-muted-foreground">
                          {part.used_today}/{part.daily_limit}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => handleTogglePartition(part)}
                      >
                        {part.status === 'active' ? (
                          <>
                            <PauseCircle className="mr-1 size-3.5 text-amber-500" /> Pause
                          </>
                        ) : (
                          <>
                            <PlayCircle className="mr-1 size-3.5 text-emerald-500" /> Resume
                          </>
                        )}
                      </Button>
                    </div>
                  ))}
                </div>
              </BoardInnerCard>
            )}
          </>
        )}
      </div>
    </BoardTrayCard>
  );
}
