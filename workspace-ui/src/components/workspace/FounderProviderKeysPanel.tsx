import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardTrayCard } from './BoardSurface';

export interface ProviderKeysSummary {
  tenant_id: string;
  vapi_api_key_configured: boolean;
  vapi_api_key_masked: string;
  vapi_public_key: string;
  vapi_assistant_id: string;
  vapi_phone_number_id: string;
  vapi_squad_id: string;
  use_custom_vapi: boolean;
  vapi_configured: boolean;
  telnyx_api_key_configured: boolean;
  telnyx_api_key_masked: string;
  telnyx_phone_number: string;
  telnyx_connection_id: string;
  telnyx_messaging_profile_id: string;
  use_custom_telnyx: boolean;
  telnyx_configured: boolean;
  codex_api_key_configured: boolean;
  codex_api_key_masked: string;
  codex_base_url: string;
  codex_model: string;
  use_custom_codex: boolean;
  codex_configured: boolean;
  claude_api_key_configured: boolean;
  claude_api_key_masked: string;
  claude_base_url: string;
  claude_model: string;
  use_custom_claude: boolean;
  claude_configured: boolean;
  antigravity_api_key_configured: boolean;
  antigravity_api_key_masked: string;
  antigravity_base_url: string;
  antigravity_model: string;
  use_custom_antigravity: boolean;
  antigravity_configured: boolean;
  notes: string;
  updated_by: string;
  updated_at: string;
  any_custom_configured: boolean;
  platform_defaults?: {
    vapi_platform_ready: boolean;
    telnyx_platform_ready: boolean;
    codex_platform_ready: boolean;
    claude_platform_ready: boolean;
    antigravity_platform_ready: boolean;
  };
}

interface ProviderTestResult {
  ok: boolean;
  provider: string;
  status: string;
  source: string;
  http_status?: number;
  detail: string;
}

interface VapiSyncSummary {
  status: string;
  synced_at?: string;
  imported_assistants: number;
  imported_phone_numbers: number;
  imported_calls: number;
  imported_appointments: number;
  errors?: string[];
}

interface FounderProviderKeysPanelProps {
  workspace: WorkspaceTenant;
  customers: Array<{
    tenant_id: string;
    workspace_name: string;
    customer_email?: string;
  }>;
  selectedTenantId: string;
  onSelectTenantId: (tenantId: string) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
  onKeysUpdated?: () => void;
}

const CODEX_MODEL_PRESETS = [
  'gpt-4o-mini',
  'gpt-4.1',
  'o4-mini',
  'codex-mini-latest',
];

const CLAUDE_MODEL_PRESETS = [
  'claude-sonnet-4-20250514',
  'claude-3-7-sonnet-20250219',
  'claude-3-5-haiku-20241022',
];

const ANTIGRAVITY_MODEL_PRESETS = [
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-4-neon',
  'gemini-4-hydrogen-medium',
];

