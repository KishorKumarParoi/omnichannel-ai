export type DissatisfactionOrigin = 'explicit' | 'ai_inference';

export type StaffClassification =
  | 'dissatisfied'
  | 'needs_review'
  | 'resolved'
  | 'false_positive';

export type RecoveryDeliveryState = 'draft' | 'queued' | 'failed' | 'delivered';

export interface OwnerCallReport {
  call_id: string;
  tenant_id: string;
  caller_name: string;
  service_inquired: string;
  appointment_at: string;
  feedback: string;
  source: string;
  sentiment: string;
  sentiment_source: 'customer_explicit' | 'provider_analysis' | 'ai_inference';
  dissatisfaction_origin: DissatisfactionOrigin;
  outcome: string;
  duration_seconds: number | null;
  timestamp: string;
  needs_follow_up: boolean;
  staff_classification: StaffClassification;
  staff_takeover: boolean;
  takeover_owner?: string;
}

export interface ClaudeRemedyDraft {
  apology: string;
  remedy: string;
  follow_up_channel: 'email' | 'whatsapp' | 'phone';
  scheduled_for: string;
  approved: boolean;
  policy_note: string;
}

export interface RecoveryCase {
  case_id: string;
  tenant_id: string;
  call_id: string;
  customer_name: string;
  customer_email: string;
  service_name: string;
  appointment_at: string;
  dissatisfaction_origin: DissatisfactionOrigin;
  classification: StaffClassification;
  takeover_active: boolean;
  delivery_state: RecoveryDeliveryState;
  delivery_error?: string;
  video_filename?: string;
  video_mime?: string;
  video_size_bytes?: number;
  video_signed_url?: string;
  video_expires_at?: string;
  video_revoked: boolean;
  claude_draft: ClaudeRemedyDraft;
  updated_at: string;
}

export interface CouponQuoteResponse {
  kind: 'quote';
  currency: string;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  expires_at: string;
  mode: 'live' | 'demo';
}

export interface CouponRedeemResponse {
  kind: 'redeem';
  redemption_id: string;
  status: 'redeemed' | 'already_redeemed';
  coupon_code: string;
  currency: string;
  discount_cents: number;
  total_cents: number;
  idempotency_key: string;
  redeemed_at: string;
  mode: 'live' | 'demo';
}

export interface ApiCallResult<T> {
  data: T;
  mode: 'live' | 'demo';
  note?: string;
}

function buildAuthHeaders(bearerToken?: string, tenantId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let storedToken = '';
  try {
    if (typeof window !== 'undefined') {
      storedToken = window.localStorage.getItem('paroi_auth_token') || '';
    }
  } catch {
    storedToken = '';
  }
  const effectiveToken = (bearerToken && bearerToken.trim()) || storedToken.trim();
  if (effectiveToken) {
    headers.Authorization = `Bearer ${effectiveToken}`;
  }
  if (tenantId && tenantId.trim()) {
    headers['X-Workspace-ID'] = tenantId.trim();
  }
  return headers;
}

function formatIsoRelative(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
}

