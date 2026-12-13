import type {
  AgentMarketplaceCatalogResponse,
  AgentMarketplaceMeta,
  AIAgent,
  CallLogRecord,
  CallOutcome,
  CallStatus,
  DomainSearchResult,
  FeedbackRecord,
  MarketplaceAgentTemplate,
  ProvisioningDomainOrder,
  ProvisioningPaymentMethod,
  ProvisioningState,
  ProvisioningTelnyxNumber,
  ProvisioningVoiceSquad,
  ProvisioningWebsite,
  ProvisioningWebsiteService,
  VapiSquadConfig,
  WorkspaceProject,
  WebsiteAiSuggestion,
  ProjectAiProvider,
  Sentiment,
  SquadAgentDraft,
  TelnyxAvailableNumber,
} from '../types/workspace';

export type SocialProvider = 'facebook' | 'instagram' | 'whatsapp' | 'linkedin' | 'x';

export interface SocialConnectionStatus {
  provider: SocialProvider;
  label: string;
  connected: boolean;
  accountName?: string;
  handle?: string;
  connectedAt?: string;
  scopes: string[];
}

export interface CustomerAppointment {
  id: string;
  token: string;
  customerName: string;
  phone: string;
  email: string;
  service: string;
  stylist: string;
  dateLabel: string;
  timeSlot: string;
  status: 'Confirmed' | 'Rescheduled' | 'Cancelled';
  channel: string;
  notes?: string;
}

export type PlanTier = 'free' | 'standard' | 'advanced' | 'premium';
export type PaidPlanTier = 'standard' | 'advanced' | 'premium';

export const TIER_MAX_ORGANIZATIONS: Record<PlanTier, number> = {
  free: 3,
  standard: 3,
  advanced: 10,
  premium: 30,
};

export interface SavedBillingPaymentMethod {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  billing_email?: string;
  cardholder_name?: string;
  is_default?: boolean;
}

export interface PlanTierDetail {
  tier: PaidPlanTier;
  name: string;
  shortName: string;
  price: string;
  monthlyCents: number;
  annualMonthlyPrice: string;
  annualMonthlyCents: number;
  annualSavePerMonth: string;
  overagePerMin: string;
  overageCentsPerMin: number;
  phoneNumbers: number;
  concurrentCalls: number;
  featured?: boolean;
  apiLimit: number;
  voiceLimit: number;
  maxOrganizations: number;
  tagline: string;
  badge?: string;
  facilities: string[];
  unlockedModules: { label: string; section: 'agents' | 'numbers' | 'crm' | 'team' | 'marketing' | 'jira-kanban' | 'exec-assistant' | 'agent-brain' | 'enterprise-suite' }[];
}

export const PAID_PLAN_TIERS: PlanTierDetail[] = [
  {
    tier: 'standard',
    name: 'Standard',
    shortName: 'Standard',
    price: '$29/mo',
    monthlyCents: 2900,
    annualMonthlyPrice: '$24/mo',
    annualMonthlyCents: 2400,
    annualSavePerMonth: 'Save $5/mo',
    overagePerMin: '$0.40/min overage',
    overageCentsPerMin: 40,
    phoneNumbers: 1,
    concurrentCalls: 2,
    apiLimit: 25000,
    voiceLimit: 75,
    maxOrganizations: 3,
    tagline: 'For solo practitioners',
    facilities: [
      '75 min by phone/month',
      '1 phone number',
      'Up to 2 calls at once',
      'Up to 3 organizations',
      'Zapier, Webhook, and MCP integrations',
    ],
    unlockedModules: [
      { label: 'AI Agents', section: 'agents' },
      { label: 'Phone Numbers', section: 'numbers' },
      { label: 'Customer CRM', section: 'crm' },
    ],
  },
  {
    tier: 'advanced',
    name: 'Advanced',
    shortName: 'Advanced',
    price: '$79/mo',
    monthlyCents: 7900,
    annualMonthlyPrice: '$66/mo',
    annualMonthlyCents: 6600,
    annualSavePerMonth: 'Save $13/mo',
    overagePerMin: '$0.32/min overage',
    overageCentsPerMin: 32,
    phoneNumbers: 3,
    concurrentCalls: 3,
    featured: true,
    apiLimit: 100000,
    voiceLimit: 275,
    maxOrganizations: 10,
    tagline: 'For growing businesses',
    badge: 'Most Popular',
    facilities: [
      '275 min by phone/month',
      '3 phone numbers',
      'Up to 3 calls at once',
      'Up to 10 organizations & locations',
      'Zapier, Webhook, and MCP integrations',
      'Priority support',
    ],
    unlockedModules: [
      { label: 'Team Management', section: 'team' },
      { label: 'Marketing Hub', section: 'marketing' },
      { label: 'Jira Kanban', section: 'jira-kanban' },
      { label: 'AI Exec Assistant', section: 'exec-assistant' },
    ],
  },
  {
    tier: 'premium',
    name: 'Premium',
    shortName: 'Premium',
    price: '$199/mo',
    monthlyCents: 19900,
    annualMonthlyPrice: '$166/mo',
    annualMonthlyCents: 16600,
    annualSavePerMonth: 'Save $33/mo',
    overagePerMin: '$0.22/min overage',
    overageCentsPerMin: 22,
    phoneNumbers: 5,
    concurrentCalls: 10,
    apiLimit: 250000,
    voiceLimit: 1000,
    maxOrganizations: 30,
    tagline: 'For busy offices',
    badge: 'Best Rate',
    facilities: [
      '1,000 min by phone/month',
      '5 phone numbers',
      'Up to 10 calls at once',
      'Up to 30 organizations & locations',
      'Zapier, Webhook, and MCP integrations',
      'Priority support',
    ],
    unlockedModules: [
      { label: 'Agent Brain', section: 'agent-brain' },
      { label: 'Enterprise Suite', section: 'enterprise-suite' },
      { label: 'Team Management', section: 'team' },
      { label: 'AI Exec Assistant', section: 'exec-assistant' },
    ],
  },
];

export function formatPlanDisplayMeta(
  tier: PlanTier,
  isTrialActive = false
): {
  planName: string;
  planPrice: string;
  apiUsageLimit: number;
  voiceMinutesLimit: number;
  subscriptionStatus: 'Free' | 'Trial' | 'Active';
} {
  if (isTrialActive) {
    return {
      planName: 'Premium Tier (10-Min Free Trial)',
      planPrice: '$0 (10-Min Trial)',
      apiUsageLimit: 250000,
      voiceMinutesLimit: 1000,
      subscriptionStatus: 'Trial',
    };
  }
  if (tier === 'premium') {
    return {
      planName: 'Premium Plan',
      planPrice: '$166/mo (Annual)',
      apiUsageLimit: 250000,
      voiceMinutesLimit: 1000,
      subscriptionStatus: 'Active',
    };
  }
  if (tier === 'advanced') {
    return {
      planName: 'Advanced Plan',
      planPrice: '$66/mo (Annual)',
      apiUsageLimit: 100000,
      voiceMinutesLimit: 275,
      subscriptionStatus: 'Active',
    };
  }
  if (tier === 'standard') {
    return {
      planName: 'Standard Plan',
      planPrice: '$24/mo (Annual)',
      apiUsageLimit: 25000,
      voiceMinutesLimit: 75,
      subscriptionStatus: 'Active',
    };
  }
  return {
    planName: 'Free Tier',
    planPrice: '$0 / mo',
    apiUsageLimit: 500,
    voiceMinutesLimit: 15,
    subscriptionStatus: 'Free',
  };
}

export type PlatformFeatureKey =
  | 'jira'
  | 'team_invites'
  | 'photoshop_helper'
  | 'video_editor'
  | 'crm'
  | 'post_scheduling'
  | 'ai_exec_assistant';

export interface VoiceTopupBreakdown {
  grossCents: number;
  commissionCents: number;
  netVoiceCreditsCents: number;
  /** @deprecated use netVoiceCreditsCents */
  netVapiCreditsCents: number;
  commissionRatePct: number;
}

export type VapiTopupBreakdown = VoiceTopupBreakdown;

export interface PaymentLinkSetup {
  clickhouseEnabled: boolean;
  clickhouseDsnMasked: string;
  paymentProvider: 'stripe' | 'clickhouse_pay' | 'custom_link';
  paymentLinkUrl: string;
  webhookSecretConfigured: boolean;
}

export interface PlatformBillingSummary {
  tenantId: string;
  tier: PlanTier;
  subscriptionStatus: 'Free' | 'Trial' | 'Active';
  isTrialActive: boolean;
  trialPlanTier: string;
  trialExpiresAt: string;
  trialRemainingSeconds: number;
  trialExpired: boolean;
  referenceCode: string;
  requestedTier: PaidPlanTier | '';
  paymentCompletedAt: string;
  lastPromoCode: string;
  lastDiscountCents: number;
  hasPaymentMethod: boolean;
  paymentMethod: SavedBillingPaymentMethod | null;
  voiceBalanceCents: number;
  /** @deprecated use voiceBalanceCents */
  vapiBalanceCents: number;
  totalGrossTopupCents: number;
  totalCommissionCents: number;
  entitledFeatures: Record<PlatformFeatureKey, boolean>;
  paymentSetup: PaymentLinkSetup;
}

export interface ExecAssistantResponse {
  query: string;
  summary: string;
  metrics: { label: string; value: string }[];
  recommendedAction?: string;
}

export interface ApiResult<T> {
  data: T;
  source: 'live' | 'mock';
}

const API_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL) ||
  '';

export function scrubVendorLabel(text: unknown, fallback = ''): string {
  const raw = typeof text === 'string' ? text : String(text ?? fallback);
  return raw
    .replace(/\bTelnyx\s+Pay\b/gi, 'OmniVoice Pay')
    .replace(/\bTelnyx\s+WhatsApp\b/gi, 'WhatsApp Business')
    .replace(/\bVapi\s+WebRTC\b/gi, 'OmniVoice WebRTC')
    .replace(/\bVapi\s+Platform\b/gi, 'OmniVoice Engine')
    .replace(/\bVapi\s*\+\s*Telnyx\b/gi, 'Voice & Telephony')
    .replace(/\bTelnyx\b/gi, 'Cloud Telephony')
    .replace(/\bVapi\b/gi, 'Voice Engine')
    .replace(/\bTwilio\b/gi, 'Cloud Telephony')
    .replace(/\bCartesia(\s+Sonic)?\b/gi, 'Studio Voice HD')
    .replace(/\bDeepgram(\s+Nova-2)?\b/gi, 'Neural Speech HD');
}

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function asStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : val == null ? fallback : String(val);
}

function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem('paroi_auth_token');
  } catch {
    return null;
  }
}

export function getActiveImpersonationSession(): {
  audit_id: string;
  impersonation_token: string;
  target_tenant_id: string;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem('omnivoice_impersonation_session');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      audit_id?: string;
      impersonation_token?: string;
      target_tenant_id?: string;
    };
    if (!parsed?.impersonation_token || !parsed?.target_tenant_id) return null;
    return {
      audit_id: parsed.audit_id || '',
      impersonation_token: parsed.impersonation_token,
      target_tenant_id: parsed.target_tenant_id,
    };
  } catch {
    return null;
  }
}

export function getWorkspaceAuthHeaders(
  tenantId?: string,
  includeJson = false
): Record<string, string> {
  const token = getAuthToken();
  const imp = getActiveImpersonationSession();
  const effectiveTenantId = imp?.target_tenant_id || tenantId;
  return {
    ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
    ...(effectiveTenantId ? { 'X-Workspace-ID': effectiveTenantId } : {}),
    ...(imp ? { 'X-OmniVoice-Impersonation': imp.impersonation_token } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function requestWithFallback<T>(
  path: string,
  options: RequestInit | undefined,
  fallback: () => T,
  opts?: { tenantId?: string; normalize?: (raw: unknown) => T }
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);
  try {
    const token = getAuthToken();
    const imp = getActiveImpersonationSession();
    const effectiveTenantId = imp?.target_tenant_id || opts?.tenantId;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(effectiveTenantId ? { 'X-Workspace-ID': effectiveTenantId } : {}),
      ...(imp ? { 'X-OmniVoice-Impersonation': imp.impersonation_token } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((options?.headers as Record<string, string> | undefined) ?? {}),
    };
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      return { data: fallback(), source: 'mock' };
    }
    const json: unknown = await res.json();
    const data = opts?.normalize ? opts.normalize(json) : (json as T);
    return { data, source: 'live' };
  } catch {
    return { data: fallback(), source: 'mock' };
  } finally {
    clearTimeout(timeoutId);
  }
}

// ---------------------------------------------------------------------------
// 1. OAuth (/api/oauth/*)
// ---------------------------------------------------------------------------

const MOCK_SOCIAL_CONNECTIONS: SocialConnectionStatus[] = [
  {
    provider: 'facebook',
    label: 'Facebook Pages',
    connected: true,
    accountName: 'OmniVoice Studio Page',
    handle: '@omnivoice.studio',
    connectedAt: '2026-11-18',
    scopes: ['pages_manage_posts', 'pages_messaging'],
  },
  {
    provider: 'instagram',
    label: 'Instagram Business',
    connected: true,
    accountName: 'OmniVoice Official',
    handle: '@omnivoice.ai',
    connectedAt: '2026-11-18',
    scopes: ['instagram_basic', 'instagram_manage_messages'],
  },
  {
    provider: 'whatsapp',
    label: 'WhatsApp Business',
    connected: true,
    accountName: 'OmniVoice Concierge Line',
    handle: '+1 (555) 014-8820',
    connectedAt: '2026-11-12',
    scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'],
  },
  {
    provider: 'linkedin',
    label: 'LinkedIn Company',
    connected: false,
    scopes: ['w_organization_social', 'r_organization_social'],
  },
  {
    provider: 'x',
    label: 'X (Twitter)',
    connected: false,
    scopes: ['tweet.read', 'tweet.write', 'dm.write'],
  },
];

function normalizeSocialConnection(raw: unknown): SocialConnectionStatus {
  const r = asRecord(raw);
  const provider = asStr(r.provider, 'facebook') as SocialProvider;
  const base = MOCK_SOCIAL_CONNECTIONS.find((m) => m.provider === provider);
  const rawScopes = r.scopes;
  const scopes = Array.isArray(rawScopes)
    ? rawScopes.map((s) => asStr(s))
    : typeof rawScopes === 'string' && rawScopes.trim()
      ? rawScopes.split(',').map((s) => s.trim())
      : (base?.scopes ?? []);
  return {
    provider,
    label: asStr(r.label, base?.label ?? provider),
    connected: Boolean(r.connected),
    accountName: r.account_name
      ? asStr(r.account_name)
      : r.accountName
        ? asStr(r.accountName)
        : undefined,
    handle: r.handle ? asStr(r.handle) : undefined,
    connectedAt: r.connected_at
      ? asStr(r.connected_at)
      : r.connectedAt
        ? asStr(r.connectedAt)
        : undefined,
    scopes,
  };
}

export async function getSocialConnections(
  tenantId: string
): Promise<ApiResult<SocialConnectionStatus[]>> {
  return requestWithFallback(
    `/api/oauth/connections?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => MOCK_SOCIAL_CONNECTIONS.map((item) => ({ ...item })),
    {
      tenantId,
      normalize: (raw) => {
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(asRecord(raw).connections)
            ? (asRecord(raw).connections as unknown[])
            : [];
        return list.length > 0
          ? list.map(normalizeSocialConnection)
          : MOCK_SOCIAL_CONNECTIONS.map((item) => ({ ...item }));
      },
    }
  );
}

export async function connectSocialProvider(
  tenantId: string,
  provider: SocialProvider
): Promise<ApiResult<{ authUrl?: string; connection: SocialConnectionStatus }>> {
  const base =
    MOCK_SOCIAL_CONNECTIONS.find((c) => c.provider === provider) ??
    MOCK_SOCIAL_CONNECTIONS[0];
  const fallbackResult = () => ({
    connection: {
      ...base,
      connected: true,
      accountName: base.accountName ?? `${base.label} (${tenantId})`,
      handle: base.handle ?? `@${tenantId.replace(/[^a-z0-9]/gi, '').toLowerCase()}`,
      connectedAt: new Date().toISOString().split('T')[0],
    },
  });

  try {
    const startRes = await fetch(`${API_BASE}/api/oauth/${provider}/start`, {
      method: 'POST',
      headers: getWorkspaceAuthHeaders(tenantId, true),
      body: JSON.stringify({ tenant_id: tenantId, provider }),
    });
    if (!startRes.ok) {
      return { data: fallbackResult(), source: 'mock' };
    }
    const rawStart = asRecord(await startRes.json().catch(() => ({})));
    const oauthUrl = asStr(rawStart.oauth_url ?? rawStart.auth_url ?? rawStart.authUrl, '');
    const state = asStr(rawStart.state, '');
    const mode = asStr(rawStart.mode, 'sandbox');

    if (mode === 'live' && oauthUrl) {
      return {
        data: {
          authUrl: oauthUrl,
          connection: { ...base, connected: false },
        },
        source: 'live',
      };
    }

    if (state) {
      const cbRes = await fetch(`${API_BASE}/api/oauth/${provider}/callback`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(tenantId, true),
        body: JSON.stringify({ tenant_id: tenantId, code: 'self_serve', state }),
      });
      if (cbRes.ok) {
        const cbJson = asRecord(await cbRes.json().catch(() => ({})));
        const connObj = cbJson.connection ?? {
          provider,
          connected: true,
          account_name: asStr(cbJson.account_name, `${base.label} (${tenantId})`),
          handle: `@${tenantId.replace(/[^a-z0-9]/gi, '').toLowerCase()}`,
          connected_at: new Date().toISOString().split('T')[0],
          scopes: base.scopes,
        };
        return {
          data: {
            connection: normalizeSocialConnection(connObj),
          },
          source: 'live',
        };
      }
    }

    const connRaw = rawStart.connection ?? { provider, connected: true };
    return {
      data: {
        authUrl: oauthUrl || undefined,
        connection: normalizeSocialConnection(connRaw),
      },
      source: 'live',
    };
  } catch {
    return { data: fallbackResult(), source: 'mock' };
  }
}

export async function disconnectSocialProvider(
  tenantId: string,
  provider: SocialProvider
): Promise<ApiResult<{ disconnected: boolean; provider: SocialProvider }>> {
  return requestWithFallback(
    `/api/oauth/${provider}/disconnect`,
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, provider }),
    },
    () => ({ disconnected: true, provider }),
    { tenantId }
  );
}

// ---------------------------------------------------------------------------
// 2. Customer Self-Serve Appointments (/api/appointments/*)
// ---------------------------------------------------------------------------

const MOCK_APPOINTMENTS: CustomerAppointment[] = [
  {
    id: 'apt-8841',
    token: 'OV-8841',
    customerName: 'Elena Rostova',
    phone: '+1 (555) 234-8910',
    email: 'elena.rostova@example.com',
    service: '30m Live Practice Demo',
    stylist: 'Maya Lin',
    dateLabel: 'Tomorrow',
    timeSlot: '2:00 PM',
    status: 'Confirmed',
    channel: 'WhatsApp',
    notes: 'Interested in multi-branch salon routing.',
  },
  {
    id: 'apt-8842',
    token: 'OV-8842',
    customerName: 'Marcus Vance',
    phone: '+1 (555) 901-4432',
    email: 'marcus.vance@example.com',
    service: '15m Discovery & Custom Quote',
    stylist: 'Jordan Brooks',
    dateLabel: 'Thu, Dec 10',
    timeSlot: '11:30 AM',
    status: 'Confirmed',
    channel: 'Web Chat',
  },
];

function normalizeAppointment(raw: unknown, idx: number): CustomerAppointment {
  const r = asRecord(raw);
  const startStr = asStr(r.start_time ?? r.dateLabel ?? r.appointment_datetime, '');
  const splitParts = startStr.includes('T') ? startStr.split('T') : [startStr, ''];
  const statusRaw = asStr(r.status, 'Confirmed').toLowerCase();
  const status: CustomerAppointment['status'] =
    statusRaw.includes('cancel')
      ? 'Cancelled'
      : statusRaw.includes('resched')
        ? 'Rescheduled'
        : 'Confirmed';
  return {
    id: asStr(r.booking_id ?? r.id, `apt-${idx + 1}`),
    token: asStr(r.booking_id ?? r.token ?? r.id, `OV-${idx + 1}`),
    customerName: asStr(r.caller_name ?? r.customerName, 'Guest'),
    phone: asStr(r.caller_phone ?? r.phone, ''),
    email: asStr(r.caller_email ?? r.email, ''),
    service: asStr(r.service_name ?? r.service, 'Consultation'),
    stylist: asStr(r.stylist_name ?? r.stylist, 'OmniVoice Specialist'),
    dateLabel: asStr(r.date_label ?? r.dateLabel, splitParts[0] || 'Upcoming'),
    timeSlot: asStr(r.time_slot ?? r.timeSlot, splitParts[1]?.slice(0, 5) || '2:00 PM'),
    status,
    channel: asStr(r.channel, 'Web Portal'),
    notes: r.notes ? asStr(r.notes) : undefined,
  };
}

export async function lookupAppointments(
  query: string,
  tenantId = 'salon'
): Promise<ApiResult<CustomerAppointment[]>> {
  const q = query.trim().toLowerCase();
  return requestWithFallback(
    `/api/appointments/lookup?query=${encodeURIComponent(query)}&tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () =>
      q
        ? MOCK_APPOINTMENTS.filter(
            (a) =>
              a.token.toLowerCase().includes(q) ||
              a.email.toLowerCase().includes(q) ||
              a.phone.toLowerCase().includes(q) ||
              a.customerName.toLowerCase().includes(q)
          )
        : [...MOCK_APPOINTMENTS],
    {
      tenantId,
      normalize: (raw) => {
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(asRecord(raw).appointments)
            ? (asRecord(raw).appointments as unknown[])
            : [];
        return list.map((item, idx) => normalizeAppointment(item, idx));
      },
    }
  );
}

export async function bookAppointmentApi(payload: {
  tenantId?: string;
  customerName: string;
  businessName?: string;
  email: string;
  phone: string;
  service: string;
  dateLabel: string;
  timeSlot: string;
  channels?: string[];
  notes?: string;
}): Promise<ApiResult<CustomerAppointment>> {
  const token = `OV-${Math.floor(1000 + Math.random() * 9000)}`;
  const tid = payload.tenantId || 'salon';
  return requestWithFallback(
    '/api/appointments/book',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tid,
        caller_name: payload.customerName,
        caller_phone: payload.phone,
        caller_email: payload.email,
        service_name: payload.service,
        appointment_datetime: `${payload.dateLabel} ${payload.timeSlot}`.trim(),
        notes: payload.notes || '',
      }),
    },
    () => ({
      id: `apt-${Date.now().toString().slice(-4)}`,
      token,
      customerName: payload.customerName,
      phone: payload.phone,
      email: payload.email,
      service: payload.service,
      stylist: 'OmniVoice Concierge',
      dateLabel: payload.dateLabel,
      timeSlot: payload.timeSlot,
      status: 'Confirmed',
      channel: payload.channels?.[0] ?? 'Web Portal',
      notes: payload.notes,
    }),
    {
      tenantId: tid,
      normalize: (raw) => {
        const b = asRecord(asRecord(raw).booking ?? raw);
        return {
          id: asStr(b.booking_id ?? b.id, `apt-${Date.now().toString().slice(-4)}`),
          token: asStr(b.booking_id ?? b.token, token),
          customerName: asStr(b.caller_name, payload.customerName),
          phone: asStr(b.caller_phone, payload.phone),
          email: asStr(b.caller_email, payload.email),
          service: asStr(b.service_name, payload.service),
          stylist: asStr(b.stylist_name, 'OmniVoice Specialist'),
          dateLabel: payload.dateLabel,
          timeSlot: payload.timeSlot,
          status: 'Confirmed',
          channel: payload.channels?.[0] ?? 'Web Portal',
          notes: payload.notes,
        };
      },
    }
  );
}