export function FounderProviderKeysPanel({
  workspace,
  customers,
  selectedTenantId,
  onSelectTenantId,
  onShowToast,
  onKeysUpdated,
}: FounderProviderKeysPanelProps) {
  const effectiveTenantId = (selectedTenantId || customers[0]?.tenant_id || workspace.id || '').trim();

  const [configuredItems, setConfiguredItems] = useState<ProviderKeysSummary[]>([]);
  const [summary, setSummary] = useState<ProviderKeysSummary | null>(null);
  const [manualTenantInput, setManualTenantInput] = useState(effectiveTenantId);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingTenant, setLoadingTenant] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({});
  const [syncingVapi, setSyncingVapi] = useState(false);
  const [vapiSyncResult, setVapiSyncResult] = useState<VapiSyncSummary | null>(null);

  // Vapi fields
  const [useCustomVapi, setUseCustomVapi] = useState(true);
  const [vapiApiKey, setVapiApiKey] = useState('');
  const [clearVapiKey, setClearVapiKey] = useState(false);
  const [showVapiKey, setShowVapiKey] = useState(false);
  const [vapiPublicKey, setVapiPublicKey] = useState('');
  const [vapiAssistantId, setVapiAssistantId] = useState('');
  const [vapiPhoneNumberId, setVapiPhoneNumberId] = useState('');
  const [vapiSquadId, setVapiSquadId] = useState('');

  // Telnyx fields
  const [useCustomTelnyx, setUseCustomTelnyx] = useState(true);
  const [telnyxApiKey, setTelnyxApiKey] = useState('');
  const [clearTelnyxKey, setClearTelnyxKey] = useState(false);
  const [showTelnyxKey, setShowTelnyxKey] = useState(false);
  const [telnyxPhoneNumber, setTelnyxPhoneNumber] = useState('');
  const [telnyxConnectionId, setTelnyxConnectionId] = useState('');
  const [telnyxMessagingProfileId, setTelnyxMessagingProfileId] = useState('');

  // Codex (OpenAI) fields
  const [useCustomCodex, setUseCustomCodex] = useState(true);
  const [codexApiKey, setCodexApiKey] = useState('');
  const [clearCodexKey, setClearCodexKey] = useState(false);
  const [showCodexKey, setShowCodexKey] = useState(false);
  const [codexModel, setCodexModel] = useState('gpt-4o-mini');
  const [codexBaseUrl, setCodexBaseUrl] = useState('');

  // Claude (Anthropic) fields
  const [useCustomClaude, setUseCustomClaude] = useState(true);
  const [claudeApiKey, setClaudeApiKey] = useState('');
  const [clearClaudeKey, setClearClaudeKey] = useState(false);
  const [showClaudeKey, setShowClaudeKey] = useState(false);
  const [claudeModel, setClaudeModel] = useState('claude-sonnet-4-20250514');
  const [claudeBaseUrl, setClaudeBaseUrl] = useState('');

  // Antigravity fields
  const [useCustomAntigravity, setUseCustomAntigravity] = useState(true);
  const [antigravityApiKey, setAntigravityApiKey] = useState('');
  const [clearAntigravityKey, setClearAntigravityKey] = useState(false);
  const [showAntigravityKey, setShowAntigravityKey] = useState(false);
  const [antigravityModel, setAntigravityModel] = useState('gemini-2.5-pro');
  const [antigravityBaseUrl, setAntigravityBaseUrl] = useState('');

  const [notes, setNotes] = useState('');

  useEffect(() => {
    setManualTenantInput(effectiveTenantId);
    setTestResults({});
    setVapiSyncResult(null);
  }, [effectiveTenantId]);

  const applyConfigToForm = useCallback((cfg: ProviderKeysSummary) => {
    setSummary(cfg);
    setUseCustomVapi(cfg.use_custom_vapi);
    setVapiApiKey('');
    setClearVapiKey(false);
    setVapiPublicKey(cfg.vapi_public_key || '');
    setVapiAssistantId(cfg.vapi_assistant_id || '');
    setVapiPhoneNumberId(cfg.vapi_phone_number_id || '');
    setVapiSquadId(cfg.vapi_squad_id || '');

    setUseCustomTelnyx(cfg.use_custom_telnyx);
    setTelnyxApiKey('');
    setClearTelnyxKey(false);
    setTelnyxPhoneNumber(cfg.telnyx_phone_number || '');
    setTelnyxConnectionId(cfg.telnyx_connection_id || '');
    setTelnyxMessagingProfileId(cfg.telnyx_messaging_profile_id || '');

    setUseCustomCodex(cfg.use_custom_codex ?? true);
    setCodexApiKey('');
    setClearCodexKey(false);
    setCodexModel(cfg.codex_model || 'gpt-4o-mini');
    setCodexBaseUrl(cfg.codex_base_url || '');

    setUseCustomClaude(cfg.use_custom_claude ?? true);
    setClaudeApiKey('');
    setClearClaudeKey(false);
    setClaudeModel(cfg.claude_model || 'claude-sonnet-4-20250514');
    setClaudeBaseUrl(cfg.claude_base_url || '');

    setUseCustomAntigravity(cfg.use_custom_antigravity);
    setAntigravityApiKey('');
    setClearAntigravityKey(false);
    setAntigravityModel(cfg.antigravity_model || 'gemini-2.5-pro');
    setAntigravityBaseUrl(cfg.antigravity_base_url || '');

    setNotes(cfg.notes || '');
  }, []);

  const loadConfiguredList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch('/api/workspace/founder/provider-keys', {
        headers: getWorkspaceAuthHeaders(workspace.id, false),
      });
      if (!res.ok) return;
      const json = (await res.json()) as { items?: ProviderKeysSummary[] };
      setConfiguredItems(Array.isArray(json.items) ? json.items : []);
    } catch {
      // Ignore network hiccup during background refresh
    } finally {
      setLoadingList(false);
    }
  }, [workspace.id]);

  const loadTenantConfig = useCallback(
    async (targetTid: string) => {
      const clean = targetTid.trim();
      if (!clean) return;
      setLoadingTenant(true);
      try {
        const res = await fetch(
          `/api/workspace/founder/provider-keys/${encodeURIComponent(clean)}`,
          { headers: getWorkspaceAuthHeaders(workspace.id, false) }
        );
        if (!res.ok) return;
        const json = (await res.json()) as { config?: ProviderKeysSummary };
        if (json.config) {
          applyConfigToForm(json.config);
        }
      } catch {
        // Ignore transient network errors
      } finally {
        setLoadingTenant(false);
      }
    },
    [applyConfigToForm, workspace.id]
  );

  useEffect(() => {
    void loadConfiguredList();
  }, [loadConfiguredList]);

  useEffect(() => {
    if (effectiveTenantId) {
      void loadTenantConfig(effectiveTenantId);
    }
  }, [effectiveTenantId, loadTenantConfig]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const targetTid = (manualTenantInput || effectiveTenantId).trim();
    if (!targetTid) {
      onShowToast('Select or enter a customer tenant ID first.', 'warning');
      return;
    }
    if (targetTid !== effectiveTenantId) {
      onSelectTenantId(targetTid);
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        use_custom_vapi: useCustomVapi,
        vapi_public_key: vapiPublicKey.trim(),
        vapi_assistant_id: vapiAssistantId.trim(),
        vapi_phone_number_id: vapiPhoneNumberId.trim(),
        vapi_squad_id: vapiSquadId.trim(),
        clear_vapi_api_key: clearVapiKey,
        use_custom_telnyx: useCustomTelnyx,
        telnyx_phone_number: telnyxPhoneNumber.trim(),
        telnyx_connection_id: telnyxConnectionId.trim(),
        telnyx_messaging_profile_id: telnyxMessagingProfileId.trim(),
        clear_telnyx_api_key: clearTelnyxKey,
        use_custom_codex: useCustomCodex,
        codex_model: codexModel.trim() || 'gpt-4o-mini',
        codex_base_url: codexBaseUrl.trim(),
        clear_codex_api_key: clearCodexKey,
        use_custom_claude: useCustomClaude,
        claude_model: claudeModel.trim() || 'claude-sonnet-4-20250514',
        claude_base_url: claudeBaseUrl.trim(),
        clear_claude_api_key: clearClaudeKey,
        use_custom_antigravity: useCustomAntigravity,
        antigravity_model: antigravityModel.trim() || 'gemini-2.5-pro',
        antigravity_base_url: antigravityBaseUrl.trim(),
        clear_antigravity_api_key: clearAntigravityKey,
        notes: notes.trim(),
      };
      if (vapiApiKey.trim()) payload.vapi_api_key = vapiApiKey.trim();
      if (telnyxApiKey.trim()) payload.telnyx_api_key = telnyxApiKey.trim();
      if (codexApiKey.trim()) payload.codex_api_key = codexApiKey.trim();
      if (claudeApiKey.trim()) payload.claude_api_key = claudeApiKey.trim();
      if (antigravityApiKey.trim()) payload.antigravity_api_key = antigravityApiKey.trim();

      const res = await fetch(
        `/api/workspace/founder/provider-keys/${encodeURIComponent(targetTid)}`,
        {
          method: 'PUT',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify(payload),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        config?: ProviderKeysSummary;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(
          json.detail || `Failed saving custom provider keys (HTTP ${res.status}).`,
          'warning'
        );
        return;
      }
      if (json.config) {
        applyConfigToForm(json.config);
      }
      onShowToast(
        `Saved Vapi, Telnyx, Codex, Claude & Antigravity setup for ${targetTid}.`,
        'success'
      );
      await loadConfiguredList();
      onKeysUpdated?.();
    } catch {
      onShowToast('Network error saving custom API keys.', 'warning');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection(provider: string) {
    const targetTid = (manualTenantInput || effectiveTenantId).trim();
    if (!targetTid) {
      onShowToast('Select or enter a customer tenant ID first.', 'warning');
      return;
    }
    setTestingProvider(provider);
    try {
      const res = await fetch(
        `/api/workspace/founder/provider-keys/${encodeURIComponent(targetTid)}/test`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ provider }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        results?: Record<string, ProviderTestResult>;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(json.detail || `Connection test failed (HTTP ${res.status}).`, 'warning');
        return;
      }
      const next = json.results ?? {};
      setTestResults((prev) => ({ ...prev, ...next }));
      const entries = Object.values(next);
      const okCount = entries.filter((r) => r.ok).length;
      if (provider === 'all') {
        onShowToast(
          `Tested ${entries.length} providers for ${targetTid}: ${okCount}/${entries.length} connected.`,
          okCount > 0 ? 'success' : 'warning'
        );
      } else {
        const single = next[provider];
        if (single) {
          onShowToast(
            `${provider.toUpperCase()}: ${single.detail}`,
            single.ok ? 'success' : 'warning'
          );
        }
      }
    } catch {
      onShowToast('Network error running provider connection check.', 'warning');
    } finally {
      setTestingProvider(null);
    }
  }

  async function handleImportAllFromVapi() {
    const targetTid = (manualTenantInput || effectiveTenantId).trim();
    if (!targetTid) {
      onShowToast('Select or enter a customer tenant ID first.', 'warning');
      return;
    }
    setSyncingVapi(true);
    try {
      const res = await fetch(
        `/api/workspace/founder/provider-keys/${encodeURIComponent(targetTid)}/sync-vapi?max_calls=500`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, false),
        }
      );
      const json = (await res.json().catch(() => ({}))) as VapiSyncSummary & { detail?: string };
      if (!res.ok) {
        onShowToast(json.detail || `Vapi account import failed (HTTP ${res.status}).`, 'warning');
        return;
      }
      setVapiSyncResult(json);
      if (json.status === 'not_configured') {
        onShowToast('Save a Vapi API key for this workspace before importing.', 'warning');
      } else {
        onShowToast(
          `Imported ${json.imported_calls} calls, ${json.imported_assistants} assistants, ${json.imported_phone_numbers} numbers & ${json.imported_appointments} appointments for ${targetTid}.`,
          'success'
        );
      }
      onKeysUpdated?.();
    } catch {
      onShowToast('Network error importing Vapi account.', 'warning');
    } finally {
      setSyncingVapi(false);
    }
  }

  async function handleResetToDefaults() {
    const targetTid = (manualTenantInput || effectiveTenantId).trim();
    if (!targetTid) return;
    setResetting(true);
    try {
      const res = await fetch(
        `/api/workspace/founder/provider-keys/${encodeURIComponent(targetTid)}`,
        {
          method: 'DELETE',
          headers: getWorkspaceAuthHeaders(workspace.id, false),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        config?: ProviderKeysSummary;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(json.detail || 'Could not reset provider keys.', 'warning');
        return;
      }
      if (json.config) {
        applyConfigToForm(json.config);
      }
      onShowToast(`Reset ${targetTid} back to platform default API keys.`, 'info');
      await loadConfiguredList();
      onKeysUpdated?.();
    } catch {
      onShowToast('Network error resetting provider keys.', 'warning');
    } finally {
      setResetting(false);
    }
  }

  const selectedCustomer = customers.find((c) => c.tenant_id === effectiveTenantId);

  function renderTestBadge(provider: string) {
    const res = testResults[provider];
    if (!res) return null;
    return (
      <Badge
        variant={res.ok ? 'success' : res.status === 'unconfigured' ? 'outline' : 'destructive'}
        className="font-mono text-[9px]"
        title={res.detail}
      >
        {res.ok ? `OK (${res.source === 'tenant_custom' ? 'Custom' : 'Platform'})` : res.detail}
      </Badge>
    );
  }

  return (
    <BoardTrayCard
      title="Per-User Custom AI Receptionist API Keys (Vapi · Telnyx · Codex · Claude · Antigravity)"
      description="Connect each customer's own Vapi voice account, Telnyx carrier API key, and Codex / Claude / Antigravity LLM keys (encrypted at rest), verify connectivity live, and import their full Vapi call history."
      icon={KeyRound}
      iconTone="warning"
      action={
        <div className="flex flex-wrap items-center gap-2">
          {summary?.platform_defaults && (
            <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
              <Badge variant={summary.platform_defaults.vapi_platform_ready ? 'success' : 'outline'}>
                Vapi: {summary.platform_defaults.vapi_platform_ready ? 'Ready' : 'Unset'}
              </Badge>
              <Badge variant={summary.platform_defaults.telnyx_platform_ready ? 'success' : 'outline'}>
                Telnyx: {summary.platform_defaults.telnyx_platform_ready ? 'Ready' : 'Unset'}
              </Badge>
              <Badge variant={summary.platform_defaults.codex_platform_ready ? 'success' : 'outline'}>
                Codex: {summary.platform_defaults.codex_platform_ready ? 'Ready' : 'Unset'}
              </Badge>
              <Badge variant={summary.platform_defaults.claude_platform_ready ? 'success' : 'outline'}>
                Claude: {summary.platform_defaults.claude_platform_ready ? 'Ready' : 'Unset'}
              </Badge>
              <Badge
                variant={summary.platform_defaults.antigravity_platform_ready ? 'success' : 'outline'}
              >
                Antigravity:{' '}
                {summary.platform_defaults.antigravity_platform_ready ? 'Ready' : 'Unset'}
              </Badge>
            </div>
          )}
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={testingProvider !== null || !effectiveTenantId}
            onClick={() => void handleTestConnection('all')}
          >
            {testingProvider === 'all' ? (
              <Loader2 className="mr-1 size-3 animate-spin" />
            ) : (
              <Activity className="mr-1 size-3" />
            )}
            Test All
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={loadingList || loadingTenant}
            onClick={() => {
              void loadConfiguredList();
              if (effectiveTenantId) void loadTenantConfig(effectiveTenantId);
            }}
          >
            <RefreshCw className={`mr-1 size-3 ${loadingTenant ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      }
      bodyVariant="tray"
    >
      <div className="space-y-4">
        {/* Target Workspace Selector + Quick Configured Chips */}
        <BoardInnerCard className="space-y-3 p-3.5">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="founder-provider-customer-select" className="text-xs font-medium">
                Select Customer Workspace
              </Label>
              <select
                id="founder-provider-customer-select"
                value={customers.some((c) => c.tenant_id === effectiveTenantId) ? effectiveTenantId : ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) onSelectTenantId(val);
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="">Choose from customer directory...</option>
                {customers.map((c) => (
                  <option key={c.tenant_id} value={c.tenant_id}>
                    {c.workspace_name} ({c.customer_email || c.tenant_id})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="founder-provider-tenant-input" className="text-xs font-medium">
                Target Tenant / Organization ID
              </Label>
              <div className="flex gap-2">
                <Input
                  id="founder-provider-tenant-input"
                  value={manualTenantInput}
                  onChange={(e) => setManualTenantInput(e.target.value)}
                  placeholder="org_... or tenant_..."
                  className="h-9 font-mono text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-9 text-xs"
                  onClick={() => {
                    const clean = manualTenantInput.trim();
                    if (clean) onSelectTenantId(clean);
                  }}
                >
                  Load
                </Button>
              </div>
            </div>
          </div>

          {configuredItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] text-muted-foreground">Custom-configured workspaces:</span>
              {configuredItems.map((item) => {
                const isSelected = item.tenant_id === effectiveTenantId;
                const matchCustomer = customers.find((c) => c.tenant_id === item.tenant_id);
                return (
                  <button
                    key={item.tenant_id}
                    type="button"
                    onClick={() => onSelectTenantId(item.tenant_id)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                      isSelected
                        ? 'border-brand bg-brand/15 font-semibold text-foreground'
                        : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <CheckCircle2 className="size-3 text-emerald-500" />
                    <span>{matchCustomer?.workspace_name || item.tenant_id}</span>
                  </button>
                );
              })}
            </div>
          )}

          {effectiveTenantId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">
                  Editing: {selectedCustomer?.workspace_name || effectiveTenantId}
                </span>
                <code className="rounded bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {effectiveTenantId}
                </code>
              </div>
              {summary?.updated_at && (
                <span className="font-mono text-[10px] text-muted-foreground">
                  Updated {summary.updated_at}
                  {summary.updated_by ? ` by ${summary.updated_by}` : ''}
                </span>
              )}
            </div>
          )}
        </BoardInnerCard>

        <form onSubmit={handleSave} className="space-y-4">
          {/* Row 1: Voice & Carrier Accounts (Vapi + Telnyx) */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* 1. Vapi Voice Account */}
            <BoardInnerCard className="space-y-3 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                <div className="flex items-center gap-2">
                  <Bot className="size-4 text-sky-500" />
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span>Vapi Voice Account</span>
                      {renderTestBadge('vapi')}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      WebRTC, assistants, call logs &amp; squads
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={testingProvider !== null || !effectiveTenantId}
                    onClick={() => void handleTestConnection('vapi')}
                    className="h-6 px-2 text-[10px]"
                  >
                    {testingProvider === 'vapi' ? <Loader2 className="size-3 animate-spin" /> : 'Test'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={syncingVapi || !effectiveTenantId}
                    onClick={() => void handleImportAllFromVapi()}
                    className="h-6 px-2 text-[10px]"
                  >
                    {syncingVapi ? (
                      <Loader2 className="mr-1 size-3 animate-spin" />
                    ) : (
                      <Download className="mr-1 size-3" />
                    )}
                    Import All
                  </Button>
                  <span className="text-[10px] text-muted-foreground">
                    {useCustomVapi ? 'Custom' : 'Default'}
                  </span>
                  <Switch
                    checked={useCustomVapi}
                    onCheckedChange={setUseCustomVapi}
                    aria-label="Enable custom Vapi credentials"
                  />
                </div>
              </div>

              {vapiSyncResult && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10px] text-foreground">
                  <span>
                    Synced {vapiSyncResult.imported_calls} calls · {vapiSyncResult.imported_assistants} agents ·{' '}
                    {vapiSyncResult.imported_phone_numbers} numbers · {vapiSyncResult.imported_appointments} bookings
                  </span>
                  {vapiSyncResult.errors && vapiSyncResult.errors.length > 0 && (
                    <span className="text-amber-600 dark:text-amber-400">
                      ({vapiSyncResult.errors[0]})
                    </span>
                  )}
                </div>
              )}

              <div className="space-y-2.5 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="vapi-private-key" className="text-[11px]">
                      Vapi Private API Key
                    </Label>
                    {summary?.vapi_api_key_configured && !clearVapiKey && (
                      <Badge variant="success" className="font-mono text-[9px]">
                        Saved: {summary.vapi_api_key_masked}
                      </Badge>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Input
                      id="vapi-private-key"
                      type={showVapiKey ? 'text' : 'password'}
                      value={vapiApiKey}
                      onChange={(e) => {
                        setVapiApiKey(e.target.value);
                        if (e.target.value) setClearVapiKey(false);
                      }}
                      placeholder={
                        summary?.vapi_api_key_configured
                          ? 'Leave blank to keep saved key'
                          : 'Paste customer Vapi private key...'
                      }
                      className="h-8 font-mono text-[11px]"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={showVapiKey ? 'Hide Vapi key' : 'Show Vapi key'}
                      onClick={() => setShowVapiKey((v) => !v)}
                      className="h-8 w-8 shrink-0"
                    >
                      {showVapiKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </Button>
                  </div>
                  {summary?.vapi_api_key_configured && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearVapiKey((c) => !c);
                        if (!clearVapiKey) setVapiApiKey('');
                      }}
                      className={`inline-flex items-center gap-1 text-[10px] ${
                        clearVapiKey ? 'font-semibold text-destructive' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Trash2 className="size-3" />
                      {clearVapiKey ? 'Key will be cleared on Save (undo)' : 'Clear stored Vapi key'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="vapi-public-key" className="text-[11px]">
                      Vapi Public Web Key
                    </Label>
                    <Input
                      id="vapi-public-key"
                      value={vapiPublicKey}
                      onChange={(e) => setVapiPublicKey(e.target.value)}
                      placeholder="Optional public key UUID"
                      className="h-8 font-mono text-[11px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="vapi-assistant-id" className="text-[11px]">
                      Vapi Assistant ID
                    </Label>
                    <Input
                      id="vapi-assistant-id"
                      value={vapiAssistantId}
                      onChange={(e) => setVapiAssistantId(e.target.value)}
                      placeholder="Assistant UUID"
                      className="h-8 font-mono text-[11px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="vapi-phone-id" className="text-[11px]">
                      Phone Number ID
                    </Label>
                    <Input
                      id="vapi-phone-id"
                      value={vapiPhoneNumberId}
                      onChange={(e) => setVapiPhoneNumberId(e.target.value)}
                      placeholder="Phone ID"
                      className="h-8 font-mono text-[11px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="vapi-squad-id" className="text-[11px]">
                      Squad ID
                    </Label>
                    <Input
                      id="vapi-squad-id"
                      value={vapiSquadId}
                      onChange={(e) => setVapiSquadId(e.target.value)}
                      placeholder="Squad UUID"
                      className="h-8 font-mono text-[11px]"
                    />
                  </div>
                </div>
              </div>
            </BoardInnerCard>

            {/* 2. Telnyx Carrier Account */}
            <BoardInnerCard className="space-y-3 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                <div className="flex items-center gap-2">
                  <Phone className="size-4 text-emerald-500" />
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span>Telnyx Carrier Account</span>
                      {renderTestBadge('telnyx')}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      PSTN voice, numbers &amp; SMS/WhatsApp
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={testingProvider !== null || !effectiveTenantId}
                    onClick={() => void handleTestConnection('telnyx')}
                    className="h-6 px-2 text-[10px]"
                  >
                    {testingProvider === 'telnyx' ? <Loader2 className="size-3 animate-spin" /> : 'Test'}
                  </Button>
                  <span className="text-[10px] text-muted-foreground">
                    {useCustomTelnyx ? 'Custom' : 'Default'}
                  </span>
                  <Switch
                    checked={useCustomTelnyx}
                    onCheckedChange={setUseCustomTelnyx}
                    aria-label="Enable custom Telnyx credentials"
                  />
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="telnyx-api-key" className="text-[11px]">
                      Telnyx API Key
                    </Label>
                    {summary?.telnyx_api_key_configured && !clearTelnyxKey && (
                      <Badge variant="success" className="font-mono text-[9px]">
                        Saved: {summary.telnyx_api_key_masked}
                      </Badge>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Input
                      id="telnyx-api-key"
                      type={showTelnyxKey ? 'text' : 'password'}
                      value={telnyxApiKey}
                      onChange={(e) => {
                        setTelnyxApiKey(e.target.value);
                        if (e.target.value) setClearTelnyxKey(false);
                      }}
                      placeholder={
                        summary?.telnyx_api_key_configured
                          ? 'Leave blank to keep saved key'
                          : 'KEY0...'
                      }
                      className="h-8 font-mono text-[11px]"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={showTelnyxKey ? 'Hide Telnyx key' : 'Show Telnyx key'}
                      onClick={() => setShowTelnyxKey((v) => !v)}
                      className="h-8 w-8 shrink-0"
                    >
                      {showTelnyxKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </Button>
                  </div>
                  {summary?.telnyx_api_key_configured && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearTelnyxKey((c) => !c);
                        if (!clearTelnyxKey) setTelnyxApiKey('');
                      }}
                      className={`inline-flex items-center gap-1 text-[10px] ${
                        clearTelnyxKey ? 'font-semibold text-destructive' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Trash2 className="size-3" />
                      {clearTelnyxKey ? 'Key will be cleared on Save (undo)' : 'Clear stored Telnyx key'}
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="telnyx-phone-number" className="text-[11px]">
                    Telnyx Phone Number (E.164)
                  </Label>
                  <Input
                    id="telnyx-phone-number"
                    value={telnyxPhoneNumber}
                    onChange={(e) => setTelnyxPhoneNumber(e.target.value)}
                    placeholder="+16175550199"
                    className="h-8 font-mono text-[11px]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="telnyx-connection-id" className="text-[11px]">
                      Connection ID
                    </Label>
                    <Input
                      id="telnyx-connection-id"
                      value={telnyxConnectionId}
                      onChange={(e) => setTelnyxConnectionId(e.target.value)}
                      placeholder="Call Control / SIP ID"
                      className="h-8 font-mono text-[11px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="telnyx-msg-profile-id" className="text-[11px]">
                      Messaging Profile ID
                    </Label>
                    <Input
                      id="telnyx-msg-profile-id"
                      value={telnyxMessagingProfileId}
                      onChange={(e) => setTelnyxMessagingProfileId(e.target.value)}
                      placeholder="Optional profile"
                      className="h-8 font-mono text-[11px]"
                    />
                  </div>
                </div>
              </div>
            </BoardInnerCard>
          </div>

          {/* Row 2: AI Brains (Codex / OpenAI + Claude / Anthropic + Antigravity) */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* 3. Codex (OpenAI) */}
            <BoardInnerCard className="space-y-3 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                <div className="flex items-center gap-2">
                  <Terminal className="size-4 text-amber-500" />
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <span>Codex (OpenAI)</span>
                      {renderTestBadge('codex')}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      GPT / Codex reasoning key
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={testingProvider !== null || !effectiveTenantId}
                    onClick={() => void handleTestConnection('codex')}
                    className="h-6 px-2 text-[10px]"
                  >
                    {testingProvider === 'codex' ? <Loader2 className="size-3 animate-spin" /> : 'Test'}
                  </Button>
                  <span className="text-[10px] text-muted-foreground">
                    {useCustomCodex ? 'Custom' : 'Default'}
                  </span>
                  <Switch
                    checked={useCustomCodex}
                    onCheckedChange={setUseCustomCodex}
                    aria-label="Enable custom Codex credentials"
                  />
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="codex-api-key" className="text-[11px]">
                      Codex / OpenAI API Key
                    </Label>
                    {summary?.codex_api_key_configured && !clearCodexKey && (
                      <Badge variant="success" className="font-mono text-[9px]">
                        Saved: {summary.codex_api_key_masked}
                      </Badge>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Input
                      id="codex-api-key"
                      type={showCodexKey ? 'text' : 'password'}
                      value={codexApiKey}
                      onChange={(e) => {
                        setCodexApiKey(e.target.value);
                        if (e.target.value) setClearCodexKey(false);
                      }}
                      placeholder={
                        summary?.codex_api_key_configured
                          ? 'Leave blank to keep saved key'
                          : 'sk-proj-... or OpenAI key'
                      }
                      className="h-8 font-mono text-[11px]"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={showCodexKey ? 'Hide Codex key' : 'Show Codex key'}
                      onClick={() => setShowCodexKey((v) => !v)}
                      className="h-8 w-8 shrink-0"
                    >
                      {showCodexKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </Button>
                  </div>
                  {summary?.codex_api_key_configured && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearCodexKey((c) => !c);
                        if (!clearCodexKey) setCodexApiKey('');
                      }}
                      className={`inline-flex items-center gap-1 text-[10px] ${
                        clearCodexKey ? 'font-semibold text-destructive' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Trash2 className="size-3" />
                      {clearCodexKey ? 'Key will be cleared on Save (undo)' : 'Clear stored Codex key'}
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="codex-model" className="text-[11px]">
                    Codex Model
                  </Label>
                  <Input
                    id="codex-model"
                    list="codex-model-presets"
                    value={codexModel}
                    onChange={(e) => setCodexModel(e.target.value)}
                    placeholder="gpt-4o-mini"
                    className="h-8 font-mono text-[11px]"
                  />
                  <datalist id="codex-model-presets">
                    {CODEX_MODEL_PRESETS.map((preset) => (
                      <option key={preset} value={preset} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="codex-base-url" className="text-[11px]">
                    Codex Base URL (Optional)
                  </Label>
                  <Input
                    id="codex-base-url"
                    value={codexBaseUrl}
                    onChange={(e) => setCodexBaseUrl(e.target.value)}
                    placeholder="https://api.openai.com/v1"
                    className="h-8 font-mono text-[11px]"
                  />
                </div>
              </div>
            </BoardInnerCard>

            {/* 4. Claude (Anthropic) */}
            <BoardInnerCard className="space-y-3 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-4 text-orange-500" />
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <span>Claude (Anthropic)</span>
                      {renderTestBadge('claude')}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      Sonnet / Haiku / Opus key
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={testingProvider !== null || !effectiveTenantId}
                    onClick={() => void handleTestConnection('claude')}
                    className="h-6 px-2 text-[10px]"
                  >
                    {testingProvider === 'claude' ? <Loader2 className="size-3 animate-spin" /> : 'Test'}
                  </Button>
                  <span className="text-[10px] text-muted-foreground">
                    {useCustomClaude ? 'Custom' : 'Default'}
                  </span>
                  <Switch
                    checked={useCustomClaude}
                    onCheckedChange={setUseCustomClaude}
                    aria-label="Enable custom Claude credentials"
                  />
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="claude-api-key" className="text-[11px]">
                      Anthropic API Key
                    </Label>
                    {summary?.claude_api_key_configured && !clearClaudeKey && (
                      <Badge variant="success" className="font-mono text-[9px]">
                        Saved: {summary.claude_api_key_masked}
                      </Badge>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Input
                      id="claude-api-key"
                      type={showClaudeKey ? 'text' : 'password'}
                      value={claudeApiKey}
                      onChange={(e) => {
                        setClaudeApiKey(e.target.value);
                        if (e.target.value) setClearClaudeKey(false);
                      }}
                      placeholder={
                        summary?.claude_api_key_configured
                          ? 'Leave blank to keep saved key'
                          : 'sk-ant-api03-...'
                      }
                      className="h-8 font-mono text-[11px]"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={showClaudeKey ? 'Hide Claude key' : 'Show Claude key'}
                      onClick={() => setShowClaudeKey((v) => !v)}
                      className="h-8 w-8 shrink-0"
                    >
                      {showClaudeKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </Button>
                  </div>
                  {summary?.claude_api_key_configured && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearClaudeKey((c) => !c);
                        if (!clearClaudeKey) setClaudeApiKey('');
                      }}
                      className={`inline-flex items-center gap-1 text-[10px] ${
                        clearClaudeKey ? 'font-semibold text-destructive' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Trash2 className="size-3" />
                      {clearClaudeKey ? 'Key will be cleared on Save (undo)' : 'Clear stored Claude key'}
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="claude-model" className="text-[11px]">
                    Claude Model
                  </Label>
                  <Input
                    id="claude-model"
                    list="claude-model-presets"
                    value={claudeModel}
                    onChange={(e) => setClaudeModel(e.target.value)}
                    placeholder="claude-sonnet-4-20250514"
                    className="h-8 font-mono text-[11px]"
                  />
                  <datalist id="claude-model-presets">
                    {CLAUDE_MODEL_PRESETS.map((preset) => (
                      <option key={preset} value={preset} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="claude-base-url" className="text-[11px]">
                    Claude Base URL (Optional)
                  </Label>
                  <Input
                    id="claude-base-url"
                    value={claudeBaseUrl}
                    onChange={(e) => setClaudeBaseUrl(e.target.value)}
                    placeholder="https://api.anthropic.com/v1"
                    className="h-8 font-mono text-[11px]"
                  />
                </div>
              </div>
            </BoardInnerCard>

            {/* 5. Antigravity AI Engine */}
            <BoardInnerCard className="space-y-3 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                <div className="flex items-center gap-2">
                  <Cpu className="size-4 text-purple-500" />
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <span>Antigravity AI</span>
                      {renderTestBadge('antigravity')}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      Gemini / Antigravity gateway
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={testingProvider !== null || !effectiveTenantId}
                    onClick={() => void handleTestConnection('antigravity')}
                    className="h-6 px-2 text-[10px]"
                  >
                    {testingProvider === 'antigravity' ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      'Test'
                    )}
                  </Button>
                  <span className="text-[10px] text-muted-foreground">
                    {useCustomAntigravity ? 'Custom' : 'Default'}
                  </span>
                  <Switch
                    checked={useCustomAntigravity}
                    onCheckedChange={setUseCustomAntigravity}
                    aria-label="Enable custom Antigravity credentials"
                  />
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="antigravity-api-key" className="text-[11px]">
                      Antigravity API Key
                    </Label>
                    {summary?.antigravity_api_key_configured && !clearAntigravityKey && (
                      <Badge variant="success" className="font-mono text-[9px]">
                        Saved: {summary.antigravity_api_key_masked}
                      </Badge>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Input
                      id="antigravity-api-key"
                      type={showAntigravityKey ? 'text' : 'password'}
                      value={antigravityApiKey}
                      onChange={(e) => {
                        setAntigravityApiKey(e.target.value);
                        if (e.target.value) setClearAntigravityKey(false);
                      }}
                      placeholder={
                        summary?.antigravity_api_key_configured
                          ? 'Leave blank to keep saved key'
                          : 'AIza... or gateway token'
                      }
                      className="h-8 font-mono text-[11px]"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={showAntigravityKey ? 'Hide Antigravity key' : 'Show Antigravity key'}
                      onClick={() => setShowAntigravityKey((v) => !v)}
                      className="h-8 w-8 shrink-0"
                    >
                      {showAntigravityKey ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </Button>
                  </div>
                  {summary?.antigravity_api_key_configured && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearAntigravityKey((c) => !c);
                        if (!clearAntigravityKey) setAntigravityApiKey('');
                      }}
                      className={`inline-flex items-center gap-1 text-[10px] ${
                        clearAntigravityKey
                          ? 'font-semibold text-destructive'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Trash2 className="size-3" />
                      {clearAntigravityKey
                        ? 'Key will be cleared on Save (undo)'
                        : 'Clear stored Antigravity key'}
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="antigravity-model" className="text-[11px]">
                    Antigravity Model
                  </Label>
                  <Input
                    id="antigravity-model"
                    list="antigravity-model-presets"
                    value={antigravityModel}
                    onChange={(e) => setAntigravityModel(e.target.value)}
                    placeholder="gemini-2.5-pro"
                    className="h-8 font-mono text-[11px]"
                  />
                  <datalist id="antigravity-model-presets">
                    {ANTIGRAVITY_MODEL_PRESETS.map((preset) => (
                      <option key={preset} value={preset} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="antigravity-base-url" className="text-[11px]">
                    Antigravity Base URL (Optional)
                  </Label>
                  <Input
                    id="antigravity-base-url"
                    value={antigravityBaseUrl}
                    onChange={(e) => setAntigravityBaseUrl(e.target.value)}
                    placeholder="https://generativelanguage.googleapis.com or custom gateway URL"
                    className="h-8 font-mono text-[11px]"
                  />
                </div>
              </div>
            </BoardInnerCard>
          </div>

          {/* Notes + Action Row */}
          <BoardInnerCard className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1 space-y-1">
              <Label htmlFor="provider-keys-notes" className="text-xs font-medium">
                Founder Setup Notes
              </Label>
              <Input
                id="provider-keys-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Client owns their own Vapi + Telnyx + Antigravity billing account"
                className="h-9 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={resetting || saving || !effectiveTenantId}
                onClick={() => void handleResetToDefaults()}
              >
                {resetting ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="mr-1.5 size-3.5" />
                )}
                Reset to Platform Defaults
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving || resetting || !effectiveTenantId}
              >
                {saving ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1.5 size-3.5" />
                )}
                Save Custom Receptionist Keys
              </Button>
            </div>
          </BoardInnerCard>
        </form>
      </div>
    </BoardTrayCard>
  );
}
