import { getWorkspaceAuthHeaders } from '../data/apiClient';

export interface AppConnectionRecord {
  key: string;
  name: string;
  category: 'developer' | 'social';
  description: string;
  auth_type: string;
  placeholder_handle: string;
  oauth_hint: string;
  status: string;
  connected: boolean;
  handle: string;
  account_name: string;
  credential_hint: string;
  scopes: string[];
  config: Record<string, unknown>;
  connected_at: string;
  updated_at: string;
  oauth_supported?: boolean;
  oauth_configured?: boolean;
  oauth_mode?: 'live' | 'sandbox' | 'manual';
  oauth_start_endpoint?: string;
  oauth_redirect_uri?: string;
  required_env_vars?: string[];
  composio_supported?: boolean;
  composio_toolkit?: string;
  unilogin_supported?: boolean;
}

export interface WalletConnectionRecord {
  rail: 'metamask' | 'solana';
  name: string;
  description: string;
  connected: boolean;
  status: string;
  address: string;
  network: string;
  label: string;
  default_network: string;
  supported_networks: string[];
  placeholder_address: string;
  receiving_env_var: string;
  receiving_configured: boolean;
  connected_at: string;
  updated_at: string;
}

export interface SocialOAuthStartResponse {
  status: string;
  provider: string;
  display_name?: string;
  tenant_id: string;
  oauth_url: string;
  state?: string;
  redirect_uri?: string;
  scopes?: string;
  mode?: 'live' | 'sandbox' | 'manual';
  oauth_configured?: boolean;
  required_env_vars?: string[];
  message?: string;
  popup?: boolean;
}

export interface ModelAccountQuotaLabels {
  primary_weekly: string;
  primary_short: string;
  shared_weekly: string;
  shared_short: string;
}

