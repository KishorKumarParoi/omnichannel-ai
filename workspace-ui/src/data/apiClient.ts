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

export type PlanTier = 'standard' | 'advanced';

export type PlatformFeatureKey =
  | 'jira'
  | 'team_invites'
  | 'photoshop_helper'
  | 'video_editor'
  | 'crm'
  | 'post_scheduling'
  | 'ai_exec_assistant';

export interface VapiTopupBreakdown {
  grossCents: number;
  commissionCents: number;
  netVapiCreditsCents: number;
  commissionRatePct: number;
}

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

async function requestWithFallback<T>(
  path: string,
  options: RequestInit | undefined,
  fallback: () => T
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers ?? {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { data: fallback(), source: 'mock' };
    }
    const json = (await res.json()) as T;
    return { data: json, source: 'live' };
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

export async function getSocialConnections(
  tenantId: string
): Promise<ApiResult<SocialConnectionStatus[]>> {
  return requestWithFallback(
    `/api/oauth/connections?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => MOCK_SOCIAL_CONNECTIONS.map((item) => ({ ...item }))
  );
}

export async function connectSocialProvider(
  tenantId: string,
  provider: SocialProvider
): Promise<ApiResult<{ authUrl?: string; connection: SocialConnectionStatus }>> {
  return requestWithFallback(
    `/api/oauth/${provider}/start`,
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, provider }),
    },
    () => {
      const base =
        MOCK_SOCIAL_CONNECTIONS.find((c) => c.provider === provider) ??
        MOCK_SOCIAL_CONNECTIONS[0];
      return {
        connection: {
          ...base,
          connected: true,
          accountName: base.accountName ?? `${base.label} (${tenantId})`,
          handle: base.handle ?? `@${tenantId.replace(/[^a-z0-9]/gi, '').toLowerCase()}`,
          connectedAt: new Date().toISOString().split('T')[0],
        },
      };
    }
  );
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
    () => ({ disconnected: true, provider })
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

export async function lookupAppointments(
  query: string
): Promise<ApiResult<CustomerAppointment[]>> {
  const q = query.trim().toLowerCase();
  return requestWithFallback(
    `/api/appointments/lookup?query=${encodeURIComponent(query)}`,
    { method: 'GET' },
    () => {
      if (!q) return [...MOCK_APPOINTMENTS];
      return MOCK_APPOINTMENTS.filter(
        (a) =>
          a.token.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          a.customerName.toLowerCase().includes(q)
      );
    }
  );
}

export async function bookAppointmentApi(payload: {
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
  return requestWithFallback(
    '/api/appointments/book',
    {
      method: 'POST',
      body: JSON.stringify(payload),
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
    })
  );
}

export async function rescheduleAppointmentApi(payload: {
  appointmentId: string;
  token: string;
  dateLabel: string;
  timeSlot: string;
  reason?: string;
}): Promise<ApiResult<{ updated: boolean; dateLabel: string; timeSlot: string }>> {
  return requestWithFallback(
    '/api/appointments/reschedule',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => ({
      updated: true,
      dateLabel: payload.dateLabel,
      timeSlot: payload.timeSlot,
    })
  );
}

export async function cancelAppointmentApi(payload: {
  appointmentId: string;
  token: string;
  reason?: string;
}): Promise<ApiResult<{ cancelled: boolean }>> {
  return requestWithFallback(
    '/api/appointments/cancel',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    () => ({ cancelled: true })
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

export function calculateVapiTopup(grossCents: number): VapiTopupBreakdown {
  const safeGross = Math.max(0, Math.round(grossCents));
  const commissionCents = Math.round(safeGross * 0.2);
  const netVapiCreditsCents = safeGross - commissionCents;
  return {
    grossCents: safeGross,
    commissionCents,
    netVapiCreditsCents,
    commissionRatePct: 20,
  };
}

export const STANDARD_FEATURES: Record<PlatformFeatureKey, boolean> = {
  jira: false,
  team_invites: false,
  photoshop_helper: false,
  video_editor: false,
  crm: true,
  post_scheduling: false,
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

export async function getPlatformBillingSummary(
  tenantId: string
): Promise<ApiResult<PlatformBillingSummary>> {
  return requestWithFallback(
    `/api/platform/billing/summary?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      tenantId,
      tier: 'advanced',
      vapiBalanceCents: 16000,
      totalGrossTopupCents: 20000,
      totalCommissionCents: 4000,
      entitledFeatures: { ...ADVANCED_FEATURES },
      paymentSetup: {
        clickhouseEnabled: true,
        clickhouseDsnMasked: 'https://ch-prod.omnivoice.chat:8443/analytics',
        paymentProvider: 'clickhouse_pay',
        paymentLinkUrl: 'https://pay.omnivoice.chat/t/lumina-topup',
        webhookSecretConfigured: true,
      },
    })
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
      entitledFeatures: tier === 'advanced' ? { ...ADVANCED_FEATURES } : { ...STANDARD_FEATURES },
    })
  );
}

