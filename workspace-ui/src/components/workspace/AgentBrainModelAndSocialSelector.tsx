import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import type { ToastType } from '../../types/omnibook';
import {
  connectModelAccount,
  connectWorkspaceApp,
  testModelAccount,
  testWorkspaceApp,
  type AppConnectionRecord,
  type ModelAccountRecord,
} from '../../lib/connectionsAssistantApi';
import { BoardInnerCard, BoardTrayCard } from './BoardSurface';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

type ConnectModalStage = 'configure' | 'verifying' | 'connected' | 'error';

const MODEL_PROVIDER_OPTIONS = [
  { value: 'gemini', label: 'Gemini (Google AI)', defaultModel: 'gemini-2.5-flash' },
  { value: 'claude', label: 'Claude (Anthropic)', defaultModel: 'claude-sonnet-4-20250514' },
  { value: 'codex', label: 'Codex / OpenAI', defaultModel: 'gpt-4.1' },
  { value: 'antigravity', label: 'Antigravity Host', defaultModel: 'gemini-2.5-pro' },
] as const;

interface AgentBrainSelectionState {
  selected_model_account_id: string;
  selected_model_id: string;
  selected_social_channels: string[];
  auto_sync_conversations: boolean;
  auto_reply_enabled: boolean;
  updated_at: string;
}

interface AgentBrainModelAndSocialSelectorProps {
  workspace: WorkspaceTenant;
  onNavigate?: (section: WorkspaceSection) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

export function AgentBrainModelAndSocialSelector({
  workspace,
  onNavigate,
  onShowToast,
}: AgentBrainModelAndSocialSelectorProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modelAccounts, setModelAccounts] = useState<ModelAccountRecord[]>([]);
  const [socialConnections, setSocialConnections] = useState<AppConnectionRecord[]>([]);
  const [selection, setSelection] = useState<AgentBrainSelectionState>({
    selected_model_account_id: '',
    selected_model_id: 'gemini-4-hydrogen-medium',
    selected_social_channels: [],
    auto_sync_conversations: true,
    auto_reply_enabled: true,
    updated_at: '',
  });

  // Inline Connect & Verify Modal state (for disconnected social platforms or model accounts)
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [connectModalKind, setConnectModalKind] = useState<'social' | 'model'>('social');
  const [connectModalStage, setConnectModalStage] = useState<ConnectModalStage>('configure');
  const [connectModalError, setConnectModalError] = useState('');
  const [connectModalBusy, setConnectModalBusy] = useState(false);
  const [connectModalStepText, setConnectModalStepText] = useState('');
  const [connectModalDetail, setConnectModalDetail] = useState<{
    title: string;
    subtitle: string;
    latencyMs?: number;
  } | null>(null);

  // Social modal fields
  const [socialTarget, setSocialTarget] = useState<AppConnectionRecord | null>(null);
  const [socialHandle, setSocialHandle] = useState('');
  const [socialAccountName, setSocialAccountName] = useState('');
  const [socialAccessToken, setSocialAccessToken] = useState('');

  // Model modal fields
  const [modelProvider, setModelProvider] = useState<string>('gemini');
  const [modelEmail, setModelEmail] = useState(workspace.businessEmail || '');
  const [modelLabel, setModelLabel] = useState('');
  const [modelIdInput, setModelIdInput] = useState('gemini-2.5-flash');
  const [modelAuthMode, setModelAuthMode] = useState<'oauth' | 'api_key'>('api_key');
  const [modelApiKey, setModelApiKey] = useState('');
  const [pendingModelAccountId, setPendingModelAccountId] = useState<string | null>(null);