export async function rescheduleAppointmentApi(payload: {
  tenantId?: string;
  appointmentId: string;
  token: string;
  phone?: string;
  dateLabel: string;
  timeSlot: string;
  reason?: string;
}): Promise<ApiResult<{ updated: boolean; dateLabel: string; timeSlot: string }>> {
  const tid = payload.tenantId || 'salon';
  return requestWithFallback(
    '/api/appointments/reschedule',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tid,
        booking_id: payload.token || payload.appointmentId,
        appointment_id: payload.appointmentId,
        caller_phone: payload.phone,
        new_datetime: `${payload.dateLabel} ${payload.timeSlot}`.trim(),
      }),
    },
    () => ({
      updated: true,
      dateLabel: payload.dateLabel,
      timeSlot: payload.timeSlot,
    }),
    { tenantId: tid }
  );
}

export async function cancelAppointmentApi(payload: {
  tenantId?: string;
  appointmentId: string;
  token: string;
  phone?: string;
  reason?: string;
}): Promise<ApiResult<{ cancelled: boolean }>> {
  const tid = payload.tenantId || 'salon';
  return requestWithFallback(
    '/api/appointments/cancel',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tid,
        booking_id: payload.token || payload.appointmentId,
        appointment_id: payload.appointmentId,
        caller_phone: payload.phone,
        reason: payload.reason || '',
      }),
    },
    () => ({ cancelled: true }),
    { tenantId: tid }
  );
}

export async function requestCallbackApi(payload: {
  name: string;
  phone: string;
  email?: string;
  preferredWindow?: string;
  notes?: string;
}): Promise<ApiResult<{ queued: boolean; requestId: string }>> {
  return requestWithFallback(
    '/api/appointments/inbound-email-call-request',
    {
      method: 'POST',
      body: JSON.stringify({
        caller_name: payload.name,
        phone_number: payload.phone,
        email: payload.email,
        body: `Callback requested (${payload.preferredWindow ?? 'ASAP'}): ${payload.notes ?? ''}`,
      }),
    },
    () => ({
      queued: true,
      requestId: `CB-${Date.now().toString().slice(-4)}`,
    })
  );
}

// ---------------------------------------------------------------------------
// 3. Platform Ops & Billing (/api/platform/*)
// ---------------------------------------------------------------------------

export function calculateVoiceTopup(grossCents: number): VoiceTopupBreakdown {
  const safeGross = Math.max(0, Math.round(grossCents));
  const commissionCents = Math.round(safeGross * 0.2);
  const netVoiceCreditsCents = safeGross - commissionCents;
  return {
    grossCents: safeGross,
    commissionCents,
    netVoiceCreditsCents,
    netVapiCreditsCents: netVoiceCreditsCents,
    commissionRatePct: 20,
  };
}

export const calculateVapiTopup = calculateVoiceTopup;

export const FREE_FEATURES: Record<PlatformFeatureKey, boolean> = {
  jira: false,
  team_invites: false,
  photoshop_helper: false,
  video_editor: false,
  crm: true,
  post_scheduling: true,
  ai_exec_assistant: false,
};

export const STANDARD_FEATURES: Record<PlatformFeatureKey, boolean> = {
  jira: false,
  team_invites: false,
  photoshop_helper: false,
  video_editor: false,
  crm: true,
  post_scheduling: true,
  ai_exec_assistant: false,
};

export const ADVANCED_FEATURES: Record<PlatformFeatureKey, boolean> = {
  jira: true,
  team_invites: true,
  photoshop_helper: true,
  video_editor: true,
  crm: true,
  post_scheduling: true,
  ai_exec_assistant: true,
};

export const PREMIUM_FEATURES: Record<PlatformFeatureKey, boolean> = {
  jira: true,
  team_invites: true,
  photoshop_helper: true,
  video_editor: true,
  crm: true,
  post_scheduling: true,
  ai_exec_assistant: true,
};

function getFeaturesForTier(tier: PlanTier): Record<PlatformFeatureKey, boolean> {
  if (tier === 'premium') return { ...PREMIUM_FEATURES };
  if (tier === 'advanced') return { ...ADVANCED_FEATURES };
  if (tier === 'standard') return { ...STANDARD_FEATURES };
  return { ...FREE_FEATURES };
}

function normalizePlanTier(raw: unknown): PlanTier {
  const val = asStr(raw, 'free').toLowerCase();
  if (val === 'premium') return 'premium';
  if (val === 'advanced') return 'advanced';
  if (val === 'standard') return 'standard';
  return 'free';
}

