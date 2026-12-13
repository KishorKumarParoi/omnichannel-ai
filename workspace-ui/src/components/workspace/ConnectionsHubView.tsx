import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  GitBranch,
  Globe,
  KeyRound,
  LayoutDashboard,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  Sparkles,
  Terminal,
  Unlink,
  Wallet,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  activateModelAccount,
  completeSocialOAuthCallback,
  connectModelAccount,
  connectWorkspaceApp,
  connectWorkspaceWallet,
  deleteModelAccount,
  disconnectWorkspaceApp,
  disconnectWorkspaceWallet,
  fetchConnectionsHub,
  startComposioConnect,
  startGoogleAntigravityOAuth,
  startLinkedInUniLogin,
  startOpenRouterOAuth,
  startSocialOAuth,
  startWorkspaceAppOAuth,
  switchExecutionMode,
  syncComposioAccounts,
  syncLocalAiBridge,
  testModelAccount,
  testWorkspaceApp,
  updateModelAccount,
  type AppConnectionRecord,
  type ConnectionsHubPayload,
  type ModelAccountRecord,
  type ModelAccountTestResult,
  type SocialOAuthStartResponse,
  type WalletConnectionRecord,
} from '../../lib/connectionsAssistantApi';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import { ComposioAppsPanel } from './ComposioAppsPanel';
import { ModelAccountUsageCard } from './ModelAccountUsageCard';

interface ConnectionsHubViewProps {
  workspace: WorkspaceTenant;
  onNavigate?: (section: WorkspaceSection) => void;
  onShowToast: (msg: string) => void;
}

type HubCategoryTab = 'all' | 'models' | 'github' | 'social' | 'wallets';
type ConnectionStatusFilter = 'all' | 'connected' | 'available';

const CORE_SOCIAL_OAUTH_PROVIDERS = new Set(['facebook', 'instagram', 'whatsapp', 'linkedin', 'x']);
const EXTRA_OAUTH_APPS = new Set(['github', 'tiktok', 'reddit', 'youtube']);

const SOCIAL_ACCENTS: Record<string, string> = {
  whatsapp: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  instagram: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
  facebook: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  tiktok: 'bg-slate-900/10 text-slate-900 dark:bg-zinc-700 dark:text-zinc-100',
  x: 'bg-zinc-900/10 text-zinc-900 dark:bg-zinc-700 dark:text-zinc-100',
  linkedin: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  youtube: 'bg-red-500/15 text-red-700 dark:text-red-300',
  telegram: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  reddit: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  github: 'bg-slate-900/10 text-slate-900 dark:bg-zinc-700 dark:text-zinc-100',
  metamask: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  solana: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
};