  const loadSelections = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workspace/agent-brain/selections', {
        headers: getWorkspaceAuthHeaders(workspace.id, false),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setModelAccounts(Array.isArray(data.model_accounts) ? data.model_accounts : []);
        setSocialConnections(Array.isArray(data.social_connections) ? data.social_connections : []);
        if (data.selection) {
          setSelection(data.selection);
        }
      }
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    loadSelections();
  }, [loadSelections]);

  const openSocialConnectModal = (app: AppConnectionRecord) => {
    setConnectModalKind('social');
    setSocialTarget(app);
    setSocialHandle(app.handle || '');
    setSocialAccountName(app.account_name || '');
    setSocialAccessToken('');
    setConnectModalError('');
    setConnectModalDetail(null);
    setConnectModalStage('configure');
    setConnectModalOpen(true);
  };

  const openModelConnectModal = (existing?: ModelAccountRecord) => {
    setConnectModalKind('model');
    setSocialTarget(null);
    const provider = existing?.provider || 'gemini';
    const providerMeta = MODEL_PROVIDER_OPTIONS.find((p) => p.value === provider);
    setModelProvider(provider);
    setModelEmail(existing?.account_email || workspace.businessEmail || '');
    setModelLabel(existing?.label || '');
    setModelIdInput(existing?.model_id || providerMeta?.defaultModel || 'gemini-2.5-flash');
    setModelAuthMode(existing?.auth_mode === 'oauth' ? 'oauth' : 'api_key');
    setModelApiKey('');
    setPendingModelAccountId(existing?.id || null);
    setConnectModalError('');
    setConnectModalDetail(null);
    setConnectModalStage('configure');
    setConnectModalOpen(true);
  };

  const executeSocialConnectAndVerify = async () => {
    if (!socialTarget) return;
    setConnectModalBusy(true);
    setConnectModalError('');
    setConnectModalStage('verifying');
    setConnectModalStepText(`Connecting ${socialTarget.name} to workspace...`);
    try {
      await connectWorkspaceApp(workspace.id, socialTarget.key, {
        handle: socialHandle.trim() || socialTarget.placeholder_handle,
        account_name: socialAccountName.trim() || undefined,
        access_token: socialAccessToken.trim() || undefined,
      });
      setConnectModalStepText(`Running live health check for ${socialTarget.name}...`);
      const testRes = await testWorkspaceApp(workspace.id, socialTarget.key);
      if (testRes.status === 'error' || testRes.status === 'failed') {
        throw new Error(testRes.detail || `${socialTarget.name} verification failed.`);
      }
      await loadSelections();
      setSelection((prev) => ({
        ...prev,
        selected_social_channels: prev.selected_social_channels.includes(socialTarget.key)
          ? prev.selected_social_channels
          : [...prev.selected_social_channels, socialTarget.key],
      }));
      setConnectModalDetail({
        title: `${socialTarget.name} Connected & Verified`,
        subtitle: testRes.detail || 'Live connection verified and ready for Agent Brain.',
        latencyMs: testRes.latency_ms,
      });
      setConnectModalStage('connected');
      onShowToast(
        `Connected & verified ${socialTarget.name} (${testRes.latency_ms}ms).`,
        'success'
      );
    } catch (err) {
      setConnectModalError(
        err instanceof Error ? err.message : `Failed to verify ${socialTarget.name} connection.`
      );
      setConnectModalStage('error');
    } finally {
      setConnectModalBusy(false);
    }
  };

  const executeModelConnectAndVerify = async (retryOnly = false) => {
    const email = modelEmail.trim();
    if (!email || !email.includes('@')) {
      setConnectModalError('Enter a valid account email address.');
      return;
    }
    setConnectModalBusy(true);
    setConnectModalError('');
    setConnectModalStage('verifying');
    try {
      let accountId = pendingModelAccountId;
      if (!retryOnly || !accountId) {
        setConnectModalStepText(`Saving ${modelProvider} account (${email})...`);
        const connectRes = await connectModelAccount(workspace.id, {
          provider: modelProvider,
          account_email: email,
          label: modelLabel.trim() || email,
          model_id: modelIdInput.trim() || 'gemini-2.5-flash',
          auth_mode: modelApiKey.trim() ? 'api_key' : modelAuthMode,
          api_key: modelApiKey.trim() || undefined,
          set_active: true,
        });
        accountId = connectRes.account_id;
        setPendingModelAccountId(accountId);
      }
      if (!accountId) {
        throw new Error('Model account ID was not returned by backend.');
      }
      setConnectModalStepText(`Testing live inference handshake for ${email}...`);
      const testRes = await testModelAccount(workspace.id, accountId);
      if (!testRes.live_verified) {
        throw new Error(
          testRes.reply_preview || testRes.hint || `Live verification failed for ${email}.`
        );
      }
      await loadSelections();
      setSelection((prev) => ({
        ...prev,
        selected_model_account_id: testRes.account_id,
        selected_model_id: testRes.model_id,
      }));
      setConnectModalDetail({
        title: `${testRes.provider} (${testRes.account_email}) Live Verified`,
        subtitle: testRes.reply_preview || testRes.hint || 'Model account is active and verified.',
        latencyMs: testRes.latency_ms,
      });
      setConnectModalStage('connected');
      onShowToast(
        `Connected & live-verified ${testRes.account_email} (${testRes.latency_ms}ms).`,
        'success'
      );
    } catch (err) {
      setConnectModalError(
        err instanceof Error ? err.message : 'Live model account verification failed.'
      );
      setConnectModalStage('error');
    } finally {
      setConnectModalBusy(false);
    }
  };

  const handleConnectModalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (connectModalKind === 'social') {
      await executeSocialConnectAndVerify();
    } else {
      await executeModelConnectAndVerify(false);
    }
  };

  const toggleSocialChannel = (app: AppConnectionRecord) => {
    if (!app.connected) {
      openSocialConnectModal(app);
      return;
    }
    setSelection((prev) => {
      const exists = prev.selected_social_channels.includes(app.key);
      return {
        ...prev,
        selected_social_channels: exists
          ? prev.selected_social_channels.filter((k) => k !== app.key)
          : [...prev.selected_social_channels, app.key],
      };
    });
  };

  const handleSaveSelections = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/workspace/agent-brain/selections', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify(selection),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : 'Failed to save Agent Brain selections');
      }
      if (data?.selection) {
        setSelection(data.selection);
      }
      onShowToast('Agent Brain model & social channels saved to database!', 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not save selections', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const connectedCount = socialConnections.filter((c) => c.connected).length;

  return (
    <BoardTrayCard
      title="Agent Brain Model & Connected Social Channels (DB-Synced)"
      description="Select which AI model account powers Agent Brain and which connected social platforms funnel live into Conversations"
      icon={Sparkles}
      iconTone="purple"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={loadSelections} disabled={loading} className="h-8 gap-1.5 text-xs">
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync DB
          </Button>
          {onNavigate && (
            <Button size="sm" variant="outline" onClick={() => onNavigate('connections')} className="h-8 gap-1.5 text-xs">
              <Link2 className="size-3.5" />
              Manage Connections
            </Button>
          )}
          <Button size="sm" onClick={handleSaveSelections} disabled={saving} className="h-8 gap-1.5 text-xs">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Save to DB
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* AI Model Account Selection */}
        <BoardInnerCard className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Cpu className="size-4 text-primary" />
              Active AI Model Account
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="info" className="font-mono text-[10px]">
                {modelAccounts.length} Available
              </Badge>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => openModelConnectModal()}
                className="h-7 gap-1 text-[11px]"
              >
                <Plus className="size-3" />
                Connect Model
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            {modelAccounts.length === 0 && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                <span>No model accounts connected yet.</span>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => openModelConnectModal()}
                >
                  Connect &amp; Verify
                </Button>
              </div>
            )}
            {modelAccounts.map((acc) => {
              const selected = selection.selected_model_account_id === acc.id;
              const isDisconnected = acc.status === 'disconnected';
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    if (isDisconnected) {
                      openModelConnectModal(acc);
                      return;
                    }
                    setSelection((prev) => ({
                      ...prev,
                      selected_model_account_id: acc.id,
                      selected_model_id: acc.model_id,
                    }));
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                    selected
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-foreground'
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-foreground">{acc.label || acc.account_email}</div>
                    <div className="truncate font-mono text-[11px] opacity-80">
                      {acc.provider_name} · {acc.model_id}
                    </div>
                  </div>
                  {isDisconnected ? (
                    <Badge variant="warning" className="shrink-0 text-[10px]">
                      Connect
                    </Badge>
                  ) : selected ? (
                    <Badge variant="success" className="shrink-0 gap-1 text-[10px]">
                      <Check className="size-3" /> Selected
                    </Badge>
                  ) : null}
                </button>
              );
            })}
          </div>
        </BoardInnerCard>

        {/* Connected Social Media Accounts Selection */}
        <BoardInnerCard className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-foreground">
              Social Platforms Bound to Agent Brain
            </div>
            <Badge variant={connectedCount > 0 ? 'success' : 'warning'} className="font-mono text-[10px]">
              {connectedCount}/{socialConnections.length} Connected
            </Badge>
          </div>

          <div className="flex flex-wrap gap-2">
            {socialConnections.map((app) => {
              const isSelected = app.connected && selection.selected_social_channels.includes(app.key);
              return (
                <button
                  key={app.key}
                  type="button"
                  onClick={() => toggleSocialChannel(app)}
                  title={
                    app.connected
                      ? `Toggle ${app.name} for Agent Brain`
                      : `Click to connect & verify ${app.name}`
                  }
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                    !app.connected
                      ? 'border-dashed border-border bg-background/40 text-muted-foreground hover:border-primary/50 hover:text-foreground'
                      : isSelected
                        ? 'border-primary bg-primary/15 text-foreground'
                        : 'border-border bg-background/60 text-muted-foreground hover:border-primary/40'
                  )}
                >
                  <span
                    className={cn(
                      'size-2 rounded-full',
                      app.connected ? 'bg-emerald-500' : 'bg-muted-foreground/35'
                    )}
                  />
                  <span>{app.name}</span>
                  {!app.connected && (
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      Connect
                    </span>
                  )}
                  {isSelected && <Check className="size-3 text-primary" />}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-3 text-xs">
            <label className="flex items-center gap-2 font-medium text-foreground">
              <Switch
                checked={selection.auto_sync_conversations}
                onCheckedChange={(v) => setSelection((p) => ({ ...p, auto_sync_conversations: v }))}
              />
              Real-Time Sync to Conversations Inbox
            </label>
            <label className="flex items-center gap-2 font-medium text-foreground">
              <Switch
                checked={selection.auto_reply_enabled}
                onCheckedChange={(v) => setSelection((p) => ({ ...p, auto_reply_enabled: v }))}
              />
              AI Auto-Reply on Selected Channels
            </label>
          </div>
        </BoardInnerCard>
      </div>

      {/* Inline Connect -> Verify -> Connected Popup Modal */}
      <Dialog
        open={connectModalOpen}
        onOpenChange={(open) => {
          if (!open && connectModalBusy) return;
          setConnectModalOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {connectModalStage === 'connected'
                ? connectModalDetail?.title || 'Connected & Live Verified'
                : connectModalStage === 'verifying'
                  ? `Verifying ${connectModalKind === 'social' ? socialTarget?.name : modelProvider}...`
                  : connectModalStage === 'error'
                    ? 'Verification Failed'
                    : connectModalKind === 'social'
                      ? `Connect ${socialTarget?.name || 'Social Platform'}`
                      : 'Connect & Verify AI Model Account'}
            </DialogTitle>
            <DialogDescription>
              {connectModalKind === 'social'
                ? socialTarget?.description || 'Connect and run a live verification probe.'
                : 'Save your AI model account and verify live inference before activating.'}
            </DialogDescription>
          </DialogHeader>

          {/* 3-step stage indicator */}
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/20 p-2 text-[11px]">
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2 py-1 font-medium',
                connectModalStage === 'configure'
                  ? 'bg-primary/15 text-primary'
                  : 'text-emerald-600 dark:text-emerald-400'
              )}
            >
              <span className="inline-flex size-4 items-center justify-center rounded-full border border-current text-[10px]">
                {connectModalStage === 'configure' ? '1' : '✓'}
              </span>
              <span>Configure</span>
            </div>
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2 py-1 font-medium',
                connectModalStage === 'verifying'
                  ? 'bg-primary/15 text-primary'
                  : connectModalStage === 'error'
                    ? 'bg-destructive/15 text-destructive'
                    : connectModalStage === 'connected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-muted-foreground'
              )}
            >
              <span className="inline-flex size-4 items-center justify-center rounded-full border border-current text-[10px]">
                {connectModalStage === 'connected' ? '✓' : connectModalStage === 'error' ? '!' : '2'}
              </span>
              <span>Verify Live</span>
            </div>
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2 py-1 font-medium',
                connectModalStage === 'connected'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'text-muted-foreground'
              )}
            >
              <span className="inline-flex size-4 items-center justify-center rounded-full border border-current text-[10px]">
                {connectModalStage === 'connected' ? '✓' : '3'}
              </span>
              <span>Connected</span>
            </div>
          </div>

          {connectModalStage === 'verifying' && (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-muted/20 px-4 py-7 text-center">
              <Loader2 className="size-7 animate-spin text-primary" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-foreground">
                  Verifying Live Connection
                </div>
                <p className="text-xs text-muted-foreground">{connectModalStepText}</p>
              </div>
            </div>
          )}

          {connectModalStage === 'error' && (
            <div className="flex flex-col gap-3 text-xs">
              <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-1">
                  <div className="font-semibold">Live Verification Failed</div>
                  <p className="text-[11px] leading-relaxed">{connectModalError}</p>
                </div>
              </div>
              <DialogFooter className="gap-2 sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setConnectModalError('');
                    setConnectModalStage('configure');
                  }}
                >
                  Edit Details
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" onClick={() => setConnectModalOpen(false)}>
                    Close
                  </Button>
                  <Button
                    type="button"
                    disabled={connectModalBusy}
                    onClick={() => {
                      if (connectModalKind === 'social') {
                        void executeSocialConnectAndVerify();
                      } else {
                        void executeModelConnectAndVerify(Boolean(pendingModelAccountId));
                      }
                    }}
                  >
                    <RefreshCw className="mr-1.5 size-3.5" />
                    Retry Verification
                  </Button>
                </div>
              </DialogFooter>
            </div>
          )}

          {connectModalStage === 'connected' && (
            <div className="flex flex-col gap-3 text-xs">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-1">
                  <div className="font-semibold">{connectModalDetail?.title}</div>
                  <p className="text-[11px] leading-relaxed">{connectModalDetail?.subtitle}</p>
                  {typeof connectModalDetail?.latencyMs === 'number' && (
                    <div className="font-mono text-[10px]">
                      Verified latency: {connectModalDetail.latencyMs} ms
                    </div>
                  )}
                </div>
              </div>
              <DialogFooter>
                <Button type="button" onClick={() => setConnectModalOpen(false)}>
                  Done
                </Button>
              </DialogFooter>
            </div>
          )}

          {connectModalStage === 'configure' && (
            <form onSubmit={handleConnectModalSubmit} className="flex flex-col gap-3 text-xs">
              {connectModalKind === 'social' && socialTarget ? (
                <>
                  {socialTarget.oauth_hint && (
                    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                      {socialTarget.oauth_hint}
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label htmlFor="selector-social-handle">Handle / Account ID</Label>
                    <Input
                      id="selector-social-handle"
                      value={socialHandle}
                      onChange={(e) => setSocialHandle(e.target.value)}
                      placeholder={socialTarget.placeholder_handle || '@yourhandle'}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="selector-social-name">Display Name (Optional)</Label>
                    <Input
                      id="selector-social-name"
                      value={socialAccountName}
                      onChange={(e) => setSocialAccountName(e.target.value)}
                      placeholder={`${socialTarget.name} Business Account`}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="selector-social-token">Access Token / API Key (Optional)</Label>
                    <Input
                      id="selector-social-token"
                      type="password"
                      value={socialAccessToken}
                      onChange={(e) => setSocialAccessToken(e.target.value)}
                      placeholder="Paste access token if required"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="selector-model-provider">Provider</Label>
                      <Select
                        value={modelProvider}
                        onValueChange={(val) => {
                          if (!val) return;
                          setModelProvider(val);
                          const match = MODEL_PROVIDER_OPTIONS.find((p) => p.value === val);
                          if (match) setModelIdInput(match.defaultModel);
                        }}
                      >
                        <SelectTrigger id="selector-model-provider" className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {MODEL_PROVIDER_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="selector-model-auth">Auth Mode</Label>
                      <Select
                        value={modelAuthMode}
                        onValueChange={(val) => {
                          if (val) setModelAuthMode(val as 'oauth' | 'api_key');
                        }}
                      >
                        <SelectTrigger id="selector-model-auth" className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="api_key">Direct API Key</SelectItem>
                            <SelectItem value="oauth">OAuth / Bridge</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="selector-model-email">Account Email</Label>
                    <Input
                      id="selector-model-email"
                      type="email"
                      required
                      value={modelEmail}
                      onChange={(e) => setModelEmail(e.target.value)}
                      placeholder="owner@company.com"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="selector-model-id">Model ID</Label>
                      <Input
                        id="selector-model-id"
                        value={modelIdInput}
                        onChange={(e) => setModelIdInput(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="selector-model-label">Label (Optional)</Label>
                      <Input
                        id="selector-model-label"
                        value={modelLabel}
                        onChange={(e) => setModelLabel(e.target.value)}
                        placeholder="Primary Agent Model"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  {modelAuthMode === 'api_key' && (
                    <div className="space-y-1">
                      <Label htmlFor="selector-model-key">API Key</Label>
                      <Input
                        id="selector-model-key"
                        type="password"
                        value={modelApiKey}
                        onChange={(e) => setModelApiKey(e.target.value)}
                        placeholder="Paste provider API key for live verification"
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                  )}
                </>
              )}

              {connectModalError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                  {connectModalError}
                </div>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setConnectModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={connectModalBusy}>
                  {connectModalBusy && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                  Verify &amp; Connect
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </BoardTrayCard>
  );
}