export async function getPlatformBillingSummary(
  tenantId: string
): Promise<ApiResult<PlatformBillingSummary>> {
  return requestWithFallback(
    `/api/platform/billing/summary?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      tenantId,
      tier: 'free' as PlanTier,
      subscriptionStatus: 'Free' as const,
      isTrialActive: false,
      trialPlanTier: '',
      trialExpiresAt: '',
      trialRemainingSeconds: 0,
      trialExpired: false,
      referenceCode: '',
      requestedTier: '' as const,
      paymentCompletedAt: '',
      lastPromoCode: '',
      lastDiscountCents: 0,
      hasPaymentMethod: false,
      paymentMethod: null,
      voiceBalanceCents: 0,
      vapiBalanceCents: 0,
      totalGrossTopupCents: 0,
      totalCommissionCents: 0,
      entitledFeatures: { ...FREE_FEATURES },
      paymentSetup: {
        clickhouseEnabled: true,
        clickhouseDsnMasked: 'https://ch-prod.omnivoice.chat:8443/analytics',
        paymentProvider: 'stripe',
        paymentLinkUrl: 'https://pay.omnivoice.chat/t/workspace-topup',
        webhookSecretConfigured: true,
      },
    }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const s = asRecord(root.summary ?? root);
        const tier = normalizePlanTier(s.plan_tier ?? s.tier);
        const isTrialActive = Boolean(s.is_trial_active ?? s.isTrialActive ?? false);
        const rawStatus = asStr(s.subscription_status ?? s.subscriptionStatus, '');
        const subscriptionStatus: 'Free' | 'Trial' | 'Active' =
          rawStatus === 'Trial' || isTrialActive
            ? 'Trial'
            : rawStatus === 'Active' || tier !== 'free'
              ? 'Active'
              : 'Free';
        const balance = asNum(
          s.voice_balance_cents ?? s.vapi_prepaid_cents ?? s.voiceBalanceCents ?? s.vapiBalanceCents,
          0
        );
        const setupRaw = asRecord(s.payment_setup ?? s.paymentSetup ?? s.payment_link_setup);
        const providerRaw = asStr(setupRaw.payment_provider ?? setupRaw.paymentProvider, 'stripe');
        const paymentProvider: PaymentLinkSetup['paymentProvider'] =
          providerRaw === 'clickhouse_pay' || providerRaw === 'custom_link' ? providerRaw : 'stripe';
        const efRaw = asRecord(s.entitled_features ?? s.entitledFeatures);
        const defaults = getFeaturesForTier(tier);
        const pmRaw = s.payment_method && typeof s.payment_method === 'object'
          ? (s.payment_method as SavedBillingPaymentMethod)
          : null;
        const reqRaw = asStr(s.requested_tier ?? s.requestedTier, '').toLowerCase();
        const requestedTier: PaidPlanTier | '' =
          reqRaw === 'standard' || reqRaw === 'advanced' || reqRaw === 'premium' ? reqRaw : '';
        return {
          tenantId: asStr(s.tenant_id ?? s.tenantId, tenantId),
          tier,
          subscriptionStatus,
          isTrialActive,
          trialPlanTier: asStr(s.trial_plan_tier ?? s.trialPlanTier, ''),
          trialExpiresAt: asStr(s.trial_expires_at ?? s.trialExpiresAt, ''),
          trialRemainingSeconds: asNum(s.trial_remaining_seconds ?? s.trialRemainingSeconds, 0),
          trialExpired: Boolean(s.trial_expired ?? s.trialExpired ?? false),
          referenceCode: asStr(s.reference_code ?? s.referenceCode, ''),
          requestedTier,
          paymentCompletedAt: asStr(s.payment_completed_at ?? s.paymentCompletedAt, ''),
          lastPromoCode: asStr(s.last_promo_code ?? s.lastPromoCode, ''),
          lastDiscountCents: asNum(s.last_discount_cents ?? s.lastDiscountCents, 0),
          hasPaymentMethod: Boolean(s.has_payment_method ?? s.hasPaymentMethod ?? pmRaw !== null),
          paymentMethod: pmRaw,
          voiceBalanceCents: balance,
          vapiBalanceCents: balance,
          totalGrossTopupCents: asNum(s.total_gross_topup_cents ?? s.totalGrossTopupCents, 0),
          totalCommissionCents: asNum(s.total_commission_cents ?? s.totalCommissionCents, 0),
          entitledFeatures: {
            jira: efRaw.jira !== undefined ? Boolean(efRaw.jira) : defaults.jira,
            team_invites: efRaw.team_invites !== undefined ? Boolean(efRaw.team_invites) : defaults.team_invites,
            photoshop_helper:
              efRaw.photoshop_helper !== undefined ? Boolean(efRaw.photoshop_helper) : defaults.photoshop_helper,
            video_editor: efRaw.video_editor !== undefined ? Boolean(efRaw.video_editor) : defaults.video_editor,
            crm: efRaw.crm !== undefined ? Boolean(efRaw.crm) : defaults.crm,
            post_scheduling:
              efRaw.post_scheduling !== undefined ? Boolean(efRaw.post_scheduling) : defaults.post_scheduling,
            ai_exec_assistant:
              efRaw.ai_exec_assistant !== undefined ? Boolean(efRaw.ai_exec_assistant) : defaults.ai_exec_assistant,
          },
          paymentSetup: {
            clickhouseEnabled: Boolean(setupRaw.clickhouse_enabled ?? setupRaw.clickhouseEnabled ?? true),
            clickhouseDsnMasked: asStr(
              setupRaw.clickhouse_dsn_masked ?? setupRaw.clickhouseDsnMasked,
              'https://ch-prod.omnivoice.chat:8443/analytics'
            ),
            paymentProvider,
            paymentLinkUrl: asStr(
              setupRaw.payment_link_url ?? setupRaw.paymentLinkUrl,
              'https://pay.omnivoice.chat/t/workspace-topup'
            ),
            webhookSecretConfigured: Boolean(
              setupRaw.webhook_secret_configured ?? setupRaw.webhookSecretConfigured ?? true
            ),
          },
        };
      },
    }
  );
}

export async function updatePlatformEntitlement(
  tenantId: string,
  tier: PlanTier
): Promise<ApiResult<{ tier: PlanTier; entitledFeatures: Record<PlatformFeatureKey, boolean> }>> {
  return requestWithFallback(
    '/api/platform/billing/entitlement',
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, plan_tier: tier }),
    },
    () => ({
      tier,
      entitledFeatures: getFeaturesForTier(tier),
    }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const ent = asRecord(root.entitlement ?? root);
        const resolvedTier = normalizePlanTier(ent.plan_tier ?? ent.tier ?? tier);
        return {
          tier: resolvedTier,
          entitledFeatures: getFeaturesForTier(resolvedTier),
        };
      },
    }
  );
}

export async function topupVoiceCredits(
  tenantId: string,
  grossCents: number,
  promoCode?: string
): Promise<ApiResult<VoiceTopupBreakdown>> {
  const breakdown = calculateVoiceTopup(grossCents);
  return requestWithFallback(
    '/api/platform/billing/credits-topup',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        gross_cents: breakdown.grossCents,
        promo_code: promoCode || '',
      }),
    },
    () => breakdown,
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const t = asRecord(root.topup ?? root.entry ?? root);
        const gross = asNum(t.gross_cents ?? t.amount_cents, breakdown.grossCents);
        const comm = asNum(t.commission_cents ?? t.platform_fee_cents, Math.round(gross * 0.2));
        const net = asNum(
          t.net_voice_credits_cents ?? t.net_credits_cents ?? t.net_vapi_credits_cents,
          Math.max(0, gross - comm)
        );
        return {
          grossCents: gross,
          commissionCents: comm,
          netVoiceCreditsCents: net,
          netVapiCreditsCents: net,
          commissionRatePct: asNum(t.commission_rate_pct, 20),
        };
      },
    }
  );
}

export const topupVapiCredits = topupVoiceCredits;

export async function validateBillingCouponApi(
  tenantId: string,
  planTier: PaidPlanTier,
  promoCode: string
): Promise<{
  ok: boolean;
  valid: boolean;
  promoCode: string;
  discountPct: number;
  grossCents: number;
  discountCents: number;
  netChargeCents: number;
  message: string;
}> {
  const res = await fetch('/api/platform/billing/validate-coupon', {
    method: 'POST',
    headers: getWorkspaceAuthHeaders(tenantId, true),
    body: JSON.stringify({
      tenant_id: tenantId,
      plan_tier: planTier,
      promo_code: promoCode.trim().toUpperCase(),
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    detail?: string;
    coupon?: {
      valid?: boolean;
      promo_code?: string;
      discount_pct?: number;
      gross_cents?: number;
      discount_cents?: number;
      net_charge_cents?: number;
      message?: string;
    };
  };
  if (!res.ok) {
    return {
      ok: false,
      valid: false,
      promoCode: '',
      discountPct: 0,
      grossCents: 0,
      discountCents: 0,
      netChargeCents: 0,
      message: typeof json.detail === 'string' ? json.detail : 'Unable to validate coupon.',
    };
  }
  const c = json.coupon ?? {};
  return {
    ok: true,
    valid: Boolean(c.valid),
    promoCode: String(c.promo_code ?? ''),
    discountPct: Number(c.discount_pct ?? 0),
    grossCents: Number(c.gross_cents ?? 0),
    discountCents: Number(c.discount_cents ?? 0),
    netChargeCents: Number(c.net_charge_cents ?? 0),
    message: String(c.message ?? ''),
  };
}

export async function createBillingCheckoutSession(payload: {
  tenantId: string;
  planTier?: PlanTier;
  topupCents?: number;
  promoCode?: string;
  paymentMethodId?: string;
  requirePaymentMethod?: boolean;
}): Promise<
  ApiResult<{
    ok: boolean;
    error?: string;
    sessionId: string;
    checkoutUrl: string;
    mode: 'stripe' | 'sandbox';
    grossAmountCents: number;
    amountCents: number;
    discountCents: number;
    discountPct: number;
    promoCode: string;
    requestedTier: PaidPlanTier | '';
    paymentCompleted: boolean;
    paymentMethodConnected: boolean;
    status: string;
  }>
> {
  const cleanCode = payload.promoCode?.trim().toUpperCase() || '';
  const baseCents =
    payload.topupCents ??
    (payload.planTier === 'premium' ? 59900 : payload.planTier === 'advanced' ? 29900 : 14900);
  const resolvedReqTier: PaidPlanTier | '' =
    payload.planTier === 'standard' || payload.planTier === 'advanced' || payload.planTier === 'premium'
      ? payload.planTier
      : '';
  try {
    const res = await fetch(`${API_BASE}/api/platform/billing/checkout-session`, {
      method: 'POST',
      headers: getWorkspaceAuthHeaders(payload.tenantId, true),
      body: JSON.stringify({
        tenant_id: payload.tenantId,
        checkout_type: payload.topupCents ? 'topup' : 'subscription',
        plan_tier: payload.planTier ?? 'standard',
        amount_cents: payload.topupCents ?? undefined,
        topup_cents: payload.topupCents,
        promo_code: cleanCode,
        payment_method_id: payload.paymentMethodId ?? '',
        require_payment_method: Boolean(payload.requirePaymentMethod),
        apply_immediately: true,
      }),
    });
    const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const detail =
        typeof raw.detail === 'string' && raw.detail.trim()
          ? raw.detail
          : `Checkout failed with status ${res.status}.`;
      return {
        source: 'live',
        data: {
          ok: false,
          error: detail,
          sessionId: '',
          checkoutUrl: '',
          mode: 'sandbox',
          grossAmountCents: baseCents,
          amountCents: baseCents,
          discountCents: 0,
          discountPct: 0,
          promoCode: '',
          requestedTier: resolvedReqTier,
          paymentCompleted: false,
          paymentMethodConnected: Boolean(payload.paymentMethodId),
          status: 'failed',
        },
      };
    }
    const s = asRecord(raw.session ?? raw);
    const reqTierRaw = asStr(s.requested_tier ?? s.plan_tier, resolvedReqTier).toLowerCase();
    const reqTier: PaidPlanTier | '' =
      reqTierRaw === 'standard' || reqTierRaw === 'advanced' || reqTierRaw === 'premium'
        ? reqTierRaw
        : resolvedReqTier;
    const mode = asStr(s.mode, 'sandbox').startsWith('stripe') ? 'stripe' : 'sandbox';
    const status = asStr(s.status, 'open');
    return {
      source: 'live',
      data: {
        ok: true,
        sessionId: asStr(s.session_id ?? s.id, ''),
        checkoutUrl: asStr(s.checkout_url ?? s.url, ''),
        mode,
        grossAmountCents: asNum(s.gross_amount_cents, baseCents),
        amountCents: asNum(s.amount_cents, baseCents),
        discountCents: asNum(s.discount_cents, 0),
        discountPct: asNum(s.discount_pct, 0),
        promoCode: asStr(s.promo_code, ''),
        requestedTier: reqTier,
        paymentCompleted: Boolean(s.payment_completed ?? status === 'completed'),
        paymentMethodConnected: Boolean(s.payment_method_connected ?? Boolean(payload.paymentMethodId)),
        status,
      },
    };
  } catch {
    return {
      source: 'live',
      data: {
        ok: false,
        error: 'Network error connecting to billing server. Please try again.',
        sessionId: '',
        checkoutUrl: '',
        mode: 'sandbox',
        grossAmountCents: baseCents,
        amountCents: baseCents,
        discountCents: 0,
        discountPct: 0,
        promoCode: '',
        requestedTier: resolvedReqTier,
        paymentCompleted: false,
        paymentMethodConnected: Boolean(payload.paymentMethodId),
        status: 'failed',
      },
    };
  }
}

export async function savePaymentLinkSetup(
  tenantId: string,
  setup: PaymentLinkSetup
): Promise<ApiResult<PaymentLinkSetup>> {
  return requestWithFallback(
    '/api/platform/billing/payment-setup',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        clickhouse_enabled: setup.clickhouseEnabled,
        clickhouse_dsn_masked: setup.clickhouseDsnMasked,
        payment_provider: setup.paymentProvider,
        payment_link_url: setup.paymentLinkUrl,
        webhook_secret_configured: setup.webhookSecretConfigured,
        ...setup,
      }),
    },
    () => setup,
    { tenantId }
  );
}

// ---------------------------------------------------------------------------
// 4. Workspace Suite (/api/workspace/*)
// ---------------------------------------------------------------------------

export async function queryExecAssistantApi(
  tenantId: string,
  query: string
): Promise<ApiResult<ExecAssistantResponse>> {
  return requestWithFallback(
    '/api/workspace/exec-assistant/query',
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, query }),
    },
    () => ({
      query,
      summary: `Offline executive digest for "${query}": 94.2% AI resolution rate, $14,820 recovered revenue, and 184 automated bookings this month.`,
      metrics: [
        { label: 'Net Revenue', value: '$14,820' },
        { label: 'Voice & Telephony Cost', value: '$412' },
        { label: 'AI Resolution', value: '94.2%' },
      ],
      recommendedAction: 'Approve 4 pending VIP follow-up sequences in CRM.',
    }),
    { tenantId }
  );
}

// ---------------------------------------------------------------------------
// 5. Voice WebRTC Config (/api/config) & Booking Confirmation Dispatch
// ---------------------------------------------------------------------------

export interface VoiceWebRtcConfig {
  publicKey: string | null;
  assistantId: string | null;
  clinicName?: string;
  squadId?: string | null;
}

export type VapiWebRtcConfig = VoiceWebRtcConfig;

export async function getVoiceWebRtcConfig(): Promise<ApiResult<VoiceWebRtcConfig>> {
  return requestWithFallback(
    '/api/config',
    { method: 'GET' },
    () => ({
      publicKey: null,
      assistantId: null,
      clinicName: 'OmniVoice Salon Concierge',
      squadId: null,
    }),
    {
      normalize: (raw) => {
        const r = asRecord(raw);
        const pk = asStr(r.vapi_public_key ?? r.public_key ?? r.publicKey).trim() || null;
        const aid = asStr(r.vapi_assistant_id ?? r.assistant_id ?? r.assistantId).trim() || null;
        return {
          publicKey: pk,
          assistantId: aid,
          clinicName: r.clinic_name ? asStr(r.clinic_name) : 'OmniVoice Concierge',
          squadId: r.squad_id ? asStr(r.squad_id) : null,
        };
      },
    }
  );
}

export const getVapiWebRtcConfig = getVoiceWebRtcConfig;

export interface BookingConfirmationDispatchResult {
  dispatched: boolean;
  whatsappSent: boolean;
  /** @deprecated use whatsappSent */
  telnyxWhatsappSent: boolean;
  emailSent: boolean;
  calendarInviteSent: boolean;
  recipientEmail: string;
  recipientName: string;
}

export async function dispatchBookingConfirmationApi(payload: {
  tenantId?: string;
  bookingId?: string;
  token: string;
  customerName: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone: string;
  service: string;
  dateLabel: string;
  timeSlot: string;
  clerkEmail?: string;
}): Promise<ApiResult<BookingConfirmationDispatchResult>> {
  const tid = payload.tenantId || 'salon';
  return requestWithFallback(
    '/api/appointments/dispatch-confirmation',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tid,
        booking_id: payload.bookingId || payload.token,
        token: payload.token,
        customer_name: payload.customerName,
        first_name: payload.firstName,
        last_name: payload.lastName,
        email: payload.email,
        clerk_email: payload.clerkEmail ?? payload.email,
        phone: payload.phone,
        service: payload.service,
        date_label: payload.dateLabel,
        time_slot: payload.timeSlot,
        channels: ['whatsapp', 'email', 'calendar_invite'],
      }),
    },
    () => ({
      dispatched: true,
      whatsappSent: true,
      telnyxWhatsappSent: true,
      emailSent: true,
      calendarInviteSent: true,
      recipientEmail: payload.clerkEmail || payload.email,
      recipientName: payload.customerName,
    }),
    {
      tenantId: tid,
      normalize: (raw) => {
        const r = asRecord(raw);
        const wa = Boolean(r.whatsapp_sent ?? r.telnyx_whatsapp_sent ?? r.telnyxWhatsappSent ?? true);
        return {
          dispatched: Boolean(r.dispatched ?? true),
          whatsappSent: wa,
          telnyxWhatsappSent: wa,
          emailSent: Boolean(r.email_sent ?? r.emailSent ?? true),
          calendarInviteSent: Boolean(r.calendar_invite_sent ?? r.calendarInviteSent ?? true),
          recipientEmail: asStr(r.recipient_email ?? r.recipientEmail, payload.clerkEmail || payload.email),
          recipientName: asStr(r.recipient_name ?? r.recipientName, payload.customerName),
        };
      },
    }
  );
}

// ---------------------------------------------------------------------------
// 6. Enterprise Suite (/api/enterprise/*)
// ---------------------------------------------------------------------------

export interface EnterprisePaymentLink {
  id: string;
  title: string;
  customerEmail: string;
  amountCents: number;
  url: string;
  status: 'Active' | 'Paid';
  createdAt: string;
}

export interface EnterpriseSalonInvoice {
  id: string;
  customerName: string;
  service: string;
  amountCents: number;
  status: 'Paid' | 'Pending';
  dueDate: string;
  channel: 'Stripe' | 'OmniVoice Pay' | 'In-Store POS';
}

export interface EnterprisePaymentsInsights {
  mrrCents: number;
  collectionRatePct: number;
  netMarginPct: number;
  overdueInvoicesCount: number;
  platformFeeCents: number;
  stripeFeeCents: number;
  netPayoutCents: number;
  topServices: string[];
}

export interface EnterprisePaymentsSummary {
  totalReconciledCents: number;
  pendingCents: number;
  paymentLinks: EnterprisePaymentLink[];
  invoices: EnterpriseSalonInvoice[];
  insights: EnterprisePaymentsInsights;
}

export interface EnterpriseSheetRow {
  rowNumber: number;
  bookingToken: string;
  customerName: string;
  sheetAmountCents: number;
  dbAmountCents: number;
  status: 'Matched' | 'Discrepancy';
  note: string;
}

export interface EnterpriseSheetsAudit {
  sheetTitle: string;
  spreadsheetId: string;
  lastSyncedAt: string;
  rowsChecked: number;
  discrepancyCount: number;
  matchedRevenueCents: number;
  reportedRevenueCents: number;
  rows: EnterpriseSheetRow[];
}

export interface EnterpriseInventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  stockQty: number;
  reorderThreshold: number;
  unitCostCents: number;
}

export interface EnterpriseStaffCommission {
  id: string;
  stylistName: string;
  role: string;
  bookingsCount: number;
  grossRevenueCents: number;
  commissionRatePct: number;
  payoutCents: number;
}

export interface EnterpriseErpOverview {
  inventory: EnterpriseInventoryItem[];
  staffCommissions: EnterpriseStaffCommission[];
  monthlyFinancials: {
    month: string;
    revenueCents: number;
    cogsCents: number;
    payrollCents: number;
    voiceCostCents: number;
    netProfitCents: number;
    marginPct: number;
  };
}

export type AiContextTarget = 'Claude' | 'Codex' | 'Antigravity';

export interface EnterpriseBrandContext {
  voiceName: string;
  tone: 'Warm Luxury' | 'Crisp Clinical' | 'Friendly Neighborhood' | 'Bilingual Concierge';
  greetingStyle: string;
  forbiddenPhrases: string;
  structuredContextJson: string;
  syncedTargets: {
    target: AiContextTarget;
    status: 'Synced' | 'Pending';
    lastSyncedAt: string;
    checksum: string;
  }[];
}

export interface EnterpriseSquadMember {
  id: string;
  name: string;
  role: string;
  model: string;
  status: 'Online' | 'Busy' | 'Standby';
  callsHandledToday: number;
  avgLatencyMs: number;
}

export interface EnterpriseAuditReport {
  generatedAt: string;
  resolutionRatePct: number;
  avgHandleTimeSec: number;
  topIntents: string[];
  recommendations: string[];
}

export interface EnterpriseVoiceSquad {
  squadName: string;
  minutesUsed: number;
  minutesLimit: number;
  activeCalls: number;
  members: EnterpriseSquadMember[];
  latestAuditReport: EnterpriseAuditReport | null;
}

export type EnterpriseVapiSquad = EnterpriseVoiceSquad;

function normalizePaymentLink(raw: unknown, tenantId: string, idx: number): EnterprisePaymentLink {
  const r = asRecord(raw);
  const statusRaw = asStr(r.status, 'active').toLowerCase();
  const id = asStr(r.id, `pl-${idx + 101}`);
  return {
    id,
    title: asStr(r.title ?? r.service_name, 'Service Deposit'),
    customerEmail: asStr(r.customerEmail ?? r.customer_email, 'client@example.com'),
    amountCents: asNum(r.amountCents ?? r.amount_cents, 0),
    url: asStr(r.url ?? r.payment_url ?? r.checkout_url, `https://pay.omnivoice.chat/${tenantId}/${id}`),
    status: statusRaw === 'paid' ? 'Paid' : 'Active',
    createdAt: asStr(r.createdAt ?? r.created_at, 'Today').slice(0, 10),
  };
}

function normalizeInvoice(raw: unknown, idx: number): EnterpriseSalonInvoice {
  const r = asRecord(raw);
  const statusRaw = asStr(r.status, 'pending').toLowerCase();
  const chanRaw = asStr(r.channel, 'Stripe');
  const channel: EnterpriseSalonInvoice['channel'] = chanRaw.toLowerCase().includes('pos')
    ? 'In-Store POS'
    : chanRaw.toLowerCase().includes('stripe')
      ? 'Stripe'
      : 'OmniVoice Pay';
  return {
    id: asStr(r.id, `INV-${4090 + idx}`),
    customerName: asStr(r.customerName ?? r.customer_name, 'Walk-in Client'),
    service: asStr(r.service ?? r.service_name, 'Consultation & Service'),
    amountCents: asNum(r.amountCents ?? r.amount_cents, 0),
    status: statusRaw === 'paid' ? 'Paid' : 'Pending',
    dueDate: asStr(r.dueDate ?? r.due_date ?? r.created_at, 'Today').slice(0, 10),
    channel,
  };
}

function normalizeEnterprisePayments(raw: unknown, tenantId: string): EnterprisePaymentsSummary {
  const root = asRecord(raw);
  const s = asRecord(root.summary ?? root);
  const linksRaw = Array.isArray(s.paymentLinks)
    ? s.paymentLinks
    : Array.isArray(s.payment_links)
      ? s.payment_links
      : Array.isArray(s.links)
        ? s.links
        : Array.isArray(root.links)
          ? root.links
          : [];
  const paymentLinks = linksRaw.map((l, idx) => normalizePaymentLink(l, tenantId, idx));

  const invoicesRaw = Array.isArray(s.invoices) ? s.invoices : [];
  const invoices: EnterpriseSalonInvoice[] =
    invoicesRaw.length > 0
      ? invoicesRaw.map((inv, idx) => normalizeInvoice(inv, idx))
      : paymentLinks.map((pl, idx) => ({
          id: pl.id,
          customerName: pl.customerEmail.split('@')[0] || `Client ${idx + 1}`,
          service: pl.title,
          amountCents: pl.amountCents,
          status: pl.status === 'Paid' ? 'Paid' : 'Pending',
          dueDate: pl.createdAt,
          channel: idx % 2 === 0 ? 'Stripe' : 'OmniVoice Pay',
        }));

  const totalReconciledCents = asNum(
    s.totalReconciledCents ?? s.total_reconciled_cents ?? s.paid_revenue_cents,
    invoices.filter((i) => i.status === 'Paid').reduce((acc, i) => acc + i.amountCents, 0)
  );
  const pendingCents = asNum(
    s.pendingCents ?? s.pending_cents ?? s.pending_revenue_cents,
    invoices.filter((i) => i.status === 'Pending').reduce((acc, i) => acc + i.amountCents, 0)
  );
  const totalVolume = totalReconciledCents + pendingCents;
  const computedRate = totalVolume > 0 ? Math.round((totalReconciledCents / totalVolume) * 1000) / 10 : 100;
  const insightsRaw = asRecord(s.insights);
  const platformFeeCents = asNum(
    insightsRaw.platform_fee_cents ?? s.platform_fee_cents,
    Math.round(totalReconciledCents * 0.025)
  );
  const stripeFeeCents = asNum(
    insightsRaw.stripe_fee_cents ?? s.stripe_fee_cents,
    Math.round(totalReconciledCents * 0.029)
  );
  const netPayoutCents = asNum(
    insightsRaw.net_payout_cents ?? s.net_salon_payout_cents,
    Math.max(0, totalReconciledCents - platformFeeCents - stripeFeeCents)
  );
  const overdueInvoicesCount = asNum(
    insightsRaw.overdue_invoices_count ?? s.overdue_invoices_count,
    invoices.filter((i) => i.status === 'Pending').length
  );

  return {
    totalReconciledCents,
    pendingCents,
    paymentLinks,
    invoices,
    insights: {
      mrrCents: asNum(insightsRaw.mrr_cents ?? s.mrr_cents, totalReconciledCents),
      collectionRatePct: asNum(insightsRaw.collection_rate_pct ?? s.collection_rate_pct, computedRate),
      netMarginPct: asNum(insightsRaw.net_margin_pct ?? s.net_margin_pct, 43.2),
      overdueInvoicesCount,
      platformFeeCents,
      stripeFeeCents,
      netPayoutCents,
      topServices: Array.isArray(insightsRaw.top_services)
        ? insightsRaw.top_services.map((x) => asStr(x))
        : invoices.slice(0, 3).map((i) => i.service),
    },
  };
}

export async function getEnterprisePayments(
  tenantId: string
): Promise<ApiResult<EnterprisePaymentsSummary>> {
  return requestWithFallback(
    `/api/enterprise/payments?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      totalReconciledCents: 1845000,
      pendingCents: 245000,
      paymentLinks: [
        {
          id: 'pl-101',
          title: 'Balayage + Olaplex Deposit',
          customerEmail: 'elena.rostova@example.com',
          amountCents: 7500,
          url: `https://pay.omnivoice.chat/${tenantId}/balayage-75`,
          status: 'Paid',
          createdAt: '2026-12-07',
        },
        {
          id: 'pl-102',
          title: 'VIP Bridal Styling Package',
          customerEmail: 'claire.bennett@example.com',
          amountCents: 35000,
          url: `https://pay.omnivoice.chat/${tenantId}/bridal-350`,
          status: 'Active',
          createdAt: '2026-12-07',
        },
      ],
      invoices: [
        {
          id: 'INV-4091',
          customerName: 'Elena Rostova',
          service: 'Balayage & Gloss',
          amountCents: 24000,
          status: 'Paid',
          dueDate: '2026-12-07',
          channel: 'Stripe',
        },
        {
          id: 'INV-4092',
          customerName: 'Marcus Vance',
          service: 'Keratin Smoothing',
          amountCents: 18500,
          status: 'Pending',
          dueDate: '2026-12-08',
          channel: 'OmniVoice Pay',
        },
        {
          id: 'INV-4093',
          customerName: 'Sophia Patel',
          service: 'HydraFacial + Dermaplane',
          amountCents: 16000,
          status: 'Pending',
          dueDate: '2026-12-09',
          channel: 'In-Store POS',
        },
      ],
      insights: {
        mrrCents: 1845000,
        collectionRatePct: 88.3,
        netMarginPct: 43.2,
        overdueInvoicesCount: 2,
        platformFeeCents: 46125,
        stripeFeeCents: 53505,
        netPayoutCents: 1745370,
        topServices: ['Balayage & Gloss', 'VIP Bridal Styling Package', 'Keratin Smoothing'],
      },
    }),
    {
      tenantId,
      normalize: (raw) => normalizeEnterprisePayments(raw, tenantId),
    }
  );
}