export function getDemoCallReports(tenantId: string, tenantName: string): OwnerCallReport[] {
  const shortName = tenantName.split(' ')[0] || 'Salon';
  return [
    {
      call_id: `${tenantId}-call-901`,
      tenant_id: tenantId,
      caller_name: 'Elena Vance',
      service_inquired: 'HydraFacial Platinum',
      appointment_at: '2026-12-06 14:30 EST',
      feedback: 'Caller explicitly stated wait time exceeded 25 minutes and requested a manager callback.',
      source: 'Inbound Voice + Post-Call Survey',
      sentiment: 'dissatisfied',
      sentiment_source: 'customer_explicit',
      dissatisfaction_origin: 'explicit',
      outcome: 'escalated',
      duration_seconds: 214,
      timestamp: formatIsoRelative(2),
      needs_follow_up: true,
      staff_classification: 'dissatisfied',
      staff_takeover: true,
      takeover_owner: 'Owner Desk',
    },
    {
      call_id: `${tenantId}-call-902`,
      tenant_id: tenantId,
      caller_name: 'Marcus Sterling',
      service_inquired: 'Laser Consultation',
      appointment_at: '2026-12-06 11:00 EST',
      feedback: `AI detected repeated hesitation and abrupt hang-up after ${shortName} pricing quote.`,
      source: 'Provider Transcript Analysis',
      sentiment: 'frustrated',
      sentiment_source: 'ai_inference',
      dissatisfaction_origin: 'ai_inference',
      outcome: 'disputed',
      duration_seconds: 142,
      timestamp: formatIsoRelative(5),
      needs_follow_up: true,
      staff_classification: 'needs_review',
      staff_takeover: false,
    },
    {
      call_id: `${tenantId}-call-903`,
      tenant_id: tenantId,
      caller_name: 'Priya Nair',
      service_inquired: 'Keratin Smoothing',
      appointment_at: '2026-12-05 16:15 EST',
      feedback: 'Explicitly reported billing mismatch on package credit during checkout call.',
      source: 'Customer Care Hotline',
      sentiment: 'negative',
      sentiment_source: 'customer_explicit',
      dissatisfaction_origin: 'explicit',
      outcome: 'escalated',
      duration_seconds: 305,
      timestamp: formatIsoRelative(18),
      needs_follow_up: true,
      staff_classification: 'dissatisfied',
      staff_takeover: false,
    },
    {
      call_id: `${tenantId}-call-904`,
      tenant_id: tenantId,
      caller_name: 'Hannah Brooks',
      service_inquired: 'Express Facial',
      appointment_at: '2026-12-05 10:00 EST',
      feedback: 'AI flagged elevated speech tempo; staff verified caller was simply rushing to a flight.',
      source: 'Provider Transcript Analysis',
      sentiment: 'neutral',
      sentiment_source: 'ai_inference',
      dissatisfaction_origin: 'ai_inference',
      outcome: 'booked',
      duration_seconds: 96,
      timestamp: formatIsoRelative(24),
      needs_follow_up: false,
      staff_classification: 'false_positive',
      staff_takeover: false,
    },
  ];
}

export function getDemoRecoveryCases(tenantId: string, tenantName: string): RecoveryCase[] {
  return [
    {
      case_id: `${tenantId}-case-101`,
      tenant_id: tenantId,
      call_id: `${tenantId}-call-901`,
      customer_name: 'Elena Vance',
      customer_email: 'elena.vance@example.com',
      service_name: 'HydraFacial Platinum',
      appointment_at: '2026-12-06 14:30 EST',
      dissatisfaction_origin: 'explicit',
      classification: 'dissatisfied',
      takeover_active: true,
      delivery_state: 'draft',
      video_revoked: false,
      claude_draft: {
        apology: `Hi Elena, this is the owner at ${tenantName}. I personally reviewed your call regarding the 25-minute wait before your HydraFacial Platinum session and want to sincerely apologize for not respecting your time.`,
        remedy: 'Complimentary 20-minute LED recovery add-on + $30 goodwill service credit on your next visit (unconditional, no review required).',
        follow_up_channel: 'email',
        scheduled_for: '2026-12-07T10:00',
        approved: false,
        policy_note: 'Policy Guard: Remedy is unconditional and never gated on leaving a review or sentiment.',
      },
      updated_at: formatIsoRelative(1),
    },
    {
      case_id: `${tenantId}-case-102`,
      tenant_id: tenantId,
      call_id: `${tenantId}-call-902`,
      customer_name: 'Marcus Sterling',
      customer_email: 'marcus.sterling@example.com',
      service_name: 'Laser Consultation',
      appointment_at: '2026-12-06 11:00 EST',
      dissatisfaction_origin: 'ai_inference',
      classification: 'needs_review',
      takeover_active: false,
      delivery_state: 'queued',
      video_filename: 'owner-welcome-clarification.mp4',
      video_mime: 'video/mp4',
      video_size_bytes: 3_420_000,
      video_signed_url: '',
      video_expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
      video_revoked: false,
      claude_draft: {
        apology: `Hi Marcus, thank you for calling ${tenantName} about our Laser Consultation. I wanted to follow up personally in case our automated pricing explanation left any questions unanswered.`,
        remedy: 'Complimentary 15-minute specialist consult + transparent itemized quote.',
        follow_up_channel: 'whatsapp',
        scheduled_for: '2026-12-07T11:30',
        approved: true,
        policy_note: 'Policy Guard: Remedy is unconditional and never gated on leaving a review or sentiment.',
      },
      updated_at: formatIsoRelative(3),
    },
    {
      case_id: `${tenantId}-case-103`,
      tenant_id: tenantId,
      call_id: `${tenantId}-call-903`,
      customer_name: 'Priya Nair',
      customer_email: 'priya.nair@example.com',
      service_name: 'Keratin Smoothing',
      appointment_at: '2026-12-05 16:15 EST',
      dissatisfaction_origin: 'explicit',
      classification: 'dissatisfied',
      takeover_active: true,
      delivery_state: 'failed',
      delivery_error: 'Email adapter returned 502 (mailbox temporarily unreachable). Ready to retry.',
      video_revoked: false,
      claude_draft: {
        apology: `Hi Priya, I am sorry for the billing credit confusion after your Keratin Smoothing appointment at ${tenantName}. We have corrected your package ledger.`,
        remedy: 'Full credit restoration + $25 account credit applied immediately.',
        follow_up_channel: 'email',
        scheduled_for: '2026-12-07T09:00',
        approved: true,
        policy_note: 'Policy Guard: Remedy is unconditional and never gated on leaving a review or sentiment.',
      },
      updated_at: formatIsoRelative(6),
    },
    {
      case_id: `${tenantId}-case-104`,
      tenant_id: tenantId,
      call_id: `${tenantId}-call-899`,
      customer_name: 'Chloe Bennett',
      customer_email: 'chloe.bennett@example.com',
      service_name: 'Signature Blowout',
      appointment_at: '2026-12-04 15:00 EST',
      dissatisfaction_origin: 'explicit',
      classification: 'resolved',
      takeover_active: true,
      delivery_state: 'delivered',
      video_filename: 'chloe-apology-note.webm',
      video_mime: 'video/webm',
      video_size_bytes: 2_180_000,
      video_expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      video_revoked: false,
      claude_draft: {
        apology: `Hi Chloe, thank you for letting us know about the scheduling mix-up at ${tenantName}. We appreciate your patience.`,
        remedy: 'Priority rebooking + complimentary deep conditioning mask.',
        follow_up_channel: 'email',
        scheduled_for: '2026-12-05T10:00',
        approved: true,
        policy_note: 'Policy Guard: Remedy is unconditional and never gated on leaving a review or sentiment.',
      },
      updated_at: formatIsoRelative(30),
    },
  ];
}

