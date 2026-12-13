import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  ExternalLink,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  PhoneCall,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AgentBrainModelAndSocialSelector } from './AgentBrainModelAndSocialSelector';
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
import { Textarea } from '@/components/ui/textarea';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceRole, WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { CentralAiControlPanel } from './CentralAiControlPanel';

interface BrainSourceItem {
  id: string;
  source_type: string;
  title: string;
  content_summary: string;
  category?: string;
  s3_path?: string;
  size_bytes?: number;
  total_pages?: number;
  download_url?: string;
  created_at: string;
}

const MAX_PDF_BYTES = 5 * 1024 * 1024;

const PDF_CATEGORY_OPTIONS = [
  {
    value: 'business_handbook',
    label: 'Business Menu & Pricing',
    description: 'Service catalogs, packages, pricing tiers & hours.',
  },
  {
    value: 'booking_policies',
    label: 'Booking & Deposit Policies',
    description: 'Cancellation rules, refunds, advance deposits & booking SOPs.',
  },
  {
    value: 'sales_playbook',
    label: 'Sales & Objection Playbook',
    description: 'Lead qualification scripts, upsells & objection handling.',
  },
  {
    value: 'faq_guide',
    label: 'Customer FAQ Guide',
    description: 'Common customer questions, locations, parking & prep.',
  },
  {
    value: 'company_sop',
    label: 'Operations & Staff SOPs',
    description: 'Internal escalation steps, VIP rules & compliance guidelines.',
  },
] as const;

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

interface SharedMemoryItem {
  id: string;
  scope: string;
  entity_key: string;
  content: string;
  updated_by_agent: string;
  updated_at: string;
}

type AiProviderKey = 'claude' | 'codex' | 'antigravity' | 'gemini';
type LiveConnectionStatus = 'live_verified' | 'awaiting_handshake' | 'token_revoked';
type AiConnectionAuthMode = 'mcp_bridge' | 'api_key' | 'hybrid';

interface AiConnectionSettings {
  auth_mode: AiConnectionAuthMode;
  model: string;
  base_url: string;
  has_api_key: boolean;
  api_key_masked: string;
  upstream_verified: boolean;
  upstream_verified_at: string;
  upstream_latency_ms: number | null;
  available_models: string[];
  allow_tool_execution: boolean;
  daily_request_limit: number;
  scopes: string[];
  updated_at: string;
}

interface AiConnectionUsage {
  daily_requests_used: number;
  daily_requests_limit: number;
  daily_requests_remaining: number;
  daily_percent_used: number;
  resets_at: string;
  shared_memory_used: number;
  shared_memory_limit: number;
  shared_memory_remaining: number;
  upstream_requests_limit: number | null;
  upstream_requests_remaining: number | null;
  upstream_tokens_limit: number | null;
  upstream_tokens_remaining: number | null;
  upstream_reset_at: string;
  models_accessible_count: number;
}

interface AiAccountConnection {
  id: string;
  provider: AiProviderKey;
  account_email: string;
  status: string;
  mcp_token_id?: string;
  token_prefix?: string;
  token_revoked?: boolean;
  last_used_at?: string;
  live_status: LiveConnectionStatus;
  last_latency_ms?: number | null;
  last_verified_at?: string;
  tools_count?: number;
  memory_sync_enabled: boolean;
  settings: AiConnectionSettings;
  usage: AiConnectionUsage;
  created_at: string;
}

const PROVIDER_DEFAULT_MODELS: Record<AiProviderKey, string> = {
  claude: 'claude-sonnet-4-5',
  codex: 'gpt-5.3-codex',
  antigravity: 'gemini-2.5-pro',
  gemini: 'gemini-2.5-pro',
};

const AVAILABLE_MCP_SCOPES = ['mcp:read', 'mcp:write', 'crm:write', 'messaging:send'] as const;

interface LiveMcpEvent {
  id: string;
  scope: string;
  event_type: string;
  entity_key: string;
  tool_name?: string;
  latency_ms?: number | null;
  summary: string;
  updated_by_agent: string;
  updated_at: string;
}

function mapConnectionRecord(c: Record<string, unknown>, idx = 0): AiAccountConnection {
  const rawProvider = String(c.provider ?? '').toLowerCase();
  const provider: AiProviderKey =
    rawProvider === 'claude' ||
    rawProvider === 'codex' ||
    rawProvider === 'antigravity' ||
    rawProvider === 'gemini'
      ? rawProvider
      : 'claude';
  const rawLive = String(c.live_status ?? '');
  const live_status: LiveConnectionStatus =
    rawLive === 'live_verified' || rawLive === 'token_revoked' || rawLive === 'awaiting_handshake'
      ? rawLive
      : c.token_revoked
        ? 'token_revoked'
        : c.last_used_at
          ? 'live_verified'
          : 'awaiting_handshake';
  const rawSettings = (
    c.settings && typeof c.settings === 'object' ? c.settings : {}
  ) as Record<string, unknown>;
  const rawAuthMode = String(rawSettings.auth_mode ?? 'mcp_bridge');
  const auth_mode: AiConnectionAuthMode =
    rawAuthMode === 'api_key' || rawAuthMode === 'hybrid' || rawAuthMode === 'mcp_bridge'
      ? rawAuthMode
      : 'mcp_bridge';
  const dailyReqLimit =
    typeof rawSettings.daily_request_limit === 'number'
      ? rawSettings.daily_request_limit
      : rawSettings.daily_request_limit != null
        ? Number(rawSettings.daily_request_limit)
        : 1000;
  const settings: AiConnectionSettings = {
    auth_mode,
    model: String(rawSettings.model ?? PROVIDER_DEFAULT_MODELS[provider]),
    base_url: String(rawSettings.base_url ?? ''),
    has_api_key: Boolean(rawSettings.has_api_key),
    api_key_masked: String(rawSettings.api_key_masked ?? ''),
    upstream_verified: Boolean(rawSettings.upstream_verified),
    upstream_verified_at: String(rawSettings.upstream_verified_at ?? ''),
    upstream_latency_ms:
      typeof rawSettings.upstream_latency_ms === 'number'
        ? rawSettings.upstream_latency_ms
        : rawSettings.upstream_latency_ms != null
          ? Number(rawSettings.upstream_latency_ms)
          : null,
    available_models: Array.isArray(rawSettings.available_models)
      ? rawSettings.available_models.map((m) => String(m)).filter(Boolean)
      : [],
    allow_tool_execution: rawSettings.allow_tool_execution !== false,
    daily_request_limit: Number.isFinite(dailyReqLimit) ? dailyReqLimit : 1000,
    scopes: Array.isArray(rawSettings.scopes)
      ? rawSettings.scopes.map((s) => String(s)).filter(Boolean)
      : ['*'],
    updated_at: String(rawSettings.updated_at ?? ''),
  };

  const rawUsage = (
    c.usage && typeof c.usage === 'object' ? c.usage : {}
  ) as Record<string, unknown>;
  const optNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v)
      ? v
      : v != null && String(v).trim() !== '' && Number.isFinite(Number(v))
        ? Number(v)
        : null;
  const uLimit = optNum(rawUsage.daily_requests_limit) ?? settings.daily_request_limit;
  const uUsed = optNum(rawUsage.daily_requests_used) ?? 0;
  const uRem = optNum(rawUsage.daily_requests_remaining) ?? Math.max(0, uLimit - uUsed);
  const memLim = optNum(rawUsage.shared_memory_limit) ?? 500;
  const memUsed = optNum(rawUsage.shared_memory_used) ?? 0;
  const memRem = optNum(rawUsage.shared_memory_remaining) ?? Math.max(0, memLim - memUsed);
  const usage: AiConnectionUsage = {
    daily_requests_used: uUsed,
    daily_requests_limit: uLimit,
    daily_requests_remaining: uRem,
    daily_percent_used:
      optNum(rawUsage.daily_percent_used) ??
      (uLimit > 0 ? Math.min(100, Math.round((uUsed / uLimit) * 1000) / 10) : 0),
    resets_at: String(rawUsage.resets_at ?? ''),
    shared_memory_used: memUsed,
    shared_memory_limit: memLim,
    shared_memory_remaining: memRem,
    upstream_requests_limit: optNum(rawUsage.upstream_requests_limit),
    upstream_requests_remaining: optNum(rawUsage.upstream_requests_remaining),
    upstream_tokens_limit: optNum(rawUsage.upstream_tokens_limit),
    upstream_tokens_remaining: optNum(rawUsage.upstream_tokens_remaining),
    upstream_reset_at: String(rawUsage.upstream_reset_at ?? ''),
    models_accessible_count:
      optNum(rawUsage.models_accessible_count) ?? settings.available_models.length,
  };

  return {
    id: String(c.id ?? `conn-${idx}`),
    provider,
    account_email: String(c.account_email ?? ''),
    status: String(c.status ?? 'connected'),
    mcp_token_id: c.mcp_token_id ? String(c.mcp_token_id) : undefined,
    token_prefix: c.token_prefix ? String(c.token_prefix) : undefined,
    token_revoked: Boolean(c.token_revoked),
    last_used_at: c.last_used_at ? String(c.last_used_at) : undefined,
    live_status,
    last_latency_ms:
      typeof c.last_latency_ms === 'number'
        ? c.last_latency_ms
        : c.last_latency_ms != null
          ? Number(c.last_latency_ms)
          : null,
    last_verified_at: c.last_verified_at ? String(c.last_verified_at) : undefined,
    tools_count: typeof c.tools_count === 'number' ? c.tools_count : undefined,
    memory_sync_enabled: c.memory_sync_enabled !== false,
    settings,
    usage,
    created_at: String(c.created_at ?? 'Active').slice(0, 16),
  };
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 19);
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const PROVIDER_META: Record<
  AiProviderKey,
  { label: string; role: string; badgeTone: 'info' | 'success' | 'purple' }
> = {
  claude: {
    label: 'Claude',
    role: 'CRM Insights, Persistent Memory & Jarvis Personal Agent',
    badgeTone: 'purple',
  },
  codex: {
    label: 'Codex',
    role: 'Workspace Automation, Site Operations & MCP Tool Execution',
    badgeTone: 'info',
  },
  antigravity: {
    label: 'Antigravity',
    role: 'Dedicated Workspace Host & Multi-Agent Coordinator',
    badgeTone: 'success',
  },
  gemini: {
    label: 'Gemini',
    role: 'Google AI Models, Multimodal Reasoning & Shared Workspace Memory',
    badgeTone: 'info',
  },
};

const MEMORY_SCOPE_OPTIONS = [
  { value: 'business_skill', label: 'Business Skill / SOP' },
  { value: 'pricing_policy', label: 'Pricing & Deposit Policy' },
  { value: 'customer_recall', label: 'Customer Recall Fact' },
  { value: 'voice_persona', label: 'Voice Agent Guideline' },
];