export function ConnectionsHubView({
  workspace,
  onNavigate,
  onShowToast,
}: ConnectionsHubViewProps) {
  const [hub, setHub] = useState<ConnectionsHubPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<HubCategoryTab>('all');
  const [statusFilter, setStatusFilter] = useState<ConnectionStatusFilter>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Connect App Modal (GitHub & Social Media) + OAuth Popup state
  const [appModalTarget, setAppModalTarget] = useState<AppConnectionRecord | null>(null);
  const [appHandle, setAppHandle] = useState('');
  const [appAccountName, setAppAccountName] = useState('');
  const [appAccessToken, setAppAccessToken] = useState('');
  const [oauthStartState, setOauthStartState] = useState<SocialOAuthStartResponse | null>(null);
  const [oauthWaiting, setOauthWaiting] = useState<{ provider: string; name: string; url: string } | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  // Web3 Wallet Connect Modal (MetaMask & Solana — public address only)
  const [walletModalTarget, setWalletModalTarget] = useState<WalletConnectionRecord | null>(null);
  const [walletAddress, setWalletAddress] = useState('');
  const [walletNetwork, setWalletNetwork] = useState('polygon');
  const [walletLabel, setWalletLabel] = useState('');

  // Connect Model Account Modal (BYOM)
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [modelProvider, setModelProvider] = useState('google_antigravity');
  const [modelEmail, setModelEmail] = useState('');
  const [modelLabel, setModelLabel] = useState('');
  const [modelId, setModelId] = useState('gemini-4-neon');
  const [modelAuthMode, setModelAuthMode] = useState<'oauth' | 'api_key'>('api_key');
  const [modelApiKey, setModelApiKey] = useState('');
  const [modelBaseUrl, setModelBaseUrl] = useState('');

  // Live Model Test & Edit Account state
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [modelTestResults, setModelTestResults] = useState<Record<string, ModelAccountTestResult>>({});
  const [editModelTarget, setEditModelTarget] = useState<ModelAccountRecord | null>(null);
  const [editModelId, setEditModelId] = useState('');
  const [editModelApiKey, setEditModelApiKey] = useState('');
  const [editModelLabel, setEditModelLabel] = useState('');

  // Local Realtime AI Bridge modal state (Antigravity / Codex / Claude / OpenCode / ChatGPT Pro & Business)
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [bridgeToken, setBridgeToken] = useState('');
  const [bridgeEmail, setBridgeEmail] = useState('');
  const [bridgeProviders, setBridgeProviders] = useState<string[]>([
    'google_antigravity',
    'openai_codex',
    'chatgpt_pro_business',
    'anthropic_claude',
    'opencode',
  ]);
  const [copiedBridgeCmd, setCopiedBridgeCmd] = useState(false);

  const loadHub = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchConnectionsHub(workspace.id);
      setHub(data);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to load Connections Hub');
    } finally {
      setLoading(false);
    }
  }, [workspace.id, onShowToast]);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  useEffect(() => {
    const onOAuthMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'omnivoice_google_oauth') {
        if (event.data.ok) {
          onShowToast(`Connected Gmail account ${event.data.email || ''} to Antigravity!`);
          setModelModalOpen(false);
          loadHub();
        } else {
          onShowToast('Google Sign-In was cancelled or could not complete.');
        }
      } else if (event.data && event.data.type === 'omnivoice_openrouter_oauth') {
        setOauthWaiting(null);
        if (event.data.ok) {
          onShowToast(
            `Connected OpenRouter (${String(event.data.label || 'Live Credits')}) — Codex, Claude 4.6 & Gemini 4 ready!`
          );
          setModelModalOpen(false);
          loadHub();
        } else {
          onShowToast(
            event.data.error
              ? `OpenRouter OAuth error: ${String(event.data.error)}`
              : 'OpenRouter Sign-In was cancelled.'
          );
        }
      } else if (event.data && event.data.type === 'omnivoice_social_oauth') {
        setOauthWaiting(null);
        if (event.data.ok) {
          const providerLabel = String(event.data.provider || 'App').toUpperCase();
          const acct = event.data.account_name ? ` (${event.data.account_name})` : '';
          onShowToast(`Connected ${providerLabel}${acct}!`);
          setAppModalTarget(null);
          setOauthStartState(null);
          loadHub();
        } else {
          onShowToast(
            event.data.error
              ? `OAuth error: ${String(event.data.error)}`
              : 'OAuth sign-in was cancelled or could not complete.'
          );
        }
      }
    };
    window.addEventListener('message', onOAuthMessage);
    return () => window.removeEventListener('message', onOAuthMessage);
  }, [loadHub, onShowToast]);

  const byomProviders = useMemo(
    () => (hub?.provider_catalog || []).filter((p) => p.supports_byom),
    [hub]
  );

  const selectedProviderMeta = useMemo(
    () => byomProviders.find((p) => p.provider === modelProvider) || byomProviders[0],
    [byomProviders, modelProvider]
  );

  const filteredModelAccounts = useMemo(() => {
    const accounts = hub?.model_accounts || [];
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (providerFilter !== 'all') {
        if (providerFilter === 'other') {
          if (
            [
              'centralized_antigravity',
              'google_antigravity',
              'openai_codex',
              'chatgpt_pro_business',
              'anthropic_claude',
              'opencode',
            ].includes(acc.provider)
          ) {
            return false;
          }
        } else if (acc.provider !== providerFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        acc.account_email.toLowerCase().includes(q) ||
        acc.label.toLowerCase().includes(q) ||
        acc.provider_name.toLowerCase().includes(q) ||
        acc.model_id.toLowerCase().includes(q)
      );
    });
  }, [hub, providerFilter, searchQuery]);

  const matchesAppFilters = useCallback(
    (app: AppConnectionRecord) => {
      if (statusFilter === 'connected' && !app.connected) return false;
      if (statusFilter === 'available' && app.connected) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q) ||
        app.handle.toLowerCase().includes(q) ||
        app.key.toLowerCase().includes(q)
      );
    },
    [searchQuery, statusFilter]
  );

  const filteredDeveloperApps = useMemo(
    () => (hub?.developer_connections || []).filter(matchesAppFilters),
    [hub, matchesAppFilters]
  );

  const filteredSocialApps = useMemo(
    () => (hub?.social_connections || []).filter(matchesAppFilters),
    [hub, matchesAppFilters]
  );

  const filteredWallets = useMemo(() => {
    const wallets = hub?.wallet_connections || [];
    const q = searchQuery.trim().toLowerCase();
    return wallets.filter((w) => {
      if (statusFilter === 'connected' && !w.connected) return false;
      if (statusFilter === 'available' && w.connected) return false;
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q) ||
        w.address.toLowerCase().includes(q) ||
        w.rail.toLowerCase().includes(q)
      );
    });
  }, [hub, searchQuery, statusFilter]);

  const handleOpenAppModal = (app: AppConnectionRecord, oauthInfo: SocialOAuthStartResponse | null = null) => {
    setAppModalTarget(app);
    setAppHandle(app.handle || '');
    setAppAccountName(app.account_name || '');
    setAppAccessToken('');
    setOauthStartState(oauthInfo);
    setCopiedUri(false);
  };

  const handleSyncLocalBridge = async () => {
    const cleanUrl = bridgeUrl.trim();
    const cleanToken = bridgeToken.trim();
    const cleanEmail = bridgeEmail.trim() || 'owner@omnivoice.chat';
    if (!cleanUrl || !cleanToken) {
      onShowToast('Enter both the Bridge HTTPS URL and Bridge Token from your terminal.');
      return;
    }
    if (bridgeProviders.length === 0) {
      onShowToast('Select at least one AI account provider to connect.');
      return;
    }
    setBusyId('bridge:sync');
    try {
      const res = await syncLocalAiBridge(workspace.id, {
        bridge_url: cleanUrl,
        bridge_token: cleanToken,
        account_email: cleanEmail,
        providers: bridgeProviders,
        set_active_provider: bridgeProviders[0],
      });
      setHub(res.hub);
      setBridgeModalOpen(false);
      onShowToast(res.message);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to connect Local AI Bridge');
    } finally {
      setBusyId(null);
    }
  };

  const toggleBridgeProvider = (provider: string) => {
    setBridgeProviders((prev) =>
      prev.includes(provider) ? prev.filter((p) => p !== provider) : [...prev, provider]
    );
  };

  const handleCopyBridgeCmd = async () => {
    try {
      await navigator.clipboard.writeText('python3 scripts/omnivoice_ai_bridge.py --tunnel');
      setCopiedBridgeCmd(true);
      setTimeout(() => setCopiedBridgeCmd(false), 1800);
    } catch {
      onShowToast('Copy failed — copy the command manually.');
    }
  };

  const handleLaunchOpenRouterOAuth = async (preferredModel = 'openrouter/auto') => {
    setBusyId('oauth:openrouter');
    try {
      const res = await startOpenRouterOAuth(workspace.id, preferredModel);
      if (res.oauth_url) {
        const popupWin = window.open(
          res.oauth_url,
          'omnivoice_openrouter_oauth',
          'width=580,height=720'
        );
        setOauthWaiting({ provider: 'openrouter', name: 'OpenRouter (Codex / Claude / Gemini)', url: res.oauth_url });
        onShowToast(
          popupWin
            ? 'Approve OpenRouter in the popup to unlock Codex, Claude 4.6 & Gemini 4 in 1 click...'
            : 'Popup blocked — click Open OAuth Link in the banner to finish OpenRouter sign-in.'
        );
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not start OpenRouter 1-click OAuth');
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncComposio = async () => {
    setBusyId('composio:sync');
    try {
      const res = await syncComposioAccounts(workspace.id);
      setHub(res.hub);
      onShowToast(
        res.synced > 0
          ? `Synced ${res.synced} active Composio connection${res.synced === 1 ? '' : 's'}!`
          : 'Composio sync complete — no new active accounts found yet.'
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Composio sync failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleLaunchLinkedInUniLogin = async (app: AppConnectionRecord) => {
    setBusyId('unilogin:linkedin');
    try {
      const res = await startLinkedInUniLogin(workspace.id);
      if (res.unipile_configured && res.oauth_url) {
        const popupWin = window.open(
          res.oauth_url,
          'omnivoice_linkedin_unilogin',
          'width=580,height=740'
        );
        setOauthWaiting({ provider: 'linkedin', name: 'LinkedIn UniLogin (Unipile)', url: res.oauth_url });
        onShowToast(
          popupWin
            ? 'Approve your browser LinkedIn session via UniLogin in the popup...'
            : 'Popup blocked — click Open OAuth Link in the banner to complete LinkedIn UniLogin.'
        );
      } else {
        onShowToast(
          res.message ||
            'Add UNIPILE_API_KEY and UNIPILE_DSN in Vercel to activate 1-click LinkedIn UniLogin (using Composio / OAuth meanwhile).'
        );
        handleOpenAppModal(app, res);
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not launch LinkedIn UniLogin');
    } finally {
      setBusyId(null);
    }
  };

  const handleLaunchAppOAuth = async (app: AppConnectionRecord) => {
    // Prefer Composio v3 Hosted Connect Links (1-click managed OAuth, zero redirect_uri_mismatch)
    if (hub?.composio_configured && app.composio_supported) {
      setBusyId(`oauth:${app.key}`);
      try {
        const res = await startComposioConnect(workspace.id, app.key);
        if (res.oauth_url) {
          const popupWin = window.open(
            res.oauth_url,
            `omnivoice_composio_oauth_${app.key}`,
            'width=580,height=720'
          );
          setOauthWaiting({ provider: app.key, name: `${app.name} (Composio)`, url: res.oauth_url });
          onShowToast(
            popupWin
              ? `Complete 1-click ${app.name} sign-in via Composio...`
              : `Popup blocked — click Open OAuth Link in the banner to finish ${app.name} sign-in.`
          );
          setBusyId(null);
          return;
        }
      } catch {
        // Fall through to direct OAuth / manual modal if Composio fails
      } finally {
        setBusyId(null);
      }
    }

    if (CORE_SOCIAL_OAUTH_PROVIDERS.has(app.key)) {
      setBusyId(`oauth:${app.key}`);
      try {
        const res = await startSocialOAuth(workspace.id, app.key, true);
        if (res.mode === 'live' && res.oauth_url) {
          const popupWin = window.open(
            res.oauth_url,
            `omnivoice_social_oauth_${app.key}`,
            'width=560,height=700'
          );
          setOauthWaiting({ provider: app.key, name: app.name, url: res.oauth_url });
          onShowToast(
            popupWin
              ? `Complete sign-in in the ${app.name} window...`
              : `Popup blocked — click Open OAuth Link in the banner to continue ${app.name} sign-in.`
          );
        } else {
          handleOpenAppModal(app, res);
        }
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : `Could not start ${app.name} OAuth`);
      } finally {
        setBusyId(null);
      }
      return;
    }

    if (EXTRA_OAUTH_APPS.has(app.key)) {
      setBusyId(`oauth:${app.key}`);
      try {
        const res = await startWorkspaceAppOAuth(workspace.id, app.key);
        if (res.oauth_configured && res.oauth_url) {
          const popupWin = window.open(
            res.oauth_url,
            `omnivoice_social_oauth_${app.key}`,
            'width=560,height=700'
          );
          setOauthWaiting({ provider: app.key, name: app.name, url: res.oauth_url });
          onShowToast(
            popupWin
              ? `Complete sign-in in the ${app.name} window...`
              : `Popup blocked — click Open OAuth Link in the banner to continue ${app.name} sign-in.`
          );
        } else {
          handleOpenAppModal(app, res);
        }
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : `Could not start ${app.name} OAuth`);
      } finally {
        setBusyId(null);
      }
      return;
    }

    handleOpenAppModal(app, null);
  };

  const handleCompleteSandboxOAuth = async () => {
    if (!appModalTarget || !oauthStartState?.state) return;
    setBusyId(`sandbox:${appModalTarget.key}`);
    try {
      await completeSocialOAuthCallback(
        workspace.id,
        appModalTarget.key,
        `workspace_oauth_${Date.now()}`,
        oauthStartState.state
      );
      await loadHub();
      onShowToast(`${appModalTarget.name} connected via OAuth (sandbox mode).`);
      setAppModalTarget(null);
      setOauthStartState(null);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'OAuth callback failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyRedirectUri = async (uri: string) => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedUri(true);
      onShowToast('Callback URL copied.');
      setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      onShowToast('Copy failed — select and copy the callback URL manually.');
    }
  };

  const handleOpenWalletModal = (wallet: WalletConnectionRecord) => {
    setWalletModalTarget(wallet);
    setWalletAddress(wallet.address || '');
    setWalletNetwork(wallet.network || wallet.default_network);
    setWalletLabel(wallet.label || '');
  };

  const handleConnectWallet = async (wallet: WalletConnectionRecord, forceModal = false) => {
    if (!forceModal && wallet.rail === 'metamask') {
      const eth = (window as unknown as {
        ethereum?: { request: (args: { method: string }) => Promise<unknown> };
      }).ethereum;
      if (eth) {
        setBusyId(`wallet:${wallet.rail}`);
        try {
          const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
          const address = Array.isArray(accounts) ? accounts[0] : '';
          if (!address) throw new Error('No MetaMask account returned');
          const chainHex = String((await eth.request({ method: 'eth_chainId' })) || '').toLowerCase();
          const chainMap: Record<string, string> = {
            '0x89': 'polygon',
            '0x2105': 'base',
            '0x38': 'bsc',
            '0xa4b1': 'arbitrum',
          };
          const res = await connectWorkspaceWallet(workspace.id, 'metamask', {
            address,
            network: chainMap[chainHex] || 'ethereum',
          });
          setHub(res.hub);
          onShowToast(res.message);
        } catch (err) {
          onShowToast(err instanceof Error ? err.message : 'MetaMask connection cancelled');
        } finally {
          setBusyId(null);
        }
        return;
      }
    }

    if (!forceModal && wallet.rail === 'solana') {
      const sol = (window as unknown as {
        solana?: { connect: () => Promise<{ publicKey?: { toString: () => string } }> };
      }).solana;
      if (sol) {
        setBusyId(`wallet:${wallet.rail}`);
        try {
          const resp = await sol.connect();
          const address = resp?.publicKey?.toString() || '';
          if (!address) throw new Error('No Solana public key returned');
          const res = await connectWorkspaceWallet(workspace.id, 'solana', {
            address,
            network: 'solana',
          });
          setHub(res.hub);
          onShowToast(res.message);
        } catch (err) {
          onShowToast(err instanceof Error ? err.message : 'Phantom connection cancelled');
        } finally {
          setBusyId(null);
        }
        return;
      }
    }

    handleOpenWalletModal(wallet);
  };

  const handleSaveWalletModal = async () => {
    if (!walletModalTarget) return;
    if (!walletAddress.trim()) {
      onShowToast('Enter a valid public wallet address.');
      return;
    }
    setBusyId(`wallet:${walletModalTarget.rail}`);
    try {
      const res = await connectWorkspaceWallet(workspace.id, walletModalTarget.rail, {
        address: walletAddress.trim(),
        network: walletNetwork,
        label: walletLabel.trim() || undefined,
      });
      setHub(res.hub);
      setWalletModalTarget(null);
      onShowToast(res.message);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not link wallet address');
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnectWallet = async (wallet: WalletConnectionRecord) => {
    setBusyId(`wallet:${wallet.rail}`);
    try {
      const res = await disconnectWorkspaceWallet(workspace.id, wallet.rail);
      setHub(res.hub);
      onShowToast(res.message);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleConnectApp = async () => {
    if (!appModalTarget) return;
    setBusyId(appModalTarget.key);
    try {
      const res = await connectWorkspaceApp(workspace.id, appModalTarget.key, {
        handle: appHandle.trim() || appModalTarget.placeholder_handle,
        account_name: appAccountName.trim() || undefined,
        access_token: appAccessToken.trim() || undefined,
      });
      setHub(res.hub);
      setAppModalTarget(null);
      setOauthStartState(null);
      onShowToast(res.message);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Connection failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnectApp = async (app: AppConnectionRecord) => {
    setBusyId(app.key);
    try {
      const res = await disconnectWorkspaceApp(workspace.id, app.key);
      setHub(res.hub);
      onShowToast(res.message);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleTestApp = async (app: AppConnectionRecord) => {
    setBusyId(`test:${app.key}`);
    try {
      const res = await testWorkspaceApp(workspace.id, app.key);
      onShowToast(`${res.detail} (${res.latency_ms}ms)`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Health check failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSwitchMode = async (mode: 'centralized' | 'byom') => {
    setBusyId(`mode:${mode}`);
    try {
      const res = await switchExecutionMode(workspace.id, mode);
      setHub(res.hub);
      onShowToast(
        mode === 'centralized'
          ? 'Switched to Centralized Antigravity (Managed)'
          : 'Switched to Bring Your Own Model (BYOM)'
      );
    } catch (err) {
      if (mode === 'byom') {
        setModelModalOpen(true);
      }
      onShowToast(err instanceof Error ? err.message : 'Mode switch failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleActivateModel = async (accountId: string) => {
    setBusyId(accountId);
    try {
      const res = await activateModelAccount(workspace.id, accountId);
      setHub(res.hub);
      onShowToast(res.message);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to switch model account');
    } finally {
      setBusyId(null);
    }
  };

  const handleRefreshModelQuota = async (accountId: string) => {
    setBusyId(accountId);
    try {
      const res = await updateModelAccount(workspace.id, accountId, {
        reset_label: 'Synced just now',
      });
      setHub(res.hub);
      onShowToast('Usage meter refreshed.');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to refresh usage');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteModel = async (accountId: string) => {
    setBusyId(accountId);
    try {
      const res = await deleteModelAccount(workspace.id, accountId);
      setHub(res.hub);
      onShowToast('Model account removed.');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to remove account');
    } finally {
      setBusyId(null);
    }
  };

  const handleTestModelLive = async (accountId: string) => {
    setTestingModelId(accountId);
    try {
      const res = await testModelAccount(workspace.id, accountId);
      setHub(res.hub);
      setModelTestResults((prev) => ({ ...prev, [accountId]: res }));
      onShowToast(
        res.live_verified
          ? `Live verified ${res.account_email} (${res.latency_ms}ms)`
          : `Verification failed for ${res.account_email}: ${res.reply_preview}`
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Live model test failed');
    } finally {
      setTestingModelId(null);
    }
  };

  const handleTestInAssistant = async (accountId: string) => {
    setBusyId(accountId);
    try {
      const res = await activateModelAccount(workspace.id, accountId);
      setHub(res.hub);
      onShowToast('Switched active model account — opening Realtime AI Assistant...');
      onNavigate?.('ai-assistant');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not activate account');
    } finally {
      setBusyId(null);
    }
  };

  const handleGoogleOAuthPopup = async () => {
    setBusyId('google-oauth');
    try {
      const res = await startGoogleAntigravityOAuth(workspace.id, modelId || 'gemini-4-neon');
      if (res.oauth_configured && res.oauth_url) {
        window.open(res.oauth_url, 'omnivoice_google_oauth', 'width=520,height=640');
      } else {
        setModelAuthMode('api_key');
        onShowToast('Enter your Gmail and paste a Google AI Studio Gemini API key to test live immediately.');
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not start Google Sign-In');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenEditModel = (account: ModelAccountRecord) => {
    setEditModelTarget(account);
    setEditModelLabel(account.label);
    setEditModelId(account.model_id);
    setEditModelApiKey('');
  };

  const handleSaveEditModel = async () => {
    if (!editModelTarget) return;
    setBusyId(editModelTarget.id);
    try {
      const res = await updateModelAccount(workspace.id, editModelTarget.id, {
        label: editModelLabel.trim() || undefined,
        model_id: editModelId.trim() || undefined,
        api_key: editModelApiKey.trim() || undefined,
      });
      setHub(res.hub);
      setEditModelTarget(null);
      onShowToast('Model account updated.');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleConnectModelAccount = async (runLiveTestAfter = false) => {
    if (!modelEmail.trim()) {
      onShowToast('Enter your Gmail or account identifier first.');
      return;
    }
    setBusyId('connect-model');
    try {
      const res = await connectModelAccount(workspace.id, {
        provider: modelProvider,
        account_email: modelEmail.trim(),
        label: modelLabel.trim() || modelEmail.trim(),
        model_id: modelId.trim() || selectedProviderMeta?.default_model || 'gemini-4-neon',
        auth_mode: modelApiKey.trim() ? 'api_key' : modelAuthMode,
        api_key: modelApiKey.trim() || undefined,
        base_url: modelBaseUrl.trim() || undefined,
        set_active: true,
      });
      setHub(res.hub);
      setModelModalOpen(false);
      setModelEmail('');
      setModelLabel('');
      setModelApiKey('');
      setModelBaseUrl('');
      onShowToast(res.message);
      if (runLiveTestAfter && res.account_id) {
        await handleTestModelLive(res.account_id);
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to connect model account');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-950/80 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="gap-1 bg-indigo-600 text-white hover:bg-indigo-600">
              <Link2 className="h-3.5 w-3.5" />
              Connections & Models Hub
            </Badge>
            <Badge variant="outline" className="text-xs">
              {hub?.summary.connected_apps ?? 0} / {hub?.summary.total_apps ?? 9} Apps Linked
            </Badge>
            <Badge variant="outline" className="text-xs">
              {hub?.summary.model_accounts_count ?? 1} Model Accounts
            </Badge>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
            Connect GitHub, Social Media & AI Model Accounts
          </h2>
          <p className="text-sm text-slate-600 dark:text-zinc-400">
            Use OmniVoice&apos;s <span className="font-medium text-slate-900 dark:text-zinc-200">Centralized Antigravity</span>{' '}
            runtime out-of-the-box or bring your own Google/Antigravity, Codex, Claude, and other model accounts with live quota switching.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadHub}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setModelProvider('google_antigravity');
              setModelId('gemini-4-neon');
              setModelModalOpen(true);
            }}
            className="gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Connect Model Account
          </Button>
          {onNavigate && (
            <Button
              size="sm"
              onClick={() => onNavigate('ai-assistant')}
              className="gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Open Realtime AI Assistant
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      <ComposioAppsPanel workspace={workspace} onShowToast={onShowToast} />

      {/* Main Two-Column Settings Layout (Inspired by Screenshot Sidebar + Detail Panel) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left Navigation Rail */}
        <Card className="h-fit border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/80">
          <CardContent className="p-3 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search connections..."
                className="h-9 pl-8 text-sm"
              />
            </div>

            <div className="space-y-1">
              <p className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                Connected Apps &amp; Models
              </p>

              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                  activeTab === 'all'
                    ? 'bg-slate-900 text-white dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <LayoutDashboard className="h-4 w-4" />
                  All Platforms
                </span>
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] tabular-nums">
                  {(hub?.summary.connected_apps ?? 0) + (hub?.summary.connected_wallets ?? 0)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('social')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                  activeTab === 'social'
                    ? 'bg-slate-900 text-white dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Share2 className="h-4 w-4" />
                  All Social Media
                </span>
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] tabular-nums">
                  {hub?.summary.connected_social ?? 0}/{hub?.summary.total_social ?? 9}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('github')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                  activeTab === 'github'
                    ? 'bg-slate-900 text-white dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <GitBranch className="h-4 w-4" />
                  GitHub &amp; Developer
                </span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    hub?.summary.github_connected ? 'bg-emerald-400' : 'bg-slate-400/50'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('wallets')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                  activeTab === 'wallets'
                    ? 'bg-slate-900 text-white dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Wallet className="h-4 w-4" />
                  Web3 Wallets
                </span>
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] tabular-nums">
                  {hub?.summary.connected_wallets ?? 0}/{hub?.summary.total_wallets ?? 2}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('models')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                  activeTab === 'models'
                    ? 'bg-slate-900 text-white dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Cpu className="h-4 w-4" />
                  Models &amp; Usage
                </span>
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] tabular-nums">
                  {hub?.summary.model_accounts_count ?? 1}
                </span>
              </button>
            </div>

            {/* Active Mode Summary Box */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/70">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                Active AI Runtime
              </p>
              <p className="mt-1 truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                {hub?.active_model_account?.label || 'Centralized Antigravity'}
              </p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                {hub?.active_model_account?.model_id || 'gemini-4-hydrogen-medium'}
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                <Button
                  size="sm"
                  variant={hub?.execution_mode === 'centralized' ? 'default' : 'outline'}
                  disabled={busyId !== null}
                  onClick={() => handleSwitchMode('centralized')}
                  className="h-7 px-2 text-[11px]"
                >
                  Centralized
                </Button>
                <Button
                  size="sm"
                  variant={hub?.execution_mode === 'byom' ? 'default' : 'outline'}
                  disabled={busyId !== null}
                  onClick={() => handleSwitchMode('byom')}
                  className="h-7 px-2 text-[11px]"
                >
                  BYOM
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right Content Area */}
        <div className="space-y-5">
          {oauthWaiting && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/35 bg-indigo-50/70 px-4 py-3 text-xs dark:bg-indigo-950/30">
              <div className="flex items-center gap-2 text-slate-800 dark:text-zinc-100">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                <span>
                  Waiting for <strong>{oauthWaiting.name}</strong> OAuth sign-in in the popup window...
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={oauthWaiting.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-300 bg-white px-2.5 font-medium text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-zinc-900 dark:text-indigo-300"
                >
                  Open OAuth Link
                  <ExternalLink className="h-3 w-3" />
                </a>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => setOauthWaiting(null)}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}

          {loading && !hub ? (
            <Card className="border-slate-200 dark:border-zinc-800">
              <CardContent className="flex items-center justify-center py-16 text-sm text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading connections & model usage...
              </CardContent>
            </Card>
          ) : null}

          {(() => {
            const renderAppCard = (app: AppConnectionRecord) => {
              const modeLabel =
                app.oauth_mode === 'live'
                  ? 'Live OAuth'
                  : app.oauth_mode === 'sandbox'
                    ? 'Sandbox OAuth'
                    : 'Token / Handle';
              const isLaunching = busyId === `oauth:${app.key}`;
              return (
                <Card
                  key={app.key}
                  className="flex flex-col justify-between border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/70"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                            SOCIAL_ACCENTS[app.key] || 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {app.category === 'developer' ? (
                            <GitBranch className="h-4 w-4" />
                          ) : app.key === 'whatsapp' || app.key === 'telegram' ? (
                            <MessageCircle className="h-4 w-4" />
                          ) : (
                            <Globe className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="text-sm font-semibold">{app.name}</CardTitle>
                          <p className="truncate text-xs text-slate-500 dark:text-zinc-400">
                            {app.connected ? app.account_name || app.handle : app.oauth_hint}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {app.connected ? (
                          <Badge className="gap-1 border-0 bg-emerald-500/15 text-[11px] text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            {app.oauth_mode === 'live'
                              ? 'Live OAuth'
                              : app.oauth_mode === 'sandbox'
                                ? 'Sandbox OAuth'
                                : 'Connected'}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[11px]">
                            {app.oauth_configured
                              ? 'Live OAuth Ready'
                              : app.oauth_supported
                                ? 'OAuth Ready'
                                : 'Token'}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <CardDescription className="mt-2 text-xs leading-relaxed">
                      {app.description}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 pt-0">
                    <div className="flex flex-wrap gap-1">
                      {app.scopes.slice(0, 3).map((scope) => (
                        <span
                          key={scope}
                          className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-zinc-700 dark:text-zinc-400"
                        >
                          {scope}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] text-slate-400">
                        {app.connected
                          ? app.credential_hint || modeLabel
                          : `${modeLabel} · ${app.scopes.length} scopes`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {app.connected ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-xs"
                              disabled={busyId === `test:${app.key}`}
                              onClick={() => handleTestApp(app)}
                            >
                              {busyId === `test:${app.key}` ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                'Test'
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-xs"
                              disabled={isLaunching}
                              onClick={() => handleLaunchAppOAuth(app)}
                            >
                              {isLaunching ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Configure'}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0 text-red-600"
                              disabled={busyId === app.key}
                              onClick={() => handleDisconnectApp(app)}
                              aria-label={`Disconnect ${app.name}`}
                            >
                              <Unlink className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            {app.key === 'linkedin' && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1 border-sky-300 bg-sky-50/80 px-2.5 text-xs text-sky-700 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-200"
                                disabled={busyId !== null}
                                onClick={() => handleLaunchLinkedInUniLogin(app)}
                              >
                                {busyId === 'unilogin:linkedin' ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <KeyRound className="h-3 w-3" />
                                )}
                                UniLogin
                              </Button>
                            )}
                            <Button
                              size="sm"
                              className="h-7 gap-1 px-3 text-xs"
                              disabled={isLaunching || busyId !== null}
                              onClick={() => handleLaunchAppOAuth(app)}
                            >
                              {isLaunching ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Zap className="h-3 w-3" />
                              )}
                              {hub?.composio_configured && app.composio_supported
                                ? '1-Click Composio'
                                : app.oauth_configured
                                  ? 'Connect OAuth'
                                  : app.oauth_supported
                                    ? 'Connect'
                                    : 'Link Token'}
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            };

            const renderWalletCard = (wallet: WalletConnectionRecord) => {
              const isBusy = busyId === `wallet:${wallet.rail}`;
              return (
                <Card
                  key={wallet.rail}
                  className="flex flex-col justify-between border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/70"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                            SOCIAL_ACCENTS[wallet.rail] || 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          <Wallet className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="text-sm font-semibold">{wallet.name}</CardTitle>
                          <p className="truncate font-mono text-xs text-slate-500 dark:text-zinc-400">
                            {wallet.connected
                              ? `${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)} (${wallet.network})`
                              : wallet.supported_networks.join(' · ')}
                          </p>
                        </div>
                      </div>
                      {wallet.connected ? (
                        <Badge className="gap-1 border-0 bg-emerald-500/15 text-[11px] text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Wallet Linked
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[11px]">
                          Public Address Only
                        </Badge>
                      )}
                    </div>
                    <CardDescription className="mt-2 text-xs leading-relaxed">
                      {wallet.description}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between gap-2 pt-0">
                    <span className="truncate text-[11px] text-slate-400">
                      {wallet.receiving_configured
                        ? `${wallet.receiving_env_var} active`
                        : `Merchant env: ${wallet.receiving_env_var}`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {wallet.connected ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            disabled={isBusy}
                            onClick={() => handleOpenWalletModal(wallet)}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-red-600"
                            disabled={isBusy}
                            onClick={() => handleDisconnectWallet(wallet)}
                            aria-label={`Disconnect ${wallet.name}`}
                          >
                            <Unlink className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            disabled={isBusy}
                            onClick={() => handleConnectWallet(wallet, true)}
                          >
                            Address
                          </Button>
                          <Button
                            size="sm"
                            className="h-7 gap-1 px-3 text-xs"
                            disabled={isBusy}
                            onClick={() => handleConnectWallet(wallet, false)}
                          >
                            {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wallet className="h-3 w-3" />}
                            Connect
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            };

            if (!hub) return null;

            return (
              <>
                {/* TAB 0: TURNSTONE-STYLE UNIFIED ALL-PLATFORMS HUB */}
                {activeTab === 'all' && (
                  <div className="space-y-6">
                    {/* Summary + Status Filter Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/70">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: 'all', label: 'All Platforms' },
                            { id: 'connected', label: 'Connected' },
                            { id: 'available', label: 'Available' },
                          ] as const
                        ).map((pill) => (
                          <button
                            key={pill.id}
                            type="button"
                            onClick={() => setStatusFilter(pill.id)}
                            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                              statusFilter === pill.id
                                ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-400'
                            }`}
                          >
                            {pill.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                        <span>
                          <strong>{hub.summary.connected_social}</strong>/{hub.summary.total_social} Social
                        </span>
                        <span>·</span>
                        <span>
                          <strong>{hub.summary.connected_wallets ?? 0}</strong>/{hub.summary.total_wallets ?? 2} Wallets
                        </span>
                        <span>·</span>
                        <span>
                          <strong>{hub.summary.model_accounts_count}</strong> AI Models
                        </span>
                      </div>
                    </div>

                    {/* Active AI Runtime Quick Card */}
                    <Card className="border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/70">
                      <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
                            <Sparkles className="h-5 w-5" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                                AI Models &amp; Antigravity ({hub.execution_mode === 'centralized' ? 'Centralized' : 'BYOM'})
                              </span>
                              <Badge variant="outline" className="text-[11px]">
                                {hub.active_model_account?.account_email || 'Managed Pool'}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-zinc-400">
                              Active model: <span className="font-mono">{hub.active_model_account?.model_id}</span> · Google/Antigravity, Codex, Claude, OpenRouter, DeepSeek, Grok
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button size="sm" variant="outline" onClick={() => setModelModalOpen(true)} className="gap-1.5">
                            <Plus className="h-3.5 w-3.5" />
                            Add AI Account
                          </Button>
                          <Button size="sm" onClick={() => setActiveTab('models')}>
                            Manage Models ({hub.summary.model_accounts_count})
                          </Button>
                        </div>
                      </CardContent>
                    </Card>

                    {/* Social & Omnichannel Apps */}
                    {filteredSocialApps.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                            Social &amp; Omnichannel OAuth
                          </h3>
                          <span className="text-xs text-slate-500">
                            Facebook, Instagram, WhatsApp, LinkedIn, X launch `/api/oauth/*`
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {filteredSocialApps.map(renderAppCard)}
                        </div>
                      </div>
                    )}

                    {/* Developer & Code */}
                    {filteredDeveloperApps.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                          Developer &amp; Code
                        </h3>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {filteredDeveloperApps.map(renderAppCard)}
                        </div>
                      </div>
                    )}

                    {/* Web3 Wallets */}
                    {filteredWallets.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                          Web3 Payment Wallets (Public Address Only)
                        </h3>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {filteredWallets.map(renderWalletCard)}
                        </div>
                      </div>
                    )}

                    {filteredSocialApps.length === 0 &&
                      filteredDeveloperApps.length === 0 &&
                      filteredWallets.length === 0 && (
                        <Card className="border-dashed border-slate-300 dark:border-zinc-700">
                          <CardContent className="py-10 text-center text-sm text-slate-500">
                            No platforms match your current filter.
                          </CardContent>
                        </Card>
                      )}
                  </div>
                )}

                {/* TAB 1: MODEL ACCOUNTS & USAGE */}
                {activeTab === 'models' && (
                  <div className="space-y-4">
                    {/* Centralized vs BYOM Mode Cards */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => handleSwitchMode('centralized')}
                        className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                          hub.execution_mode === 'centralized'
                            ? 'border-indigo-500 bg-indigo-50/50 dark:border-indigo-400/70 dark:bg-indigo-950/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900/60'
                        }`}
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                          <Sparkles className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                              Centralized Antigravity
                            </span>
                            {hub.execution_mode === 'centralized' && (
                              <Badge className="bg-indigo-600 text-white text-[10px]">Active</Badge>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                            Zero-config OmniVoice managed AI runtime with pooled enterprise quota and automatic multi-agent failover.
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSwitchMode('byom')}
                        className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                          hub.execution_mode === 'byom'
                            ? 'border-emerald-500 bg-emerald-50/50 dark:border-emerald-400/70 dark:bg-emerald-950/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900/60'
                        }`}
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950">
                          <KeyRound className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                              Bring Your Own Model (BYOM)
                            </span>
                            {hub.execution_mode === 'byom' && (
                              <Badge className="bg-emerald-600 text-white text-[10px]">Active</Badge>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                            Link multiple Google/Antigravity, Codex, Claude, OpenRouter, DeepSeek, or custom accounts and switch freely as quotas refresh.
                          </p>
                        </div>
                      </button>
                    </div>

                    {/* Provider Filter Strip + Add Button */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { id: 'all', label: 'All Accounts' },
                          { id: 'centralized_antigravity', label: 'Centralized' },
                          { id: 'google_antigravity', label: 'Google / Antigravity' },
                          { id: 'openai_codex', label: 'Codex' },
                          { id: 'chatgpt_pro_business', label: 'ChatGPT Pro / Biz' },
                          { id: 'anthropic_claude', label: 'Claude' },
                          { id: 'opencode', label: 'OpenCode' },
                          { id: 'other', label: 'Other Models' },
                        ].map((pill) => (
                          <button
                            key={pill.id}
                            type="button"
                            onClick={() => setProviderFilter(pill.id)}
                            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                              providerFilter === pill.id
                                ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {pill.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {hub?.composio_configured && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === 'composio:sync'}
                            onClick={handleSyncComposio}
                            className="gap-1.5"
                          >
                            {busyId === 'composio:sync' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            Sync Composio
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === 'oauth:openrouter'}
                          onClick={() => handleLaunchOpenRouterOAuth('openrouter/auto')}
                          className="gap-1.5 border-indigo-300 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200"
                        >
                          {busyId === 'oauth:openrouter' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5" />
                          )}
                          1-Click OpenRouter (Codex / Claude / Gemini)
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setBridgeModalOpen(true)}
                          className="gap-1.5 border-emerald-300 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200"
                        >
                          <Terminal className="h-3.5 w-3.5" />
                          Realtime AI Bridge
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => setModelModalOpen(true)}
                          className="gap-1.5"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add Model Account
                        </Button>
                      </div>
                    </div>

                    {/* Account Usage Cards List */}
                    <div className="space-y-3">
                      {filteredModelAccounts.map((account) => (
                        <ModelAccountUsageCard
                          key={account.id}
                          account={account}
                          busy={busyId === account.id}
                          testing={testingModelId === account.id}
                          testResult={modelTestResults[account.id] || null}
                          onActivate={handleActivateModel}
                          onTestLive={handleTestModelLive}
                          onTestInAssistant={handleTestInAssistant}
                          onEdit={handleOpenEditModel}
                          onRefreshQuota={handleRefreshModelQuota}
                          onDelete={handleDeleteModel}
                        />
                      ))}

                      {filteredModelAccounts.length === 0 && (
                        <Card className="border-dashed border-slate-300 dark:border-zinc-700">
                          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
                            <Cpu className="h-8 w-8 text-slate-400" />
                            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-zinc-200">
                              No model accounts match this filter
                            </p>
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-3"
                              onClick={() => setModelModalOpen(true)}
                            >
                              Connect a BYOM Account
                            </Button>
                          </CardContent>
                        </Card>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 2: GITHUB & DEVELOPER */}
                {activeTab === 'github' && (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {filteredDeveloperApps.map(renderAppCard)}
                  </div>
                )}

                {/* TAB 3: ALL SOCIAL MEDIA */}
                {activeTab === 'social' && (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {filteredSocialApps.map(renderAppCard)}
                  </div>
                )}

                {/* TAB 4: WEB3 WALLETS */}
                {activeTab === 'wallets' && (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {filteredWallets.map(renderWalletCard)}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>

      {/* Smooth 1-Click Connect App Dialog (OAuth Setup / Sandbox / Manual Token) */}
      <Dialog
        open={Boolean(appModalTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setAppModalTarget(null);
            setOauthStartState(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Connect {appModalTarget?.name}</DialogTitle>
            <DialogDescription>
              {appModalTarget?.description}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {oauthStartState && (
              <div className="space-y-2.5 rounded-xl border border-indigo-500/30 bg-indigo-50/50 p-3 dark:bg-indigo-950/25">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    {oauthStartState.mode === 'sandbox'
                      ? 'OAuth Ready (Sandbox Mode)'
                      : 'OAuth App Credentials Needed for Live Popup'}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {oauthStartState.mode === 'sandbox' ? 'Sandbox OAuth' : 'Manual / Setup'}
                  </Badge>
                </div>
                {(oauthStartState.redirect_uri || appModalTarget?.oauth_redirect_uri) && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-zinc-700 dark:bg-zinc-900">
                    <span className="truncate font-mono text-slate-700 dark:text-zinc-300">
                      {oauthStartState.redirect_uri || appModalTarget?.oauth_redirect_uri}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      onClick={() =>
                        handleCopyRedirectUri(
                          oauthStartState.redirect_uri || appModalTarget?.oauth_redirect_uri || ''
                        )
                      }
                    >
                      {copiedUri ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    </Button>
                  </div>
                )}
                {(oauthStartState.required_env_vars || appModalTarget?.required_env_vars)?.length ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-zinc-400">
                    <span>Server env vars:</span>
                    {(oauthStartState.required_env_vars || appModalTarget?.required_env_vars || []).map((env) => (
                      <span
                        key={env}
                        className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-800 dark:bg-zinc-900 dark:text-zinc-200"
                      >
                        {env}
                      </span>
                    ))}
                  </div>
                ) : null}
                {oauthStartState.mode === 'sandbox' && oauthStartState.state && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyId !== null}
                    onClick={handleCompleteSandboxOAuth}
                    className="w-full gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    {busyId === `sandbox:${appModalTarget?.key}` ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    One-Click OAuth Connect (Sandbox)
                  </Button>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="conn-handle">Handle / Organization / Page URL</Label>
              <Input
                id="conn-handle"
                value={appHandle}
                onChange={(e) => setAppHandle(e.target.value)}
                placeholder={appModalTarget?.placeholder_handle || '@yourbrand'}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="conn-name">Display Label (optional)</Label>
              <Input
                id="conn-name"
                value={appAccountName}
                onChange={(e) => setAppAccountName(e.target.value)}
                placeholder={`Primary ${appModalTarget?.name || ''} Account`}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="conn-token">OAuth Token / API Key (optional)</Label>
              <Input
                id="conn-token"
                type="password"
                value={appAccessToken}
                onChange={(e) => setAppAccessToken(e.target.value)}
                placeholder="Paste token or leave blank for handle link"
              />
              <p className="text-[11px] text-slate-500">
                Credentials are masked server-side and scoped strictly to this workspace.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAppModalTarget(null);
                setOauthStartState(null);
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={busyId !== null}
              onClick={handleConnectApp}
              className="gap-1.5"
            >
              {busyId === appModalTarget?.key && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Handle / Token
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Connect Web3 Wallet Modal (Public Address Only) */}
      <Dialog open={Boolean(walletModalTarget)} onOpenChange={(open) => !open && setWalletModalTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Connect {walletModalTarget?.name}</DialogTitle>
            <DialogDescription>
              Link your public wallet address for 0%-fee crypto payments and settlement verification.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-50/70 p-2.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Public wallet address only — never enter private keys or 12/24-word seed phrases.</span>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wallet-address">Public Wallet Address</Label>
              <Input
                id="wallet-address"
                value={walletAddress}
                onChange={(e) => setWalletAddress(e.target.value)}
                placeholder={walletModalTarget?.placeholder_address || ''}
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wallet-network">Primary Network</Label>
              <select
                id="wallet-network"
                value={walletNetwork}
                onChange={(e) => setWalletNetwork(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                {(walletModalTarget?.supported_networks || ['polygon']).map((net) => (
                  <option key={net} value={net}>
                    {net.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wallet-label">Nickname (optional)</Label>
              <Input
                id="wallet-label"
                value={walletLabel}
                onChange={(e) => setWalletLabel(e.target.value)}
                placeholder="Treasury Wallet"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setWalletModalTarget(null)}>
              Cancel
            </Button>
            {walletModalTarget && (
              <Button
                type="button"
                variant="outline"
                disabled={busyId !== null}
                onClick={() => {
                  const target = walletModalTarget;
                  setWalletModalTarget(null);
                  handleConnectWallet(target, false);
                }}
              >
                Browser Extension
              </Button>
            )}
            <Button disabled={busyId !== null} onClick={handleSaveWalletModal} className="gap-1.5">
              {busyId?.startsWith('wallet:') && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Address
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Connect BYOM Model Account Dialog */}
      <Dialog open={modelModalOpen} onOpenChange={setModelModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Connect AI Model Account (BYOM)</DialogTitle>
            <DialogDescription>
              Add your own Google/Antigravity, OpenAI/Codex, Anthropic/Claude, or other model account. You can connect multiple accounts per provider and switch anytime.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="byom-provider">Model Provider</Label>
              <select
                id="byom-provider"
                value={modelProvider}
                onChange={(e) => {
                  const next = e.target.value;
                  setModelProvider(next);
                  const meta = byomProviders.find((p) => p.provider === next);
                  if (meta) setModelId(meta.default_model);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                {byomProviders.map((p) => (
                  <option key={p.provider} value={p.provider}>
                    {p.name}
                  </option>
                ))}
              </select>
              {selectedProviderMeta && (
                <p className="text-xs text-slate-500">{selectedProviderMeta.description}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="byom-email">Account Email / Identifier</Label>
                <Input
                  id="byom-email"
                  value={modelEmail}
                  onChange={(e) => setModelEmail(e.target.value)}
                  placeholder="you@gmail.com or codex-team"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="byom-model">Default Model</Label>
                <Input
                  id="byom-model"
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  list="byom-model-suggestions"
                  placeholder={selectedProviderMeta?.default_model || 'gemini-4-neon'}
                />
                <datalist id="byom-model-suggestions">
                  {(selectedProviderMeta?.models || []).map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
            </div>

            {modelProvider === 'google_antigravity' && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-50/50 p-3 dark:bg-indigo-950/25">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      Connect Another Gmail for Antigravity
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-zinc-400">
                      Link via Google Sign-In or paste a Gemini API key from Google AI Studio for instant live testing.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {hub?.google_oauth_configured && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === 'google-oauth'}
                        onClick={handleGoogleOAuthPopup}
                        className="h-7 gap-1 text-xs"
                      >
                        <Globe className="h-3 w-3" />
                        Sign in with Google
                      </Button>
                    )}
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      Get Gemini Key
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>
            )}

            {modelProvider !== 'google_antigravity' && (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/60">
                <span className="text-slate-600 dark:text-zinc-400">
                  {modelProvider === 'openai_codex'
                    ? 'Paste your OpenAI API key (sk-...) for live Codex/GPT inference.'
                    : modelProvider === 'anthropic_claude'
                      ? 'Paste your Anthropic API key (sk-ant-...) for live Claude inference.'
                      : 'Paste your provider API key or use 1-Click OpenRouter OAuth.'}
                </span>
                {(modelProvider === 'openai_codex' ||
                  modelProvider === 'anthropic_claude' ||
                  modelProvider === 'openrouter') && (
                  <a
                    href={
                      modelProvider === 'openai_codex'
                        ? 'https://platform.openai.com/api-keys'
                        : modelProvider === 'anthropic_claude'
                          ? 'https://console.anthropic.com/settings/keys'
                          : 'https://openrouter.ai/keys'
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Get API Key
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Connection Method</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={modelAuthMode === 'api_key' ? 'default' : 'outline'}
                  onClick={() => setModelAuthMode('api_key')}
                >
                  API Key (Direct Live Inference)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={modelAuthMode === 'oauth' ? 'default' : 'outline'}
                  onClick={() => setModelAuthMode('oauth')}
                >
                  OAuth Account Link
                </Button>
              </div>
            </div>

            {modelAuthMode === 'api_key' && (
              <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <div className="space-y-1.5">
                  <Label htmlFor="byom-apikey">API Key or Bridge Token</Label>
                  <Input
                    id="byom-apikey"
                    type="password"
                    value={modelApiKey}
                    onChange={(e) => setModelApiKey(e.target.value)}
                    placeholder="sk-... / AIza... / sk-ant-... / ov_bridge_..."
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="byom-baseurl">
                    OpenAI-Compatible Base URL {modelProvider === 'custom' ? '(Required)' : '(Optional — for Local Bridge / Proxy)'}
                  </Label>
                  <Input
                    id="byom-baseurl"
                    value={modelBaseUrl}
                    onChange={(e) => setModelBaseUrl(e.target.value)}
                    placeholder={
                      modelProvider === 'opencode'
                        ? 'https://opencode.ai/zen/v1 or https://xxxx.trycloudflare.com/v1'
                        : 'https://xxxx.trycloudflare.com/v1 (leave blank for official API)'
                    }
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="byom-label">Friendly Nickname (optional)</Label>
              <Input
                id="byom-label"
                value={modelLabel}
                onChange={(e) => setModelLabel(e.target.value)}
                placeholder="e.g., Primary Claude Work Account"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setModelModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="outline"
              disabled={busyId === 'connect-model'}
              onClick={() => handleConnectModelAccount(false)}
            >
              Connect Only
            </Button>
            <Button
              disabled={busyId === 'connect-model'}
              onClick={() => handleConnectModelAccount(true)}
              className="gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
            >
              {busyId === 'connect-model' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Connect &amp; Test Live
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Local Realtime AI Bridge Dialog (Antigravity, Codex, Claude, OpenCode, ChatGPT Pro/Business) */}
      <Dialog open={bridgeModalOpen} onOpenChange={setBridgeModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-emerald-600" />
              Connect Realtime Local AI Bridge
            </DialogTitle>
            <DialogDescription>
              Link your already-authenticated Antigravity, Codex, ChatGPT Pro &amp; Business, Claude Code, and OpenCode CLIs in realtime via a secure Bearer-protected HTTPS tunnel.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50/50 p-3 dark:bg-emerald-950/20">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Step 1 · Run this 1-line command in your terminal
              </p>
              <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                <code className="truncate font-mono text-slate-800 dark:text-zinc-200">
                  python3 scripts/omnivoice_ai_bridge.py --tunnel
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs"
                  onClick={handleCopyBridgeCmd}
                >
                  {copiedBridgeCmd ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Step 2 · Paste the Bridge HTTPS URL &amp; Token printed by your terminal
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="bridge-url">Bridge HTTPS URL</Label>
                <Input
                  id="bridge-url"
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  placeholder="https://your-tunnel.trycloudflare.com/v1"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bridge-token">Bridge Bearer Token</Label>
                  <Input
                    id="bridge-token"
                    type="password"
                    value={bridgeToken}
                    onChange={(e) => setBridgeToken(e.target.value)}
                    placeholder="ov_bridge_..."
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bridge-email">Your Account Email</Label>
                  <Input
                    id="bridge-email"
                    value={bridgeEmail}
                    onChange={(e) => setBridgeEmail(e.target.value)}
                    placeholder="kishor.ruet.cse@gmail.com"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Accounts to Connect in Realtime</Label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'google_antigravity', label: 'Google / Antigravity' },
                  { id: 'openai_codex', label: 'OpenAI / Codex' },
                  { id: 'chatgpt_pro_business', label: 'ChatGPT Pro & Business' },
                  { id: 'anthropic_claude', label: 'Anthropic / Claude' },
                  { id: 'opencode', label: 'OpenCode' },
                ].map((item) => {
                  const selected = bridgeProviders.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleBridgeProvider(item.id)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400'
                      }`}
                    >
                      {selected ? '✓ ' : '+ '}
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBridgeModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={busyId === 'bridge:sync'}
              onClick={handleSyncLocalBridge}
              className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {busyId === 'bridge:sync' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Connect &amp; Verify All in Realtime
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Model / API Key Dialog */}
      <Dialog open={Boolean(editModelTarget)} onOpenChange={(open) => !open && setEditModelTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {editModelTarget?.account_email}</DialogTitle>
            <DialogDescription>
              Update the default model or add/rotate an API key for direct live inference.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-model-label">Display Label</Label>
              <Input
                id="edit-model-label"
                value={editModelLabel}
                onChange={(e) => setEditModelLabel(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-model-id">Default Model ID</Label>
              <Input
                id="edit-model-id"
                value={editModelId}
                onChange={(e) => setEditModelId(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-model-key">New API Key (leave blank to keep existing)</Label>
              <Input
                id="edit-model-key"
                type="password"
                value={editModelApiKey}
                onChange={(e) => setEditModelApiKey(e.target.value)}
                placeholder="AIza... / sk-... / sk-ant-..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditModelTarget(null)}>
              Cancel
            </Button>
            <Button disabled={busyId !== null} onClick={handleSaveEditModel}>
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