export async function fetchOwnerCallReports(
  tenantId: string,
  tenantName: string,
  bearerToken?: string
): Promise<ApiCallResult<OwnerCallReport[]>> {
  try {
    let res = await fetch('/api/owner/call-reports?limit=25', {
      method: 'GET',
      headers: buildAuthHeaders(bearerToken, tenantId),
    });
    if ((res.status === 401 || res.status === 503) && bearerToken) {
      let localTok = '';
      try {
        localTok = window.localStorage.getItem('paroi_auth_token') || '';
      } catch {
        localTok = '';
      }
      if (localTok && localTok !== bearerToken) {
        res = await fetch('/api/owner/call-reports?limit=25', {
          method: 'GET',
          headers: buildAuthHeaders(localTok, tenantId),
        });
      }
    }
    if (!res.ok) {
      return {
        data: getDemoCallReports(tenantId, tenantName),
        mode: 'demo',
        note: `Backend returned ${res.status}; showing tenant-scoped demo fixtures.`,
      };
    }
    const payload = await res.json();
    const rawReports = Array.isArray(payload?.reports) ? payload.reports : [];
    const mapped: OwnerCallReport[] = rawReports.map((row: Record<string, unknown>, idx: number) => {
      const origin: DissatisfactionOrigin =
        row.sentiment_source === 'customer_explicit' || row.dissatisfaction_origin === 'explicit'
          ? 'explicit'
          : 'ai_inference';
      const needsFollowUp = Boolean(row.needs_follow_up);
      return {
        call_id: String(row.call_id ?? `${tenantId}-call-${idx + 1}`),
        tenant_id: tenantId,
        caller_name: String(row.caller_name ?? 'Guest'),
        service_inquired: String(row.service_inquired ?? 'Unspecified service'),
        appointment_at: String(row.appointment_at ?? row.timestamp ?? 'Pending slot'),
        feedback: String(
          row.feedback ??
            row.summary ??
            `Sentiment: ${String(row.sentiment ?? 'unknown')} (${String(row.outcome ?? 'unknown')})`
        ),
        source: String(row.source ?? row.sentiment_source ?? 'provider_analysis'),
        sentiment: String(row.sentiment ?? 'unknown'),
        sentiment_source:
          row.sentiment_source === 'customer_explicit'
            ? 'customer_explicit'
            : row.sentiment_source === 'ai_inference'
              ? 'ai_inference'
              : 'provider_analysis',
        dissatisfaction_origin: origin,
        outcome: String(row.outcome ?? 'unknown'),
        duration_seconds:
          typeof row.duration_seconds === 'number' ? row.duration_seconds : null,
        timestamp: String(row.timestamp ?? new Date().toISOString()),
        needs_follow_up: needsFollowUp,
        staff_classification: needsFollowUp ? 'dissatisfied' : 'needs_review',
        staff_takeover: Boolean(row.staff_takeover),
      };
    });
    return {
      data: mapped,
      mode: 'live',
      note:
        mapped.length === 0
          ? 'Connected to live tenant call reports (0 reports recorded yet).'
          : undefined,
    };
  } catch {
    return {
      data: getDemoCallReports(tenantId, tenantName),
      mode: 'demo',
      note: 'Backend unreachable in preview; showing tenant-scoped demo fixtures.',
    };
  }
}