export async function createEnterprisePaymentLink(
  tenantId: string,
  payload: { title: string; customerEmail: string; amountCents: number }
): Promise<ApiResult<EnterprisePaymentLink>> {
  const slug = payload.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 24);
  return requestWithFallback(
    '/api/enterprise/payments/links',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        customer_name: payload.customerEmail.split('@')[0] || 'Client',
        service_name: payload.title,
        customer_email: payload.customerEmail,
        amount_cents: payload.amountCents,
        ...payload,
      }),
    },
    () => ({
      id: `pl-${Date.now().toString().slice(-4)}`,
      title: payload.title,
      customerEmail: payload.customerEmail,
      amountCents: payload.amountCents,
      url: `https://pay.omnivoice.chat/${tenantId}/${slug || 'checkout'}-${Date.now().toString().slice(-3)}`,
      status: 'Active',
      createdAt: new Date().toISOString().split('T')[0],
    }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const link = root.payment_link ?? root.link ?? root;
        return normalizePaymentLink(link, tenantId, 0);
      },
    }
  );
}

export async function reconcileEnterpriseInvoice(
  tenantId: string,
  invoiceId: string
): Promise<ApiResult<{ invoiceId: string; status: 'Paid' }>> {
  return requestWithFallback(
    '/api/enterprise/payments/reconcile',
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, invoice_id: invoiceId }),
    },
    () => ({ invoiceId, status: 'Paid' }),
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(raw);
        return {
          invoiceId: asStr(r.invoice_id ?? r.invoiceId, invoiceId),
          status: 'Paid' as const,
        };
      },
    }
  );
}

function normalizeSheetsAudit(raw: unknown): EnterpriseSheetsAudit {
  const root = asRecord(raw);
  const s = asRecord(root.sync ?? root.check ?? root);
  const rowsRaw = Array.isArray(s.rows) ? s.rows : [];
  const discrepanciesRaw = Array.isArray(s.discrepancies) ? s.discrepancies : [];

  const rows: EnterpriseSheetRow[] =
    rowsRaw.length > 0
      ? rowsRaw.map((row, idx) => {
          const r = asRecord(row);
          const statusRaw = asStr(r.status, 'Matched').toLowerCase();
          return {
            rowNumber: asNum(r.rowNumber ?? r.row_number, idx + 2),
            bookingToken: asStr(r.bookingToken ?? r.booking_token, `OV-${8840 + idx}`),
            customerName: asStr(r.customerName ?? r.customer_name, 'Appointment Row'),
            sheetAmountCents: asNum(r.sheetAmountCents ?? r.sheet_amount_cents, 0),
            dbAmountCents: asNum(r.dbAmountCents ?? r.db_amount_cents, 0),
            status: statusRaw === 'discrepancy' ? 'Discrepancy' : 'Matched',
            note: asStr(r.note, 'Verified'),
          };
        })
      : discrepanciesRaw.map((d, idx) => {
          const r = asRecord(d);
          const missing = Array.isArray(r.missing_fields)
            ? r.missing_fields.map((m) => asStr(m)).join(', ')
            : '';
          return {
            rowNumber: asNum(r.row_number, idx + 2),
            bookingToken: asStr(r.booking_token, `ROW-${asNum(r.row_number, idx + 2)}`),
            customerName: asStr(r.customer_name, 'Sheet Discrepancy'),
            sheetAmountCents: asNum(r.sheet_amount_cents, 0),
            dbAmountCents: asNum(r.db_amount_cents, 0),
            status: 'Discrepancy',
            note: missing ? `Missing fields: ${missing}` : asStr(r.note, 'Discrepancy flagged during sync'),
          };
        });

  const rowsChecked = asNum(s.rowsChecked ?? s.rows_checked ?? s.total_rows, rows.length);
  const discrepancyCount = asNum(s.discrepancyCount ?? s.discrepancy_count ?? s.discrepancy_rows, 0);
  const reportedRevenueCents = asNum(
    s.reportedRevenueCents ?? s.reported_revenue_cents ?? s.total_revenue_cents,
    0
  );
  const matchedRevenueCents = asNum(
    s.matchedRevenueCents ?? s.matched_revenue_cents,
    reportedRevenueCents
  );

  return {
    sheetTitle: asStr(s.sheetTitle ?? s.sheet_title ?? s.workbook_path, 'Appointments Revenue Ledger'),
    spreadsheetId: asStr(s.spreadsheetId ?? s.spreadsheet_id, 'workspace-sheets-ledger'),
    lastSyncedAt: asStr(s.lastSyncedAt ?? s.last_synced_at ?? s.checked_at, 'Just now'),
    rowsChecked,
    discrepancyCount,
    matchedRevenueCents,
    reportedRevenueCents,
    rows,
  };
}

export async function getEnterpriseSheetsAudit(
  tenantId: string
): Promise<ApiResult<EnterpriseSheetsAudit>> {
  return requestWithFallback(
    `/api/enterprise/sheets/audit?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      sheetTitle: 'Salon_Bookings_Revenue_2026_Q4',
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      lastSyncedAt: 'Today, 10:42 AM',
      rowsChecked: 148,
      discrepancyCount: 1,
      matchedRevenueCents: 1845000,
      reportedRevenueCents: 1851000,
      rows: [
        {
          rowNumber: 142,
          bookingToken: 'OV-8841',
          customerName: 'Elena Rostova',
          sheetAmountCents: 24000,
          dbAmountCents: 24000,
          status: 'Matched',
          note: 'Synced with Stripe & Calendar',
        },
        {
          rowNumber: 143,
          bookingToken: 'OV-8842',
          customerName: 'Marcus Vance',
          sheetAmountCents: 24500,
          dbAmountCents: 18500,
          status: 'Discrepancy',
          note: 'Sheet includes $60 add-on tip not yet posted in POS',
        },
        {
          rowNumber: 144,
          bookingToken: 'OV-8843',
          customerName: 'Sophia Patel',
          sheetAmountCents: 16000,
          dbAmountCents: 16000,
          status: 'Matched',
          note: 'Verified against primary DB',
        },
      ],
    }),
    {
      tenantId,
      normalize: normalizeSheetsAudit,
    }
  );
}

export async function syncEnterpriseSheets(
  tenantId: string
): Promise<ApiResult<EnterpriseSheetsAudit>> {
  return requestWithFallback(
    '/api/enterprise/sheets/sync',
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId }),
    },
    () => ({
      sheetTitle: 'Salon_Bookings_Revenue_2026_Q4',
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      lastSyncedAt: 'Just now',
      rowsChecked: 149,
      discrepancyCount: 0,
      matchedRevenueCents: 1851000,
      reportedRevenueCents: 1851000,
      rows: [
        {
          rowNumber: 142,
          bookingToken: 'OV-8841',
          customerName: 'Elena Rostova',
          sheetAmountCents: 24000,
          dbAmountCents: 24000,
          status: 'Matched',
          note: 'Synced with Stripe & Calendar',
        },
        {
          rowNumber: 143,
          bookingToken: 'OV-8842',
          customerName: 'Marcus Vance',
          sheetAmountCents: 24500,
          dbAmountCents: 24500,
          status: 'Matched',
          note: 'Reconciled add-on tip via Sheets Sync',
        },
        {
          rowNumber: 144,
          bookingToken: 'OV-8843',
          customerName: 'Sophia Patel',
          sheetAmountCents: 16000,
          dbAmountCents: 16000,
          status: 'Matched',
          note: 'Verified against primary DB',
        },
      ],
    }),
    {
      tenantId,
      normalize: normalizeSheetsAudit,
    }
  );
}

function normalizeErpOverview(raw: unknown): EnterpriseErpOverview {
  const root = asRecord(raw);
  const s = asRecord(root.summary ?? root);

  const inventoryRaw = Array.isArray(s.inventory)
    ? s.inventory
    : Array.isArray(root.inventory)
      ? root.inventory
      : Array.isArray(s.items)
        ? s.items
        : [];
  const inventory: EnterpriseInventoryItem[] = inventoryRaw.map((item, idx) => {
    const r = asRecord(item);
    return {
      id: asStr(r.id ?? r.sku, `inv-${idx + 1}`),
      sku: asStr(r.sku, `SKU-${idx + 101}`),
      name: asStr(r.name, 'Salon Supply Item'),
      category: asStr(r.category, 'Supplies'),
      stockQty: asNum(r.stockQty ?? r.stock_qty ?? r.quantity_on_hand, 0),
      reorderThreshold: asNum(r.reorderThreshold ?? r.reorder_threshold, 5),
      unitCostCents: asNum(r.unitCostCents ?? r.unit_cost_cents, 0),
    };
  });

  const commRaw = Array.isArray(s.staffCommissions)
    ? s.staffCommissions
    : Array.isArray(root.commissions)
      ? root.commissions
      : Array.isArray(s.recent_commissions)
        ? s.recent_commissions
        : [];
  const staffCommissions: EnterpriseStaffCommission[] = commRaw.map((c, idx) => {
    const r = asRecord(c);
    const rawRate = asNum(r.commissionRatePct ?? r.commission_rate_pct ?? r.commission_rate, 40);
    const ratePct = rawRate > 0 && rawRate <= 1 ? Math.round(rawRate * 100) : rawRate;
    return {
      id: asStr(r.id, `st-${idx + 1}`),
      stylistName: asStr(r.stylistName ?? r.stylist_name ?? r.staff_name, 'Team Specialist'),
      role: asStr(r.role ?? r.service_name, 'Service Provider'),
      bookingsCount: asNum(r.bookingsCount ?? r.bookings_count, 1),
      grossRevenueCents: asNum(r.grossRevenueCents ?? r.gross_revenue_cents ?? r.gross_amount_cents, 0),
      commissionRatePct: ratePct,
      payoutCents: asNum(r.payoutCents ?? r.payout_cents ?? r.total_payout_cents, 0),
    };
  });

  const mf = asRecord(s.monthlyFinancials ?? s.monthly_financials);
  const breakdown = asRecord(s.breakdown);
  const revenueCents = asNum(
    mf.revenueCents ?? mf.revenue_cents ?? s.gross_revenue_cents,
    0
  );
  const cogsCents = asNum(
    mf.cogsCents ?? mf.cogs_cents ?? breakdown.ledger_cost_cents,
    0
  );
  const payrollCents = asNum(
    mf.payrollCents ?? mf.payroll_cents ?? breakdown.staff_commissions_cents,
    0
  );
  const voiceCostCents = asNum(
    mf.voiceCostCents ??
      mf.voice_cost_cents ??
      mf.vapiCostCents ??
      breakdown.vapi_and_provider_cost_cents ??
      breakdown.voice_and_provider_cost_cents,
    0
  );
  const netProfitCents = asNum(
    mf.netProfitCents ?? mf.net_profit_cents ?? s.net_profit_cents,
    revenueCents - cogsCents - payrollCents - voiceCostCents
  );
  const marginPct = asNum(
    mf.marginPct ?? mf.margin_pct ?? s.profit_margin_percent,
    revenueCents > 0 ? Math.round((netProfitCents / revenueCents) * 1000) / 10 : 0
  );

  return {
    inventory,
    staffCommissions,
    monthlyFinancials: {
      month: asStr(mf.month, new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })),
      revenueCents,
      cogsCents,
      payrollCents,
      voiceCostCents,
      netProfitCents,
      marginPct,
    },
  };
}

export async function getEnterpriseErpOverview(
  tenantId: string
): Promise<ApiResult<EnterpriseErpOverview>> {
  return requestWithFallback(
    `/api/enterprise/erp?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      inventory: [
        {
          id: 'inv-1',
          sku: 'OLP-001',
          name: 'Olaplex No.1 Bond Multiplier (525ml)',
          category: 'Color & Bond Care',
          stockQty: 4,
          reorderThreshold: 6,
          unitCostCents: 6800,
        },
        {
          id: 'inv-2',
          sku: 'KER-204',
          name: 'Keratin Complex Smoothing Treatment',
          category: 'Treatments',
          stockQty: 14,
          reorderThreshold: 5,
          unitCostCents: 9500,
        },
        {
          id: 'inv-3',
          sku: 'HYD-110',
          name: 'HydraFacial Activ-4 Serum Pods (Box/12)',
          category: 'MedSpa Consumables',
          stockQty: 3,
          reorderThreshold: 5,
          unitCostCents: 14500,
        },
      ],
      staffCommissions: [
        {
          id: 'st-1',
          stylistName: 'Sarah Jenkins',
          role: 'Master Stylist',
          bookingsCount: 46,
          grossRevenueCents: 920000,
          commissionRatePct: 45,
          payoutCents: 414000,
        },
        {
          id: 'st-2',
          stylistName: 'Maya Lin',
          role: 'Lead Aesthetician',
          bookingsCount: 38,
          grossRevenueCents: 645000,
          commissionRatePct: 40,
          payoutCents: 258000,
        },
        {
          id: 'st-3',
          stylistName: 'Jordan Brooks',
          role: 'Color Specialist',
          bookingsCount: 29,
          grossRevenueCents: 485000,
          commissionRatePct: 42,
          payoutCents: 203700,
        },
      ],
      monthlyFinancials: {
        month: 'December 2026',
        revenueCents: 2050000,
        cogsCents: 248000,
        payrollCents: 875700,
        voiceCostCents: 41200,
        netProfitCents: 885100,
        marginPct: 43.2,
      },
    }),
    {
      tenantId,
      normalize: normalizeErpOverview,
    }
  );
}

export async function restockInventoryItem(
  tenantId: string,
  itemId: string,
  addQty: number
): Promise<ApiResult<{ itemId: string; added: number }>> {
  return requestWithFallback(
    '/api/enterprise/erp/restock',
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, item_id: itemId, add_qty: addQty }),
    },
    () => ({ itemId, added: addQty }),
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(raw);
        return {
          itemId: asStr(r.item_id ?? r.itemId, itemId),
          added: asNum(r.added ?? r.add_qty, addQty),
        };
      },
    }
  );
}

const VALID_TONES: EnterpriseBrandContext['tone'][] = [
  'Warm Luxury',
  'Crisp Clinical',
  'Friendly Neighborhood',
  'Bilingual Concierge',
];

function normalizeTone(raw: unknown): EnterpriseBrandContext['tone'] {
  const s = asStr(raw);
  const found = VALID_TONES.find((t) => t.toLowerCase() === s.toLowerCase());
  if (found) return found;
  if (s.toLowerCase().includes('clinical')) return 'Crisp Clinical';
  if (s.toLowerCase().includes('bilingual')) return 'Bilingual Concierge';
  if (s.toLowerCase().includes('neighbor') || s.toLowerCase().includes('friendly')) {
    return 'Friendly Neighborhood';
  }
  return 'Warm Luxury';
}

function normalizeBrandContext(raw: unknown, tenantId: string): EnterpriseBrandContext {
  const root = asRecord(raw);
  const bv = asRecord(root.brand_voice ?? root);
  const ctx = asRecord(root.ai_context);
  const forbiddenRaw = bv.forbiddenPhrases ?? bv.forbidden_phrases;
  const forbiddenPhrases = Array.isArray(forbiddenRaw)
    ? forbiddenRaw.map((p) => asStr(p)).join(', ')
    : asStr(forbiddenRaw, 'cheap, wait on hold, call back later');

  const targetsRaw = Array.isArray(bv.syncedTargets)
    ? bv.syncedTargets
    : Array.isArray(bv.target_agents)
      ? bv.target_agents.map((t) => ({
          target:
            asStr(t).toLowerCase() === 'codex'
              ? 'Codex'
              : asStr(t).toLowerCase() === 'antigravity'
                ? 'Antigravity'
                : 'Claude',
          status: 'Synced' as const,
          lastSyncedAt: asStr(bv.updated_at, 'Today').slice(0, 16),
          checksum: 'sha256:live',
        }))
      : [
          { target: 'Claude' as const, status: 'Synced' as const, lastSyncedAt: 'Just now', checksum: 'sha256:live' },
          { target: 'Codex' as const, status: 'Synced' as const, lastSyncedAt: 'Just now', checksum: 'sha256:live' },
          {
            target: 'Antigravity' as const,
            status: 'Synced' as const,
            lastSyncedAt: 'Just now',
            checksum: 'sha256:live',
          },
        ];

  const syncedTargets: EnterpriseBrandContext['syncedTargets'] = targetsRaw.map((t) => {
    const r = asRecord(t);
    const label = asStr(r.target, 'Claude');
    const target: AiContextTarget =
      label === 'Codex' || label === 'Antigravity' ? label : 'Claude';
    return {
      target,
      status: asStr(r.status, 'Synced') === 'Pending' ? 'Pending' : 'Synced',
      lastSyncedAt: asStr(r.lastSyncedAt ?? r.last_synced_at, 'Just now'),
      checksum: asStr(r.checksum, 'sha256:9f4a1c'),
    };
  });

  const rawJson = bv.structuredContextJson ?? bv.structured_context_json;
  const structuredContextJson =
    typeof rawJson === 'string' && rawJson.trim()
      ? scrubVendorLabel(rawJson)
      : JSON.stringify(
          ctx.business_context ?? {
            tenantId,
            brandName: asStr(bv.brand_name ?? bv.voiceName, 'OmniVoice Studio'),
            persona: asStr(bv.persona_prompt, 'Refined AI concierge'),
            channels: ['OmniVoice WebRTC', 'WhatsApp Business', 'Email', 'Google Calendar'],
          },
          null,
          2
        );

  return {
    voiceName: scrubVendorLabel(
      bv.voiceName ?? bv.voice_name ?? bv.brand_name,
      'Aria — Luxury Concierge (Studio Voice HD)'
    ),
    tone: normalizeTone(bv.tone),
    greetingStyle: asStr(
      bv.greetingStyle ?? bv.greeting_style ?? bv.signature_greeting,
      'Thank you for calling! How may I personalize your visit today?'
    ),
    forbiddenPhrases,
    structuredContextJson,
    syncedTargets,
  };
}

