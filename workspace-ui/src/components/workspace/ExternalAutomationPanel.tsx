import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Send,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { cn } from '@/lib/utils';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardTrayCard } from './BoardSurface';

type PresetKey = 'n8n' | 'zapier' | 'gohighlevel' | 'zoho';

interface PresetSpec {
  label: string;
  setup: string;
  sample_url: string;
  sample_body: Record<string, unknown>;
}

interface OutboundWebhookItem {
  id: string;
  name: string;
  provider: string;
  target_url: string;
  events: string[];
  signing_secret: string;
  status: string;
  last_triggered_at: string;
  last_status_code: number;
}

interface AutomationLogItem {
  id: string;
  direction: string;
  provider: string;
  action: string;
  status: string;
  created_at: string;
}

interface AutomationRecipeItem {
  recipe_id: string;
  title: string;
  description: string;
  trigger: string;
  category: string;
  enabled: boolean;
  run_count: number;
  last_run_at: string;
  last_status: string;
}

interface ExternalAutomationPanelProps {
  workspace: WorkspaceTenant;
  onShowToast?: (msg: string, type?: ToastType) => void;
}

const DEFAULT_EVENTS = [
  'booking.created',
  'call.completed',
  'lead.synced',
  'brain.uploaded',
  'outreach.queued',
];