export async function requestCouponQuote(
  params: { tenant_id: string; service_id: string; coupon_code: string },
  bearerToken?: string
): Promise<CouponQuoteResponse> {
  try {
    const res = await fetch('/api/discounts/quote', {
      method: 'POST',
      headers: buildAuthHeaders(bearerToken, params.tenant_id),
      body: JSON.stringify(params),
    });
    if (res.ok) {
      const data = await res.json();
      return {
        kind: 'quote',
        currency: String(data.currency ?? 'USD'),
        subtotal_cents: Number(data.subtotal_cents ?? 0),
        discount_cents: Number(data.discount_cents ?? 0),
        total_cents: Number(data.total_cents ?? 0),
        expires_at: String(data.expires_at ?? new Date(Date.now() + 86400_000).toISOString()),
        mode: 'live',
      };
    }
  } catch {
    // Fallback to deterministic demo quote when backend is not running.
  }

  const servicePrices: Record<string, number> = {
    'svc-hydrafacial': 18500,
    'svc-keratin': 24000,
    'svc-laser': 15000,
    'svc-blowout': 7500,
  };
  const subtotal = servicePrices[params.service_id] ?? 15000;
  const normalizedCode = params.coupon_code.trim().toUpperCase();
  const bps = normalizedCode.includes('20') ? 2000 : normalizedCode.includes('10') ? 1000 : 1500;
  const discount = Math.round((subtotal * bps) / 10_000);
  return {
    kind: 'quote',
    currency: 'USD',
    subtotal_cents: subtotal,
    discount_cents: discount,
    total_cents: subtotal - discount,
    expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
    mode: 'demo',
  };
}

export async function requestCouponRedeem(
  params: {
    tenant_id: string;
    service_id: string;
    coupon_code: string;
    customer_id: string;
    idempotency_key: string;
  },
  bearerToken?: string
): Promise<CouponRedeemResponse> {
  try {
    const res = await fetch('/api/discounts/redeem', {
      method: 'POST',
      headers: buildAuthHeaders(bearerToken, params.tenant_id),
      body: JSON.stringify(params),
    });
    if (res.ok) {
      const data = await res.json();
      return {
        kind: 'redeem',
        redemption_id: String(data.redemption_id ?? `rdm_${Date.now()}`),
        status: data.idempotent_replay ? 'already_redeemed' : 'redeemed',
        coupon_code: params.coupon_code.trim().toUpperCase(),
        currency: String(data.currency ?? 'USD'),
        discount_cents: Number(data.discount_cents ?? 0),
        total_cents: Number(data.total_cents ?? 0),
        idempotency_key: params.idempotency_key,
        redeemed_at: String(data.redeemed_at ?? new Date().toISOString()),
        mode: 'live',
      };
    }
  } catch {
    // Fallback to deterministic demo atomic redeem when backend is not running.
  }

  const quote = await requestCouponQuote(
    {
      tenant_id: params.tenant_id,
      service_id: params.service_id,
      coupon_code: params.coupon_code,
    },
    bearerToken
  );
  return {
    kind: 'redeem',
    redemption_id: `demo-rdm-${params.idempotency_key.slice(0, 8)}`,
    status: 'redeemed',
    coupon_code: params.coupon_code.trim().toUpperCase(),
    currency: quote.currency,
    discount_cents: quote.discount_cents,
    total_cents: quote.total_cents,
    idempotency_key: params.idempotency_key,
    redeemed_at: new Date().toISOString(),
    mode: 'demo',
  };
}