export async function topupVapiCredits(
  tenantId: string,
  grossCents: number
): Promise<ApiResult<VapiTopupBreakdown>> {
  const breakdown = calculateVapiTopup(grossCents);
  return requestWithFallback(
    '/api/platform/billing/ledger',
    {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        gross_cents: breakdown.grossCents,
        commission_cents: breakdown.commissionCents,
        net_vapi_credits_cents: breakdown.netVapiCreditsCents,
      }),
    },
    () => breakdown
  );
}

export async function savePaymentLinkSetup(
  tenantId: string,
  setup: PaymentLinkSetup
): Promise<ApiResult<PaymentLinkSetup>> {
  return requestWithFallback(
    '/api/platform/billing/payment-setup',
    {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, ...setup }),
    },
    () => setup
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
        { label: 'Vapi + Telnyx Cost', value: '$412' },
        { label: 'AI Resolution', value: '94.2%' },
      ],
      recommendedAction: 'Approve 4 pending VIP follow-up sequences in CRM.',
    })
  );
}

// ---------------------------------------------------------------------------
// 5. Vapi WebRTC Config (/api/config) & Booking Confirmation Dispatch
// ---------------------------------------------------------------------------

export interface VapiWebRtcConfig {
  publicKey: string | null;
  assistantId: string | null;
  clinicName?: string;
  squadId?: string | null;
}

export async function getVapiWebRtcConfig(): Promise<ApiResult<VapiWebRtcConfig>> {
  return requestWithFallback(
    '/api/config',
    { method: 'GET' },
    () => ({
      publicKey: null,
      assistantId: null,
      clinicName: 'OmniVoice Salon Concierge',
      squadId: null,
    })
  );
}

export interface BookingConfirmationDispatchResult {
  dispatched: boolean;
  telnyxWhatsappSent: boolean;
  emailSent: boolean;
  calendarInviteSent: boolean;
  recipientEmail: string;
  recipientName: string;
}