export interface ModelAccountRecord {
  id: string;
  tenant_id: string;
  provider: string;
  provider_name: string;
  badge: string;
  account_email: string;
  label: string;
  model_id: string;
  auth_mode: string;
  base_url: string;
  credential_hint: string;
  has_api_key: boolean;
  is_active: boolean;
  is_centralized: boolean;
  weekly_remaining_pct: number;
  five_hour_remaining_pct: number;
  shared_weekly_remaining_pct: number;
  shared_five_hour_remaining_pct: number;
  quota_labels: ModelAccountQuotaLabels;
  reset_label: string;
  requests_count: number;
  tokens_used: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface ModelProviderCatalogItem {
  provider: string;
  name: string;
  badge: string;
  description: string;
  default_model: string;
  models: string[];
  supports_byom: boolean;
  primary_quota_label: string;
  short_quota_label: string;
  shared_weekly_label: string;
  shared_short_label: string;
}

export interface ConnectionsHubPayload {
  status: string;
  tenant_id: string;
  execution_mode: 'centralized' | 'byom';
  google_oauth_configured?: boolean;
  composio_configured?: boolean;
  unipile_configured?: boolean;
  openrouter_oauth_supported?: boolean;
  active_model_account: ModelAccountRecord | null;
  model_accounts: ModelAccountRecord[];
  developer_connections: AppConnectionRecord[];
  social_connections: AppConnectionRecord[];
  wallet_connections?: WalletConnectionRecord[];
  provider_catalog: ModelProviderCatalogItem[];
  summary: {
    connected_apps: number;
    total_apps: number;
    connected_social: number;
    total_social: number;
    connected_wallets?: number;
    total_wallets?: number;
    github_connected: boolean;
    model_accounts_count: number;
    byom_accounts_count: number;
    active_mode: 'centralized' | 'byom';
  };
}

export interface AssistantAgentDescriptor {
  id: string;
  name: string;
  role: string;
  description: string;
  required_apps: string[];
  always_on: boolean;
  linked_connections: string[];
  ready: boolean;
}

export interface AssistantStepEvent {
  agent_id: string;
  agent_name: string;
  status: string;
  detail: string;
  connections_used: string[];
}

export interface AssistantMessageRecord {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  model_account_id: string;
  model_label: string;
  provider: string;
  agents_used: string[];
  steps: AssistantStepEvent[];
  tokens_used: number;
  created_at: string;
}

export interface AssistantStatePayload {
  status: string;
  tenant_id: string;
  execution_mode: 'centralized' | 'byom';
  active_model_account: ModelAccountRecord | null;
  model_accounts: ModelAccountRecord[];
  connected_apps: AppConnectionRecord[];
  all_apps_count: number;
  agents: AssistantAgentDescriptor[];
  messages: AssistantMessageRecord[];
  persistent_memory_count?: number;
  central_pool_enabled?: boolean;
}

async function apiJson<T>(path: string, tenantId: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...getWorkspaceAuthHeaders(tenantId, true),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.detail === 'string'
        ? data.detail
        : typeof data?.message === 'string'
          ? data.message
          : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export async function fetchConnectionsHub(tenantId: string): Promise<ConnectionsHubPayload> {
  return apiJson<ConnectionsHubPayload>('/api/workspace/connections/hub', tenantId);
}

export async function connectWorkspaceApp(
  tenantId: string,
  appKey: string,
  payload: {
    handle?: string;
    account_name?: string;
    access_token?: string;
    scopes?: string[];
    metadata?: Record<string, unknown>;
  }
): Promise<{ status: string; message: string; hub: ConnectionsHubPayload }> {
  return apiJson(`/api/workspace/connections/apps/${encodeURIComponent(appKey)}/connect`, tenantId, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function disconnectWorkspaceApp(
  tenantId: string,
  appKey: string
): Promise<{ status: string; message: string; hub: ConnectionsHubPayload }> {
  return apiJson(`/api/workspace/connections/apps/${encodeURIComponent(appKey)}/disconnect`, tenantId, {
    method: 'POST',
  });
}

export async function testWorkspaceApp(
  tenantId: string,
  appKey: string
): Promise<{ status: string; latency_ms: number; detail: string }> {
  return apiJson(`/api/workspace/connections/apps/${encodeURIComponent(appKey)}/test`, tenantId, {
    method: 'POST',
  });
}

export async function startSocialOAuth(
  tenantId: string,
  provider: string,
  popup = true
): Promise<SocialOAuthStartResponse> {
  return apiJson(`/api/oauth/${encodeURIComponent(provider)}/start`, tenantId, {
    method: 'POST',
    body: JSON.stringify({ tenant_id: tenantId, popup }),
  });
}

export async function completeSocialOAuthCallback(
  tenantId: string,
  provider: string,
  code: string,
  state: string
): Promise<{ status: string; connection: Record<string, unknown> }> {
  return apiJson(`/api/oauth/${encodeURIComponent(provider)}/callback`, tenantId, {
    method: 'POST',
    body: JSON.stringify({ code, state }),
  });
}

export async function startWorkspaceAppOAuth(
  tenantId: string,
  appKey: string
): Promise<SocialOAuthStartResponse> {
  return apiJson(
    `/api/workspace/connections/apps/${encodeURIComponent(appKey)}/oauth/start`,
    tenantId
  );
}

export async function connectWorkspaceWallet(
  tenantId: string,
  rail: 'metamask' | 'solana',
  payload: { address: string; network?: string; label?: string }
): Promise<{ status: string; message: string; hub: ConnectionsHubPayload }> {
  return apiJson(`/api/workspace/connections/wallets/${encodeURIComponent(rail)}/connect`, tenantId, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function disconnectWorkspaceWallet(
  tenantId: string,
  rail: 'metamask' | 'solana'
): Promise<{ status: string; message: string; hub: ConnectionsHubPayload }> {
  return apiJson(`/api/workspace/connections/wallets/${encodeURIComponent(rail)}/disconnect`, tenantId, {
    method: 'POST',
  });
}

export async function connectModelAccount(
  tenantId: string,
  payload: {
    provider: string;
    account_email: string;
    label?: string;
    model_id?: string;
    auth_mode?: 'oauth' | 'api_key';
    api_key?: string;
    base_url?: string;
    set_active?: boolean;
  }
): Promise<{ status: string; account_id: string; message: string; hub: ConnectionsHubPayload }> {
  return apiJson('/api/workspace/connections/models', tenantId, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function activateModelAccount(
  tenantId: string,
  accountId: string
): Promise<{ status: string; message: string; hub: ConnectionsHubPayload }> {
  return apiJson(`/api/workspace/connections/models/${encodeURIComponent(accountId)}/activate`, tenantId, {
    method: 'POST',
  });
}

export async function switchExecutionMode(
  tenantId: string,
  mode: 'centralized' | 'byom'
): Promise<{ status: string; mode: string; active_model_account_id: string; hub: ConnectionsHubPayload }> {
  return apiJson('/api/workspace/connections/mode', tenantId, {
    method: 'POST',
    body: JSON.stringify({ mode }),
  });
}

export async function updateModelAccount(
  tenantId: string,
  accountId: string,
  payload: {
    label?: string;
    model_id?: string;
    api_key?: string;
    base_url?: string;
    weekly_remaining_pct?: number;
    five_hour_remaining_pct?: number;
    reset_label?: string;
  }
): Promise<{ status: string; hub: ConnectionsHubPayload }> {
  return apiJson(`/api/workspace/connections/models/${encodeURIComponent(accountId)}`, tenantId, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export interface ModelAccountTestResult {
  status: string;
  account_id: string;
  account_email: string;
  model_id: string;
  provider: string;
  live_verified: boolean;
  latency_ms: number;
  tokens_used: number;
  reply_preview: string;
  hint: string;
  active_model_account: ModelAccountRecord;
  hub: ConnectionsHubPayload;
}

export async function testModelAccount(
  tenantId: string,
  accountId: string
): Promise<ModelAccountTestResult> {
  return apiJson<ModelAccountTestResult>(
    `/api/workspace/connections/models/${encodeURIComponent(accountId)}/test`,
    tenantId,
    { method: 'POST' }
  );
}

export async function startGoogleAntigravityOAuth(
  tenantId: string,
  modelId = 'gemini-4-neon'
): Promise<{ status: string; oauth_configured: boolean; oauth_url: string; message?: string }> {
  return apiJson(
    `/api/workspace/connections/google/oauth/start?model_id=${encodeURIComponent(modelId)}`,
    tenantId
  );
}

export async function startComposioConnect(
  tenantId: string,
  appKey: string
): Promise<SocialOAuthStartResponse & { via?: string; toolkit?: string; connected_account_id?: string }> {
  return apiJson('/api/workspace/connections/composio/connect', tenantId, {
    method: 'POST',
    body: JSON.stringify({ app_key: appKey }),
  });
}

export async function syncComposioAccounts(
  tenantId: string
): Promise<{ status: string; synced: number; hub: ConnectionsHubPayload }> {
  return apiJson('/api/workspace/connections/composio/sync', tenantId, {
    method: 'POST',
  });
}

export async function syncLocalAiBridge(
  tenantId: string,
  payload: {
    bridge_url: string;
    bridge_token: string;
    account_email: string;
    providers?: string[];
    set_active_provider?: string;
  }
): Promise<{
  status: string;
  bridge_verified: boolean;
  bridge_latency_ms: number;
  bridge_base_url: string;
  detected_providers: string[];
  synced_accounts: Array<{ account_id: string; provider: string; name: string; model_id: string }>;
  message: string;
  hub: ConnectionsHubPayload;
}> {
  return apiJson('/api/workspace/connections/models/bridge/sync', tenantId, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function startOpenRouterOAuth(
  tenantId: string,
  modelId = 'openrouter/auto'
): Promise<{ status: string; oauth_configured: boolean; provider: string; model_id: string; oauth_url: string; popup?: boolean }> {
  return apiJson(
    `/api/workspace/connections/openrouter/oauth/start?model_id=${encodeURIComponent(modelId)}`,
    tenantId
  );
}

export async function startLinkedInUniLogin(
  tenantId: string
): Promise<SocialOAuthStartResponse & { via?: string; unipile_configured?: boolean }> {
  return apiJson('/api/workspace/connections/linkedin/unilogin/start', tenantId, {
    method: 'POST',
  });
}

export async function deleteModelAccount(
  tenantId: string,
  accountId: string
): Promise<{ status: string; hub: ConnectionsHubPayload }> {
  return apiJson(`/api/workspace/connections/models/${encodeURIComponent(accountId)}`, tenantId, {
    method: 'DELETE',
  });
}

export async function fetchAssistantState(
  tenantId: string,
  sessionId = 'default'
): Promise<AssistantStatePayload> {
  return apiJson<AssistantStatePayload>(
    `/api/workspace/assistant/state?session_id=${encodeURIComponent(sessionId)}`,
    tenantId
  );
}

export async function clearAssistantHistory(tenantId: string, sessionId = 'default'): Promise<void> {
  await apiJson(
    `/api/workspace/assistant/history?session_id=${encodeURIComponent(sessionId)}`,
    tenantId,
    { method: 'DELETE' }
  );
}

export async function streamAssistantChat(
  tenantId: string,
  payload: {
    message: string;
    session_id?: string;
    model_account_id?: string;
    agent_ids: string[];
  },
  callbacks: {
    onAgentStep?: (step: AssistantStepEvent) => void;
    onToken?: (delta: string) => void;
    onUsage?: (data: { active_model_account: ModelAccountRecord; tokens_used: number }) => void;
    onDone?: (data: {
      message: AssistantMessageRecord;
      active_model_account: ModelAccountRecord;
      persistent_memory_count?: number;
      memory_saved?: { id: string; content: string } | null;
    }) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch('/api/workspace/assistant/stream', {
    method: 'POST',
    headers: getWorkspaceAuthHeaders(tenantId, true),
    body: JSON.stringify({
      message: payload.message,
      session_id: payload.session_id || 'default',
      model_account_id: payload.model_account_id,
      agent_ids: payload.agent_ids,
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err?.detail === 'string' ? err.detail : `Stream failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    let dataStr = '';
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataStr += line.slice(5).trim();
      }
    }
    if (!dataStr) return;
    try {
      const parsed = JSON.parse(dataStr);
      if (eventName === 'agent_step') callbacks.onAgentStep?.(parsed);
      else if (eventName === 'token') callbacks.onToken?.(String(parsed.delta ?? ''));
      else if (eventName === 'usage') callbacks.onUsage?.(parsed);
      else if (eventName === 'done') callbacks.onDone?.(parsed);
    } catch {
      // Ignore malformed SSE frames
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIndex = buffer.indexOf('\n\n');
    while (sepIndex !== -1) {
      const block = buffer.slice(0, sepIndex).trim();
      buffer = buffer.slice(sepIndex + 2);
      if (block) dispatchBlock(block);
      sepIndex = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) {
    dispatchBlock(buffer.trim());
  }
}