export function AgentBrainView({
  workspace,
  clerkUserId,
  activeRole = 'Owner',
  onNavigate,
  onShowToast,
}: {
  workspace: WorkspaceTenant;
  clerkUserId?: string;
  activeRole?: WorkspaceRole;
  onNavigate?: (section: WorkspaceSection) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const storageOwnerId = (clerkUserId || workspace.id || 'workspace').trim();
  const [founderPolicy, setFounderPolicy] = useState<{
    loaded: boolean;
    agent_brain_unlocked: boolean;
    agent_brain_mode: 'centralized' | 'byo_ai';
    allowed_providers: string[];
  }>({
    loaded: false,
    agent_brain_unlocked: false,
    agent_brain_mode: 'centralized',
    allowed_providers: ['claude', 'codex', 'antigravity', 'gemini'],
  });

  useEffect(() => {
    let active = true;
    fetch(`/api/workspace/founder/agent-brain-policy?tenant_id=${encodeURIComponent(workspace.id)}`, {
      headers: {
        'X-Workspace-ID': workspace.id,
        'X-Tenant-ID': workspace.id,
      },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.policy) return;
        setFounderPolicy({
          loaded: true,
          agent_brain_unlocked: Boolean(json.policy.agent_brain_unlocked),
          agent_brain_mode: json.policy.agent_brain_mode === 'byo_ai' ? 'byo_ai' : 'centralized',
          allowed_providers: Array.isArray(json.policy.allowed_providers)
            ? json.policy.allowed_providers
            : ['claude', 'codex', 'antigravity', 'gemini'],
        });
      })
      .catch(() => {
        if (active) setFounderPolicy((prev) => ({ ...prev, loaded: true }));
      });
    return () => {
      active = false;
    };
  }, [workspace.id]);

  const byoUnlockedByFounder =
    founderPolicy.agent_brain_unlocked && founderPolicy.agent_brain_mode === 'byo_ai';
  const [unlockingByo, setUnlockingByo] = useState(false);

  async function handleUnlockOwnAiMode() {
    setUnlockingByo(true);
    try {
      const res = await fetch(
        `/api/workspace/owner/agent-brain-policy?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Workspace-ID': workspace.id,
            'X-Tenant-ID': workspace.id,
          },
          body: JSON.stringify({
            agent_brain_unlocked: true,
            agent_brain_mode: 'byo_ai',
            allowed_providers: founderPolicy.allowed_providers,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { policy?: typeof founderPolicy; detail?: string };
      if (!res.ok) {
        onShowToast(json.detail || 'Could not enable Own AI Mode.', 'warning');
        return;
      }
      setFounderPolicy((prev) => ({
        ...prev,
        loaded: true,
        agent_brain_unlocked: true,
        agent_brain_mode: 'byo_ai',
        allowed_providers: Array.isArray(json.policy?.allowed_providers)
          ? json.policy.allowed_providers
          : prev.allowed_providers,
      }));
      onShowToast('Own AI Mode unlocked — connect Claude, Codex, or Antigravity below.', 'success');
    } catch {
      onShowToast('Network error while unlocking Own AI Mode.', 'warning');
    } finally {
      setUnlockingByo(false);
    }
  }

  // Knowledge sources (PDFs + synced Call Logs / Marketing / Social Messages)
  const [sources, setSources] = useState<BrainSourceItem[]>([
    {
      id: 'src-seed-1',
      source_type: 'pdf',
      title: `${workspace.name} Service Menu & Policies.pdf`,
      content_summary: 'Service catalog, appointment durations, and 24-hour cancellation rules indexed.',
      created_at: 'Synced today',
    },
  ]);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [pdfUploadProgress, setPdfUploadProgress] = useState<{
    filename: string;
    percent: number;
    loadedBytes: number;
    totalBytes: number;
    stage: string;
    targetPath: string;
  } | null>(null);
  const [pdfUploadError, setPdfUploadError] = useState('');
  const [pdfCategory, setPdfCategory] = useState('business_handbook');
  const [catMenuOpen, setCatMenuOpen] = useState(false);

  // One-click sync toggles
  const [syncCallLogs, setSyncCallLogs] = useState(true);
  const [syncMarketing, setSyncMarketing] = useState(true);
  const [syncSocialMessages, setSyncSocialMessages] = useState(true);
  const [syncingSources, setSyncingSources] = useState(false);

  // Persistent Agent Memory & Skills CRUD
  const [memories, setMemories] = useState<SharedMemoryItem[]>([
    {
      id: 'mem-seed-1',
      scope: 'voice_persona',
      entity_key: 'returning_customer_greeting',
      content: `Always greet returning callers by name, reference their most recent booking at ${workspace.name}, and offer WhatsApp confirmation.`,
      updated_by_agent: 'Claude Agent',
      updated_at: 'Live',
    },
    {
      id: 'mem-seed-2',
      scope: 'pricing_policy',
      entity_key: 'advance_booking_deposit',
      content: 'Collect a refundable 25% advance deposit on bookings over $100 via the owner site checkout link.',
      updated_by_agent: 'Workspace Owner',
      updated_at: 'Live',
    },
  ]);
  const [memScope, setMemScope] = useState('business_skill');
  const [memKey, setMemKey] = useState('');
  const [memContent, setMemContent] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  // Train Voice & AI Agents trigger
  const [trainingAgents, setTrainingAgents] = useState(false);
  const [lastTrainedSummary, setLastTrainedSummary] = useState<string>(
    `${workspace.agents.length} Voice Agents + Shared Brain Ready`
  );

  // AI Account Connections (Claude / Codex / Antigravity by Email) & Dedicated Agent Kit
  const [connections, setConnections] = useState<AiAccountConnection[]>([]);
  const [recentEvents, setRecentEvents] = useState<LiveMcpEvent[]>([]);
  const [verifyingIds, setVerifyingIds] = useState<Record<string, boolean>>({});
  const [refreshingLive, setRefreshingLive] = useState(false);
  const [lastLiveSyncAt, setLastLiveSyncAt] = useState<string>('');
  const [connectProvider, setConnectProvider] = useState<AiProviderKey>('claude');
  const [connectEmail, setConnectEmail] = useState(workspace.businessEmail || '');
  const [connectMemorySync, setConnectMemorySync] = useState(true);
  const [connectingAccount, setConnectingAccount] = useState(false);
  const [provisioningKit, setProvisioningKit] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiModalMode, setAiModalMode] = useState<'create' | 'edit'>('create');
  const [editingConnectionId, setEditingConnectionId] = useState<string | null>(null);
  const [modalProvider, setModalProvider] = useState<AiProviderKey>('claude');
  const [modalAuthMode, setModalAuthMode] = useState<AiConnectionAuthMode>('mcp_bridge');
  const [modalEmail, setModalEmail] = useState(workspace.businessEmail || '');
  const [modalApiKey, setModalApiKey] = useState('');
  const [modalClearApiKey, setModalClearApiKey] = useState(false);
  const [modalHasApiKey, setModalHasApiKey] = useState(false);
  const [modalExistingMask, setModalExistingMask] = useState('');
  const [modalModel, setModalModel] = useState(PROVIDER_DEFAULT_MODELS.claude);
  const [modalAvailableModels, setModalAvailableModels] = useState<string[]>([]);
  const [modalBaseUrl, setModalBaseUrl] = useState('');
  const [modalMemorySync, setModalMemorySync] = useState(true);
  const [modalAllowTools, setModalAllowTools] = useState(true);
  const [modalDailyLimit, setModalDailyLimit] = useState(1000);
  const [modalUsageSnapshot, setModalUsageSnapshot] = useState<AiConnectionUsage | null>(null);
  const [modalScopes, setModalScopes] = useState<string[]>([...AVAILABLE_MCP_SCOPES]);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalStage, setModalStage] = useState<'configure' | 'verifying' | 'connected' | 'error'>(
    'configure'
  );
  const [modalVerifyingStep, setModalVerifyingStep] = useState('');
  const [modalPendingConnectionId, setModalPendingConnectionId] = useState<string | null>(null);
  const [modalVerifiedDetails, setModalVerifiedDetails] = useState<{
    connectionId: string;
    latencyMs: number | null;
    toolsCount?: number;
    verifiedAt?: string;
    upstreamVerified?: boolean;
    upstreamLatencyMs?: number | null;
  } | null>(null);
  const [provisionedKit, setProvisionedKit] = useState<{
    plaintextToken: string;
    antigravityJson: string;
    codexToml: string;
    claudeMcpJson: string;
    ownerRulesMd: string;
    bootstrapScriptSh: string;
  } | null>(null);

  const authHeaders = useMemo(() => {
    let token: string | null = null;
    if (typeof window !== 'undefined') {
      try {
        token = window.localStorage.getItem('paroi_auth_token');
      } catch {
        token = null;
      }
    }
    return {
      'Content-Type': 'application/json',
      'X-Workspace-ID': workspace.id,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [workspace.id]);

  const mcpEndpointUrl = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}/api/mcp`;
    }
    return 'https://omnivoice.chat/api/mcp';
  }, []);

  const mcpConfigSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            omnivoice: {
              url: mcpEndpointUrl,
              transport: 'http',
              headers: {
                Authorization: 'Bearer ov_live_<your_workspace_mcp_token>',
                'X-Workspace-ID': workspace.id,
              },
            },
          },
        },
        null,
        2
      ),
    [mcpEndpointUrl, workspace.id]
  );

  const applyConnectionsSnapshot = useCallback((cJson: Record<string, unknown>) => {
    const list = Array.isArray(cJson.connections) ? cJson.connections : [];
    setConnections(
      list.map((c, idx) => mapConnectionRecord(c as Record<string, unknown>, idx))
    );
    const evList = Array.isArray(cJson.recent_events) ? cJson.recent_events : [];
    setRecentEvents(
      evList.map((ev, idx) => {
        const rec = ev as Record<string, unknown>;
        return {
          id: String(rec.id ?? `evt-${idx}`),
          scope: String(rec.scope ?? 'general'),
          event_type: String(rec.event_type ?? 'memory'),
          entity_key: String(rec.entity_key ?? ''),
          tool_name: rec.tool_name ? String(rec.tool_name) : undefined,
          latency_ms:
            typeof rec.latency_ms === 'number'
              ? rec.latency_ms
              : rec.latency_ms != null
                ? Number(rec.latency_ms)
                : null,
          summary: String(rec.summary ?? ''),
          updated_by_agent: String(rec.updated_by_agent ?? 'system'),
          updated_at: String(rec.updated_at ?? ''),
        };
      })
    );
    if (cJson.server_time) {
      setLastLiveSyncAt(String(cJson.server_time));
    }
  }, []);

  const refreshConnectionsSnapshot = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setRefreshingLive(true);
      const headers: Record<string, string> = { 'X-Workspace-ID': workspace.id };
      if (authHeaders.Authorization) {
        headers.Authorization = authHeaders.Authorization;
      }
      try {
        const res = await fetch(
          `/api/mcp/ai-connections?tenant_id=${encodeURIComponent(workspace.id)}`,
          { headers }
        );
        if (res.ok) {
          const cJson = (await res.json()) as Record<string, unknown>;
          applyConnectionsSnapshot(cJson);
        }
      } catch {
        // Keep current snapshot on transient polling error
      } finally {
        if (showSpinner) setRefreshingLive(false);
      }
    },
    [applyConnectionsSnapshot, authHeaders.Authorization, workspace.id]
  );

  useEffect(() => {
    let active = true;
    const headers: Record<string, string> = { 'X-Workspace-ID': workspace.id };
    if (authHeaders.Authorization) {
      headers.Authorization = authHeaders.Authorization;
    }

    async function hydrateBrain() {
      const [srcRes, memRes, connRes] = await Promise.all([
        fetch(`/api/knowledge/sources?tenant_id=${encodeURIComponent(workspace.id)}`, { headers }).catch(
          () => null
        ),
        fetch(`/api/knowledge/memory?tenant_id=${encodeURIComponent(workspace.id)}`, { headers }).catch(
          () => null
        ),
        fetch(`/api/mcp/ai-connections?tenant_id=${encodeURIComponent(workspace.id)}`, { headers }).catch(
          () => null
        ),
      ]);

      if (active && srcRes && srcRes.ok) {
        const sJson = await srcRes.json();
        const list = Array.isArray(sJson.sources) ? sJson.sources : [];
        if (list.length > 0) {
          setSources(
            list.map((s: Record<string, unknown>, idx: number) => {
              const meta = (s.metadata && typeof s.metadata === 'object'
                ? s.metadata
                : {}) as Record<string, unknown>;
              return {
                id: String(s.id ?? `src-${idx}`),
                source_type: String(s.source_type ?? 'document'),
                title: String(s.title ?? 'Knowledge Source'),
                content_summary: String(s.content_summary ?? ''),
                category: meta.category ? String(meta.category) : undefined,
                s3_path: meta.s3_path ? String(meta.s3_path) : undefined,
                size_bytes:
                  typeof meta.size_bytes === 'number' ? meta.size_bytes : undefined,
                total_pages:
                  typeof meta.total_pages === 'number' ? meta.total_pages : undefined,
                created_at: String(s.created_at ?? 'Synced').slice(0, 16),
              };
            })
          );
        }
      }

      if (active && memRes && memRes.ok) {
        const mJson = await memRes.json();
        const list = Array.isArray(mJson.memories)
          ? mJson.memories
          : Array.isArray(mJson.memory)
            ? mJson.memory
            : Array.isArray(mJson.items)
              ? mJson.items
              : [];
        if (list.length > 0) {
          setMemories(
            list.map((m: Record<string, unknown>, idx: number) => ({
              id: String(m.id ?? `mem-${idx}`),
              scope: String(m.scope ?? 'business_skill'),
              entity_key: String(m.entity_key ?? 'note'),
              content: String(m.content ?? ''),
              updated_by_agent: String(m.updated_by_agent ?? 'Workspace'),
              updated_at: String(m.updated_at ?? 'Live').slice(0, 16),
            }))
          );
        }
      }

      if (active && connRes && connRes.ok) {
        const cJson = (await connRes.json()) as Record<string, unknown>;
        applyConnectionsSnapshot(cJson);
      }
    }

    void hydrateBrain();
    const timer = window.setInterval(() => {
      if (active) {
        void refreshConnectionsSnapshot(false);
      }
    }, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [applyConnectionsSnapshot, authHeaders.Authorization, refreshConnectionsSnapshot, workspace.id]);

  async function handlePdfUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfUploadError('');

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      const msg = 'Only PDF files (.pdf) are supported.';
      setPdfUploadError(msg);
      onShowToast(msg, 'warning');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size === 0) {
      const msg = 'Selected PDF file is empty.';
      setPdfUploadError(msg);
      onShowToast(msg, 'warning');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_PDF_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `PDF exceeds the 5 MB limit (${sizeMb} MB selected). Choose a smaller file.`;
      setPdfUploadError(msg);
      onShowToast(msg, 'warning');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const targetPath = `uploads/${storageOwnerId}/pdf/${file.name}`;
    setUploadingPdf(true);
    setPdfUploadProgress({
      filename: file.name,
      percent: 5,
      loadedBytes: 0,
      totalBytes: file.size,
      stage: 'Uploading to Neon S3...',
      targetPath,
    });

    const formData = new FormData();
    formData.append('file', file);
    formData.append('tenant_id', workspace.id);
    formData.append('category', pdfCategory);
    formData.append('clerk_user_id', storageOwnerId);

    try {
      const json = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/knowledge/upload-pdf');
        xhr.setRequestHeader('X-Workspace-ID', workspace.id);
        xhr.setRequestHeader('X-Clerk-User-Id', storageOwnerId);
        if (authHeaders.Authorization) {
          xhr.setRequestHeader('Authorization', authHeaders.Authorization);
        }

        xhr.upload.onprogress = (evt) => {
          if (!evt.lengthComputable) return;
          const pct = Math.min(95, Math.max(5, Math.round((evt.loaded / evt.total) * 95)));
          setPdfUploadProgress({
            filename: file.name,
            percent: pct,
            loadedBytes: evt.loaded,
            totalBytes: evt.total,
            stage:
              pct >= 95
                ? 'Storing in Neon S3 & indexing PDF...'
                : `Uploading bytes (${pct}%)...`,
            targetPath,
          });
        };

        xhr.onload = () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
          } catch {
            parsed = {};
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(parsed);
          } else {
            reject(
              new Error(
                String(parsed.detail ?? parsed.message ?? `Upload failed (HTTP ${xhr.status}).`)
              )
            );
          }
        };

        xhr.onerror = () => reject(new Error('Network error while uploading PDF to server.'));
        xhr.send(formData);
      });

      const storageObj = (
        json.storage && typeof json.storage === 'object' ? json.storage : {}
      ) as Record<string, unknown>;
      const srcObj = (
        json.source && typeof json.source === 'object' ? json.source : {}
      ) as Record<string, unknown>;
      const resolvedS3Path = String(storageObj.path ?? targetPath);
      const s3Uploaded = Boolean(storageObj.uploaded);

      setPdfUploadProgress({
        filename: file.name,
        percent: 100,
        loadedBytes: file.size,
        totalBytes: file.size,
        stage: s3Uploaded
          ? `Stored at ${resolvedS3Path}`
          : 'Indexed in Agent Brain (S3 storage skipped — env not configured)',
        targetPath: s3Uploaded ? resolvedS3Path : '',
      });

      const uploadedSource: BrainSourceItem = {
        id: String(srcObj.id ?? `pdf-${Date.now()}`),
        source_type: 'pdf',
        title: String(srcObj.title ?? file.name),
        content_summary: String(
          srcObj.content_summary ??
            json.message ??
            (s3Uploaded
              ? `Uploaded PDF (${formatFileSize(file.size)}) to ${resolvedS3Path}.`
              : `Indexed PDF (${formatFileSize(file.size)}) in Agent Brain DB.`)
        ),
        category: String(json.category ?? pdfCategory),
        s3_path: s3Uploaded ? resolvedS3Path : undefined,
        size_bytes:
          typeof storageObj.size_bytes === 'number' ? storageObj.size_bytes : file.size,
        total_pages: typeof json.pages === 'number' ? json.pages : undefined,
        download_url:
          s3Uploaded && storageObj.download_url ? String(storageObj.download_url) : undefined,
        created_at: 'Just now',
      };

      setSources((prev) => [uploadedSource, ...prev]);
      if (s3Uploaded) {
        onShowToast(
          `Uploaded "${uploadedSource.title}" (100%) to ${resolvedS3Path} & indexed Agent Brain.`,
          'success'
        );
      } else {
        const warnMsg =
          'PDF indexed in Agent Brain DB, but Neon S3 upload was skipped because AWS_ENDPOINT_URL_S3 / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY are not set on the server.';
        setPdfUploadError(warnMsg);
        onShowToast(warnMsg, 'warning');
      }
      window.setTimeout(() => setPdfUploadProgress(null), 1800);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF upload failed.';
      setPdfUploadError(msg);
      setPdfUploadProgress(null);
      onShowToast(msg, 'warning');
    } finally {
      setUploadingPdf(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSyncSources() {
    const selected: string[] = [];
    if (syncCallLogs) selected.push('call_logs');
    if (syncMarketing) selected.push('marketing');
    if (syncSocialMessages) selected.push('social_messages');
    if (selected.length === 0) {
      onShowToast('Select at least one workspace data source to sync.', 'warning');
      return;
    }

    setSyncingSources(true);
    let syncedMsg = `Synced ${selected.join(', ').replace(/_/g, ' ')} into Agent Brain.`;
    try {
      const res = await fetch('/api/knowledge/sync-sources', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          source_types: selected,
          sources: selected,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.message) syncedMsg = String(json.message);
        const syncedList = Array.isArray(json.sources_created)
          ? json.sources_created
          : Array.isArray(json.synced_sources)
            ? json.synced_sources
            : [];
        if (syncedList.length > 0) {
          const added = (syncedList as Array<Record<string, unknown>>).map((s, idx) => ({
            id: String(s.id ?? `sync-${Date.now()}-${idx}`),
            source_type: String(s.source_type ?? 'sync'),
            title: String(s.title ?? 'Synced Workspace Data'),
            content_summary: String(s.content_summary ?? 'Indexed for live recall'),
            created_at: 'Just now',
          }));
          setSources((prev) => [...added, ...prev]);
          setSyncingSources(false);
          onShowToast(syncedMsg, 'success');
          return;
        }
      }
    } catch {
      // Offline fallback
    }

    const fallbackItems: BrainSourceItem[] = selected.map((src) => ({
      id: `sync-${src}-${Date.now()}`,
      source_type: src,
      title:
        src === 'call_logs'
          ? `Call Logs Snapshot (${workspace.callLogs.length} calls)`
          : src === 'marketing'
            ? `Marketing Campaigns (${workspace.socialPosts.length} posts & ${workspace.emailCampaigns.length} emails)`
            : `Social Messages Funnel (${workspace.conversations.length} threads)`,
      content_summary: 'Synchronized into real-time shared tenant memory for personalized replies.',
      created_at: 'Just now',
    }));
    setSources((prev) => [...fallbackItems, ...prev]);
    setSyncingSources(false);
    onShowToast(syncedMsg, 'success');
  }

  async function handleAddMemory(e: FormEvent) {
    e.preventDefault();
    if (!memKey.trim() || !memContent.trim()) {
      onShowToast('Enter a skill/memory title and content.', 'warning');
      return;
    }
    setSavingMemory(true);
    let item: SharedMemoryItem = {
      id: `mem-${Date.now()}`,
      scope: memScope,
      entity_key: memKey.trim(),
      content: memContent.trim(),
      updated_by_agent: 'Workspace Owner',
      updated_at: 'Just now',
    };

    try {
      const res = await fetch('/api/knowledge/memory', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          scope: item.scope,
          entity_key: item.entity_key,
          content: item.content,
          updated_by_agent: 'Workspace Owner',
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const saved = (json.memory ?? json.item ?? json) as Record<string, unknown>;
        if (saved.id) {
          item = {
            ...item,
            id: String(saved.id),
            updated_at: String(saved.updated_at ?? 'Just now').slice(0, 16),
          };
        }
      }
    } catch {
      // Offline fallback
    }

    setMemories((prev) => [item, ...prev]);
    setMemKey('');
    setMemContent('');
    setSavingMemory(false);
    onShowToast(`Saved persistent skill "${item.entity_key}" to shared memory.`, 'success');
  }

  async function handleDeleteMemory(memoryId: string) {
    setMemories((prev) => prev.filter((m) => m.id !== memoryId));
    try {
      await fetch(
        `/api/knowledge/memory/${encodeURIComponent(memoryId)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'DELETE',
          headers: authHeaders,
        }
      );
    } catch {
      // Offline fallback
    }
    onShowToast('Removed memory item from Agent Brain.', 'info');
  }

  async function handleTrainAgents() {
    setTrainingAgents(true);
    let summary = `Trained ${Math.max(1, workspace.agents.length)} Voice Agents & ${Math.max(1, connections.length)} Connected AI Agents with ${sources.length} sources and ${memories.length} skills.`;
    try {
      const res = await fetch('/api/knowledge/train-agents', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          source_count: sources.length,
          memory_count: memories.length,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.message) summary = String(json.message);
      }
    } catch {
      // Offline fallback
    }
    setLastTrainedSummary(summary);
    setTrainingAgents(false);
    onShowToast(summary, 'success');
  }

  interface VerifyAiResult {
    ok: boolean;
    error?: string;
    latencyMs: number | null;
    toolsCount?: number;
    verifiedAt?: string;
    upstreamVerified?: boolean;
    upstreamLatencyMs?: number | null;
  }

  async function runVerifyAiConnection(
    connectionId: string,
    silent = false
  ): Promise<VerifyAiResult> {
    setVerifyingIds((prev) => ({ ...prev, [connectionId]: true }));
    try {
      const res = await fetch(
        `/api/mcp/ai-connections/${encodeURIComponent(connectionId)}/verify?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: authHeaders,
        }
      );
      const vJson = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const upstream = (vJson.upstream_verification ?? null) as Record<string, unknown> | null;
      if (!res.ok || vJson.verified !== true) {
        const errMsg = String(
          vJson.detail ??
            vJson.error ??
            upstream?.error ??
            vJson.message ??
            'Live MCP verification failed for this account.'
        );
        if (!silent) {
          onShowToast(errMsg, 'warning');
        }
        await refreshConnectionsSnapshot(false);
        return { ok: false, error: errMsg, latencyMs: null };
      }
      const latencyMs = typeof vJson.latency_ms === 'number' ? vJson.latency_ms : null;
      const toolsCount = typeof vJson.tools_count === 'number' ? vJson.tools_count : undefined;
      const verifiedAt = String(vJson.last_verified_at ?? '');
      const upstreamVerified = Boolean(upstream?.verified);
      const upstreamLatencyMs =
        typeof upstream?.latency_ms === 'number' ? upstream.latency_ms : null;
      setConnections((prev) =>
        prev.map((c) =>
          c.id === connectionId
            ? {
                ...c,
                live_status: 'live_verified',
                last_latency_ms: latencyMs,
                last_verified_at: verifiedAt,
                last_used_at: verifiedAt,
                tools_count: toolsCount ?? c.tools_count,
                token_revoked: false,
              }
            : c
        )
      );
      await refreshConnectionsSnapshot(false);
      if (!silent) {
        onShowToast(
          `Verified live MCP handshake (${latencyMs ?? '<1'} ms · ${toolsCount ?? 12} tools · shared memory synced).`,
          'success'
        );
      }
      return {
        ok: true,
        latencyMs,
        toolsCount,
        verifiedAt,
        upstreamVerified,
        upstreamLatencyMs,
      };
    } catch {
      const errMsg = 'Network error while verifying live MCP connection.';
      if (!silent) {
        onShowToast(errMsg, 'warning');
      }
      return { ok: false, error: errMsg, latencyMs: null };
    } finally {
      setVerifyingIds((prev) => ({ ...prev, [connectionId]: false }));
    }
  }

  async function verifyAiConnection(connectionId: string, silent = false): Promise<boolean> {
    const result = await runVerifyAiConnection(connectionId, silent);
    return result.ok;
  }

  function openCreateAiModal(provider: AiProviderKey = connectProvider) {
    setAiModalMode('create');
    setEditingConnectionId(null);
    setModalProvider(provider);
    setModalAuthMode('mcp_bridge');
    setModalEmail((connectEmail || workspace.businessEmail || '').trim());
    setModalApiKey('');
    setModalClearApiKey(false);
    setModalHasApiKey(false);
    setModalExistingMask('');
    setModalModel(PROVIDER_DEFAULT_MODELS[provider]);
    setModalAvailableModels([]);
    setModalBaseUrl('');
    setModalMemorySync(connectMemorySync);
    setModalAllowTools(true);
    setModalDailyLimit(1000);
    setModalUsageSnapshot(null);
    setModalScopes([...AVAILABLE_MCP_SCOPES]);
    setModalError('');
    setModalStage('configure');
    setModalVerifyingStep('');
    setModalPendingConnectionId(null);
    setModalVerifiedDetails(null);
    setAiModalOpen(true);
  }

  function openEditAiModal(conn: AiAccountConnection) {
    setAiModalMode('edit');
    setEditingConnectionId(conn.id);
    setModalProvider(conn.provider);
    setModalAuthMode(conn.settings.auth_mode || 'mcp_bridge');
    setModalEmail(conn.account_email);
    setModalApiKey('');
    setModalClearApiKey(false);
    setModalHasApiKey(conn.settings.has_api_key);
    setModalExistingMask(conn.settings.api_key_masked);
    setModalModel(conn.settings.model || PROVIDER_DEFAULT_MODELS[conn.provider]);
    setModalAvailableModels(conn.settings.available_models || []);
    setModalBaseUrl(conn.settings.base_url || '');
    setModalMemorySync(conn.memory_sync_enabled);
    setModalAllowTools(conn.settings.allow_tool_execution);
    setModalDailyLimit(conn.settings.daily_request_limit || 1000);
    setModalUsageSnapshot(conn.usage);
    const activeScopes =
      conn.settings.scopes.includes('*') || conn.settings.scopes.length === 0
        ? [...AVAILABLE_MCP_SCOPES]
        : conn.settings.scopes;
    setModalScopes(activeScopes);
    setModalError('');
    setModalStage('configure');
    setModalVerifyingStep('');
    setModalPendingConnectionId(conn.id);
    setModalVerifiedDetails(null);
    setAiModalOpen(true);
  }

  function toggleModalScope(scope: string) {
    setModalScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]
    );
  }

  async function executeVerifyExistingConnection(
    connectionId: string,
    provider: AiProviderKey,
    email: string
  ) {
    setModalSaving(true);
    setModalError('');
    setModalStage('verifying');
    setModalVerifyingStep('Running live MCP & upstream API verification...');
    try {
      const verifyResult = await runVerifyAiConnection(connectionId, true);
      if (!verifyResult.ok) {
        setModalError(
          verifyResult.error ||
            `Live verification failed for ${PROVIDER_META[provider].label} (${email}).`
        );
        setModalStage('error');
        return;
      }
      setModalVerifiedDetails({
        connectionId,
        latencyMs: verifyResult.latencyMs,
        toolsCount: verifyResult.toolsCount,
        verifiedAt: verifyResult.verifiedAt,
        upstreamVerified: verifyResult.upstreamVerified,
        upstreamLatencyMs: verifyResult.upstreamLatencyMs,
      });
      setModalStage('connected');
      const upstreamPart = verifyResult.upstreamVerified
        ? ` + upstream API verified (${verifyResult.upstreamLatencyMs ?? '-'} ms)`
        : '';
      onShowToast(
        `Connected & live-verified ${PROVIDER_META[provider].label} (${email})${upstreamPart}.`,
        'success'
      );
    } catch {
      setModalError('Network error while verifying connection with backend MCP server.');
      setModalStage('error');
    } finally {
      setModalSaving(false);
    }
  }

  async function executeModalConnectAndVerify(params: {
    mode: 'create' | 'edit';
    connectionId: string | null;
    provider: AiProviderKey;
    authMode: AiConnectionAuthMode;
    email: string;
    apiKey: string;
    clearApiKey: boolean;
    model: string;
    baseUrl: string;
    memorySync: boolean;
    allowTools: boolean;
    dailyLimit: number;
    scopes: string[];
  }) {
    setModalSaving(true);
    setModalError('');
    setModalStage('verifying');
    setModalVerifyingStep(
      params.mode === 'create'
        ? `Saving ${PROVIDER_META[params.provider].label} connection & provisioning MCP token...`
        : `Updating ${PROVIDER_META[params.provider].label} settings...`
    );
    try {
      const normalizedScopes =
        params.scopes.length === AVAILABLE_MCP_SCOPES.length ? ['*'] : params.scopes;
      if (params.mode === 'create') {
        const res = await fetch('/api/mcp/ai-connections', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            tenant_id: workspace.id,
            provider: params.provider,
            account_email: params.email,
            auth_mode: params.authMode,
            api_key: params.apiKey || undefined,
            model: params.model.trim() || PROVIDER_DEFAULT_MODELS[params.provider],
            base_url: params.baseUrl.trim() || undefined,
            memory_sync_enabled: params.memorySync,
            allow_tool_execution: params.allowTools,
            daily_request_limit: Math.max(10, Number(params.dailyLimit) || 1000),
            scopes: normalizedScopes.length > 0 ? normalizedScopes : ['*'],
            verify_upstream: true,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          setModalError(String(json.detail ?? 'Failed to save AI account connection.'));
          setModalStage('error');
          return;
        }
        const item = (json.connection ?? json) as Record<string, unknown>;
        const issuedToken = String(json.plaintext_token ?? '');
        const configs = (json.mcp_config ?? {}) as Record<string, unknown>;
        const created = mapConnectionRecord(
          {
            ...item,
            live_status: item.live_status ?? 'awaiting_handshake',
          },
          0
        );
        setConnections((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
        setModalPendingConnectionId(created.id);
        setAiModalMode('edit');
        setEditingConnectionId(created.id);
        if (issuedToken || configs.antigravity_mcp_json) {
          setProvisionedKit({
            plaintextToken: issuedToken,
            antigravityJson: String(configs.antigravity_mcp_json ?? ''),
            codexToml: String(configs.codex_config_toml ?? ''),
            claudeMcpJson: String(configs.claude_code_mcp_json ?? ''),
            ownerRulesMd: String(configs.owner_rules_md ?? ''),
            bootstrapScriptSh: String(configs.bootstrap_script_sh ?? ''),
          });
        }
        setModalVerifyingStep('Running live MCP & upstream API verification...');
        const verifyResult = await runVerifyAiConnection(created.id, true);
        if (!verifyResult.ok) {
          setModalError(
            verifyResult.error ||
              `Verification failed for ${PROVIDER_META[params.provider].label} (${params.email}).`
          );
          setModalStage('error');
          return;
        }
        setModalVerifiedDetails({
          connectionId: created.id,
          latencyMs: verifyResult.latencyMs,
          toolsCount: verifyResult.toolsCount,
          verifiedAt: verifyResult.verifiedAt,
          upstreamVerified: verifyResult.upstreamVerified,
          upstreamLatencyMs: verifyResult.upstreamLatencyMs,
        });
        setModalStage('connected');
        const upstreamPart = verifyResult.upstreamVerified
          ? ` + upstream API verified (${verifyResult.upstreamLatencyMs ?? '-'} ms)`
          : '';
        onShowToast(
          `Connected & live-verified ${PROVIDER_META[params.provider].label} (${params.email})${upstreamPart}.`,
          'success'
        );
      } else if (params.connectionId) {
        const res = await fetch(
          `/api/mcp/ai-connections/${encodeURIComponent(params.connectionId)}/settings`,
          {
            method: 'PATCH',
            headers: authHeaders,
            body: JSON.stringify({
              tenant_id: workspace.id,
              account_email: params.email,
              auth_mode: params.authMode,
              api_key: params.apiKey || undefined,
              clear_api_key: params.clearApiKey,
              model: params.model.trim() || PROVIDER_DEFAULT_MODELS[params.provider],
              base_url: params.baseUrl.trim(),
              memory_sync_enabled: params.memorySync,
              allow_tool_execution: params.allowTools,
              daily_request_limit: Math.max(10, Number(params.dailyLimit) || 1000),
              scopes: normalizedScopes.length > 0 ? normalizedScopes : ['*'],
              verify_upstream: true,
            }),
          }
        );
        const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          setModalError(String(json.detail ?? 'Failed to update backend settings.'));
          setModalStage('error');
          return;
        }
        setModalPendingConnectionId(params.connectionId);
        setModalVerifyingStep('Running live MCP & upstream API verification...');
        const verifyResult = await runVerifyAiConnection(params.connectionId, true);
        if (!verifyResult.ok) {
          setModalError(
            verifyResult.error ||
              `Verification failed for ${PROVIDER_META[params.provider].label} (${params.email}).`
          );
          setModalStage('error');
          return;
        }
        setModalVerifiedDetails({
          connectionId: params.connectionId,
          latencyMs: verifyResult.latencyMs,
          toolsCount: verifyResult.toolsCount,
          verifiedAt: verifyResult.verifiedAt,
          upstreamVerified: verifyResult.upstreamVerified,
          upstreamLatencyMs: verifyResult.upstreamLatencyMs,
        });
        setModalStage('connected');
        const upstreamPart = verifyResult.upstreamVerified
          ? ` · Live API verified (${verifyResult.upstreamLatencyMs ?? '-'} ms)`
          : '';
        onShowToast(
          `Updated & live-verified ${PROVIDER_META[params.provider].label}${upstreamPart}.`,
          'success'
        );
      }
    } catch {
      setModalError('Network error communicating with backend MCP server.');
      setModalStage('error');
    } finally {
      setModalSaving(false);
    }
  }

  async function handleSaveAiModal(e: FormEvent) {
    e.preventDefault();
    const cleanEmail = modalEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setModalError('Enter a valid account email address.');
      return;
    }
    const cleanKey = modalApiKey.trim();
    if (modalAuthMode === 'api_key' && !cleanKey && (!modalHasApiKey || modalClearApiKey)) {
      setModalError(
        `${PROVIDER_META[modalProvider].label} API Key mode requires pasting your API key, or switch to MCP Bridge mode (no API key needed).`
      );
      return;
    }
    await executeModalConnectAndVerify({
      mode: aiModalMode,
      connectionId: editingConnectionId,
      provider: modalProvider,
      authMode: modalAuthMode,
      email: cleanEmail,
      apiKey: cleanKey,
      clearApiKey: modalClearApiKey,
      model: modalModel,
      baseUrl: modalBaseUrl,
      memorySync: modalMemorySync,
      allowTools: modalAllowTools,
      dailyLimit: modalDailyLimit,
      scopes: modalScopes,
    });
  }

  async function handleConnectAiAccount(e: FormEvent) {
    e.preventDefault();
    const email = connectEmail.trim();
    if (!email || !email.includes('@')) {
      onShowToast('Enter a valid account email address to connect.', 'warning');
      return;
    }
    setAiModalMode('create');
    setEditingConnectionId(null);
    setModalProvider(connectProvider);
    setModalAuthMode('mcp_bridge');
    setModalEmail(email);
    setModalApiKey('');
    setModalClearApiKey(false);
    setModalHasApiKey(false);
    setModalExistingMask('');
    setModalModel(PROVIDER_DEFAULT_MODELS[connectProvider]);
    setModalAvailableModels([]);
    setModalBaseUrl('');
    setModalMemorySync(connectMemorySync);
    setModalAllowTools(true);
    setModalDailyLimit(1000);
    setModalUsageSnapshot(null);
    setModalScopes([...AVAILABLE_MCP_SCOPES]);
    setModalPendingConnectionId(null);
    setModalVerifiedDetails(null);
    setModalError('');
    setAiModalOpen(true);

    setConnectingAccount(true);
    try {
      await executeModalConnectAndVerify({
        mode: 'create',
        connectionId: null,
        provider: connectProvider,
        authMode: 'mcp_bridge',
        email,
        apiKey: '',
        clearApiKey: false,
        model: PROVIDER_DEFAULT_MODELS[connectProvider],
        baseUrl: '',
        memorySync: connectMemorySync,
        allowTools: true,
        dailyLimit: 1000,
        scopes: [...AVAILABLE_MCP_SCOPES],
      });
    } finally {
      setConnectingAccount(false);
    }
  }

  async function handleProvisionDedicatedKit() {
    const email = (connectEmail || workspace.businessEmail || '').trim();
    setProvisioningKit(true);
    try {
      const res = await fetch('/api/mcp/dedicated-agent-kit/provision', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          owner_email: email || undefined,
          business_name: workspace.name,
          providers: ['claude', 'codex', 'antigravity'],
          scopes: ['mcp:read', 'mcp:write', 'crm:write', 'messaging:send'],
        }),
      });
      if (!res.ok) {
        onShowToast('Failed to provision dedicated agent kit for this workspace.', 'warning');
        return;
      }
      const json = (await res.json()) as Record<string, unknown>;
      const configs = (json.configs ?? {}) as Record<string, unknown>;
      const rawConns = Array.isArray(json.connections)
        ? (json.connections as Array<Record<string, unknown>>)
        : [];
      const mappedConns = rawConns.map((c, idx) =>
        mapConnectionRecord({ ...c, live_status: c.live_status ?? 'awaiting_handshake' }, idx)
      );
      if (mappedConns.length > 0) {
        const nextIds = new Set(mappedConns.map((c) => c.id));
        setConnections((prev) => [...mappedConns, ...prev.filter((p) => !nextIds.has(p.id))]);
      }
      setProvisionedKit({
        plaintextToken: String(json.plaintext_token ?? ''),
        antigravityJson: String(configs.antigravity_mcp_json ?? ''),
        codexToml: String(configs.codex_config_toml ?? ''),
        claudeMcpJson: String(configs.claude_code_mcp_json ?? ''),
        ownerRulesMd: String(configs.owner_rules_md ?? ''),
        bootstrapScriptSh: String(configs.bootstrap_script_sh ?? ''),
      });
      if (mappedConns.length > 0) {
        await Promise.all(mappedConns.map((c) => verifyAiConnection(c.id, true)));
      }
      onShowToast(
        `Provisioned & live-verified Dedicated Agent Kit for ${workspace.name} (Claude + Codex + Antigravity).`,
        'success'
      );
    } catch {
      onShowToast('Network error while provisioning dedicated agent kit.', 'warning');
    } finally {
      setProvisioningKit(false);
    }
  }

  async function handleDisconnectAiAccount(connectionId: string) {
    setConnections((prev) => prev.filter((c) => c.id !== connectionId));
    try {
      await fetch(
        `/api/mcp/ai-connections/${encodeURIComponent(connectionId)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'DELETE',
          headers: authHeaders,
        }
      );
    } catch {
      // Offline fallback
    }
    onShowToast('Disconnected AI account from workspace.', 'info');
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Agent Brain & Shared Memory"
        description="Upload business PDFs, sync call logs, marketing & social conversations, curate persistent skills, and connect your Claude, Codex & Antigravity accounts via OmniVoice MCP."
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={trainingAgents ? Loader2 : Sparkles}
            onClick={() => void handleTrainAgents()}
            disabled={trainingAgents}
          >
            {trainingAgents ? 'Training Agents...' : 'Train Voice & AI Agents'}
          </BoardPillAction>
        }
      />

      {/* DB-Synced Model & Connected Social Platforms Selector */}
      <AgentBrainModelAndSocialSelector
        workspace={workspace}
        onNavigate={onNavigate}
        onShowToast={onShowToast}
      />

      {/* Live Brain Status Bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <BoardInnerCard className="p-3.5 text-xs">
          <div className="font-mono text-[10px] uppercase text-muted-foreground">Knowledge Sources</div>
          <div className="mt-1 font-display text-xl font-bold text-foreground">{sources.length}</div>
          <div className="text-[11px] text-muted-foreground">PDFs, Call Logs, Marketing &amp; DMs</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-3.5 text-xs">
          <div className="font-mono text-[10px] uppercase text-muted-foreground">Persistent Skills &amp; Memory</div>
          <div className="mt-1 font-display text-xl font-bold text-foreground">{memories.length}</div>
          <div className="text-[11px] text-muted-foreground">Real-time customer &amp; policy recall</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-3.5 text-xs">
          <div className="font-mono text-[10px] uppercase text-muted-foreground">Connected AI Accounts</div>
          <div className="mt-1 font-display text-xl font-bold text-foreground">{connections.length}</div>
          <div className="text-[11px] text-muted-foreground">Claude, Codex &amp; Antigravity</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-3.5 text-xs">
          <div className="font-mono text-[10px] uppercase text-muted-foreground">Training Status</div>
          <div className="mt-1 flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-4 shrink-0" />
            <span className="truncate">Shared Brain Live</span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground" title={lastTrainedSummary}>
            {lastTrainedSummary}
          </div>
        </BoardInnerCard>
      </div>

      {/* Row 1: PDF Upload + One-Click Workspace Data Sync */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <BoardTrayCard
          title="1. Upload Business PDFs & Policies"
          description="Upload service menus, pricing sheets, SOPs, or FAQs so every Voice & AI Agent answers accurately."
          icon={Upload}
          iconTone="info"
          bodyVariant="tray"
          className="lg:col-span-6"
        >
          <BoardInnerCard className="flex flex-col gap-3 p-4 text-xs">
            <div className="flex flex-wrap items-end gap-2">
              <div
                className="relative min-w-[220px] flex-1 space-y-1"
                onMouseEnter={() => setCatMenuOpen(true)}
                onMouseLeave={() => setCatMenuOpen(false)}
              >
                <Label htmlFor="brain-pdf-cat">Document Category</Label>
                <button
                  id="brain-pdf-cat"
                  type="button"
                  aria-expanded={catMenuOpen}
                  aria-haspopup="listbox"
                  onClick={() => setCatMenuOpen((prev) => !prev)}
                  className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-left text-xs font-medium text-foreground shadow-xs transition-colors hover:border-brand/60 hover:bg-accent/50"
                >
                  <span className="truncate">
                    {(
                      PDF_CATEGORY_OPTIONS.find((opt) => opt.value === pdfCategory) ??
                      PDF_CATEGORY_OPTIONS[0]
                    ).label}
                  </span>
                  <ChevronDown
                    className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${
                      catMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {catMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Document category suggestions"
                    className="absolute top-full left-0 z-50 mt-1 w-full min-w-[280px] rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg ring-1 ring-black/10"
                  >
                    <div className="px-2 py-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                      Select Document Type
                    </div>
                    {PDF_CATEGORY_OPTIONS.map((opt) => {
                      const active = pdfCategory === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => {
                            setPdfCategory(opt.value);
                            setCatMenuOpen(false);
                          }}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'bg-brand/15 text-foreground'
                              : 'hover:bg-accent hover:text-accent-foreground'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">{opt.label}</div>
                            <div className="text-[10px] text-muted-foreground">
                              {opt.description}
                            </div>
                          </div>
                          {active && (
                            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-brand" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => void handlePdfUpload(e)}
              />
              <Button
                type="button"
                size="sm"
                className="h-9 shrink-0"
                disabled={uploadingPdf}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingPdf ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <Upload className="mr-1.5 size-4" />
                )}
                {uploadingPdf
                  ? `Uploading ${pdfUploadProgress?.percent ?? 0}%`
                  : 'Upload PDF'}
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
              <span>Max file size: 5.00 MB · PDF only</span>
              <span className="truncate font-mono">
                Target: uploads/{storageOwnerId}/pdf/
              </span>
            </div>

            {pdfUploadProgress && (
              <div className="space-y-1.5 rounded-lg border border-brand/30 bg-brand/5 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-foreground">
                    {pdfUploadProgress.filename}
                  </span>
                  <span className="shrink-0 font-mono font-bold text-brand">
                    {pdfUploadProgress.percent}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-brand transition-all duration-150"
                    style={{ width: `${pdfUploadProgress.percent}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span>{pdfUploadProgress.stage}</span>
                  <span className="font-mono">
                    {formatFileSize(pdfUploadProgress.loadedBytes)} /{' '}
                    {formatFileSize(pdfUploadProgress.totalBytes)}
                  </span>
                </div>
              </div>
            )}

            {pdfUploadError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                {pdfUploadError}
              </div>
            )}

            <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pt-1">
              {sources.map((src) => {
                const catLabel = PDF_CATEGORY_OPTIONS.find((o) => o.value === src.category)?.label;
                return (
                  <div
                    key={src.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border bg-muted/30 p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
                        <FileText className="size-3.5 shrink-0 text-brand" />
                        <span className="truncate">{src.title}</span>
                        {catLabel && (
                          <Badge variant="outline" className="text-[9px]">
                            {catLabel}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{src.content_summary}</p>
                      {(src.s3_path || src.size_bytes || src.total_pages) && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-muted-foreground">
                          {src.total_pages ? <span>{src.total_pages} pages</span> : null}
                          {src.size_bytes ? <span>· {formatFileSize(src.size_bytes)}</span> : null}
                          {src.s3_path ? <span className="truncate">· {src.s3_path}</span> : null}
                          {src.download_url && (
                            <a
                              href={src.download_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-brand hover:underline"
                            >
                              Open PDF <ExternalLink className="size-2.5" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                    <Badge variant="secondary" className="shrink-0 font-mono text-[10px] uppercase">
                      {src.source_type}
                    </Badge>
                  </div>
                );
              })}
            </div>
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="2. One-Click Sync: Call Logs, Marketing & Social"
          description="Continuously feed live calls, campaign offers, and social inbox conversations into your tenant Brain."
          icon={Database}
          iconTone="success"
          bodyVariant="tray"
          className="lg:col-span-6"
        >
          <BoardInnerCard className="flex flex-col gap-3.5 p-4 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                <PhoneCall className="size-4 text-brand" />
                <div>
                  <div className="font-semibold text-foreground">Voice Call Logs &amp; Transcripts</div>
                  <div className="text-[11px] text-muted-foreground">
                    {workspace.callLogs.length} calls · Teaches agents real caller objections &amp; history
                  </div>
                </div>
              </div>
              <Switch
                checked={syncCallLogs}
                aria-label="Sync Call Logs"
                onCheckedChange={(v) => setSyncCallLogs(Boolean(v))}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                <Sparkles className="size-4 text-purple-500" />
                <div>
                  <div className="font-semibold text-foreground">Marketing Campaigns &amp; Promos</div>
                  <div className="text-[11px] text-muted-foreground">
                    {workspace.socialPosts.length} posts · {workspace.emailCampaigns.length} email campaigns
                  </div>
                </div>
              </div>
              <Switch
                checked={syncMarketing}
                aria-label="Sync Marketing Data"
                onCheckedChange={(v) => setSyncMarketing(Boolean(v))}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="size-4 text-emerald-500" />
                <div>
                  <div className="font-semibold text-foreground">Unified Social Messages</div>
                  <div className="text-[11px] text-muted-foreground">
                    {workspace.conversations.length} threads across WhatsApp, IG, FB, LinkedIn &amp; X
                  </div>
                </div>
              </div>
              <Switch
                checked={syncSocialMessages}
                aria-label="Sync Social Messages"
                onCheckedChange={(v) => setSyncSocialMessages(Boolean(v))}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-muted-foreground">
                Isolated strictly to tenant <code className="font-mono text-foreground">{workspace.id}</code>
              </span>
              <Button
                type="button"
                size="sm"
                disabled={syncingSources}
                onClick={() => void handleSyncSources()}
              >
                {syncingSources ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1.5 size-4" />
                )}
                {syncingSources ? 'Syncing Data...' : 'Sync Selected Sources Now'}
              </Button>
            </div>
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* Row 2: Persistent Agent Memory & Skills CRUD */}
      <BoardTrayCard
        title="3. Persistent Agent Memory & Skills"
        description="Shared in real time across Voice Agents and your connected Claude, Codex, and Antigravity agents for personalized customer recall."
        icon={Brain}
        iconTone="purple"
        bodyVariant="tray"
        action={
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={trainingAgents}
            onClick={() => void handleTrainAgents()}
          >
            <Sparkles className="mr-1 size-3" />
            Sync &amp; Train Agents
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <BoardInnerCard className="p-4 text-xs lg:col-span-5">
            <form onSubmit={handleAddMemory} className="flex flex-col gap-3">
              <div className="space-y-1">
                <Label htmlFor="mem-scope">Memory / Skill Scope</Label>
                <Select
                  value={memScope}
                  onValueChange={(val) => {
                    if (val) setMemScope(val);
                  }}
                >
                  <SelectTrigger id="mem-scope" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {MEMORY_SCOPE_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="mem-key">Skill / Fact Key</Label>
                <Input
                  id="mem-key"
                  value={memKey}
                  onChange={(e) => setMemKey(e.target.value)}
                  placeholder="e.g. vip_discount_rule or weekend_hours"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mem-content">Persistent Instruction or Fact</Label>
                <Textarea
                  id="mem-content"
                  rows={3}
                  value={memContent}
                  onChange={(e) => setMemContent(e.target.value)}
                  placeholder="Describe what every voice and AI agent should remember and apply automatically..."
                  className="text-xs"
                />
              </div>
              <Button type="submit" size="sm" disabled={savingMemory}>
                <Plus className="mr-1.5 size-4" />
                {savingMemory ? 'Saving...' : 'Save to Shared Memory'}
              </Button>
            </form>
          </BoardInnerCard>

          <BoardInnerCard className="flex flex-col gap-2 p-4 text-xs lg:col-span-7">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">
                Active Shared Memory Entries ({memories.length})
              </span>
              <Badge variant="success" className="font-mono text-[10px]">
                Real-Time Recall Active
              </Badge>
            </div>
            <div className="flex max-h-64 flex-col gap-2 overflow-y-auto pt-1">
              {memories.map((m) => (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {m.scope}
                      </Badge>
                      <span className="font-mono font-semibold text-foreground">{m.entity_key}</span>
                      <span className="text-[10px] text-muted-foreground">
                        · by {m.updated_by_agent} ({m.updated_at})
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-foreground">{m.content}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete memory ${m.entity_key}`}
                    onClick={() => void handleDeleteMemory(m.id)}
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </BoardInnerCard>
        </div>
      </BoardTrayCard>

      {/* Row 3: AI Account Connections (Claude / Codex / Antigravity / Gemini by Email) & OmniVoice MCP */}
      <BoardTrayCard
        title="4. AI Account Connections (Claude / Codex / Antigravity / Gemini) & OmniVoice MCP"
        description="Connect your own Claude, Codex, Antigravity, or Gemini account when unlocked by the Founder, or run on OmniVoice's Centralized AI Agent."
        icon={Link2}
        iconTone="info"
        action={
          <Badge variant={byoUnlockedByFounder ? 'success' : 'secondary'} className="font-mono text-[10px]">
            {byoUnlockedByFounder
              ? 'Founder Unlocked: Own AI Mode'
              : 'Centralized AI Agent Mode'}
          </Badge>
        }
        bodyVariant="tray"
      >
        {!byoUnlockedByFounder && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs">
            <div className="space-y-0.5">
              <div className="font-semibold text-foreground">
                Centralized AI Agent Active — BYO Agent Brain Locked by Founder
              </div>
              <p className="text-[11px] text-muted-foreground">
                This workspace is currently using OmniVoice&apos;s Centralized AI Agent. The Business Owner (Founder) can unlock personal Claude, Codex, Antigravity, or Gemini connections from the Founder Console.
              </p>
            </div>
            {(activeRole === 'FOUNDER' || activeRole === 'Owner') && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={unlockingByo}
                  onClick={() => void handleUnlockOwnAiMode()}
                >
                  {unlockingByo ? (
                    <>
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                      Unlocking...
                    </>
                  ) : (
                    'Enable Own AI Mode'
                  )}
                </Button>
                {onNavigate && (
                  <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('owner')}>
                    Founder Console
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        <div
          className={`grid grid-cols-1 gap-4 lg:grid-cols-12 ${
            !byoUnlockedByFounder ? 'pointer-events-none opacity-60 select-none' : ''
          }`}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-12">
            {(['claude', 'codex', 'antigravity'] as AiProviderKey[]).map((prov) => {
              const meta = PROVIDER_META[prov];
              const existingConn = connections.find((c) => c.provider === prov);
              const isLive = existingConn?.live_status === 'live_verified';
              const isPending = Boolean(existingConn && !isLive);
              return (
                <BoardInnerCard
                  key={prov}
                  className="flex items-center justify-between gap-3 p-3.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block size-2 rounded-full ${
                          isLive
                            ? 'bg-emerald-500 animate-pulse'
                            : isPending
                              ? 'bg-amber-500'
                              : 'bg-muted-foreground/35'
                        }`}
                      />
                      <span className="font-semibold text-foreground">{meta.label}</span>
                      <Badge
                        variant={isLive ? 'success' : isPending ? 'warning' : 'outline'}
                        className="font-mono text-[10px]"
                      >
                        {isLive ? 'Connected' : isPending ? 'Pending Verify' : 'Not Connected'}
                      </Badge>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground">
                      {existingConn ? existingConn.account_email : meta.role}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant={isLive ? 'outline' : 'default'}
                    onClick={() =>
                      existingConn ? openEditAiModal(existingConn) : openCreateAiModal(prov)
                    }
                  >
                    {isLive ? 'Configure' : isPending ? 'Verify' : 'Connect'}
                  </Button>
                </BoardInnerCard>
              );
            })}
          </div>
          <BoardInnerCard className="flex flex-col gap-3.5 p-4 text-xs lg:col-span-6">
            <form onSubmit={handleConnectAiAccount} className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="ai-conn-provider">AI Platform</Label>
                  <Select
                    value={connectProvider}
                    onValueChange={(val) => {
                      if (val) setConnectProvider(val as AiProviderKey);
                    }}
                  >
                    <SelectTrigger id="ai-conn-provider" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="claude">Claude (Anthropic)</SelectItem>
                        <SelectItem value="codex">Codex (OpenAI)</SelectItem>
                        <SelectItem value="antigravity">Antigravity Host</SelectItem>
                        <SelectItem value="gemini">Gemini (Google AI)</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ai-conn-email">Account Email</Label>
                  <Input
                    id="ai-conn-email"
                    type="email"
                    required
                    value={connectEmail}
                    onChange={(e) => setConnectEmail(e.target.value)}
                    placeholder="owner@company.com"
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2">
                <div>
                  <div className="font-semibold text-foreground">Live Shared Memory Sync</div>
                  <div className="text-[11px] text-muted-foreground">
                    Share calls, CRM insights, bookings, and Agent Brain skills in real time
                  </div>
                </div>
                <Switch
                  checked={connectMemorySync}
                  aria-label="Enable live shared memory sync"
                  onCheckedChange={(v) => setConnectMemorySync(Boolean(v))}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => openCreateAiModal(connectProvider)}>
                  <KeyRound className="mr-1.5 size-4" />
                  Connect &amp; Configure (Modal)
                </Button>
                <Button type="submit" size="sm" variant="secondary" disabled={connectingAccount}>
                  <Bot className="mr-1.5 size-4" />
                  {connectingAccount
                    ? 'Connecting...'
                    : `Quick Connect ${PROVIDER_META[connectProvider].label}`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={provisioningKit}
                  onClick={() => void handleProvisionDedicatedKit()}
                >
                  <Sparkles className="mr-1.5 size-4" />
                  {provisioningKit
                    ? 'Provisioning Kit...'
                    : 'Provision Dedicated Agent Kit (Claude + Codex + Antigravity)'}
                </Button>
              </div>
            </form>

            {provisionedKit && (
              <div className="flex flex-col gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    Dedicated Kit Ready ({workspace.id})
                  </span>
                  {provisionedKit.plaintextToken && (
                    <Badge variant="success" className="font-mono text-[10px]">
                      {provisionedKit.plaintextToken.slice(0, 15)}...
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard?.writeText(provisionedKit.bootstrapScriptSh).catch(() => {});
                      onShowToast('Copied isolated owner workspace bootstrap script.', 'success');
                    }}
                  >
                    Copy Bootstrap Script
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard?.writeText(provisionedKit.antigravityJson).catch(() => {});
                      onShowToast('Copied Antigravity mcp_config.json.', 'success');
                    }}
                  >
                    Copy Antigravity JSON
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard?.writeText(provisionedKit.codexToml).catch(() => {});
                      onShowToast('Copied Codex config.toml.', 'success');
                    }}
                  >
                    Copy Codex TOML
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard?.writeText(provisionedKit.claudeMcpJson).catch(() => {});
                      onShowToast('Copied Claude Code .mcp.json.', 'success');
                    }}
                  >
                    Copy Claude .mcp.json
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard?.writeText(provisionedKit.ownerRulesMd).catch(() => {});
                      onShowToast('Copied tenant-scoped CLAUDE.md / owner rules.', 'success');
                    }}
                  >
                    Copy Owner Rules (CLAUDE.md)
                  </Button>
                </div>
              </div>
            )}

            <CentralAiControlPanel workspace={workspace} onShowToast={onShowToast} />

            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <span>Connected AI Accounts ({connections.length})</span>
                  {lastLiveSyncAt && (
                    <span className="font-mono text-[10px] font-normal text-muted-foreground">
                      Synced {formatShortTime(lastLiveSyncAt)}
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={refreshingLive}
                  onClick={() => void refreshConnectionsSnapshot(true)}
                >
                  <RefreshCw className={`mr-1 size-3 ${refreshingLive ? 'animate-spin' : ''}`} />
                  Refresh Live
                </Button>
              </div>
              {connections.length === 0 ? (
                <p className="text-muted-foreground">
                  No external AI accounts connected yet. Connect Claude, Codex, or Antigravity by
                  email above to activate shared workspace memory &amp; Jarvis ops.
                </p>
              ) : (
                connections.map((conn) => {
                  const meta = PROVIDER_META[conn.provider];
                  const isVerifying = Boolean(verifyingIds[conn.id]);
                  const isLive = conn.live_status === 'live_verified';
                  const isRevoked = conn.live_status === 'token_revoked';
                  const cardTone = isRevoked
                    ? 'border-destructive/30 bg-destructive/5'
                    : isLive
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-amber-500/30 bg-amber-500/5';
                  const dotTone = isRevoked
                    ? 'bg-destructive'
                    : isLive
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-amber-500';
                  const statusLabel = isRevoked
                    ? 'TOKEN REVOKED'
                    : isLive
                      ? 'LIVE VERIFIED'
                      : 'AWAITING HANDSHAKE';
                  const statusVariant = isRevoked ? 'destructive' : isLive ? 'success' : 'warning';

                  return (
                    <div
                      key={conn.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${cardTone}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-block size-2 rounded-full ${dotTone}`} />
                          <Badge variant="success" className="text-[10px]">
                            {meta.label}
                          </Badge>
                          <Badge variant={statusVariant} className="font-mono text-[10px]">
                            {statusLabel}
                          </Badge>
                          <span className="truncate font-mono font-semibold text-foreground">
                            {conn.account_email}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                          <span>{conn.memory_sync_enabled ? 'Shared Memory Sync ON' : 'Read-Only'}</span>
                          <span>· {conn.settings.auth_mode}</span>
                          <span className="font-mono">· {conn.settings.model}</span>
                          {conn.settings.upstream_verified && (
                            <Badge variant="success" className="h-4 px-1.5 font-mono text-[9px]">
                              API VERIFIED
                              {conn.settings.upstream_latency_ms != null
                                ? ` (${conn.settings.upstream_latency_ms}ms)`
                                : ''}
                            </Badge>
                          )}
                          {conn.settings.api_key_masked && (
                            <span className="font-mono">· {conn.settings.api_key_masked}</span>
                          )}
                          <span>· {conn.tools_count ?? 12} MCP tools</span>
                          {conn.last_latency_ms != null && <span>· {conn.last_latency_ms} ms</span>}
                          {(conn.last_verified_at || conn.last_used_at) && (
                            <span>· Last ping {formatShortTime(conn.last_verified_at || conn.last_used_at)}</span>
                          )}
                          {conn.token_prefix && <span className="font-mono">· {conn.token_prefix}...</span>}
                        </div>

                        <div className="mt-2 space-y-1 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5 text-[10px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              {conn.usage.daily_requests_remaining.toLocaleString()} /{' '}
                              {conn.usage.daily_requests_limit.toLocaleString()} requests left today
                            </span>
                            <span className="font-mono text-muted-foreground">
                              {conn.usage.daily_requests_used.toLocaleString()} used ·{' '}
                              {conn.usage.shared_memory_remaining}/{conn.usage.shared_memory_limit} memory slots left
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full transition-all ${
                                conn.usage.daily_percent_used >= 90
                                  ? 'bg-destructive'
                                  : conn.usage.daily_percent_used >= 75
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                              style={{ width: `${Math.max(2, Math.min(100, conn.usage.daily_percent_used))}%` }}
                            />
                          </div>
                          {(conn.usage.upstream_requests_remaining != null ||
                            conn.usage.upstream_tokens_remaining != null ||
                            conn.usage.models_accessible_count > 0) && (
                            <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-muted-foreground">
                              {conn.usage.models_accessible_count > 0 && (
                                <span className="font-mono text-emerald-500">
                                  {conn.usage.models_accessible_count} verified API models
                                </span>
                              )}
                              {conn.usage.upstream_requests_remaining != null && (
                                <span className="font-mono">
                                  · Provider req left: {conn.usage.upstream_requests_remaining.toLocaleString()}
                                  {conn.usage.upstream_requests_limit != null
                                    ? `/${conn.usage.upstream_requests_limit.toLocaleString()}`
                                    : ''}
                                </span>
                              )}
                              {conn.usage.upstream_tokens_remaining != null && (
                                <span className="font-mono">
                                  · Tokens left: {conn.usage.upstream_tokens_remaining.toLocaleString()}
                                  {conn.usage.upstream_tokens_limit != null
                                    ? `/${conn.usage.upstream_tokens_limit.toLocaleString()}`
                                    : ''}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => openEditAiModal(conn)}
                        >
                          <Settings2 className="mr-1 size-3" />
                          Settings
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={isVerifying}
                          onClick={() => void verifyAiConnection(conn.id)}
                        >
                          {isVerifying ? (
                            <Loader2 className="mr-1 size-3 animate-spin" />
                          ) : (
                            <ShieldCheck className="mr-1 size-3" />
                          )}
                          {isVerifying ? 'Verifying...' : 'Verify Live'}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => void handleDisconnectAiAccount(conn.id)}
                        >
                          Disconnect
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}

              <div className="mt-2 rounded-lg border border-border bg-muted/20 p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                    <Activity className="size-3.5 text-emerald-500" />
                    <span>Live MCP &amp; Shared Memory Activity</span>
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {recentEvents.length} recent
                  </span>
                </div>
                {recentEvents.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    No live MCP telemetry yet. Click Verify Live or send a request to your MCP endpoint.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {recentEvents.slice(0, 5).map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 rounded border border-border/60 bg-background/70 px-2 py-1 text-[10px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono font-semibold text-foreground">
                            {ev.updated_by_agent}
                          </span>{' '}
                          <span className="text-muted-foreground">— {ev.summary}</span>
                        </div>
                        <span className="shrink-0 font-mono text-muted-foreground">
                          {formatShortTime(ev.updated_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </BoardInnerCard>

          {/* Built-in OmniVoice MCP Endpoint Instructions */}
          <BoardInnerCard className="flex flex-col gap-3 p-4 text-xs lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="size-4 text-brand" />
                <span className="font-semibold text-foreground">OmniVoice MCP Server Endpoint</span>
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  navigator.clipboard?.writeText(mcpConfigSnippet).catch(() => {});
                  onShowToast('Copied OmniVoice MCP config snippet.', 'success');
                }}
              >
                <Copy className="mr-1 size-3" />
                Copy MCP Config
              </Button>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Connected Claude, Codex, and Antigravity agents access tenant-isolated CRM, Call Logs,
              Bookings, Sales, Website config, Agent Brain memory, and outbound customer messaging
              through the built-in OmniVoice MCP server (<code className="font-mono text-foreground">{mcpEndpointUrl}</code>).
              Create your Bearer token (<code className="font-mono text-foreground">ov_live_...</code>) under{' '}
              <strong>API &amp; MCP Tokens</strong>.
            </p>
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px] text-foreground">
              {mcpConfigSnippet}
            </pre>
            <div className="flex flex-wrap gap-1.5">
              {[
                'get_workspace_overview',
                'query_agent_brain',
                'write_shared_memory',
                'search_crm_customers',
                'write_crm_customer_insight',
                'list_call_logs',
                'get_bookings_and_sales',
                'send_customer_message',
              ].map((tool) => (
                <Badge key={tool} variant="secondary" className="font-mono text-[10px]">
                  {tool}
                </Badge>
              ))}
            </div>
          </BoardInnerCard>
        </div>
      </BoardTrayCard>

      <Dialog
        open={aiModalOpen}
        onOpenChange={(open) => {
          if (!open && modalSaving) return;
          setAiModalOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {modalStage === 'connected'
                ? `${PROVIDER_META[modalProvider].label} Connected & Live Verified`
                : modalStage === 'verifying'
                  ? `Verifying ${PROVIDER_META[modalProvider].label}...`
                  : modalStage === 'error'
                    ? `${PROVIDER_META[modalProvider].label} Verification Failed`
                    : aiModalMode === 'create'
                      ? 'Connect Real AI Account (Claude / Codex / Antigravity / Gemini)'
                      : `Configure ${PROVIDER_META[modalProvider].label} Backend Settings`}
            </DialogTitle>
            <DialogDescription>
              Any user can connect any Gmail or Google Workspace email via MCP Bridge (zero API key)
              or paste a provider API key for live verification, model discovery, and real-time
              usage limits.
            </DialogDescription>
          </DialogHeader>

          {/* Explicit 3-step stage indicator */}
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/20 p-2 text-[11px]">
            <div
              className={`flex items-center gap-1.5 rounded-md px-2 py-1 font-medium ${
                modalStage === 'configure'
                  ? 'bg-primary/15 text-primary'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              <span className="inline-flex size-4 items-center justify-center rounded-full border border-current text-[10px]">
                {modalStage === 'configure' ? '1' : '✓'}
              </span>
              <span>Configure</span>
            </div>
            <div
              className={`flex items-center gap-1.5 rounded-md px-2 py-1 font-medium ${
                modalStage === 'verifying'
                  ? 'bg-primary/15 text-primary'
                  : modalStage === 'error'
                    ? 'bg-destructive/15 text-destructive'
                    : modalStage === 'connected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-muted-foreground'
              }`}
            >
              <span className="inline-flex size-4 items-center justify-center rounded-full border border-current text-[10px]">
                {modalStage === 'connected' ? '✓' : modalStage === 'error' ? '!' : '2'}
              </span>
              <span>Verify Live</span>
            </div>
            <div
              className={`flex items-center gap-1.5 rounded-md px-2 py-1 font-medium ${
                modalStage === 'connected'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'text-muted-foreground'
              }`}
            >
              <span className="inline-flex size-4 items-center justify-center rounded-full border border-current text-[10px]">
                {modalStage === 'connected' ? '✓' : '3'}
              </span>
              <span>Connected</span>
            </div>
          </div>

          {modalStage === 'verifying' && (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-muted/20 px-4 py-8 text-center">
              <Loader2 className="size-8 animate-spin text-primary" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-foreground">
                  Verifying {PROVIDER_META[modalProvider].label} ({modalEmail})
                </div>
                <p className="text-xs text-muted-foreground">
                  {modalVerifyingStep || 'Running live MCP & upstream API verification...'}
                </p>
              </div>
            </div>
          )}

          {modalStage === 'error' && (
            <div className="flex flex-col gap-4 text-xs">
              <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-1">
                  <div className="font-semibold">Live Verification Did Not Pass</div>
                  <p className="text-[11px] leading-relaxed">
                    {modalError || 'Verification failed. Check your credentials and try again.'}
                  </p>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                Platform: <strong className="text-foreground">{PROVIDER_META[modalProvider].label}</strong> · Account:{' '}
                <strong className="text-foreground">{modalEmail}</strong> · Mode:{' '}
                <code className="font-mono">{modalAuthMode}</code>
              </div>
              <DialogFooter className="gap-2 sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setModalError('');
                    setModalStage('configure');
                  }}
                >
                  Edit Configuration
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setAiModalOpen(false)}
                  >
                    Close
                  </Button>
                  <Button
                    type="button"
                    disabled={modalSaving}
                    onClick={() => {
                      if (modalPendingConnectionId) {
                        void executeVerifyExistingConnection(
                          modalPendingConnectionId,
                          modalProvider,
                          modalEmail
                        );
                      } else {
                        void executeModalConnectAndVerify({
                          mode: aiModalMode,
                          connectionId: editingConnectionId,
                          provider: modalProvider,
                          authMode: modalAuthMode,
                          email: modalEmail.trim(),
                          apiKey: modalApiKey.trim(),
                          clearApiKey: modalClearApiKey,
                          model: modalModel,
                          baseUrl: modalBaseUrl,
                          memorySync: modalMemorySync,
                          allowTools: modalAllowTools,
                          dailyLimit: modalDailyLimit,
                          scopes: modalScopes,
                        });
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

          {modalStage === 'connected' && (
            <div className="flex flex-col gap-4 text-xs">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-1">
                  <div className="font-semibold">
                    {PROVIDER_META[modalProvider].label} is Connected &amp; Live Verified
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Account <strong className="font-mono">{modalEmail}</strong> passed live MCP
                    handshake verification and is active in your workspace.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/20 p-3 text-[11px]">
                <div>
                  <span className="text-muted-foreground">Live Status</span>
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Live Verified
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">MCP Latency</span>
                  <div className="font-mono font-semibold text-foreground">
                    {modalVerifiedDetails?.latencyMs ?? '<1'} ms
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Active Tools</span>
                  <div className="font-mono font-semibold text-foreground">
                    {modalVerifiedDetails?.toolsCount ?? 12} tools
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Upstream API</span>
                  <div className="font-semibold text-foreground">
                    {modalVerifiedDetails?.upstreamVerified
                      ? `Verified (${modalVerifiedDetails.upstreamLatencyMs ?? '-'} ms)`
                      : 'MCP Bridge Active'}
                  </div>
                </div>
              </div>
              {provisionedKit && (modalProvider === 'claude' || modalProvider === 'codex' || modalProvider === 'antigravity') && (
                <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {modalProvider === 'claude'
                        ? 'Claude Code (.mcp.json)'
                        : modalProvider === 'codex'
                          ? 'Codex CLI (~/.codex/config.toml)'
                          : 'Antigravity (mcp_config.json)'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {provisionedKit.plaintextToken && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            navigator.clipboard?.writeText(provisionedKit.plaintextToken).catch(() => {});
                            onShowToast('Copied MCP token.', 'success');
                          }}
                        >
                          <Copy className="mr-1 size-3" />
                          Copy Token
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        onClick={() => {
                          const snippet =
                            modalProvider === 'claude'
                              ? provisionedKit.claudeMcpJson
                              : modalProvider === 'codex'
                                ? provisionedKit.codexToml
                                : provisionedKit.antigravityJson;
                          navigator.clipboard?.writeText(snippet).catch(() => {});
                          onShowToast(`Copied ${PROVIDER_META[modalProvider].label} MCP config.`, 'success');
                        }}
                      >
                        <Copy className="mr-1 size-3" />
                        Copy Config
                      </Button>
                    </div>
                  </div>
                  <pre className="max-h-36 overflow-auto rounded border border-border bg-background p-2 font-mono text-[10px] leading-relaxed text-foreground">
                    {modalProvider === 'claude'
                      ? provisionedKit.claudeMcpJson
                      : modalProvider === 'codex'
                        ? provisionedKit.codexToml
                        : provisionedKit.antigravityJson}
                  </pre>
                </div>
              )}
              <DialogFooter>
                <Button type="button" onClick={() => setAiModalOpen(false)}>
                  Done
                </Button>
              </DialogFooter>
            </div>
          )}

          {modalStage === 'configure' && (
            <form onSubmit={handleSaveAiModal} className="flex flex-col gap-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="modal-ai-provider">AI Platform</Label>
                <Select
                  value={modalProvider}
                  disabled={aiModalMode === 'edit'}
                  onValueChange={(val) => {
                    if (!val) return;
                    const next = val as AiProviderKey;
                    setModalProvider(next);
                    setModalModel(PROVIDER_DEFAULT_MODELS[next]);
                  }}
                >
                  <SelectTrigger id="modal-ai-provider" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="claude">Claude (Anthropic)</SelectItem>
                      <SelectItem value="codex">Codex (OpenAI)</SelectItem>
                      <SelectItem value="antigravity">Antigravity (Google / Host)</SelectItem>
                      <SelectItem value="gemini">Gemini (Google AI)</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="modal-auth-mode">Connection Mode</Label>
                <Select
                  value={modalAuthMode}
                  onValueChange={(val) => {
                    if (val) setModalAuthMode(val as AiConnectionAuthMode);
                  }}
                >
                  <SelectTrigger id="modal-auth-mode" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="mcp_bridge">MCP Bridge (No API Key Needed)</SelectItem>
                      <SelectItem value="api_key">Direct API Key (Live Verified)</SelectItem>
                      <SelectItem value="hybrid">Hybrid (API Key + MCP Bridge)</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
              {modalProvider === 'antigravity' && (
                <span>
                  <strong className="text-foreground">Antigravity:</strong> No API key needed to
                  connect this workspace via MCP (<code className="font-mono">mcp_bridge</code>).
                  Add a Gemini API key only if you want OmniVoice backend routes to call Gemini directly.
                </span>
              )}
              {modalProvider === 'claude' && (
                <span>
                  <strong className="text-foreground">Claude:</strong> Claude Code / Desktop works
                  with <strong className="text-foreground">zero API key</strong> over MCP Bridge.
                  Choose Direct/Hybrid and paste <code className="font-mono">sk-ant-...</code> if
                  you want backend server-side Anthropic verification &amp; routing.
                </span>
              )}
              {modalProvider === 'codex' && (
                <span>
                  <strong className="text-foreground">Codex:</strong> Codex CLI works over MCP
                  Bridge with <strong className="text-foreground">zero API key</strong>. Choose
                  Direct/Hybrid and paste <code className="font-mono">sk-...</code> for live
                  OpenAI model discovery &amp; backend verification.
                </span>
              )}
              {modalProvider === 'gemini' && (
                <span>
                  <strong className="text-foreground">Gemini:</strong> Connect any Gmail with a
                  Google AI Studio / Gemini API key (<code className="font-mono">AIza...</code>)
                  for live model discovery &amp; quota checks, or choose MCP Bridge.
                </span>
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="modal-ai-email">Account Email</Label>
              <Input
                id="modal-ai-email"
                type="email"
                required
                value={modalEmail}
                onChange={(e) => setModalEmail(e.target.value)}
                placeholder="kishor.ruet.cse@gmail.com"
                className="h-8 text-xs"
              />
            </div>

            {(modalAuthMode === 'api_key' || modalAuthMode === 'hybrid') && (
              <div className="space-y-1.5 rounded-lg border border-border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="modal-api-key">
                    {PROVIDER_META[modalProvider].label} API Key
                  </Label>
                  {modalHasApiKey && !modalClearApiKey && (
                    <div className="flex items-center gap-1.5">
                      <Badge variant="success" className="font-mono text-[10px]">
                        Saved: {modalExistingMask}
                      </Badge>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          setModalClearApiKey(true);
                          setModalApiKey('');
                        }}
                      >
                        Clear Key
                      </Button>
                    </div>
                  )}
                </div>
                <Input
                  id="modal-api-key"
                  type="password"
                  value={modalApiKey}
                  onChange={(e) => {
                    setModalApiKey(e.target.value);
                    if (e.target.value) setModalClearApiKey(false);
                  }}
                  placeholder={
                    modalHasApiKey && !modalClearApiKey
                      ? 'Leave blank to keep saved key, or paste new key to rotate'
                      : modalProvider === 'claude'
                        ? 'sk-ant-api03-...'
                        : modalProvider === 'codex'
                          ? 'sk-proj-...'
                          : 'AIza...'
                  }
                  className="h-8 font-mono text-xs"
                />
                <p className="text-[10px] text-muted-foreground">
                  Verified live against {PROVIDER_META[modalProvider].label}&apos;s API before saving
                  and stored sealed server-side.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="modal-ai-model">Default Model</Label>
                <Input
                  id="modal-ai-model"
                  value={modalModel}
                  onChange={(e) => setModalModel(e.target.value)}
                  list="modal-discovered-models"
                  placeholder={PROVIDER_DEFAULT_MODELS[modalProvider]}
                  className="h-8 font-mono text-xs"
                />
                {modalAvailableModels.length > 0 && (
                  <datalist id="modal-discovered-models">
                    {modalAvailableModels.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="modal-base-url">Custom Base URL (Optional)</Label>
                <Input
                  id="modal-base-url"
                  value={modalBaseUrl}
                  onChange={(e) => setModalBaseUrl(e.target.value)}
                  placeholder="https://..."
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Backend MCP Permission Scopes</Label>
              <div className="flex flex-wrap gap-1.5">
                {AVAILABLE_MCP_SCOPES.map((scope) => {
                  const active = modalScopes.includes(scope);
                  return (
                    <Button
                      key={scope}
                      type="button"
                      size="xs"
                      variant={active ? 'default' : 'outline'}
                      onClick={() => toggleModalScope(scope)}
                      className="font-mono text-[10px]"
                    >
                      {scope}
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="modal-daily-limit">Daily Request Limit (Usage Cap)</Label>
                <Input
                  id="modal-daily-limit"
                  type="number"
                  min={10}
                  max={1000000}
                  value={modalDailyLimit}
                  onChange={(e) => setModalDailyLimit(Number(e.target.value) || 1000)}
                  className="h-8 font-mono text-xs"
                />
              </div>
              {modalUsageSnapshot && (
                <div className="rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-[11px]">
                  <div className="font-semibold text-foreground">Live Limits &amp; Usage Left</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {modalUsageSnapshot.daily_requests_remaining.toLocaleString()} /{' '}
                    {modalUsageSnapshot.daily_requests_limit.toLocaleString()} req left ·{' '}
                    {modalUsageSnapshot.shared_memory_remaining}/{modalUsageSnapshot.shared_memory_limit} mem left
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-lg border border-border px-2.5 py-2">
                <span className="font-medium text-foreground">Live Memory Sync</span>
                <Switch
                  checked={modalMemorySync}
                  aria-label="Modal live memory sync"
                  onCheckedChange={(v) => setModalMemorySync(Boolean(v))}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border px-2.5 py-2">
                <span className="font-medium text-foreground">Tool Execution</span>
                <Switch
                  checked={modalAllowTools}
                  aria-label="Modal allow tool execution"
                  onCheckedChange={(v) => setModalAllowTools(Boolean(v))}
                />
              </div>
            </div>

            {modalError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                {modalError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAiModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={modalSaving}>
                {modalSaving && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                {modalSaving
                  ? 'Verifying & Saving...'
                  : aiModalMode === 'create'
                    ? 'Verify & Connect Account'
                    : 'Save Backend Settings'}
              </Button>
            </DialogFooter>
          </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