export async function dispatchBookingConfirmationApi(payload: {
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
  return requestWithFallback(
    '/api/appointments/dispatch-confirmation',
    {
      method: 'POST',
      body: JSON.stringify({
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
        channels: ['telnyx_whatsapp', 'email', 'calendar_invite'],
      }),
    },
    () => ({
      dispatched: true,
      telnyxWhatsappSent: true,
      emailSent: true,
      calendarInviteSent: true,
      recipientEmail: payload.clerkEmail || payload.email,
      recipientName: payload.customerName,
    })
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
  channel: 'Stripe' | 'Telnyx Pay' | 'In-Salon POS';
}

export interface EnterprisePaymentsSummary {
  totalReconciledCents: number;
  pendingCents: number;
  paymentLinks: EnterprisePaymentLink[];
  invoices: EnterpriseSalonInvoice[];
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
    vapiCostCents: number;
    netProfitCents: number;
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

export interface EnterpriseVapiSquad {
  squadName: string;
  minutesUsed: number;
  minutesLimit: number;
  activeCalls: number;
  members: EnterpriseSquadMember[];
  latestAuditReport: EnterpriseAuditReport | null;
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
          channel: 'Telnyx Pay',
        },
        {
          id: 'INV-4093',
          customerName: 'Sophia Patel',
          service: 'HydraFacial + Dermaplane',
          amountCents: 16000,
          status: 'Pending',
          dueDate: '2026-12-09',
          channel: 'In-Salon POS',
        },
      ],
    })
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
      body: JSON.stringify({ tenant_id: tenantId, ...payload }),
    },
    () => ({
      id: `pl-${Date.now().toString().slice(-4)}`,
      title: payload.title,
      customerEmail: payload.customerEmail,
      amountCents: payload.amountCents,
      url: `https://pay.omnivoice.chat/${tenantId}/${slug || 'checkout'}-${Date.now().toString().slice(-3)}`,
      status: 'Active',
      createdAt: new Date().toISOString().split('T')[0],
    })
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
    () => ({ invoiceId, status: 'Paid' })
  );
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
          note: 'Verified against Neon DB',
        },
      ],
    })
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
          note: 'Verified against Neon DB',
        },
      ],
    })
  );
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
        vapiCostCents: 41200,
        netProfitCents: 885100,
      },
    })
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
    () => ({ itemId, added: addQty })
  );
}

export async function getEnterpriseBrandContext(
  tenantId: string
): Promise<ApiResult<EnterpriseBrandContext>> {
  return requestWithFallback(
    `/api/enterprise/brand-context?tenant_id=${encodeURIComponent(tenantId)}`,
    { method: 'GET' },
    () => ({
      voiceName: 'Aria — Luxury Concierge (Cartesia Sonic)',
      tone: 'Warm Luxury',
      greetingStyle:
        'Thank you for calling Apex MedSpa & Salon! How may I personalize your visit today?',
      forbiddenPhrases: 'cheap, discount-bin, wait on hold, call back later',
      structuredContextJson: JSON.stringify(
        {
          tenantId,
          bookingPolicy: '24h free reschedule, $50 deposit for bridal/balayage > 2h',
          channels: ['Vapi WebRTC', 'Telnyx WhatsApp', 'Resend Email', 'Google Calendar'],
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
    })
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
      body: JSON.stringify({ tenant_id: tenantId, ...payload }),
    },
    () => ({
      ...payload,
      syncedTargets: [
        { target: 'Claude', status: 'Synced', lastSyncedAt: nowLabel, checksum },
        { target: 'Codex', status: 'Synced', lastSyncedAt: nowLabel, checksum },
        { target: 'Antigravity', status: 'Synced', lastSyncedAt: nowLabel, checksum },
      ],
    })
  );
}

export async function getEnterpriseVapiSquad(
  tenantId: string
): Promise<ApiResult<EnterpriseVapiSquad>> {
  return requestWithFallback(
    `/api/enterprise/vapi-squad?tenant_id=${encodeURIComponent(tenantId)}`,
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
          model: 'GPT-4o + Cartesia Sonic',
          status: 'Online',
          callsHandledToday: 34,
          avgLatencyMs: 390,
        },
        {
          id: 'sq-2',
          name: 'Nova — After-Hours & Reschedule',
          role: '24/7 Calendar & Telnyx WA Dispatch',
          model: 'Claude 3.5 Sonnet + Deepgram Nova-2',
          status: 'Online',
          callsHandledToday: 19,
          avgLatencyMs: 420,
        },
        {
          id: 'sq-3',
          name: 'Atlas — Escalation & VIP Concierge',
          role: 'Billing, Refunds & Owner Handoff',
          model: 'GPT-4o + ElevenLabs',
          status: 'Standby',
          callsHandledToday: 5,
          avgLatencyMs: 455,
        },
      ],
      latestAuditReport: null,
    })
  );
}

export async function generateEnterpriseAuditReport(
  tenantId: string
): Promise<ApiResult<EnterpriseAuditReport>> {
  return requestWithFallback(
    '/api/enterprise/vapi-squad/audit-report',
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
    })
  );
}