export async function getEnterpriseBrandContext(
  tenantId: string
): Promise<ApiResult<EnterpriseBrandContext>> {
  return requestWithFallback(
    `/api/enterprise/brand-context?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      voiceName: 'Aria — Luxury Concierge (Studio Voice HD)',
      tone: 'Warm Luxury',
      greetingStyle:
        'Thank you for calling Apex MedSpa & Salon! How may I personalize your visit today?',
      forbiddenPhrases: 'cheap, discount-bin, wait on hold, call back later',
      structuredContextJson: JSON.stringify(
        {
          tenantId,
          bookingPolicy: '24h free reschedule, $50 deposit for bridal/balayage > 2h',
          channels: ['OmniVoice WebRTC', 'WhatsApp Business', 'Email', 'Google Calendar'],
          topServices: ['Balayage ($240)', 'HydraFacial ($160)', 'Keratin ($185)'],
        },
        null,
        2
      ),
      syncedTargets: [
        { target: 'Claude', status: 'Synced', lastSyncedAt: 'Today, 10:30 AM', checksum: 'sha256:9f4a1c' },
        { target: 'Codex', status: 'Synced', lastSyncedAt: 'Today, 10:30 AM', checksum: 'sha256:9f4a1c' },
        { target: 'Antigravity', status: 'Synced', lastSyncedAt: 'Today, 10:30 AM', checksum: 'sha256:9f4a1c' },
      ],
    }),
    {
      tenantId,
      normalize: (raw) => normalizeBrandContext(raw, tenantId),
    }
  );
}

export async function updateEnterpriseBrandContext(
  tenantId: string,
  payload: Pick<
    EnterpriseBrandContext,
    'voiceName' | 'tone' | 'greetingStyle' | 'forbiddenPhrases' | 'structuredContextJson'
  >
): Promise<ApiResult<EnterpriseBrandContext>> {
  const nowLabel = 'Just now';
  const checksum = `sha256:${Math.random().toString(16).slice(2, 8)}`;
  return requestWithFallback(
    '/api/enterprise/brand-context',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        brand_name: payload.voiceName,
        voiceName: payload.voiceName,
        tone: payload.tone,
        greetingStyle: payload.greetingStyle,
        signature_greeting: payload.greetingStyle,
        forbiddenPhrases: payload.forbiddenPhrases,
        structuredContextJson: payload.structuredContextJson,
      }),
    },
    () => ({
      ...payload,
      syncedTargets: [
        { target: 'Claude', status: 'Synced', lastSyncedAt: nowLabel, checksum },
        { target: 'Codex', status: 'Synced', lastSyncedAt: nowLabel, checksum },
        { target: 'Antigravity', status: 'Synced', lastSyncedAt: nowLabel, checksum },
      ],
    }),
    {
      tenantId,
      normalize: (raw) => normalizeBrandContext(raw, tenantId),
    }
  );
}

function normalizeAuditReport(raw: unknown): EnterpriseAuditReport {
  const root = asRecord(raw);
  const r = asRecord(root.report ?? root);
  const inner = asRecord(r.report ?? r);
  const rawTopIntents = inner.topIntents ?? inner.top_intents;
  const topIntents = Array.isArray(rawTopIntents)
    ? rawTopIntents.map((i) => asStr(i))
    : [
        'New Appointment Booking',
        'Reschedule / Cancel Request',
        'Service Pricing & Availability',
      ];
  const recommendations = Array.isArray(inner.recommendations)
    ? (inner.recommendations as unknown[]).map((rec) => scrubVendorLabel(rec))
    : inner.whatsapp_summary
      ? [scrubVendorLabel(inner.whatsapp_summary)]
      : ['Maintain sub-400ms routing across primary front-desk reception squad.'];

  return {
    generatedAt: asStr(inner.generatedAt ?? inner.created_at, 'Just now').slice(0, 16),
    resolutionRatePct: asNum(inner.resolutionRatePct ?? inner.resolution_rate_pct, 94.6),
    avgHandleTimeSec: asNum(inner.avgHandleTimeSec ?? inner.avg_handle_time_sec, 134),
    topIntents,
    recommendations,
  };
}

function normalizeVoiceSquad(raw: unknown): EnterpriseVoiceSquad {
  const root = asRecord(raw);
  const sq = asRecord(root.squad ?? root);
  const usage = asRecord(root.minutes ?? sq.usage_30d ?? sq);
  const membersRaw = Array.isArray(sq.members) ? sq.members : [];
  const members: EnterpriseSquadMember[] = membersRaw.map((m, idx) => {
    const r = asRecord(m);
    const statusRaw = asStr(r.status, 'Online').toLowerCase();
    const status: EnterpriseSquadMember['status'] =
      statusRaw === 'busy'
        ? 'Busy'
        : statusRaw === 'standby'
          ? 'Standby'
          : 'Online';
    return {
      id: asStr(r.id ?? r.role_id, `sq-${idx + 1}`),
      name: scrubVendorLabel(r.name ?? r.title ?? r.role_id, `Agent ${idx + 1}`),
      role: scrubVendorLabel(r.role ?? r.description, 'AI Receptionist'),
      model: scrubVendorLabel(r.model ?? r.voice_model, 'GPT-4o + Studio Voice HD'),
      status,
      callsHandledToday: asNum(r.callsHandledToday ?? r.calls_today ?? r.calls_30d, 0),
      avgLatencyMs: asNum(r.avgLatencyMs ?? r.avg_latency_ms, 395),
    };
  });

  const reportsArr = Array.isArray(root.reports) ? root.reports : [];
  const latestRaw = sq.latestAuditReport ?? sq.latest_audit_report ?? reportsArr[0] ?? null;

  return {
    squadName: scrubVendorLabel(sq.squadName ?? sq.squad_name, 'OmniVoice Reception Squad'),
    minutesUsed: asNum(sq.minutesUsed ?? usage.total_minutes ?? usage.minutes_used, 0),
    minutesLimit: asNum(sq.minutesLimit ?? usage.minutes_limit, 5000),
    activeCalls: asNum(sq.activeCalls ?? sq.active_calls, 0),
    members,
    latestAuditReport: latestRaw ? normalizeAuditReport(latestRaw) : null,
  };
}

export async function getEnterpriseVoiceSquad(
  tenantId: string
): Promise<ApiResult<EnterpriseVoiceSquad>> {
  return requestWithFallback(
    `/api/enterprise/voice-squad?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      squadName: 'OmniVoice Salon Reception Squad',
      minutesUsed: 1840,
      minutesLimit: 5000,
      activeCalls: 2,
      members: [
        {
          id: 'sq-1',
          name: 'Aria — Front Desk Receptionist',
          role: 'Greeting, Slot Lookup & Booking',
          model: 'GPT-4o + Studio Voice HD',
          status: 'Online',
          callsHandledToday: 34,
          avgLatencyMs: 390,
        },
        {
          id: 'sq-2',
          name: 'Nova — After-Hours & Reschedule',
          role: '24/7 Calendar & WhatsApp Dispatch',
          model: 'Claude 3.5 Sonnet + Neural Speech HD',
          status: 'Online',
          callsHandledToday: 19,
          avgLatencyMs: 420,
        },
        {
          id: 'sq-3',
          name: 'Atlas — Escalation & VIP Concierge',
          role: 'Billing, Refunds & Owner Handoff',
          model: 'GPT-4o + Studio Voice HD',
          status: 'Standby',
          callsHandledToday: 5,
          avgLatencyMs: 455,
        },
      ],
      latestAuditReport: null,
    }),
    {
      tenantId,
      normalize: normalizeVoiceSquad,
    }
  );
}

export const getEnterpriseVapiSquad = getEnterpriseVoiceSquad;

export async function generateEnterpriseAuditReport(
  tenantId: string
): Promise<ApiResult<EnterpriseAuditReport>> {
  return requestWithFallback(
    '/api/enterprise/voice-squad/audit-report',
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId }),
    },
    () => ({
      generatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      resolutionRatePct: 94.6,
      avgHandleTimeSec: 134,
      topIntents: [
        'New Appointment Booking (48%)',
        'Reschedule / Cancel (24%)',
        'Service Pricing & Prep (19%)',
        'Payment Link Request (9%)',
      ],
      recommendations: [
        'Enable instant Stripe deposit link on Balayage (>2h) bookings to cut no-shows by ~35%.',
        'Restock Olaplex No.1 & HydraFacial Pods before Friday peak (below threshold).',
        'Keep Aria as primary squad router — sub-400ms latency maintained across 34 calls.',
      ],
    }),
    {
      tenantId,
      normalize: normalizeAuditReport,
    }
  );
}

// ---------------------------------------------------------------------------
// 7. Launch Builder Provisioning (/api/provisioning/*)
// ---------------------------------------------------------------------------

export async function getProvisioningState(
  tenantId: string
): Promise<ApiResult<ProvisioningState>> {
  return requestWithFallback(
    `/api/provisioning/state?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      website: null,
      payment_methods: [],
      domains: [],
      telnyx_numbers: [],
      voice_squads: [],
    }),
    { tenantId }
  );
}

export async function saveProvisioningWebsite(payload: {
  tenant_id: string;
  business_name: string;
  tagline: string;
  hero_headline: string;
  services: ProvisioningWebsiteService[];
  primary_color: string;
  html_content?: string;
  slug?: string;
}): Promise<ApiResult<ProvisioningWebsite>> {
  const slug =
    payload.slug ||
    payload.business_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') ||
    'my-business';
  const fallbackWebsite: ProvisioningWebsite = {
    tenant_id: payload.tenant_id,
    slug,
    business_name: payload.business_name,
    tagline: payload.tagline,
    hero_headline: payload.hero_headline,
    services: payload.services,
    primary_color: payload.primary_color,
    published_url: `/sites/${slug}`,
    html_content: payload.html_content ?? '',
    status: 'published',
    updated_at: new Date().toISOString(),
  };
  const res = await requestWithFallback<{ website?: ProvisioningWebsite } | ProvisioningWebsite>(
    '/api/provisioning/website',
    {
      method: 'POST',
      body: JSON.stringify({ ...payload, slug }),
    },
    () => ({ website: fallbackWebsite }),
    { tenantId: payload.tenant_id }
  );
  const website =
    'website' in res.data && res.data.website ? res.data.website : (res.data as ProvisioningWebsite);
  return { data: website, source: res.source };
}

export async function listProvisioningProjects(
  tenantId: string
): Promise<ApiResult<WorkspaceProject[]>> {
  const res = await requestWithFallback<{ projects?: WorkspaceProject[] }>(
    `/api/provisioning/projects?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({ projects: [] }),
    { tenantId }
  );
  return { data: res.data.projects ?? [], source: res.source };
}

export async function upsertProvisioningProject(payload: {
  tenant_id: string;
  project_id?: string;
  project_name: string;
  slug?: string;
  source_type: 'template' | 'github';
  github_repo_url?: string;
  github_branch?: string;
  framework?: string;
  root_directory?: string;
  build_command?: string;
  domain_mode: 'subdomain' | 'custom';
  custom_domain?: string;
  ai_provider: ProjectAiProvider;
  business_name?: string;
  tagline?: string;
  hero_headline?: string;
  primary_color?: string;
  services?: ProvisioningWebsiteService[];
  html_content?: string;
}): Promise<ApiResult<WorkspaceProject>> {
  const slug =
    payload.slug ||
    payload.project_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') ||
    'my-project';
  const customDomain = (payload.custom_domain || '').trim().toLowerCase();
  const subdomainUrl = `https://${slug}.omnivoice.chat`;
  const fallbackProject: WorkspaceProject = {
    id: payload.project_id || `prj_${Date.now().toString(36)}`,
    tenant_id: payload.tenant_id,
    project_name: payload.project_name,
    slug,
    source_type: payload.source_type,
    github_repo_url: payload.github_repo_url || '',
    github_branch: payload.github_branch || 'main',
    framework: payload.framework || 'auto',
    root_directory: payload.root_directory || '.',
    build_command: payload.build_command || '',
    domain_mode: payload.domain_mode,
    custom_domain: customDomain,
    domain_verified: payload.domain_mode === 'subdomain',
    dns_target: 'cname.omnivoice.chat',
    dns_records: customDomain
      ? [
          { type: 'CNAME', host: customDomain.split('.').length > 2 ? customDomain.split('.')[0] : '@', value: 'cname.omnivoice.chat' },
          { type: 'TXT', host: '_omnivoice-verify', value: `ov-site=${slug}` },
        ]
      : [],
    subdomain_url: subdomainUrl,
    live_url: payload.domain_mode === 'custom' && customDomain ? `https://${customDomain}` : subdomainUrl,
    published_url: `/sites/${slug}`,
    ai_provider: payload.ai_provider,
    business_name: payload.business_name || payload.project_name,
    tagline: payload.tagline || '',
    hero_headline: payload.hero_headline || `${payload.project_name} — Live Site`,
    primary_color: payload.primary_color || '#6366f1',
    services: payload.services ?? [],
    html_content: payload.html_content ?? '',
    status: 'published',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const res = await requestWithFallback<{ project?: WorkspaceProject }>(
    '/api/provisioning/projects',
    {
      method: 'POST',
      body: JSON.stringify({ ...payload, slug }),
    },
    () => ({ project: fallbackProject }),
    { tenantId: payload.tenant_id }
  );
  return { data: res.data.project ?? fallbackProject, source: res.source };
}

export async function bindProvisioningProjectDomain(payload: {
  tenant_id: string;
  project_id: string;
  domain_mode: 'subdomain' | 'custom';
  slug?: string;
  custom_domain?: string;
}): Promise<ApiResult<WorkspaceProject | null>> {
  const res = await requestWithFallback<{ project?: WorkspaceProject }>(
    `/api/provisioning/projects/${encodeURIComponent(payload.project_id)}/domain`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => ({ project: undefined }),
    { tenantId: payload.tenant_id }
  );
  return { data: res.data.project ?? null, source: res.source };
}

export async function verifyProjectDomainDns(payload: {
  tenant_id: string;
  project_id: string;
  custom_domain?: string;
}): Promise<import('../types/workspace').ProjectDnsVerificationResult> {
  const res = await fetch(
    `${API_BASE}/api/provisioning/projects/${encodeURIComponent(payload.project_id)}/domain/verify-dns`,
    {
      method: 'POST',
      headers: getWorkspaceAuthHeaders(payload.tenant_id, true),
      body: JSON.stringify({
        tenant_id: payload.tenant_id,
        custom_domain: payload.custom_domain ?? '',
      }),
    }
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof json?.detail === 'string' && json.detail
        ? json.detail
        : `DNS verification failed (HTTP ${res.status})`
    );
  }
  return json as import('../types/workspace').ProjectDnsVerificationResult;
}

export async function syncProjectNamecheapDns(payload: {
  tenant_id: string;
  project_id: string;
  custom_domain?: string;
  api_user?: string;
  api_key?: string;
  username?: string;
  client_ip?: string;
}): Promise<import('../types/workspace').ProjectDnsVerificationResult> {
  const res = await fetch(
    `${API_BASE}/api/provisioning/projects/${encodeURIComponent(payload.project_id)}/domain/namecheap-sync`,
    {
      method: 'POST',
      headers: getWorkspaceAuthHeaders(payload.tenant_id, true),
      body: JSON.stringify(payload),
    }
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof json?.detail === 'string' && json.detail
        ? json.detail
        : `Namecheap API DNS sync failed (HTTP ${res.status})`
    );
  }
  return json as import('../types/workspace').ProjectDnsVerificationResult;
}

export async function fetchWebsiteAiSuggestions(payload: {
  tenant_id: string;
  business_name: string;
  business_goal: string;
  industry?: string;
  slug?: string;
  ai_provider: ProjectAiProvider;
  prompt?: string;
  current_headline?: string;
  current_tagline?: string;
}): Promise<ApiResult<WebsiteAiSuggestion>> {
  const slug =
    (payload.slug || payload.business_name || 'my-business')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'my-business';
  const fallback: WebsiteAiSuggestion = {
    ai_provider: payload.ai_provider,
    provider_label: payload.ai_provider.charAt(0).toUpperCase() + payload.ai_provider.slice(1),
    connected_providers: {
      claude: { connected: false, status: 'available', account_email: '' },
      codex: { connected: false, status: 'available', account_email: '' },
      antigravity: { connected: false, status: 'available', account_email: '' },
      gemini: { connected: false, status: 'available', account_email: '' },
    },
    brain_context_used: { documents: 0, memories: 0, snippets: [] },
    suggested_slug: slug,
    subdomain_url: `https://${slug}.omnivoice.chat`,
    subdomain_available: true,
    suggested_headline: payload.current_headline || `${payload.business_name} — Instant AI Concierge`,
    suggested_tagline: payload.current_tagline || payload.business_goal.slice(0, 96),
    suggested_primary_color: '#6366f1',
    suggested_services: [],
    ai_recommendations: [
      `Subdomain ${slug}.omnivoice.chat ready to activate.`,
    ],
  };
  return requestWithFallback<WebsiteAiSuggestion>(
    '/api/provisioning/website/suggest',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => fallback,
    { tenantId: payload.tenant_id }
  );
}

export async function saveProvisioningPaymentMethod(payload: {
  tenant_id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  billing_email: string;
  cardholder_name: string;
}): Promise<ApiResult<ProvisioningPaymentMethod>> {
  const fallbackPm: ProvisioningPaymentMethod = {
    id: `pm-${Date.now().toString(36)}`,
    tenant_id: payload.tenant_id,
    brand: payload.brand,
    last4: payload.last4,
    exp_month: payload.exp_month,
    exp_year: payload.exp_year,
    billing_email: payload.billing_email,
    cardholder_name: payload.cardholder_name,
    is_default: true,
    created_at: new Date().toISOString(),
  };
  const res = await requestWithFallback<
    { payment_method?: ProvisioningPaymentMethod } | ProvisioningPaymentMethod
  >(
    '/api/provisioning/payment-methods',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => ({ payment_method: fallbackPm }),
    { tenantId: payload.tenant_id }
  );
  const paymentMethod =
    'payment_method' in res.data && res.data.payment_method
      ? res.data.payment_method
      : (res.data as ProvisioningPaymentMethod);
  return { data: paymentMethod, source: res.source };
}