export function ExternalAutomationPanel({ workspace, onShowToast }: ExternalAutomationPanelProps) {
  const [activePreset, setActivePreset] = useState<PresetKey>('n8n');
  const [loading, setLoading] = useState(true);
  const [inboundEndpoints, setInboundEndpoints] = useState<Record<string, string>>({});
  const [presets, setPresets] = useState<Record<string, PresetSpec>>({});
  const [webhooks, setWebhooks] = useState<OutboundWebhookItem[]>([]);
  const [logs, setLogs] = useState<AutomationLogItem[]>([]);
  const [engineConnected, setEngineConnected] = useState(false);
  const [recipes, setRecipes] = useState<AutomationRecipeItem[]>([]);
  const [runningRecipeId, setRunningRecipeId] = useState<string | null>(null);

  // Outbound creation form
  const [hookName, setHookName] = useState('n8n Lead & Booking Sync');
  const [hookProvider, setHookProvider] = useState('n8n');
  const [hookUrl, setHookUrl] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>(['booking.created', 'lead.synced']);
  const [creatingHook, setCreatingHook] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);

  const authHeaders = useCallback(
    () => ({
      ...getWorkspaceAuthHeaders(workspace.id),
      'Content-Type': 'application/json',
    }),
    [workspace.id]
  );

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, engRes] = await Promise.all([
        fetch(`/api/webhooks/ext/config?tenant_id=${encodeURIComponent(workspace.id)}`, {
          headers: authHeaders(),
        }),
        fetch(`/api/webhooks/ext/engine/templates?tenant_id=${encodeURIComponent(workspace.id)}`, {
          headers: authHeaders(),
        }),
      ]);
      if (cfgRes.ok) {
        const data = await cfgRes.json();
        setInboundEndpoints(data.inbound_endpoints || {});
        setPresets(data.presets || {});
        setWebhooks(data.outbound_webhooks || []);
        setLogs(data.recent_logs || []);
      }
      if (engRes.ok) {
        const eng = await engRes.json();
        setEngineConnected(Boolean(eng.engine_connected));
        setRecipes(eng.recipes || []);
      }
    } catch {
      // ignore offline preview
    } finally {
      setLoading(false);
    }
  }, [workspace.id, authHeaders]);

  async function handleToggleRecipe(recipe: AutomationRecipeItem, nextEnabled: boolean) {
    const res = await fetch(
      `/api/webhooks/ext/engine/workflows/${encodeURIComponent(recipe.recipe_id)}/toggle?tenant_id=${encodeURIComponent(workspace.id)}`,
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ enabled: nextEnabled }),
      }
    );
    if (res.ok) {
      setRecipes((prev) =>
        prev.map((r) => (r.recipe_id === recipe.recipe_id ? { ...r, enabled: nextEnabled } : r))
      );
      onShowToast?.(`${recipe.title} ${nextEnabled ? 'enabled' : 'paused'}.`, 'success');
    }
  }

  async function handleRunRecipe(recipe: AutomationRecipeItem) {
    setRunningRecipeId(recipe.recipe_id);
    try {
      const res = await fetch(
        `/api/webhooks/ext/engine/workflows/${encodeURIComponent(recipe.recipe_id)}/run?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ params: { source: 'workspace_ui' } }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        onShowToast?.(
          `Executed "${recipe.title}" (${data.mode === 'central_engine' ? 'Central Engine' : 'Built-In Runner'}).`,
          'success'
        );
        await loadConfig();
      }
    } finally {
      setRunningRecipeId(null);
    }
  }

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    onShowToast?.(`Copied ${label}.`, 'success');
  }

  function toggleEvent(ev: string) {
    setSelectedEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
    );
  }

  async function handleCreateWebhook() {
    if (!hookUrl.trim().startsWith('http')) {
      onShowToast?.('Enter a valid https:// webhook destination URL.', 'warning');
      return;
    }
    setCreatingHook(true);
    try {
      const res = await fetch(
        `/api/webhooks/ext/outbound?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            name: hookName.trim() || 'External Webhook',
            provider: hookProvider,
            target_url: hookUrl.trim(),
            events: selectedEvents.length ? selectedEvents : ['booking.created'],
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onShowToast?.(data.detail || 'Could not register outbound webhook.', 'warning');
        return;
      }
      if (data.webhook?.signing_secret) {
        setRevealedSecret(data.webhook.signing_secret);
      }
      setHookUrl('');
      onShowToast?.('Outbound webhook registered with HMAC-SHA256 signing.', 'success');
      await loadConfig();
    } finally {
      setCreatingHook(false);
    }
  }

  async function handleTestWebhook(id: string) {
    setTestingId(id);
    try {
      const res = await fetch(
        `/api/webhooks/ext/outbound/${encodeURIComponent(id)}/test?tenant_id=${encodeURIComponent(workspace.id)}`,
        { method: 'POST', headers: authHeaders() }
      );
      const data = await res.json().catch(() => ({}));
      onShowToast?.(
        `Test event status: ${data.delivery_status || 'sent'} (HTTP ${data.http_status ?? 0})`,
        data.delivery_status === 'delivered' ? 'success' : 'info'
      );
      await loadConfig();
    } finally {
      setTestingId(null);
    }
  }

  async function handleDeleteWebhook(id: string) {
    const res = await fetch(
      `/api/webhooks/ext/outbound/${encodeURIComponent(id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
      { method: 'DELETE', headers: authHeaders() }
    );
    if (res.ok) {
      onShowToast?.('Webhook removed.', 'success');
      await loadConfig();
    }
  }

  const preset = presets[activePreset];

  return (
    <BoardTrayCard
      title="External Automation & Webhooks (n8n / Zapier / GoHighLevel / Zoho CRM)"
      description="Let your automation stack or ERP create bookings, sync CRM leads, feed Agent Brain docs, and trigger WhatsApp/voice outreach directly in your isolated workspace."
      icon={Webhook}
      iconTone="info"
      action={
        <Badge variant="outline" className="font-mono text-[10px]">
          {loading ? 'Loading...' : `${webhooks.length} Outbound · 4 Inbound`}
        </Badge>
      }
      bodyVariant="tray"
    >
      <div className="flex flex-col gap-4">
        {/* Managed Multi-Step Automations (White-Label Central Engine) */}
        <BoardInnerCard className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Zap className="size-4 text-primary" />
              Managed Multi-Step Automations (1-Click)
            </div>
            <Badge variant={engineConnected ? 'success' : 'outline'} className="font-mono text-[10px]">
              {engineConnected ? 'Central Engine Connected' : 'Built-In Runner Active'}
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {recipes.map((rec) => (
              <div
                key={rec.recipe_id}
                className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-muted/20 p-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold leading-tight text-foreground">{rec.title}</span>
                    <Switch
                      checked={rec.enabled}
                      onCheckedChange={(checked) => void handleToggleRecipe(rec, checked)}
                    />
                  </div>
                  <p className="text-[11px] leading-snug text-muted-foreground">{rec.description}</p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {rec.trigger} · {rec.run_count} runs
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={runningRecipeId === rec.recipe_id}
                    onClick={() => void handleRunRecipe(rec)}
                  >
                    {runningRecipeId === rec.recipe_id ? (
                      <Loader2 className="mr-1 size-3 animate-spin" />
                    ) : (
                      <Play className="mr-1 size-3" />
                    )}
                    Run Now
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </BoardInnerCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Inbound Endpoints + Presets */}
        <BoardInnerCard className="flex flex-col gap-3 p-4 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold">1. Inbound Webhooks &amp; Setup Presets</span>
            <span className="font-mono text-[10px] text-muted-foreground">Org: {workspace.id}</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['n8n', 'zapier', 'gohighlevel', 'zoho'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setActivePreset(key);
                  setHookProvider(key);
                }}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  activePreset === key
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                {key === 'gohighlevel'
                  ? 'GoHighLevel'
                  : key === 'zoho'
                    ? 'Zoho CRM'
                    : key === 'zapier'
                      ? 'Zapier'
                      : 'n8n'}
              </button>
            ))}
          </div>

          {preset && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
              <div className="font-semibold text-foreground">{preset.label}</div>
              <p className="text-[11px] text-muted-foreground">{preset.setup}</p>
              <div className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1 font-mono text-[10px]">
                <span className="truncate">{preset.sample_url}</span>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => copyText(preset.sample_url, `${activePreset} URL`)}
                >
                  <Copy className="size-3" />
                </Button>
              </div>
              <pre className="max-h-32 overflow-auto rounded border border-border bg-background p-2 font-mono text-[10px] text-muted-foreground">
                {JSON.stringify(preset.sample_body, null, 2)}
              </pre>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-[11px]">All Org Inbound Endpoints (Bearer `ov_live_...`)</Label>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {Object.entries(inboundEndpoints).map(([name, url]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => copyText(url, `${name} endpoint`)}
                  className="flex items-center justify-between rounded border border-border px-2 py-1.5 text-left text-[11px] hover:bg-muted/40"
                >
                  <span className="font-medium capitalize">{name.replace('_', ' ')}</span>
                  <Copy className="size-3 text-muted-foreground" />
                </button>
              ))}
            </div>
          </div>
        </BoardInnerCard>

        {/* Right: Outbound Signed Webhooks + Recent Activity */}
        <BoardInnerCard className="flex flex-col gap-3 p-4 lg:col-span-6">
          <div className="text-xs font-semibold">2. Signed Outbound Webhooks (HMAC-SHA256)</div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input
              value={hookName}
              onChange={(e) => setHookName(e.target.value)}
              placeholder="Webhook name"
              className="h-8 text-xs sm:col-span-2"
            />
            <Select value={hookProvider} onValueChange={(v) => setHookProvider(v || 'n8n')}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="n8n">n8n</SelectItem>
                <SelectItem value="zapier">Zapier</SelectItem>
                <SelectItem value="gohighlevel">GoHighLevel</SelectItem>
                <SelectItem value="zoho">Zoho CRM</SelectItem>
                <SelectItem value="custom">Custom ERP</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex gap-2">
            <Input
              value={hookUrl}
              onChange={(e) => setHookUrl(e.target.value)}
              placeholder="https://n8n.yourdomain.com/webhook/omnivoice"
              className="h-8 font-mono text-xs"
            />
            <Button type="button" size="sm" onClick={handleCreateWebhook} disabled={creatingHook}>
              {creatingHook ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Plus className="mr-1 size-3.5" />}
              Add
            </Button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_EVENTS.map((ev) => {
              const on = selectedEvents.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  onClick={() => toggleEvent(ev)}
                  className={cn(
                    'rounded border px-2 py-0.5 font-mono text-[10px]',
                    on
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-border text-muted-foreground'
                  )}
                >
                  {ev}
                </button>
              );
            })}
          </div>

          {revealedSecret && (
            <div className="flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[10px]">
              <span className="flex items-center gap-1 truncate">
                <KeyRound className="size-3 shrink-0 text-amber-500" />
                Save Signing Secret: {revealedSecret}
              </span>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => copyText(revealedSecret, 'signing secret')}
              >
                <Copy className="size-3" />
              </Button>
            </div>
          )}

          {webhooks.length > 0 && (
            <div className="space-y-1.5">
              {webhooks.map((wh) => (
                <div
                  key={wh.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="size-3 text-emerald-500" />
                      <span>{wh.name}</span>
                      <Badge variant="outline" className="text-[9px] uppercase">
                        {wh.provider}
                      </Badge>
                    </div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground">
                      {wh.target_url}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={testingId === wh.id}
                      onClick={() => void handleTestWebhook(wh.id)}
                    >
                      {testingId === wh.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Send className="mr-1 size-3" />
                      )}
                      Test
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => void handleDeleteWebhook(wh.id)}
                    >
                      <Trash2 className="size-3 text-rose-500" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {logs.length > 0 && (
            <div className="space-y-1 pt-1">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                <Activity className="size-3" />
                Recent Webhook Events ({logs.length})
              </div>
              <div className="max-h-24 space-y-1 overflow-auto">
                {logs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between rounded bg-muted/30 px-2 py-1 font-mono text-[10px]"
                  >
                    <span>
                      {log.direction} · {log.provider} · {log.action}
                    </span>
                    <Badge variant="outline" className="text-[9px]">
                      {log.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </BoardInnerCard>
        </div>
      </div>
    </BoardTrayCard>
  );
}