export async function searchProvisioningDomains(
  query: string,
  tenantId: string
): Promise<ApiResult<{ results: DomainSearchResult[] }>> {
  const clean = query
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9.-]/g, '');
  const base = clean.includes('.') ? clean.split('.')[0] : clean || 'mybusiness';
  const res = await requestWithFallback<{
    results: Array<{
      domain?: string;
      domain_name?: string;
      available: boolean;
      price_usd: number;
      registrar: string;
      tld?: string;
    }>;
  }>(
    `/api/provisioning/domains/search?query=${encodeURIComponent(clean)}&tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      results: [
        { domain: `${base}.com`, available: true, price_usd: 13.98, registrar: 'Namecheap', tld: 'com' },
        { domain: `${base}.ai`, available: true, price_usd: 68.88, registrar: 'Namecheap', tld: 'ai' },
        { domain: `${base}.co`, available: true, price_usd: 24.98, registrar: 'Namecheap', tld: 'co' },
        { domain: `${base}.io`, available: true, price_usd: 42.98, registrar: 'Namecheap', tld: 'io' },
      ],
    }),
    { tenantId }
  );
  const normalized: DomainSearchResult[] = (res.data.results ?? []).map((item) => {
    const domain = item.domain ?? item.domain_name ?? '';
    const tld = item.tld ?? (domain.includes('.') ? domain.split('.').pop() || 'com' : 'com');
    return {
      domain,
      available: Boolean(item.available),
      price_usd: Number(item.price_usd ?? 0),
      registrar: item.registrar || 'Namecheap',
      tld,
    };
  });
  return { data: { results: normalized }, source: res.source };
}

export async function purchaseProvisioningDomain(payload: {
  tenant_id: string;
  domain_name: string;
  payment_method_id: string;
  price_usd: number;
}): Promise<ApiResult<ProvisioningDomainOrder>> {
  const fallbackOrder: ProvisioningDomainOrder = {
    id: `dom-${Date.now().toString(36)}`,
    tenant_id: payload.tenant_id,
    domain_name: payload.domain_name,
    registrar: 'Namecheap',
    price_usd: payload.price_usd,
    payment_method_id: payload.payment_method_id,
    status: 'registered_sandbox',
    dns_configured: true,
    created_at: new Date().toISOString(),
  };
  const res = await requestWithFallback<{ order?: ProvisioningDomainOrder } | ProvisioningDomainOrder>(
    '/api/provisioning/domains/purchase',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => ({ order: fallbackOrder }),
    { tenantId: payload.tenant_id }
  );
  const order =
    'order' in res.data && res.data.order ? res.data.order : (res.data as ProvisioningDomainOrder);
  return { data: order, source: res.source };
}

const REGION_FALLBACK_PREFIX: Record<string, string> = {
  US: '+1415',
  UK: '+4420',
  AU: '+6129',
  EU: '+4930',
  CA: '+1416',
  Other: '+6568',
};

export async function searchProvisioningNumbers(
  countryOrRegion: string,
  areaCode: string,
  tenantId: string
): Promise<ApiResult<{ numbers: TelnyxAvailableNumber[] }>> {
  const regionKey = countryOrRegion in REGION_FALLBACK_PREFIX ? countryOrRegion : 'US';
  const code = areaCode.replace(/\D/g, '').slice(0, 3) || '415';
  const prefix = regionKey === 'US' || regionKey === 'CA' ? `+1${code}` : REGION_FALLBACK_PREFIX[regionKey];
  return requestWithFallback(
    `/api/provisioning/numbers/search?region=${encodeURIComponent(countryOrRegion)}&country=${encodeURIComponent(countryOrRegion)}&area_code=${encodeURIComponent(code)}&tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      numbers: [
        {
          phone_number: `${prefix}5550142`,
          country: countryOrRegion,
          area_code: code,
          region: `${regionKey} Local Voice + SMS`,
          monthly_cost_usd: 1.5,
          features: ['voice', 'sms', 'mms'],
        },
        {
          phone_number: `${prefix}5550188`,
          country: countryOrRegion,
          area_code: code,
          region: `${regionKey} Local Voice + SMS`,
          monthly_cost_usd: 1.5,
          features: ['voice', 'sms'],
        },
        {
          phone_number: `${prefix}5550195`,
          country: countryOrRegion,
          area_code: code,
          region: `${regionKey} Concierge Line`,
          monthly_cost_usd: 2.0,
          features: ['voice', 'sms'],
        },
        {
          phone_number: `+18005550199`,
          country: countryOrRegion,
          area_code: '800',
          region: 'Toll-Free',
          monthly_cost_usd: 3.0,
          features: ['voice', 'sms'],
        },
      ],
    }),
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(raw);
        const list = Array.isArray(r.numbers) ? r.numbers : [];
        return {
          numbers: list.map((item) => {
            const n = asRecord(item);
            return {
              phone_number: asStr(n.phone_number),
              country: asStr(n.country, countryOrRegion),
              area_code: asStr(n.area_code, code),
              region: asStr(n.region, `${regionKey} Local`),
              monthly_cost_usd: asNum(n.monthly_cost_usd, 1.5),
              features: Array.isArray(n.features) ? n.features.map((f) => asStr(f)) : ['voice', 'sms'],
            };
          }),
        };
      },
    }
  );
}

export const searchTelnyxNumbers = searchProvisioningNumbers;

export async function listProvisioningNumbers(
  tenantId: string
): Promise<ApiResult<ProvisioningTelnyxNumber[]>> {
  return requestWithFallback(
    `/api/provisioning/numbers?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => [],
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(raw);
        const list = Array.isArray(r.numbers) ? r.numbers : [];
        return list.map((item, idx) => {
          const n = asRecord(item);
          return {
            id: asStr(n.id, `num-${idx + 1}`),
            tenant_id: asStr(n.tenant_id, tenantId),
            phone_number: asStr(n.phone_number, ''),
            telnyx_number_id: asStr(n.provider_number_id ?? n.telnyx_number_id, ''),
            country: asStr(n.country ?? n.region, 'US'),
            area_code: asStr(n.area_code, ''),
            monthly_cost_usd: asNum(n.monthly_cost_usd, 1.0),
            status: asStr(n.status, 'active'),
            created_at: asStr(n.created_at, ''),
          };
        });
      },
    }
  );
}

export async function updateProvisioningNumber(
  tenantId: string,
  numberId: string,
  patch: { status?: string; assigned_agent?: string; agent_id?: string; label?: string }
): Promise<ApiResult<ProvisioningTelnyxNumber>> {
  return requestWithFallback(
    `/api/provisioning/numbers/${encodeURIComponent(numberId)}?tenant_id=${encodeURIComponent(tenantId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ tenant_id: tenantId, ...patch }),
    },
    () => ({
      id: numberId,
      tenant_id: tenantId,
      phone_number: '',
      telnyx_number_id: '',
      country: 'US',
      area_code: '',
      monthly_cost_usd: 1.0,
      status: patch.status || 'active',
      created_at: new Date().toISOString(),
    }),
    {
      tenantId,
      normalize: (raw) => asRecord(raw).number as ProvisioningTelnyxNumber,
    }
  );
}

export async function purchaseProvisioningNumber(payload: {
  tenant_id: string;
  phone_number: string;
  country: string;
  area_code: string;
  monthly_cost_usd: number;
}): Promise<ApiResult<ProvisioningTelnyxNumber> & { requiresTopup?: boolean; errorDetail?: string }> {
  const fallbackNumber: ProvisioningTelnyxNumber = {
    id: `num-${Date.now().toString(36)}`,
    tenant_id: payload.tenant_id,
    phone_number: payload.phone_number,
    telnyx_number_id: `ov-num-${Date.now().toString(36)}`,
    country: payload.country,
    area_code: payload.area_code,
    monthly_cost_usd: payload.monthly_cost_usd,
    status: 'active',
    created_at: new Date().toISOString(),
  };
  try {
    const res = await fetch(`${API_BASE}/api/provisioning/numbers/purchase`, {
      method: 'POST',
      headers: getWorkspaceAuthHeaders(payload.tenant_id, true),
      body: JSON.stringify(payload),
    });
    if (res.status === 402) {
      const errBody = asRecord(await res.json().catch(() => ({})));
      return {
        data: fallbackNumber,
        source: 'live',
        requiresTopup: true,
        errorDetail: asStr(
          errBody.detail,
          'An active plan or positive credit balance is required before purchasing a phone number.'
        ),
      };
    }
    if (!res.ok) {
      const errBody = asRecord(await res.json().catch(() => ({})));
      return {
        data: fallbackNumber,
        source: 'mock',
        errorDetail: asStr(
          errBody.detail,
          `Phone provisioning failed (HTTP ${res.status}).`
        ),
      };
    }
    const json = asRecord(await res.json().catch(() => ({})));
    const number =
      'number' in json && json.number
        ? (json.number as ProvisioningTelnyxNumber)
        : (json as unknown as ProvisioningTelnyxNumber);
    return { data: number, source: 'live' };
  } catch (err) {
    return {
      data: fallbackNumber,
      source: 'mock',
      errorDetail: err instanceof Error ? err.message : 'Network error provisioning phone number.',
    };
  }
}

export const purchaseTelnyxNumber = purchaseProvisioningNumber;

export async function connectProvisioningNumber(payload: {
  tenant_id: string;
  phone_number: string;
  country: string;
  label?: string;
}): Promise<ApiResult<ProvisioningTelnyxNumber>> {
  const fallbackNumber: ProvisioningTelnyxNumber = {
    id: `num-ext-${Date.now().toString(36)}`,
    tenant_id: payload.tenant_id,
    phone_number: payload.phone_number,
    telnyx_number_id: `ov-byon-${Date.now().toString(36)}`,
    country: payload.country,
    area_code: payload.phone_number.replace(/\D/g, '').slice(1, 4) || '000',
    monthly_cost_usd: 0,
    status: 'connected',
    created_at: new Date().toISOString(),
  };
  const res = await requestWithFallback<
    { number?: ProvisioningTelnyxNumber } | ProvisioningTelnyxNumber
  >(
    '/api/provisioning/numbers/connect',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => ({ number: fallbackNumber }),
    { tenantId: payload.tenant_id }
  );
  const number =
    'number' in res.data && res.data.number
      ? res.data.number
      : (res.data as ProvisioningTelnyxNumber);
  return { data: number, source: res.source };
}

export async function assembleProvisioningSquad(payload: {
  tenant_id: string;
  squad_name: string;
  agent_count: number;
  agents: SquadAgentDraft[];
  telnyx_number: string;
  website_url: string;
}): Promise<ApiResult<ProvisioningVoiceSquad>> {
  const fallbackSquad: ProvisioningVoiceSquad = {
    id: `sqd-${Date.now().toString(36)}`,
    tenant_id: payload.tenant_id,
    squad_name: payload.squad_name,
    agent_count: payload.agent_count,
    agents: payload.agents,
    telnyx_number: payload.telnyx_number,
    website_url: payload.website_url,
    vapi_squad_id: `ov-sqd-${Date.now().toString(36)}`,
    vapi_member_ids: payload.agents.map((_, i) => `ov-asst-${i + 1}`),
    status: 'assembled',
    created_at: new Date().toISOString(),
  };
  const res = await requestWithFallback<{ squad?: ProvisioningVoiceSquad } | ProvisioningVoiceSquad>(
    '/api/provisioning/squads/assemble',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => ({ squad: fallbackSquad }),
    { tenantId: payload.tenant_id }
  );
  const squad =
    'squad' in res.data && res.data.squad ? res.data.squad : (res.data as ProvisioningVoiceSquad);
  return { data: squad, source: res.source };
}

// ---------------------------------------------------------------------------
// 8. Phase 1 Core Workspace APIs (Agents, Call Logs, Feedback, MCP, Support)
// ---------------------------------------------------------------------------

function normalizeWorkspaceAgent(raw: unknown): AIAgent {
  const r = asRecord(raw);
  const channelsRaw = Array.isArray(r.channels) ? r.channels : ['Voice', 'WhatsApp', 'Web'];
  const statusRaw = asStr(r.status, 'Active');
  const status: AIAgent['status'] =
    statusRaw === 'Paused' ? 'Paused' : statusRaw === 'Inactive' ? 'Inactive' : 'Active';
  const histRaw = Array.isArray(r.activityHistory ?? r.activity_history ?? r.tasks)
    ? ((r.activityHistory ?? r.activity_history ?? r.tasks) as unknown[])
    : [];
  const vapiSquadConfigRaw = r.vapiSquadConfig ?? r.vapi_squad_config;
  const vapiSquadConfig: VapiSquadConfig | undefined =
    vapiSquadConfigRaw && typeof vapiSquadConfigRaw === 'object' && !Array.isArray(vapiSquadConfigRaw)
      ? (vapiSquadConfigRaw as VapiSquadConfig)
      : undefined;
  const marketplaceMetaRaw = r.marketplaceMeta ?? r.marketplace_meta;
  const marketplaceMeta: AgentMarketplaceMeta | undefined =
    marketplaceMetaRaw && typeof marketplaceMetaRaw === 'object' && !Array.isArray(marketplaceMetaRaw)
      ? (marketplaceMetaRaw as AgentMarketplaceMeta)
      : undefined;
  return {
    id: asStr(r.id, `ag-${Date.now().toString(36)}`),
    name: asStr(r.name, 'AI Specialist'),
    roleTitle: asStr(r.roleTitle ?? r.role_title ?? r.specialty ?? r.role, 'AI Receptionist'),
    agentType: asStr(r.agentType ?? r.agent_type, 'custom'),
    status,
    assignedNumber: asStr(r.assignedNumber ?? r.assigned_number, 'Unassigned'),
    channels: channelsRaw.map((c) => asStr(c)) as AIAgent['channels'],
    callsHandled: asNum(r.callsHandled ?? r.calls_handled, 0),
    aiResolutionRate: asNum(r.aiResolutionRate ?? r.ai_resolution_rate, 92.5),
    avgHandleTime: asStr(r.avgHandleTime ?? r.avg_handle_time, '2m 10s'),
    csat: asNum(r.csat, 4.9),
    voiceModel: scrubVendorLabel(r.voiceModel ?? r.voice_model, 'Neural Clarity v3 (Warm)'),
    language: asStr(r.language, 'English (US)'),
    greetingScript: asStr(
      r.greetingScript ?? r.greeting_script ?? r.instructions,
      'Hello! How can I assist you today?'
    ),
    instructions: asStr(r.instructions, ''),
    workingHours: asStr(r.workingHours ?? r.working_hours, '24/7 Autonomous Coverage'),
    escalationThreshold: asStr(
      r.escalationThreshold ?? r.escalation_threshold,
      'Confidence < 80% or VIP Request'
    ),
    autoWhatsAppReminder: Boolean(r.autoWhatsAppReminder ?? r.auto_whatsapp_reminder ?? true),
    autoEmailReminder: Boolean(r.autoEmailReminder ?? r.auto_email_reminder ?? true),
    vapiSquadConfig,
    marketplaceMeta,
    activityHistory: histRaw.map((h, i) => {
      const hr = asRecord(h);
      return {
        id: asStr(hr.id, `ah-${i}`),
        timestamp: asStr(hr.timestamp ?? hr.created_at, 'Just now'),
        action: asStr(hr.action ?? hr.title, 'Task Assigned'),
        detail: asStr(hr.detail ?? hr.description, ''),
      };
    }),
  };
}

export async function listWorkspaceAgents(tenantId: string): Promise<ApiResult<AIAgent[]>> {
  return requestWithFallback(
    `/api/workspace/agents?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => [],
    {
      tenantId,
      normalize: (raw) => {
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(asRecord(raw).agents)
            ? (asRecord(raw).agents as unknown[])
            : [];
        return list.map(normalizeWorkspaceAgent);
      },
    }
  );
}

export async function createWorkspaceAgent(
  tenantId: string,
  agent: Partial<AIAgent> & { name: string; agentType?: string }
): Promise<ApiResult<AIAgent>> {
  const fallbackAgent = normalizeWorkspaceAgent(agent);
  return requestWithFallback(
    '/api/workspace/agents',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        name: agent.name,
        role_title: agent.roleTitle,
        agent_type: agent.agentType ?? 'receptionist',
        voice_model: agent.voiceModel,
        language: agent.language,
        greeting_script: agent.greetingScript,
        instructions: agent.instructions,
        assigned_number: agent.assignedNumber,
        channels: agent.channels,
        vapi_squad_config: agent.vapiSquadConfig,
        marketplace_meta: agent.marketplaceMeta,
      }),
    },
    () => fallbackAgent,
    {
      tenantId,
      normalize: (raw) => normalizeWorkspaceAgent(asRecord(raw).agent ?? raw),
    }
  );
}

export async function updateWorkspaceAgent(
  tenantId: string,
  agentId: string,
  patch: Partial<AIAgent> & { agentType?: string; instructions?: string }
): Promise<ApiResult<AIAgent>> {
  return requestWithFallback(
    `/api/workspace/agents/${encodeURIComponent(agentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        tenant_id: tenantId,
        name: patch.name,
        role_title: patch.roleTitle,
        agent_type: patch.agentType,
        language: patch.language,
        assigned_number: patch.assignedNumber,
        channels: patch.channels,
        instructions: patch.instructions,
        status: patch.status,
        greeting_script: patch.greetingScript,
        working_hours: patch.workingHours,
        escalation_threshold: patch.escalationThreshold,
        voice_model: patch.voiceModel,
        auto_whatsapp_reminder: patch.autoWhatsAppReminder,
        auto_email_reminder: patch.autoEmailReminder,
        vapi_squad_config: patch.vapiSquadConfig,
        marketplace_meta: patch.marketplaceMeta,
      }),
    },
    () => normalizeWorkspaceAgent({ id: agentId, ...patch }),
    {
      tenantId,
      normalize: (raw) => normalizeWorkspaceAgent(asRecord(raw).agent ?? raw),
    }
  );
}

export async function deleteWorkspaceAgent(
  tenantId: string,
  agentId: string
): Promise<ApiResult<{ deleted: boolean; id: string }>> {
  return requestWithFallback(
    `/api/workspace/agents/${encodeURIComponent(agentId)}?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'DELETE' },
    () => ({ deleted: true, id: agentId }),
    { tenantId }
  );
}

export async function assignAgentTask(
  tenantId: string,
  agentId: string,
  task: { title: string; detail: string }
): Promise<ApiResult<{ id: string; timestamp: string; action: string; detail: string }>> {
  return requestWithFallback(
    `/api/workspace/agents/${encodeURIComponent(agentId)}/tasks`,
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        title: task.title,
        description: task.detail,
        detail: task.detail,
      }),
    },
    () => ({
      id: `ah-${Date.now()}`,
      timestamp: 'Just now',
      action: task.title,
      detail: task.detail,
    }),
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(asRecord(raw).task ?? raw);
        return {
          id: asStr(r.id, `ah-${Date.now()}`),
          timestamp: asStr(r.timestamp ?? r.created_at, 'Just now'),
          action: asStr(r.action ?? r.title, task.title),
          detail: asStr(r.detail ?? r.description, task.detail),
        };
      },
    }
  );
}

export async function listAgentMarketplaceCatalog(
  tenantId: string,
  options?: { field?: string; q?: string }
): Promise<ApiResult<AgentMarketplaceCatalogResponse>> {
  const params = new URLSearchParams({ tenant_id: tenantId });
  if (options?.field && options.field !== 'all') params.set('field', options.field);
  if (options?.q && options.q.trim()) params.set('q', options.q.trim());
  const emptyFallback: AgentMarketplaceCatalogResponse = {
    catalog: [],
    total_templates: 0,
    filtered_count: 0,
    installed_count: 0,
    total_catalog_monthly_usd: 0,
    fields: [],
  };
  return requestWithFallback(
    `/api/workspace/agents/marketplace?${params.toString()}`,
    { method: 'GET' },
    () => emptyFallback,
    {
      tenantId,
      normalize: (raw) => {
        const rec = asRecord(raw);
        const catalog = Array.isArray(rec.catalog)
          ? (rec.catalog as MarketplaceAgentTemplate[])
          : [];
        const fields = Array.isArray(rec.fields)
          ? (rec.fields as { id: string; label: string }[])
          : [];
        return {
          catalog,
          total_templates: asNum(rec.total_templates, catalog.length),
          filtered_count: asNum(rec.filtered_count, catalog.length),
          installed_count: asNum(rec.installed_count, 0),
          total_catalog_monthly_usd: asNum(rec.total_catalog_monthly_usd, 0),
          fields,
        };
      },
    }
  );
}

export async function deployMarketplaceAgent(
  tenantId: string,
  payload: {
    slug: string;
    assignedNumber?: string;
    customName?: string;
    customPriceMonthlyUsd?: number;
    listedForSale?: boolean;
  }
): Promise<ApiResult<AIAgent>> {
  return requestWithFallback(
    '/api/workspace/agents/marketplace/deploy',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        slug: payload.slug,
        assigned_number: payload.assignedNumber ?? '',
        custom_name: payload.customName,
        custom_price_monthly_usd: payload.customPriceMonthlyUsd,
        listed_for_sale: payload.listedForSale ?? true,
      }),
    },
    () =>
      normalizeWorkspaceAgent({
        name: payload.customName || payload.slug,
        roleTitle: 'Marketplace AI Agent',
        assignedNumber: payload.assignedNumber || 'Unassigned',
      }),
    {
      tenantId,
      normalize: (raw) => normalizeWorkspaceAgent(asRecord(raw).agent ?? raw),
    }
  );
}

export async function deployMarketplaceBundle(
  tenantId: string,
  payload?: {
    slugs?: string[];
    squadName?: string;
    assignedNumber?: string;
    websiteUrl?: string;
  }
): Promise<
  ApiResult<{
    agents: AIAgent[];
    newlyCreatedCount: number;
    skippedExistingSlugs: string[];
    squad: Record<string, unknown>;
    vapiSquadManifest: Record<string, unknown>;
  }>
> {
  return requestWithFallback(
    '/api/workspace/agents/marketplace/deploy-bundle',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        slugs: payload?.slugs,
        squad_name: payload?.squadName || 'OmniVoice Enterprise 11-Agent Squad',
        assigned_number: payload?.assignedNumber ?? '',
        website_url: payload?.websiteUrl ?? '',
      }),
    },
    () => ({
      agents: [],
      newlyCreatedCount: 0,
      skippedExistingSlugs: [],
      squad: {},
      vapiSquadManifest: {},
    }),
    {
      tenantId,
      normalize: (raw) => {
        const rec = asRecord(raw);
        const agentsRaw = Array.isArray(rec.agents) ? rec.agents : [];
        return {
          agents: agentsRaw.map(normalizeWorkspaceAgent),
          newlyCreatedCount: asNum(rec.newly_created_count, agentsRaw.length),
          skippedExistingSlugs: Array.isArray(rec.skipped_existing_slugs)
            ? (rec.skipped_existing_slugs as string[])
            : [],
          squad: asRecord(rec.squad),
          vapiSquadManifest: asRecord(rec.vapi_squad_manifest),
        };
      },
    }
  );
}

export type EnrichedVoiceCallRecord = CallLogRecord & {
  costUsd?: number;
  costBreakdown?: {
    total_usd: number;
    engine_usd: number;
    llm_usd: number;
    stt_usd: number;
    tts_usd: number;
    transport_usd: number;
  };
};

export interface LiveAppointmentRecord {
  id: string;
  callerName: string;
  callerPhone: string;
  callerEmail: string;
  serviceName: string;
  bookingTime: string;
  startTime: string;
  endTime: string;
  status: string;
  channel: string;
  stylistName: string;
  assignedAgent: string;
  assignedTeammate: string;
  callId: string;
  notes: string;
  createdAt: string;
}

export interface VoiceCallLogResponse {
  source: 'live_voice' | 'local_store' | 'workspace_seed';
  vapiConfigured?: boolean;
  credentialSource?: string;
  callLogs: EnrichedVoiceCallRecord[];
}

export interface DashboardLiveResponse {
  source: 'live_voice' | 'local_store' | 'workspace_seed';
  vapiConnected: boolean;
  credentialSource: string;
  syncedAt: string;
  totalCalls: number;
  callLogs: EnrichedVoiceCallRecord[];
  totalAppointments: number;
  appointments: LiveAppointmentRecord[];
}

export interface VapiImportResponse extends DashboardLiveResponse {
  importedAssistants: number;
  importedPhoneNumbers: number;
  importedCalls: number;
  importedAppointments: number;
  errors: string[];
}

function normalizeVoiceCallLogRecord(
  item: unknown,
  fallbackAgentName = 'OmniVoice Concierge'
): EnrichedVoiceCallRecord {
  const r = asRecord(item);
  const outcomeMap: Record<string, CallOutcome> = {
    'Appointment Booked': 'Appointment Booked',
    booked: 'Appointment Booked',
    Rescheduled: 'Rescheduled',
    rescheduled: 'Rescheduled',
    Transferred: 'Transferred',
    escalated: 'Transferred',
    Voicemail: 'Voicemail',
  };
  const durationSec = asNum(r.duration_seconds, 0);
  const createdAt = asStr(r.created_at, new Date().toISOString());
  const rawOutcome = asStr(r.call_outcome, 'Info Provided');
  const rawSentiment = asStr(r.sentiment, 'Neutral').toLowerCase();
  const sentiment: Sentiment =
    rawSentiment === 'positive'
      ? 'Positive'
      : rawSentiment === 'negative' || rawSentiment === 'frustrated'
        ? 'Negative'
        : 'Neutral';
  const rawStatus = asStr(r.status, 'Answered');
  const status: CallStatus =
    rawStatus === 'Missed' ? 'Missed' : rawStatus === 'Escalated' ? 'Escalated' : 'Answered';
  const transcriptText = asStr(r.transcript).trim();
  const transcript = transcriptText
    ? transcriptText
        .split('\n')
        .filter(Boolean)
        .map((line, idx) => {
          const lower = line.toLowerCase();
          const isAi =
            lower.startsWith('ai') ||
            lower.startsWith('assistant') ||
            lower.startsWith('bot');
          return {
            id: `t-${idx}`,
            speaker: (isAi ? 'AI Agent' : 'Caller') as 'AI Agent' | 'Caller',
            time: `${Math.floor(idx * 6)}s`,
            text: line.replace(/^(ai|assistant|bot|caller|user):\s*/i, ''),
          };
        })
    : [];
  const cbRaw = asRecord(r.cost_breakdown);
  const mins = Math.max(0, durationSec / 60);
  const engine_usd = asNum(cbRaw.vapi_usd ?? cbRaw.engine_usd, Number((mins * 0.05).toFixed(4)));
  const llm_usd = asNum(cbRaw.llm_usd, Number((mins * 0.035).toFixed(4)));
  const stt_usd = asNum(cbRaw.stt_usd, Number((mins * 0.015).toFixed(4)));
  const tts_usd = asNum(cbRaw.tts_usd, Number((mins * 0.025).toFixed(4)));
  const transport_usd = asNum(cbRaw.transport_usd, Number((mins * 0.015).toFixed(4)));
  const total_usd = asNum(
    cbRaw.total_usd,
    Number((engine_usd + llm_usd + stt_usd + tts_usd + transport_usd).toFixed(4))
  );
  const insRaw = asRecord(r.insights);
  const ts = Date.parse(createdAt);
  const minsLabel = Math.floor(durationSec / 60);
  const remLabel = durationSec % 60;
  const durationLabel = `${minsLabel}m ${String(remLabel).padStart(2, '0')}s`;
  const resolvedAgent = scrubVendorLabel(r.assigned_agent ?? r.agent_name, fallbackAgentName);

  return {
    id: asStr(r.call_id ?? r.id, `call-${Math.random().toString(36).slice(2, 8)}`),
    callerName: asStr(r.caller_name, 'Inbound Caller'),
    phoneNumber: asStr(r.caller_phone, 'Unknown'),
    customerId: asStr(r.customer_id, ''),
    dateTime: createdAt.replace('T', ' ').slice(0, 16),
    timestampMs: Number.isNaN(ts) ? Date.now() : ts,
    durationSec,
    durationLabel,
    status,
    agentId: asStr(r.assistant_id, 'voice-live'),
    agentName: resolvedAgent,
    assignedAgent: resolvedAgent,
    assignedTeammate: asStr(r.assigned_teammate) || undefined,
    appointmentTime: asStr(r.appointment_time) || undefined,
    appointmentEndTime: asStr(r.appointment_end_time) || undefined,
    appointmentStatus: asStr(r.appointment_status) || undefined,
    serviceName: asStr(r.service_name) || undefined,
    outcome: outcomeMap[rawOutcome] ?? 'Info Provided',
    sentiment,
    summary: scrubVendorLabel(r.summary, 'AI voice session completed.'),
    recordingUrl: r.recording_url ? asStr(r.recording_url) : undefined,
    insights: {
      leadPotential: asStr(
        insRaw.lead_potential ?? insRaw.leadPotential,
        sentiment === 'Positive' ? 'High' : sentiment === 'Neutral' ? 'Medium' : 'Low'
      ),
      positiveSignals: Array.isArray(insRaw.positive_signals ?? insRaw.positiveSignals)
        ? ((insRaw.positive_signals ?? insRaw.positiveSignals) as unknown[]).map((s) => asStr(s))
        : sentiment === 'Positive'
          ? ['Confirmed appointment intent', 'Engaged tone']
          : [],
      customerReport: asStr(
        insRaw.customer_report ?? insRaw.customerReport,
        scrubVendorLabel(r.summary, 'Call completed with structured AI summary.')
      ),
      sentimentScore: asNum(
        insRaw.sentiment_score ?? insRaw.sentimentScore,
        sentiment === 'Positive' ? 92 : sentiment === 'Neutral' ? 74 : 42
      ),
    },
    transcript,
    timeline: [
      { time: createdAt.slice(11, 16) || '00:00', label: 'AI Voice Session Connected' },
      { time: durationLabel, label: `Outcome: ${outcomeMap[rawOutcome] ?? rawOutcome}` },
    ],
    costUsd: total_usd,
    costBreakdown: {
      total_usd,
      engine_usd,
      llm_usd,
      stt_usd,
      tts_usd,
      transport_usd,
    },
  };
}

function normalizeLiveAppointmentRecord(
  item: unknown,
  fallbackAgentName = 'OmniVoice Concierge'
): LiveAppointmentRecord {
  const r = asRecord(item);
  const startTime = asStr(r.booking_time ?? r.start_time);
  return {
    id: asStr(r.id),
    callerName: asStr(r.caller_name, 'Customer'),
    callerPhone: asStr(r.caller_phone),
    callerEmail: asStr(r.caller_email),
    serviceName: asStr(r.service_name, 'Appointment'),
    bookingTime: startTime,
    startTime,
    endTime: asStr(r.end_time),
    status: asStr(r.status, 'confirmed'),
    channel: asStr(r.channel, 'voice'),
    stylistName: asStr(r.stylist_name),
    assignedAgent: scrubVendorLabel(r.assigned_agent, fallbackAgentName),
    assignedTeammate: asStr(r.assigned_teammate),
    callId: asStr(r.call_id),
    notes: asStr(r.notes),
    createdAt: asStr(r.created_at),
  };
}

export async function getVoiceCallLogs(
  tenantId: string,
  fallbackAgentName = 'OmniVoice Concierge'
): Promise<ApiResult<VoiceCallLogResponse>> {
  return requestWithFallback<VoiceCallLogResponse>(
    `/api/voice/call-logs?tenant_id=${encodeURIComponent(tenantId)}&limit=200`,
    { method: 'GET' },
    () => ({ source: 'workspace_seed' as const, callLogs: [] }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const list = Array.isArray(root.call_logs) ? root.call_logs : [];
        const srcRaw = asStr(root.source, 'local_store');
        const source: VoiceCallLogResponse['source'] =
          srcRaw === 'vapi_api' || srcRaw === 'live_voice' ? 'live_voice' : 'local_store';
        return {
          source,
          vapiConfigured: Boolean(root.vapi_configured),
          credentialSource: asStr(root.credential_source, 'platform_default'),
          callLogs: list.map((item) => normalizeVoiceCallLogRecord(item, fallbackAgentName)),
        };
      },
    }
  );
}

export async function getWorkspaceDashboardLive(
  tenantId: string,
  fallbackAgentName = 'OmniVoice Concierge',
  limit = 200
): Promise<ApiResult<DashboardLiveResponse>> {
  return requestWithFallback<DashboardLiveResponse>(
    `/api/voice/dashboard-live?tenant_id=${encodeURIComponent(tenantId)}&limit=${limit}`,
    { method: 'GET' },
    () => ({
      source: 'workspace_seed',
      vapiConnected: false,
      credentialSource: 'platform_default',
      syncedAt: '',
      totalCalls: 0,
      callLogs: [],
      totalAppointments: 0,
      appointments: [],
    }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const callsRaw = Array.isArray(root.call_logs) ? root.call_logs : [];
        const apptsRaw = Array.isArray(root.appointments) ? root.appointments : [];
        const srcRaw = asStr(root.source, 'local_store');
        const source: DashboardLiveResponse['source'] =
          srcRaw === 'vapi_api' || srcRaw === 'live_voice' ? 'live_voice' : 'local_store';
        const callLogs = callsRaw.map((item) => normalizeVoiceCallLogRecord(item, fallbackAgentName));
        const appointments = apptsRaw.map((item) =>
          normalizeLiveAppointmentRecord(item, fallbackAgentName)
        );
        return {
          source,
          vapiConnected: Boolean(root.vapi_connected),
          credentialSource: asStr(root.credential_source, 'platform_default'),
          syncedAt: asStr(root.synced_at),
          totalCalls: asNum(root.total_calls, callLogs.length),
          callLogs,
          totalAppointments: asNum(root.total_appointments, appointments.length),
          appointments,
        };
      },
    }
  );
}

export async function importWorkspaceVapiAccount(
  tenantId: string,
  fallbackAgentName = 'OmniVoice Concierge',
  maxCalls = 250
): Promise<ApiResult<VapiImportResponse>> {
  return requestWithFallback<VapiImportResponse>(
    `/api/voice/vapi-import?tenant_id=${encodeURIComponent(tenantId)}&max_calls=${maxCalls}`,
    { method: 'POST' },
    () => ({
      source: 'workspace_seed',
      vapiConnected: false,
      credentialSource: 'platform_default',
      syncedAt: '',
      totalCalls: 0,
      callLogs: [],
      totalAppointments: 0,
      appointments: [],
      importedAssistants: 0,
      importedPhoneNumbers: 0,
      importedCalls: 0,
      importedAppointments: 0,
      errors: [],
    }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const callsRaw = Array.isArray(root.call_logs) ? root.call_logs : [];
        const apptsRaw = Array.isArray(root.appointments) ? root.appointments : [];
        const callLogs = callsRaw.map((item) => normalizeVoiceCallLogRecord(item, fallbackAgentName));
        const appointments = apptsRaw.map((item) =>
          normalizeLiveAppointmentRecord(item, fallbackAgentName)
        );
        return {
          source: asStr(root.status) === 'success' ? 'live_voice' : 'local_store',
          vapiConnected: asStr(root.status) === 'success',
          credentialSource: asStr(root.credential_source, 'platform_default'),
          syncedAt: asStr(root.synced_at),
          totalCalls: callLogs.length,
          callLogs,
          totalAppointments: appointments.length,
          appointments,
          importedAssistants: asNum(root.imported_assistants, 0),
          importedPhoneNumbers: asNum(root.imported_phone_numbers, 0),
          importedCalls: asNum(root.imported_calls, 0),
          importedAppointments: asNum(root.imported_appointments, 0),
          errors: Array.isArray(root.errors) ? root.errors.map((e) => asStr(e)) : [],
        };
      },
    }
  );
}

export interface FeedbackSummaryPayload {
  activeCustomers: number;
  inactiveCustomers: number;
  hotLeads: number;
  warmLeads: number;
  coldLeads: number;
  avgQualityScore: number;
  positivePct: number;
  needsAttentionCount: number;
  records: (FeedbackRecord & { recordingUrl?: string })[];
}

export async function getFeedbackSummary(
  tenantId: string
): Promise<ApiResult<FeedbackSummaryPayload>> {
  return requestWithFallback(
    `/api/workspace/feedback/summary?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      activeCustomers: 0,
      inactiveCustomers: 0,
      hotLeads: 0,
      warmLeads: 0,
      coldLeads: 0,
      avgQualityScore: 0,
      positivePct: 0,
      needsAttentionCount: 0,
      records: [],
    }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const s = asRecord(root.summary ?? root);
        const listRaw = Array.isArray(s.records ?? s.items ?? s.feedback)
          ? ((s.records ?? s.items ?? s.feedback) as unknown[])
          : [];
        const records = listRaw.map((item, idx) => {
          const r = asRecord(item);
          const sentRaw = asStr(r.sentiment, 'Positive');
          const sentiment: Sentiment =
            sentRaw === 'Negative' ? 'Negative' : sentRaw === 'Neutral' ? 'Neutral' : 'Positive';
          const tempRaw = asStr(r.temperature, sentiment === 'Positive' ? 'Hot' : 'Warm');
          const temperature: 'Hot' | 'Warm' | 'Cold' =
            tempRaw === 'Cold' ? 'Cold' : tempRaw === 'Warm' ? 'Warm' : 'Hot';
          return {
            id: asStr(r.id, `fb-${idx + 1}`),
            customerName: asStr(r.customerName ?? r.customer_name, 'Client'),
            customerId: asStr(r.customerId ?? r.customer_id, ''),
            callId: asStr(r.callId ?? r.call_id, ''),
            agentName: asStr(r.agentName ?? r.agent_name, 'OmniVoice Concierge'),
            channel: asStr(r.channel, 'Voice') as FeedbackRecord['channel'],
            sentiment,
            engagementStatus: (asStr(r.engagement_status ?? r.engagementStatus, 'Active') === 'Inactive'
              ? 'Inactive'
              : 'Active') as 'Active' | 'Inactive',
            temperature,
            rating: asNum(r.rating, 4.8),
            qualityScore: asNum(r.qualityScore ?? r.quality_score, 92),
            date: asStr(r.date ?? r.created_at, 'Today').slice(0, 10),
            comment: asStr(r.comment, ''),
            aiCallSummary: scrubVendorLabel(r.aiCallSummary ?? r.ai_call_summary, ''),
            recordingUrl: r.recording_url ? asStr(r.recording_url) : undefined,
          };
        });
        return {
          activeCustomers: asNum(s.active_customers ?? s.activeCustomers, 0),
          inactiveCustomers: asNum(s.inactive_customers ?? s.inactiveCustomers, 0),
          hotLeads: asNum(s.hot_leads ?? s.hotLeads, 0),
          warmLeads: asNum(s.warm_leads ?? s.warmLeads, 0),
          coldLeads: asNum(s.cold_leads ?? s.coldLeads, 0),
          avgQualityScore: asNum(s.avg_quality_score ?? s.avgQualityScore, 0),
          positivePct: asNum(s.positive_pct ?? s.positivePct, 0),
          needsAttentionCount: asNum(s.needs_attention_count ?? s.needsAttentionCount, 0),
          records,
        };
      },
    }
  );
}

// MCP Tokens (/api/mcp/tokens)
export interface McpTokenRecord {
  id: string;
  label: string;
  maskedToken: string;
  prefix: string;
  scopes: string[];
  rateLimitRpm: number;
  rateLimitDaily: number;
  requestsUsedToday: number;
  requestsRemainingToday: number;
  createdAt: string;
  lastUsed: string;
  status: 'Active' | 'Revoked';
  rawToken?: string;
  mcpConfig?: Record<string, unknown>;
}

export async function listMcpTokens(tenantId: string): Promise<ApiResult<McpTokenRecord[]>> {
  return requestWithFallback(
    `/api/mcp/tokens?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => [],
    {
      tenantId,
      normalize: (raw) => {
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(asRecord(raw).tokens)
            ? (asRecord(raw).tokens as unknown[])
            : [];
        return list.map((item, idx) => {
          const r = asRecord(item);
          const prefix = asStr(r.prefix ?? r.token_prefix, 'ov_live');
          const rpm = asNum(r.rate_limit_rpm, 60);
          const daily = asNum(r.rate_limit_daily, 5000);
          const usedToday = asNum(r.requests_used_today, 0);
          const remainingToday =
            r.requests_remaining_today != null
              ? asNum(r.requests_remaining_today, Math.max(0, daily - usedToday))
              : Math.max(0, daily - usedToday);
          return {
            id: asStr(r.id, `mcp-${idx + 1}`),
            label: asStr(r.label ?? r.name, 'MCP Client'),
            maskedToken: asStr(r.masked_token ?? r.maskedToken, `${prefix}_••••••••`),
            prefix,
            scopes: Array.isArray(r.scopes) ? r.scopes.map((s) => asStr(s)) : ['mcp:read', 'mcp:write'],
            rateLimitRpm: rpm,
            rateLimitDaily: daily,
            requestsUsedToday: usedToday,
            requestsRemainingToday: remainingToday,
            createdAt: asStr(r.created_at ?? r.createdAt, 'Today').slice(0, 10),
            lastUsed: asStr(r.last_used ?? r.lastUsed ?? r.last_used_at, 'Never'),
            status:
              r.active === false ||
              Boolean(r.revoked_at) ||
              asStr(r.status, 'Active').toLowerCase() === 'revoked'
                ? 'Revoked'
                : 'Active',
          };
        });
      },
    }
  );
}

export async function createMcpToken(
  tenantId: string,
  payload: { label: string; scopes: string[]; rate_limit_rpm?: number; rate_limit_daily?: number }
): Promise<ApiResult<McpTokenRecord>> {
  const randomSuffix = Math.random().toString(36).slice(2, 10);
  const rawToken = `ov_live_${randomSuffix}${Date.now().toString(36)}`;
  const rpm = payload.rate_limit_rpm ?? 60;
  const daily = payload.rate_limit_daily ?? 5000;
  return requestWithFallback(
    '/api/mcp/tokens',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        label: payload.label,
        scopes: payload.scopes,
        rate_limit_rpm: rpm,
        rate_limit_daily: daily,
      }),
    },
    () => ({
      id: `mcp-${Date.now().toString(36)}`,
      label: payload.label,
      maskedToken: `ov_live_••••••••${rawToken.slice(-4)}`,
      prefix: 'ov_live',
      scopes: payload.scopes,
      rateLimitRpm: rpm,
      rateLimitDaily: daily,
      requestsUsedToday: 0,
      requestsRemainingToday: daily,
      createdAt: new Date().toISOString().split('T')[0],
      lastUsed: 'Never',
      status: 'Active',
      rawToken,
    }),
    {
      tenantId,
      normalize: (raw) => {
        const root = asRecord(raw);
        const r = asRecord(root.token ?? root);
        const full = asStr(
          root.plaintext_token ?? root.raw_token ?? r.plaintext_token ?? r.raw_token ?? r.token,
          rawToken
        );
        const respRpm = asNum(r.rate_limit_rpm, rpm);
        const respDaily = asNum(r.rate_limit_daily, daily);
        return {
          id: asStr(r.id, `mcp-${Date.now().toString(36)}`),
          label: asStr(r.label, payload.label),
          maskedToken: asStr(r.masked_token ?? r.maskedToken, `ov_live_••••••••${full.slice(-4)}`),
          prefix: asStr(r.prefix ?? r.token_prefix, 'ov_live'),
          scopes: Array.isArray(r.scopes) ? r.scopes.map((s) => asStr(s)) : payload.scopes,
          rateLimitRpm: respRpm,
          rateLimitDaily: respDaily,
          requestsUsedToday: asNum(r.requests_used_today, 0),
          requestsRemainingToday: asNum(r.requests_remaining_today, respDaily),
          createdAt: asStr(r.created_at, new Date().toISOString().split('T')[0]).slice(0, 10),
          lastUsed: 'Never',
          status: 'Active',
          rawToken: full,
          mcpConfig: asRecord(root.mcp_config),
        };
      },
    }
  );
}

export async function updateMcpTokenPolicy(
  tenantId: string,
  tokenId: string,
  payload: { scopes?: string[]; rate_limit_rpm?: number; rate_limit_daily?: number }
): Promise<ApiResult<{ scopes: string[]; rate_limit_rpm: number; rate_limit_daily: number }>> {
  return requestWithFallback(
    `/api/mcp/tokens/${encodeURIComponent(tokenId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        tenant_id: tenantId,
        ...payload,
      }),
    },
    () => ({
      scopes: payload.scopes ?? ['mcp:read'],
      rate_limit_rpm: payload.rate_limit_rpm ?? 60,
      rate_limit_daily: payload.rate_limit_daily ?? 5000,
    }),
    { tenantId }
  );
}

export async function revokeMcpToken(
  tenantId: string,
  tokenId: string
): Promise<ApiResult<{ revoked: boolean }>> {
  return requestWithFallback(
    `/api/mcp/tokens/${encodeURIComponent(tokenId)}?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'DELETE' },
    () => ({ revoked: true }),
    { tenantId }
  );
}

export async function revokeAllMcpTokens(
  tenantId: string
): Promise<ApiResult<{ revoked_count: number }>> {
  return requestWithFallback(
    `/api/mcp/tokens/revoke-all?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'POST' },
    () => ({ revoked_count: 0 }),
    { tenantId }
  );
}

// Owner Personal WhatsApp Phones (/api/mcp/owner-phones)
export interface OwnerPhoneRecord {
  id: string;
  phoneNumber: string;
  label: string;
  provider: string;
  verified: boolean;
  createdAt: string;
}

export async function listOwnerPhones(tenantId: string): Promise<ApiResult<OwnerPhoneRecord[]>> {
  return requestWithFallback(
    `/api/mcp/owner-phones?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => [],
    {
      tenantId,
      normalize: (raw) => {
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(asRecord(raw).owner_phones ?? asRecord(raw).phones)
            ? ((asRecord(raw).owner_phones ?? asRecord(raw).phones) as unknown[])
            : [];
        return list.map((item, idx) => {
          const r = asRecord(item);
          return {
            id: asStr(r.id, `op-${idx + 1}`),
            phoneNumber: asStr(r.owner_phone_e164 ?? r.phone_number ?? r.phoneNumber, ''),
            label: asStr(r.owner_name ?? r.label, 'Owner WhatsApp'),
            provider: asStr(r.personal_agent_provider ?? r.provider, 'claude'),
            verified: Boolean(r.verified ?? r.is_active ?? true),
            createdAt: asStr(r.created_at ?? r.createdAt, 'Today').slice(0, 10),
          };
        });
      },
    }
  );
}

export async function registerOwnerPhone(
  tenantId: string,
  payload: { phoneNumber: string; label?: string; provider?: string }
): Promise<ApiResult<OwnerPhoneRecord>> {
  const provider = payload.provider ?? 'claude';
  const ownerName = payload.label ?? 'Business Owner';
  return requestWithFallback(
    '/api/mcp/owner-phones',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        owner_phone_e164: payload.phoneNumber,
        owner_name: ownerName,
        personal_agent_provider: provider,
        phone_number: payload.phoneNumber,
        label: ownerName,
      }),
    },
    () => ({
      id: `op-${Date.now().toString(36)}`,
      phoneNumber: payload.phoneNumber,
      label: ownerName,
      provider,
      verified: true,
      createdAt: new Date().toISOString().split('T')[0],
    }),
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(asRecord(raw).owner_phone ?? asRecord(raw).phone ?? raw);
        return {
          id: asStr(r.id, `op-${Date.now().toString(36)}`),
          phoneNumber: asStr(r.owner_phone_e164 ?? r.phone_number ?? r.phoneNumber, payload.phoneNumber),
          label: asStr(r.owner_name ?? r.label, ownerName),
          provider: asStr(r.personal_agent_provider ?? r.provider, provider),
          verified: Boolean(r.verified ?? r.is_active ?? true),
          createdAt: asStr(r.created_at, new Date().toISOString().split('T')[0]).slice(0, 10),
        };
      },
    }
  );
}

export async function deleteOwnerPhone(
  tenantId: string,
  phoneId: string
): Promise<ApiResult<{ deleted: boolean }>> {
  return requestWithFallback(
    `/api/mcp/owner-phones/${encodeURIComponent(phoneId)}?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'DELETE' },
    () => ({ deleted: true }),
    { tenantId }
  );
}

// Support Tickets & 24/7 AI Chat (/api/workspace/support/*)
export interface SupportTicketRecord {
  id: string;
  subject: string;
  priority: string;
  status: string;
  assignedAgent: string;
  createdAt: string;
}

export async function listSupportTickets(
  tenantId: string
): Promise<ApiResult<SupportTicketRecord[]>> {
  return requestWithFallback(
    `/api/workspace/support/tickets?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => [],
    {
      tenantId,
      normalize: (raw) => {
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(asRecord(raw).tickets)
            ? (asRecord(raw).tickets as unknown[])
            : [];
        return list.map((item, idx) => {
          const r = asRecord(item);
          return {
            id: asStr(r.id, `SUP-${1000 + idx}`),
            subject: asStr(r.subject, 'Support Request'),
            priority: asStr(r.priority, 'Normal'),
            status: asStr(r.status, 'Assigned'),
            assignedAgent: asStr(r.assigned_agent ?? r.assignedAgent, 'Forward Deployment Engineer'),
            createdAt: asStr(r.created_at ?? r.createdAt, 'Today').slice(0, 16),
          };
        });
      },
    }
  );
}

export async function createSupportTicket(
  tenantId: string,
  payload: { subject: string; message: string; priority: 'Normal' | 'Urgent'; email?: string }
): Promise<ApiResult<SupportTicketRecord>> {
  return requestWithFallback(
    '/api/workspace/support/tickets',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        requester_email: payload.email ?? '',
        ...payload,
      }),
    },
    () => ({
      id: `SUP-${Math.floor(1000 + Math.random() * 9000)}`,
      subject: payload.subject,
      priority: payload.priority,
      status: 'Dispatched via Email & Assigned',
      assignedAgent: 'OmniVoice Forward Deployment Team',
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }),
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(asRecord(raw).ticket ?? raw);
        return {
          id: asStr(r.id, `SUP-${Math.floor(1000 + Math.random() * 9000)}`),
          subject: asStr(r.subject, payload.subject),
          priority: asStr(r.priority, payload.priority),
          status: asStr(r.status, 'Assigned to Support Specialist'),
          assignedAgent: asStr(r.assigned_agent ?? r.assignedAgent, 'OmniVoice Support Specialist'),
          createdAt: asStr(r.created_at, 'Just now').slice(0, 16),
        };
      },
    }
  );
}

export async function sendSupportAiChat(
  tenantId: string,
  payload: { message: string; requestHumanHandoff?: boolean }
): Promise<ApiResult<{ reply: string; escalated: boolean; ticketId?: string }>> {
  return requestWithFallback(
    '/api/workspace/support/ai-chat',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        message: payload.message,
        request_human_handoff: Boolean(payload.requestHumanHandoff),
      }),
    },
    () => ({
      reply: payload.requestHumanHandoff
        ? 'I have escalated this conversation to a human Forward Deployment Engineer with your full workspace context. Expect an email/WhatsApp follow-up shortly.'
        : `OmniVoice 24/7 Support AI: I checked your workspace (${tenantId}) status — voice routing, social OAuth, and calendar sync are operational. Let me know if you want me to hand off to a human specialist.`,
      escalated: Boolean(payload.requestHumanHandoff),
    }),
    {
      tenantId,
      normalize: (raw) => {
        const r = asRecord(raw);
        return {
          reply: scrubVendorLabel(r.reply ?? r.response, 'Support agent online.'),
          escalated: Boolean(r.escalated ?? r.handoff ?? r.handoff_triggered ?? payload.requestHumanHandoff),
          ticketId: r.ticket_id
            ? asStr(r.ticket_id)
            : (asRecord(r.ticket).id ? asStr(asRecord(r.ticket).id) : undefined),
        };
      },
    }
  );
}

export interface WorkspaceBusinessSettings {
  tenant_id: string;
  business_name: string;
  industry: string;
  timezone: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string;
  owner_whatsapp: string;
  website_url: string;
  slack_channel: string;
  market: string;
  ghl_location_id: string;
  ghl_webhook_url: string;
  zapier_webhook_url: string;
  notifications: Record<string, unknown>;
  configured: boolean;
  updated_at: string;
}

export interface WorkspaceBootstrapData {
  tenant_id: string;
  agents: Array<Record<string, unknown>>;
  phone_numbers: Array<Record<string, unknown>>;
  call_logs: Array<Record<string, unknown>>;
  conversations: Array<Record<string, unknown>>;
  customers: Array<Record<string, unknown>>;
  feedback: Array<Record<string, unknown>>;
  team_members: Array<Record<string, unknown>>;
  invoices: Array<Record<string, unknown>>;
  email_campaigns: Array<Record<string, unknown>>;
  business_settings: WorkspaceBusinessSettings | null;
  plan_summary: Record<string, unknown>;
}

export async function fetchWorkspaceBootstrap(
  tenantId: string
): Promise<WorkspaceBootstrapData | null> {
  try {
    const res = await fetch(
      `${API_BASE}/api/workspace/bootstrap?tenant_id=${encodeURIComponent(tenantId)}`,
      { headers: getWorkspaceAuthHeaders(tenantId, false) }
    );
    if (!res.ok) return null;
    const raw = asRecord(await res.json().catch(() => ({})));
    return {
      tenant_id: asStr(raw.tenant_id, tenantId),
      agents: Array.isArray(raw.agents) ? (raw.agents as Array<Record<string, unknown>>) : [],
      phone_numbers: Array.isArray(raw.phone_numbers)
        ? (raw.phone_numbers as Array<Record<string, unknown>>)
        : [],
      call_logs: Array.isArray(raw.call_logs)
        ? (raw.call_logs as Array<Record<string, unknown>>)
        : [],
      conversations: Array.isArray(raw.conversations)
        ? (raw.conversations as Array<Record<string, unknown>>)
        : [],
      customers: Array.isArray(raw.customers)
        ? (raw.customers as Array<Record<string, unknown>>)
        : [],
      feedback: Array.isArray(raw.feedback)
        ? (raw.feedback as Array<Record<string, unknown>>)
        : [],
      team_members: Array.isArray(raw.team_members)
        ? (raw.team_members as Array<Record<string, unknown>>)
        : [],
      invoices: Array.isArray(raw.invoices)
        ? (raw.invoices as Array<Record<string, unknown>>)
        : [],
      email_campaigns: Array.isArray(raw.email_campaigns)
        ? (raw.email_campaigns as Array<Record<string, unknown>>)
        : [],
      business_settings:
        raw.business_settings && typeof raw.business_settings === 'object'
          ? (raw.business_settings as WorkspaceBusinessSettings)
          : null,
      plan_summary: asRecord(raw.plan_summary),
    };
  } catch {
    return null;
  }
}

export async function fetchWorkspaceSettingsProfile(
  tenantId: string
): Promise<WorkspaceBusinessSettings | null> {
  try {
    const res = await fetch(
      `${API_BASE}/api/workspace/settings/profile?tenant_id=${encodeURIComponent(tenantId)}`,
      { headers: getWorkspaceAuthHeaders(tenantId, false) }
    );
    if (!res.ok) return null;
    const raw = asRecord(await res.json().catch(() => ({})));
    const s = asRecord(raw.settings);
    return {
      tenant_id: asStr(s.tenant_id, tenantId),
      business_name: asStr(s.business_name),
      industry: asStr(s.industry),
      timezone: asStr(s.timezone, 'America/New_York'),
      owner_name: asStr(s.owner_name),
      owner_email: asStr(s.owner_email),
      owner_phone: asStr(s.owner_phone),
      owner_whatsapp: asStr(s.owner_whatsapp),
      website_url: asStr(s.website_url),
      slack_channel: asStr(s.slack_channel),
      market: asStr(s.market, 'USA'),
      ghl_location_id: asStr(s.ghl_location_id),
      ghl_webhook_url: asStr(s.ghl_webhook_url),
      zapier_webhook_url: asStr(s.zapier_webhook_url),
      notifications: asRecord(s.notifications),
      configured: Boolean(s.configured),
      updated_at: asStr(s.updated_at),
    };
  } catch {
    return null;
  }
}

export async function saveWorkspaceSettingsProfile(
  tenantId: string,
  payload: Partial<WorkspaceBusinessSettings>
): Promise<{ ok: boolean; settings?: WorkspaceBusinessSettings; error?: string }> {
  try {
    const res = await fetch(`${API_BASE}/api/workspace/settings/profile`, {
      method: 'PUT',
      headers: getWorkspaceAuthHeaders(tenantId, true),
      body: JSON.stringify({ tenant_id: tenantId, ...payload }),
    });
    const raw = asRecord(await res.json().catch(() => ({})));
    if (!res.ok) {
      return { ok: false, error: asStr(raw.detail, `Failed to save settings (HTTP ${res.status})`) };
    }
    return {
      ok: true,
      settings: raw.settings as WorkspaceBusinessSettings | undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error saving settings' };
  }
}

export interface SupportChatMessageRecord {
  id: string;
  conversation_id: string;
  sender: 'user' | 'ai' | string;
  message: string;
  handoff_requested: boolean;
  ticket_id: string;
  created_at: string;
}

export async function fetchSupportChatHistory(
  tenantId: string
): Promise<SupportChatMessageRecord[]> {
  try {
    const res = await fetch(
      `${API_BASE}/api/workspace/support/ai-chat/history?tenant_id=${encodeURIComponent(tenantId)}`,
      { headers: getWorkspaceAuthHeaders(tenantId, false) }
    );
    if (!res.ok) return [];
    const raw = asRecord(await res.json().catch(() => ({})));
    return Array.isArray(raw.messages) ? (raw.messages as SupportChatMessageRecord[]) : [];
  } catch {
    return [];
  }
}

export async function listColdEmailCampaignsApi(
  tenantId: string
): Promise<Array<Record<string, unknown>>> {
  try {
    const res = await fetch(
      `${API_BASE}/api/workspace/campaigns/cold-email?tenant_id=${encodeURIComponent(tenantId)}`,
      { headers: getWorkspaceAuthHeaders(tenantId, false) }
    );
    if (!res.ok) return [];
    const raw = asRecord(await res.json().catch(() => ({})));
    return Array.isArray(raw.campaigns) ? (raw.campaigns as Array<Record<string, unknown>>) : [];
  } catch {
    return [];
  }
}
