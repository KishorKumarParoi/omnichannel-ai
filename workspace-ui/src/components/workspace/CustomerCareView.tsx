import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '@clerk/react';
import {
  RiAlertLine,
  RiCheckboxCircleLine,
  RiCoupon3Line,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiVideoLine,
} from '@remixicon/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  Info,
  KeyRound,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import { Badge } from '@/components/ui/badge';
import {
  BoardInnerCard,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import {
  type CouponQuoteResponse,
  type CouponRedeemResponse,
  type DissatisfactionOrigin,
  fetchOwnerCallReports,
  getDemoRecoveryCases,
  type OwnerCallReport,
  type RecoveryCase,
  type RecoveryDeliveryState,
  requestCouponQuote,
  requestCouponRedeem,
  type StaffClassification,
} from '../../data/customerCareApi';
import { WorkspaceTenant } from '../../types/workspace';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';

interface CustomerCareViewProps {
  workspace: WorkspaceTenant;
  onShowToast: (message: string) => void;
}

type CareTab = 'reports' | 'inbox' | 'coupons' | 'reviews';
type ReportFilter = 'all' | 'explicit' | 'ai_inference' | 'follow_up';

const ALLOWED_VIDEO_MIME = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const SERVICE_OPTIONS = [
  { id: 'svc-hydrafacial', label: 'HydraFacial Platinum ($185)' },
  { id: 'svc-keratin', label: 'Keratin Smoothing ($240)' },
  { id: 'svc-laser', label: 'Laser Consultation ($150)' },
  { id: 'svc-blowout', label: 'Signature Blowout ($75)' },
];

const CLASSIFICATION_LABELS: Record<StaffClassification, string> = {
  dissatisfied: 'Confirmed Dissatisfied',
  needs_review: 'Needs Staff Review',
  resolved: 'Resolved',
  false_positive: 'False Positive (AI)',
};

const DELIVERY_BADGE_CONFIG: Record<
  RecoveryDeliveryState,
  { label: string; className: string; icon: typeof FileEdit }
> = {
  draft: {
    label: 'draft',
    className:
      'border-separator-border bg-background-tertiary-default text-text-primary',
    icon: FileEdit,
  },
  queued: {
    label: 'queued',
    className:
      'border-amber-500/40 bg-status-orange-background text-status-orange-text',
    icon: Clock,
  },
  failed: {
    label: 'failed',
    className:
      'border-red-500/40 bg-notification-error-background text-notification-error-foreground',
    icon: XCircle,
  },
  delivered: {
    label: 'delivered',
    className:
      'border-emerald-500/40 bg-notification-success-background text-notification-success-foreground',
    icon: CheckCircle2,
  },
};

function formatCents(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}

function formatDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `care-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function CustomerCareView({
  workspace,
  onShowToast,
}: CustomerCareViewProps) {
  const headingId = useId();
  const policyPopoverId = useId();

  const [activeTab, setActiveTab] = useState<CareTab>('reports');
  const [bearerToken, setBearerToken] = useState('');
  const { getToken } = useAuth();
  const [dataSourceMode, setDataSourceMode] = useState<'live' | 'demo'>('demo');
  const [dataSourceNote, setDataSourceNote] = useState<string | undefined>();
  const [loadingReports, setLoadingReports] = useState(false);

  // Call Reports state
  const [reports, setReports] = useState<OwnerCallReport[]>([]);
  const [reportFilter, setReportFilter] = useState<ReportFilter>('all');

  // Recovery Case Inbox state
  const [cases, setCases] = useState<RecoveryCase[]>(() =>
    getDemoRecoveryCases(workspace.id, workspace.name)
  );
  const [selectedCaseId, setSelectedCaseId] = useState<string>('');
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [recordingActive, setRecordingActive] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [videoValidationError, setVideoValidationError] = useState<string | null>(null);

  // Complaints & Post-Service Reviews state (#11)
  const [complaints, setComplaints] = useState<
    Array<{
      id: string;
      customer_name: string;
      channel: string;
      subject: string;
      description: string;
      sentiment_label: string;
      ai_score: number;
      ai_reviewer: string;
      created_at: string;
    }>
  >([]);
  const [reviewDeliveries, setReviewDeliveries] = useState<
    Array<{ id: string; customer_name?: string; channel?: string; status?: string; created_at?: string }>
  >([]);
  const [cmpCustomerName, setCmpCustomerName] = useState('');
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpDesc, setCmpDesc] = useState('');
  const [cmpChannel, setCmpChannel] = useState('Voice AI');
  const [submittingComplaint, setSubmittingComplaint] = useState(false);

  // Coupon Quote & Redeem state
  const [couponServiceId, setCouponServiceId] = useState(SERVICE_OPTIONS[0].id);
  const [couponCode, setCouponCode] = useState('CARE15');
  const [couponCustomerId, setCouponCustomerId] = useState('cust_elena_vance');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdempotencyKey);
  const [quoteResult, setQuoteResult] = useState<CouponQuoteResponse | null>(null);
  const [redeemResult, setRedeemResult] = useState<CouponRedeemResponse | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [redeemedKeys, setRedeemedKeys] = useState<Record<string, CouponRedeemResponse>>({});

  // Native <dialog> refs
  const tokenDialogRef = useRef<HTMLDialogElement>(null);
  const videoDialogRef = useRef<HTMLDialogElement>(null);
  const revokeDialogRef = useRef<HTMLDialogElement>(null);
  const redeemDialogRef = useRef<HTMLDialogElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement>(null);

  async function loadReports(tokenOverride?: string) {
    setLoadingReports(true);
    let resolvedToken = tokenOverride || bearerToken || '';
    if (!resolvedToken && typeof window !== 'undefined') {
      try {
        resolvedToken = window.localStorage.getItem('paroi_auth_token') || '';
      } catch {
        resolvedToken = '';
      }
    }
    if (!resolvedToken) {
      resolvedToken = (await getToken().catch(() => null)) || '';
    }
    const result = await fetchOwnerCallReports(workspace.id, workspace.name, resolvedToken);
    setReports(result.data);
    setDataSourceMode(result.mode);
    setDataSourceNote(result.note);
    setLoadingReports(false);
  }

  useEffect(() => {
    let active = true;
    setCases([]);
    setSelectedCaseId('');
    setQuoteResult(null);
    setRedeemResult(null);
    setRedeemedKeys({});
    void loadReports();

    const headers = getWorkspaceAuthHeaders(workspace.id);
    fetch(`/api/recovery/cases?tenant_id=${encodeURIComponent(workspace.id)}`, {
      headers,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active) return;
        if (d && Array.isArray(d.cases)) {
          const liveCases = d.cases as RecoveryCase[];
          setCases(liveCases);
          setSelectedCaseId(liveCases[0]?.case_id ?? '');
        }
      })
      .catch(() => {
        if (!active) return;
        const fallbackCases = getDemoRecoveryCases(workspace.id, workspace.name);
        setCases(fallbackCases);
        setSelectedCaseId(fallbackCases[0]?.case_id ?? '');
      });

    fetch(`/api/workspace/customer-care/complaints?tenant_id=${encodeURIComponent(workspace.id)}`, {
      headers,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d && Array.isArray(d.complaints)) setComplaints(d.complaints);
      })
      .catch(() => {});

    fetch(`/api/reviews/deliveries?tenant_id=${encodeURIComponent(workspace.id)}`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d && Array.isArray(d.deliveries)) setReviewDeliveries(d.deliveries);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id, workspace.name]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl && videoPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(videoPreviewUrl);
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [videoPreviewUrl]);

  const selectedCase = useMemo(
    () => cases.find((c) => c.case_id === selectedCaseId) ?? cases[0] ?? null,
    [cases, selectedCaseId]
  );

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (reportFilter === 'explicit') return r.dissatisfaction_origin === 'explicit';
      if (reportFilter === 'ai_inference') return r.dissatisfaction_origin === 'ai_inference';
      if (reportFilter === 'follow_up') return r.needs_follow_up;
      return true;
    });
  }, [reports, reportFilter]);

  const stats: Stat[] = useMemo(() => {
    const explicitCount = reports.filter((r) => r.dissatisfaction_origin === 'explicit').length;
    const aiCount = reports.filter((r) => r.dissatisfaction_origin === 'ai_inference').length;
    const takeoverCount = reports.filter((r) => r.staff_takeover).length;
    const activeCasesCount = cases.filter((c) => c.delivery_state !== 'delivered').length;
    return [
      {
        icon: RiAlertLine,
        label: 'Explicit Dissatisfaction',
        value: String(explicitCount),
        delta: `${aiCount} AI-inferred`,
        deltaColor: explicitCount > 0 ? 'rose' : 'neutral',
        tone: 'orange',
        caption: 'Direct caller feedback',
        hint: 'Calls where the customer explicitly expressed dissatisfaction or requested escalation.',
      },
      {
        icon: RiSparkling2Line,
        label: 'AI Inference Queue',
        value: String(aiCount),
        delta: 'Staff reviewable',
        deltaColor: 'neutral',
        tone: 'purple',
        caption: 'Transcript & tone signals',
        hint: 'Calls flagged by AI inference; staff can confirm or mark false positive.',
      },
      {
        icon: RiVideoLine,
        label: 'Open Recovery Cases',
        value: String(activeCasesCount),
        delta: `${cases.filter((c) => c.delivery_state === 'delivered').length} delivered`,
        deltaColor: 'lime',
        tone: 'blue',
        caption: 'Draft, queued, or failed',
        hint: 'Tenant-scoped recovery cases with private owner video and Claude remedy drafts.',
      },
      {
        icon: RiShieldCheckLine,
        label: 'Staff Takeovers',
        value: String(takeoverCount),
        delta: 'AI paused on call',
        deltaColor: takeoverCount > 0 ? 'lime' : 'neutral',
        tone: 'emerald',
        caption: 'Human-owned follow-up',
        hint: 'Calls where an owner or staff member assumed direct follow-up responsibility.',
      },
    ];
  }, [reports, cases]);

  function handleClassificationOverride(callId: string, nextClass: StaffClassification) {
    setReports((prev) =>
      prev.map((r) =>
        r.call_id === callId
          ? {
              ...r,
              staff_classification: nextClass,
              needs_follow_up: nextClass === 'dissatisfied' || nextClass === 'needs_review',
            }
          : r
      )
    );
    setCases((prev) =>
      prev.map((c) => (c.call_id === callId ? { ...c, classification: nextClass } : c))
    );
    void fetch(`/api/recovery/reports/${encodeURIComponent(callId)}/classification`, {
      method: 'POST',
      headers: getWorkspaceAuthHeaders(workspace.id, true),
      body: JSON.stringify({ tenant_id: workspace.id, classification: nextClass }),
    }).catch(() => {});
    onShowToast(`Updated classification for ${callId} to ${CLASSIFICATION_LABELS[nextClass]}`);
  }

  function handleToggleTakeover(callId: string) {
    let nextActive = false;
    setReports((prev) =>
      prev.map((r) => {
        if (r.call_id !== callId) return r;
        nextActive = !r.staff_takeover;
        return {
          ...r,
          staff_takeover: nextActive,
          takeover_owner: nextActive ? 'Owner Desk' : undefined,
        };
      })
    );
    let matchedCaseId = '';
    setCases((prev) =>
      prev.map((c) => {
        if (c.call_id === callId) {
          matchedCaseId = c.case_id;
          return { ...c, takeover_active: nextActive };
        }
        return c;
      })
    );
    if (matchedCaseId) {
      void fetch(`/api/recovery/cases/${encodeURIComponent(matchedCaseId)}/takeover`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({ tenant_id: workspace.id, active: nextActive }),
      }).catch(() => {});
    }
    onShowToast(
      nextActive
        ? `Staff takeover enabled for ${callId}`
        : `Staff takeover released for ${callId}`
    );
  }

  async function handleFileComplaint() {
    if (!cmpCustomerName.trim() || !cmpSubject.trim() || !cmpDesc.trim()) {
      onShowToast('Please fill in customer name, subject, and complaint details.');
      return;
    }
    setSubmittingComplaint(true);
    try {
      const res = await fetch(
        `/api/workspace/customer-care/complaints?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            customer_name: cmpCustomerName.trim(),
            channel: cmpChannel,
            subject: cmpSubject.trim(),
            description: cmpDesc.trim(),
            ai_reviewer: 'Claude + Gemini + Codex QA',
          }),
        }
      );
      if (res.ok) {
        const json = await res.json();
        if (json.complaint) {
          setComplaints((prev) => [json.complaint, ...prev]);
        }
        setCmpCustomerName('');
        setCmpSubject('');
        setCmpDesc('');
        onShowToast('Complaint logged & scored by AI Customer Care.');
      }
    } finally {
      setSubmittingComplaint(false);
    }
  }

  function handleOpenCaseForCall(report: OwnerCallReport) {
    const existing = cases.find((c) => c.call_id === report.call_id);
    if (existing) {
      setSelectedCaseId(existing.case_id);
      setActiveTab('inbox');
      return;
    }
    const newCase: RecoveryCase = {
      case_id: `${workspace.id}-case-${Date.now().toString().slice(-4)}`,
      tenant_id: workspace.id,
      call_id: report.call_id,
      customer_name: report.caller_name,
      customer_email: `${report.caller_name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.com`,
      service_name: report.service_inquired,
      appointment_at: report.appointment_at,
      dissatisfaction_origin: report.dissatisfaction_origin,
      classification: report.staff_classification,
      takeover_active: report.staff_takeover,
      delivery_state: 'draft',
      video_revoked: false,
      claude_draft: {
        apology: `Hi ${report.caller_name}, this is the owner at ${workspace.name}. I reviewed your recent call regarding ${report.service_inquired} and want to personally apologize for the experience.`,
        remedy: 'Complimentary follow-up consultation + $25 goodwill credit (unconditional).',
        follow_up_channel: 'email',
        scheduled_for: '2026-12-07T14:00',
        approved: false,
        policy_note:
          'Policy Guard: Remedy is unconditional and never gated on leaving a review or sentiment.',
      },
      updated_at: new Date().toISOString(),
    };
    setCases((prev) => [newCase, ...prev]);
    setSelectedCaseId(newCase.case_id);
    setActiveTab('inbox');
    onShowToast(`Opened recovery case for ${report.caller_name}`);
  }

  function handleVideoUpload(file: File | undefined) {
    if (!file || !selectedCase) return;
    setVideoValidationError(null);
    if (!ALLOWED_VIDEO_MIME.has(file.type)) {
      setVideoValidationError(
        'Unsupported video format. Allowed types: MP4, WebM, QuickTime (.mov).'
      );
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setVideoValidationError('Video exceeds 50 MB maximum upload limit.');
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    if (videoPreviewUrl && videoPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    setVideoPreviewUrl(objectUrl);
    setCases((prev) =>
      prev.map((c) =>
        c.case_id === selectedCase.case_id
          ? {
              ...c,
              video_filename: file.name,
              video_mime: file.type,
              video_size_bytes: file.size,
              video_signed_url: objectUrl,
              video_expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
              video_revoked: false,
              updated_at: new Date().toISOString(),
            }
          : c
      )
    );
    onShowToast(`Attached private video ${file.name}`);
  }

  async function handleStartRecording() {
    setRecordingError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecordingError(
        'Camera/microphone recording is unavailable in this browser context. Use Upload Video instead.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      mediaStreamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play();
      }
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        const recordedFile = new File([blob], `owner-recovery-${Date.now()}.webm`, {
          type: 'video/webm',
        });
        handleVideoUpload(recordedFile);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setRecordingActive(false);
      };
      recorder.start();
      setRecordingActive(true);
    } catch {
      setRecordingError(
        'Camera/microphone permission was denied or no device was found. You can upload an MP4/WebM file instead.'
      );
    }
  }

  function handleStopRecording() {
    mediaRecorderRef.current?.stop();
  }

  function handleRevokeVideoConfirmed() {
    if (!selectedCase) return;
    setCases((prev) =>
      prev.map((c) =>
        c.case_id === selectedCase.case_id
          ? {
              ...c,
              video_revoked: true,
              video_signed_url: undefined,
              video_expires_at: undefined,
              updated_at: new Date().toISOString(),
            }
          : c
      )
    );
    revokeDialogRef.current?.close();
    onShowToast(`Revoked private video access for ${selectedCase.customer_name}`);
  }

  function handleUpdateDraft(patch: Partial<RecoveryCase['claude_draft']>) {
    if (!selectedCase) return;
    setCases((prev) =>
      prev.map((c) =>
        c.case_id === selectedCase.case_id
          ? {
              ...c,
              claude_draft: { ...c.claude_draft, ...patch },
              updated_at: new Date().toISOString(),
            }
          : c
      )
    );
  }

  function handleApproveAndSchedule() {
    if (!selectedCase) return;
    setCases((prev) =>
      prev.map((c) =>
        c.case_id === selectedCase.case_id
          ? {
              ...c,
              delivery_state: c.delivery_state === 'failed' ? 'queued' : c.delivery_state,
              delivery_error: undefined,
              claude_draft: { ...c.claude_draft, approved: true },
              updated_at: new Date().toISOString(),
            }
          : c
      )
    );
    onShowToast(`Approved Claude apology & scheduled follow-up for ${selectedCase.customer_name}`);
  }

  function handleSendRecoveryCase() {
    if (!selectedCase) return;
    const nextState: RecoveryDeliveryState =
      selectedCase.delivery_state === 'draft' ? 'queued' : 'delivered';
    setCases((prev) =>
      prev.map((c) =>
        c.case_id === selectedCase.case_id
          ? {
              ...c,
              delivery_state: nextState,
              delivery_error: undefined,
              claude_draft: { ...c.claude_draft, approved: true },
              updated_at: new Date().toISOString(),
            }
          : c
      )
    );
    onShowToast(
      nextState === 'queued'
        ? `Recovery package queued for ${selectedCase.customer_name}`
        : `Recovery package marked delivered to ${selectedCase.customer_name}`
    );
  }

  async function handleGetCouponQuote() {
    setCouponBusy(true);
    const quote = await requestCouponQuote(
      {
        tenant_id: workspace.id,
        service_id: couponServiceId,
        coupon_code: couponCode.trim().toUpperCase(),
      },
      bearerToken
    );
    setQuoteResult(quote);
    setCouponBusy(false);
    onShowToast(`Quoted ${couponCode.trim().toUpperCase()} (${quote.mode} mode)`);
  }

  async function handleConfirmAtomicRedeem() {
    redeemDialogRef.current?.close();
    setCouponBusy(true);
    const existing = redeemedKeys[idempotencyKey];
    if (existing) {
      setRedeemResult({ ...existing, status: 'already_redeemed' });
      setCouponBusy(false);
      onShowToast('Idempotent replay detected: returning original redemption receipt.');
      return;
    }
    const res = await requestCouponRedeem(
      {
        tenant_id: workspace.id,
        service_id: couponServiceId,
        coupon_code: couponCode.trim().toUpperCase(),
        customer_id: couponCustomerId.trim(),
        idempotency_key: idempotencyKey,
      },
      bearerToken
    );
    setRedeemedKeys((prev) => ({ ...prev, [idempotencyKey]: res }));
    setRedeemResult(res);
    setCouponBusy(false);
    onShowToast(`Coupon ${res.coupon_code} redeemed atomically.`);
  }

  const controlFocusClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2';

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 space-y-5 overflow-x-hidden pb-6"
    >
      {/* Top Section Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <BoardSectionHeader
            as="h1"
            title={
              <span id={headingId} className="inline-flex flex-wrap items-center gap-2">
                <span>Customer Care &amp; Recovery</span>
                <Badge
                  variant="outline"
                  className={
                    dataSourceMode === 'live'
                      ? 'border-emerald-500/40 bg-notification-success-background text-notification-success-foreground'
                      : 'border-amber-500/40 bg-status-orange-background text-status-orange-text'
                  }
                >
                  {dataSourceMode === 'live' ? 'Live API' : 'Demo Fixture Mode'}
                </Badge>
              </span>
            }
            description={`Tenant-scoped call triage, private owner video recovery, Claude remedy drafts, and atomic coupon redemption for ${workspace.name}.`}
          />
          {dataSourceNote && (
            <p className="mt-1 text-xs text-text-secondary">{dataSourceNote}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            popoverTarget={policyPopoverId}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:bg-background-primary-hover motion-reduce:transition-none ${controlFocusClass}`}
          >
            <Info className="size-4 shrink-0" aria-hidden="true" />
            <span>Policy Guard</span>
          </button>
          <button
            type="button"
            onClick={() => tokenDialogRef.current?.showModal()}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:bg-background-primary-hover motion-reduce:transition-none ${controlFocusClass}`}
          >
            <KeyRound className="size-4 shrink-0" aria-hidden="true" />
            <span>Clerk Token</span>
          </button>
          <button
            type="button"
            onClick={() => void loadReports()}
            disabled={loadingReports}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-accent-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-700 disabled:opacity-60 motion-reduce:transition-none ${controlFocusClass}`}
          >
            <RefreshCw
              className={`size-4 shrink-0 ${loadingReports ? 'animate-spin motion-reduce:animate-none' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Native HTML Popover for Policy Guard */}
      <div
        id={policyPopoverId}
        popover="auto"
        className="m-auto max-w-md rounded-xl border border-separator-border bg-background-primary-default p-4 text-sm text-text-primary shadow-lg backdrop:bg-black/25"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-text-primary">
            <ShieldCheck className="size-4 text-emerald-600" aria-hidden="true" />
            <span>Customer Care Policy Guard</span>
          </div>
          <button
            type="button"
            popoverTarget={policyPopoverId}
            popoverTargetAction="hide"
            aria-label="Close policy popover"
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-text-secondary hover:bg-background-secondary-default ${controlFocusClass}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <ul className="mt-2 space-y-1.5 text-xs text-text-secondary">
          <li>
            • <strong>Explicit vs. AI Inference:</strong> Dissatisfaction origin is always
            distinguished so staff can override AI false positives.
          </li>
          <li>
            • <strong>Unconditional Remedies:</strong> Coupons, refunds, and apologies are
            never conditioned on leaving a review or positive sentiment.
          </li>
          <li>
            • <strong>Private Video Links:</strong> Signed URLs expire automatically and can
            be revoked at any time.
          </li>
        </ul>
      </div>

      {/* KPI Summary Strip */}
      <StatCards stats={stats} />

      {/* Accessible Tab Bar (>=44x44px tap targets) */}
      <div
        role="tablist"
        aria-label="Customer Care & Recovery Sections"
        className="flex flex-wrap gap-2 rounded-xl border border-separator-border bg-background-secondary-default p-1.5"
      >
        {(
          [
            { id: 'reports', label: 'Call Reports & Triage', count: reports.length },
            { id: 'inbox', label: 'Recovery Case Inbox', count: cases.length },
            { id: 'reviews', label: 'Reviews & Satisfaction', count: workspace.feedback.length },
            { id: 'coupons', label: 'Coupon Quote & Redeem', count: null },
          ] as const
        ).map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none sm:flex-initial ${
                isSelected
                  ? 'bg-background-primary-default text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              } ${controlFocusClass}`}
            >
              <span>{tab.label}</span>
              {tab.count !== null && (
                <span className="rounded-full bg-background-tertiary-default px-2 py-0.5 text-[11px] font-medium text-text-primary">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: TENANT-SCOPED CALL REPORTS */}
      {activeTab === 'reports' && (
        <BoardTrayCard
          title="Tenant-Scoped Call Reports"
          description="Distinguishes explicit customer dissatisfaction from AI inference, with staff classification override and takeover."
          icon={ShieldAlert}
          iconTone="warning"
          bodyVariant="tray"
          action={
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter call reports">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'explicit', label: 'Explicit' },
                  { id: 'ai_inference', label: 'AI Inference' },
                  { id: 'follow_up', label: 'Needs Follow-up' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReportFilter(f.id)}
                  aria-pressed={reportFilter === f.id}
                  className={`min-h-[44px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none ${
                    reportFilter === f.id
                      ? 'border-accent-500 bg-accent-50 text-accent-700'
                      : 'border-separator-border bg-background-primary-default text-text-secondary hover:text-text-primary'
                  } ${controlFocusClass}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          }
        >
          <div className="space-y-3">
            {filteredReports.length === 0 ? (
              <BoardInnerCard className="p-6 text-center text-sm text-text-secondary">
                No call reports match the selected filter for {workspace.name}.
              </BoardInnerCard>
            ) : (
              filteredReports.map((report) => {
                const isExplicit = report.dissatisfaction_origin === 'explicit';
                const selectId = `classify-${report.call_id}`;
                return (
                  <BoardInnerCard key={report.call_id} className="p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-text-primary">
                            {report.caller_name}
                          </span>
                          <Badge
                            variant="outline"
                            className={
                              isExplicit
                                ? 'border-red-500/40 bg-notification-error-background text-notification-error-foreground'
                                : 'border-purple-500/40 bg-status-purple-background text-status-purple-text'
                            }
                          >
                            {isExplicit ? (
                              <AlertTriangle className="size-3.5" aria-hidden="true" />
                            ) : (
                              <Sparkles className="size-3.5" aria-hidden="true" />
                            )}
                            <span>
                              {isExplicit ? 'Explicit Dissatisfaction' : 'AI Inference'}
                            </span>
                          </Badge>
                          {report.staff_takeover && (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-notification-success-background text-notification-success-foreground"
                            >
                              <UserCheck className="size-3.5" aria-hidden="true" />
                              <span>Staff Takeover Active</span>
                            </Badge>
                          )}
                        </div>

                        <p className="break-words text-sm text-text-primary">
                          {report.feedback}
                        </p>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
                          <span>
                            <strong>Source:</strong> {report.source}
                          </span>
                          <span>
                            <strong>Appointment:</strong> {report.service_inquired} ·{' '}
                            {report.appointment_at}
                          </span>
                          <span>
                            <strong>Date:</strong> {formatDateTime(report.timestamp)}
                          </span>
                        </div>
                      </div>

                      {/* Controls: Staff Classification Override + Takeover + Open Case */}
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end lg:max-w-md lg:justify-end">
                        <div className="flex flex-col gap-1">
                          <label
                            htmlFor={selectId}
                            className="text-[11px] font-medium text-text-secondary"
                          >
                            Staff Classification
                          </label>
                          <select
                            id={selectId}
                            value={report.staff_classification}
                            onChange={(e) =>
                              handleClassificationOverride(
                                report.call_id,
                                e.target.value as StaffClassification
                              )
                            }
                            className={`min-h-[44px] rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-xs font-medium text-text-primary ${controlFocusClass}`}
                          >
                            {Object.entries(CLASSIFICATION_LABELS).map(([val, lbl]) => (
                              <option key={val} value={val}>
                                {lbl}
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleToggleTakeover(report.call_id)}
                          aria-pressed={report.staff_takeover}
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                            report.staff_takeover
                              ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'border-separator-border bg-background-primary-default text-text-primary hover:bg-background-primary-hover'
                          } ${controlFocusClass}`}
                        >
                          <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                          <span>
                            {report.staff_takeover ? 'Release Takeover' : 'Take Over'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenCaseForCall(report)}
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-accent-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-700 motion-reduce:transition-none ${controlFocusClass}`}
                        >
                          <Video className="size-4 shrink-0" aria-hidden="true" />
                          <span>Recovery Case</span>
                        </button>
                      </div>
                    </div>
                  </BoardInnerCard>
                );
              })
            )}
          </div>
        </BoardTrayCard>
      )}

      {/* TAB 2: RECOVERY CASE INBOX & CLAUDE DRAFT */}
      {activeTab === 'inbox' && (
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Case List */}
          <div className="min-w-0 lg:col-span-5">
            <BoardTrayCard
              title="Recovery Case Inbox"
              description="Select a case to attach a private video and approve Claude's remedy."
              icon={Video}
              iconTone="info"
              bodyVariant="tray"
            >
              <div className="space-y-2" role="listbox" aria-label="Recovery cases">
                {cases.map((item) => {
                  const badge = DELIVERY_BADGE_CONFIG[item.delivery_state];
                  const BadgeIcon = badge.icon;
                  const isSelected = selectedCase?.case_id === item.case_id;
                  return (
                    <button
                      key={item.case_id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => setSelectedCaseId(item.case_id)}
                      className={`w-full min-h-[44px] rounded-xl border p-3 text-left transition-colors motion-reduce:transition-none ${
                        isSelected
                          ? 'border-accent-500 bg-background-primary-default shadow-xs'
                          : 'border-separator-border/70 bg-background-primary-default/70 hover:bg-background-primary-default'
                      } ${controlFocusClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-text-primary">
                            {item.customer_name}
                          </p>
                          <p className="truncate text-xs text-text-secondary">
                            {item.service_name} · {item.appointment_at}
                          </p>
                        </div>
                        <Badge variant="outline" className={badge.className}>
                          <BadgeIcon className="size-3.5" aria-hidden="true" />
                          <span>{badge.label}</span>
                        </Badge>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
                        <span>
                          {item.dissatisfaction_origin === 'explicit'
                            ? 'Explicit Dissatisfaction'
                            : 'AI Inference'}
                        </span>
                        {item.video_filename && !item.video_revoked && (
                          <span>• Video attached</span>
                        )}
                        {item.video_revoked && <span>• Video revoked</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </BoardTrayCard>
          </div>

          {/* Case Detail: Private Video + Claude Draft */}
          <div className="min-w-0 space-y-4 lg:col-span-7">
            {selectedCase ? (
              <>
                <BoardTrayCard
                  title={`Case: ${selectedCase.customer_name}`}
                  description={`${selectedCase.service_name} · ${selectedCase.customer_email}`}
                  icon={ShieldCheck}
                  iconTone="purple"
                  bodyVariant="plain"
                  action={
                    <Badge
                      variant="outline"
                      className={
                        DELIVERY_BADGE_CONFIG[selectedCase.delivery_state].className
                      }
                    >
                      <span>State: {selectedCase.delivery_state}</span>
                    </Badge>
                  }
                >
                  <div className="space-y-4">
                    {selectedCase.delivery_error && (
                      <div
                        role="alert"
                        className="rounded-lg border border-red-500/40 bg-notification-error-background p-3 text-xs text-notification-error-foreground"
                      >
                        {selectedCase.delivery_error}
                      </div>
                    )}

                    {/* Private Video Controls */}
                    <div className="space-y-2 rounded-xl border border-separator-border bg-background-secondary-default p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                          Private Owner Video (Signed &amp; Expiring)
                        </h3>
                        {selectedCase.video_filename && !selectedCase.video_revoked && (
                          <span className="text-xs text-text-secondary">
                            {selectedCase.video_filename}
                          </span>
                        )}
                      </div>

                      {videoValidationError && (
                        <p role="alert" className="text-xs text-notification-error-foreground">
                          {videoValidationError}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <label
                          htmlFor={`video-upload-${selectedCase.case_id}`}
                          className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-xs font-semibold text-text-primary hover:bg-background-primary-hover ${controlFocusClass}`}
                        >
                          <Upload className="size-4 shrink-0" aria-hidden="true" />
                          <span>Upload Video</span>
                          <input
                            id={`video-upload-${selectedCase.case_id}`}
                            type="file"
                            accept="video/mp4,video/webm,video/quicktime"
                            className="sr-only"
                            onChange={(e) => handleVideoUpload(e.target.files?.[0])}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => videoDialogRef.current?.showModal()}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-xs font-semibold text-text-primary hover:bg-background-primary-hover ${controlFocusClass}`}
                        >
                          <Video className="size-4 shrink-0" aria-hidden="true" />
                          <span>Record / Preview</span>
                        </button>

                        <button
                          type="button"
                          disabled={!selectedCase.video_filename || selectedCase.video_revoked}
                          onClick={() => revokeDialogRef.current?.showModal()}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-background-primary-default px-3 py-2 text-xs font-semibold text-notification-error-foreground hover:bg-notification-error-background disabled:cursor-not-allowed disabled:opacity-50 ${controlFocusClass}`}
                        >
                          <Trash2 className="size-4 shrink-0" aria-hidden="true" />
                          <span>
                            {selectedCase.video_revoked ? 'Video Revoked' : 'Revoke Link'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleSendRecoveryCase}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-accent-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-700 ${controlFocusClass}`}
                        >
                          <Send className="size-4 shrink-0" aria-hidden="true" />
                          <span>
                            {selectedCase.delivery_state === 'draft'
                              ? 'Queue & Send'
                              : selectedCase.delivery_state === 'failed'
                                ? 'Retry Delivery'
                                : 'Mark Delivered'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Claude Apology & Remedy Draft */}
                    <div className="space-y-3 rounded-xl border border-separator-border bg-background-primary-default p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="size-4 text-purple-600" aria-hidden="true" />
                          <h3 className="text-sm font-semibold text-text-primary">
                            Claude Apology &amp; Remedy Draft
                          </h3>
                        </div>
                        <Badge
                          variant="outline"
                          className={
                            selectedCase.claude_draft.approved
                              ? 'border-emerald-500/40 bg-notification-success-background text-notification-success-foreground'
                              : 'border-amber-500/40 bg-status-orange-background text-status-orange-text'
                          }
                        >
                          {selectedCase.claude_draft.approved
                            ? 'Owner Approved'
                            : 'Pending Owner Approval'}
                        </Badge>
                      </div>

                      <p className="rounded-lg bg-background-secondary-default px-3 py-2 text-xs text-text-secondary">
                        {selectedCase.claude_draft.policy_note}
                      </p>

                      <div className="space-y-1">
                        <label
                          htmlFor={`apology-${selectedCase.case_id}`}
                          className="text-xs font-medium text-text-primary"
                        >
                          Apology Message
                        </label>
                        <textarea
                          id={`apology-${selectedCase.case_id}`}
                          rows={3}
                          value={selectedCase.claude_draft.apology}
                          onChange={(e) => handleUpdateDraft({ apology: e.target.value })}
                          className={`w-full rounded-lg border border-separator-border bg-background-primary-default p-2.5 text-sm text-text-primary ${controlFocusClass}`}
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`remedy-${selectedCase.case_id}`}
                          className="text-xs font-medium text-text-primary"
                        >
                          Policy-Compliant Remedy
                        </label>
                        <input
                          id={`remedy-${selectedCase.case_id}`}
                          type="text"
                          value={selectedCase.claude_draft.remedy}
                          onChange={(e) => handleUpdateDraft({ remedy: e.target.value })}
                          className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-sm text-text-primary ${controlFocusClass}`}
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label
                            htmlFor={`channel-${selectedCase.case_id}`}
                            className="text-xs font-medium text-text-primary"
                          >
                            Preferred Follow-up Channel
                          </label>
                          <select
                            id={`channel-${selectedCase.case_id}`}
                            value={selectedCase.claude_draft.follow_up_channel}
                            onChange={(e) =>
                              handleUpdateDraft({
                                follow_up_channel: e.target.value as
                                  | 'email'
                                  | 'whatsapp'
                                  | 'phone',
                              })
                            }
                            className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-sm text-text-primary ${controlFocusClass}`}
                          >
                            <option value="email">Email (Opted-in)</option>
                            <option value="whatsapp">WhatsApp (Opted-in)</option>
                            <option value="phone">Direct Owner Call</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`schedule-${selectedCase.case_id}`}
                            className="text-xs font-medium text-text-primary"
                          >
                            Scheduled Follow-up
                          </label>
                          <input
                            id={`schedule-${selectedCase.case_id}`}
                            type="datetime-local"
                            value={selectedCase.claude_draft.scheduled_for}
                            onChange={(e) =>
                              handleUpdateDraft({ scheduled_for: e.target.value })
                            }
                            className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-sm text-text-primary ${controlFocusClass}`}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={handleApproveAndSchedule}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 ${controlFocusClass}`}
                        >
                          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                          <span>Approve &amp; Schedule Follow-up</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </BoardTrayCard>
              </>
            ) : (
              <BoardInnerCard className="p-6 text-center text-sm text-text-secondary">
                Select a recovery case from the inbox.
              </BoardInnerCard>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: REVIEWS AGGREGATION & SATISFIED VS. COMPLAINING SCORES */}
      {activeTab === 'reviews' && (
        <BoardTrayCard
          title="Customer Reviews & Satisfied vs. Complaining Scores"
          description="Post-service review aggregation with AI satisfaction scoring (Claude / Gemini / Codex)"
          icon={Sparkles}
          iconTone="info"
          bodyVariant="tray"
        >
          {(() => {
            const totalReviews = workspace.feedback.length;
            const satisfiedCount = workspace.feedback.filter(
              (f) => f.sentiment === 'Positive' || f.rating >= 4
            ).length;
            const complainingCount = workspace.feedback.filter(
              (f) => f.sentiment === 'Negative' || f.rating <= 2
            ).length;
            const neutralReviews = Math.max(0, totalReviews - satisfiedCount - complainingCount);
            const satisfiedPct = totalReviews > 0 ? Math.round((satisfiedCount / totalReviews) * 100) : 0;
            const complainingPct = totalReviews > 0 ? Math.round((complainingCount / totalReviews) * 100) : 0;

            return (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <BoardInnerCard className="p-3.5 text-xs">
                    <div className="text-muted-foreground">Satisfied Customers</div>
                    <div className="mt-1 font-mono text-xl font-bold text-emerald-600">
                      {satisfiedCount} ({satisfiedPct}%)
                    </div>
                  </BoardInnerCard>
                  <BoardInnerCard className="p-3.5 text-xs">
                    <div className="text-muted-foreground">Complaining Customers</div>
                    <div className="mt-1 font-mono text-xl font-bold text-rose-600">
                      {complainingCount} ({complainingPct}%)
                    </div>
                  </BoardInnerCard>
                  <BoardInnerCard className="p-3.5 text-xs">
                    <div className="text-muted-foreground">Neutral / Follow-Up</div>
                    <div className="mt-1 font-mono text-xl font-bold text-foreground">
                      {neutralReviews}
                    </div>
                  </BoardInnerCard>
                </div>

                <div className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                  <div className="mb-2 font-semibold text-foreground">
                    File Service / AI Voice Agent Complaint
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={cmpCustomerName}
                      onChange={(e) => setCmpCustomerName(e.target.value)}
                      placeholder="Customer Name"
                      className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={cmpSubject}
                      onChange={(e) => setCmpSubject(e.target.value)}
                      placeholder="Complaint Subject"
                      className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                    />
                    <select
                      value={cmpChannel}
                      onChange={(e) => setCmpChannel(e.target.value)}
                      className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                    >
                      <option value="Voice AI">Voice AI</option>
                      <option value="WhatsApp">WhatsApp</option>
                      <option value="In-Person Service">In-Person Service</option>
                    </select>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      value={cmpDesc}
                      onChange={(e) => setCmpDesc(e.target.value)}
                      placeholder="Describe issue for Claude / Gemini / Codex AI scoring..."
                      className="flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={submittingComplaint}
                      onClick={() => void handleFileComplaint()}
                      className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                    >
                      {submittingComplaint ? 'Scoring...' : 'Submit Complaint'}
                    </button>
                  </div>
                  {complaints.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {complaints.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between rounded border border-border bg-background px-2.5 py-1.5"
                        >
                          <div>
                            <span className="font-semibold">{c.customer_name}</span> · {c.subject}{' '}
                            <span className="text-muted-foreground">({c.channel})</span>
                          </div>
                          <Badge
                            variant={c.sentiment_label === 'satisfied' ? 'success' : 'destructive'}
                            className="font-mono text-[10px]"
                          >
                            {c.sentiment_label} · {c.ai_score}/100
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                  {reviewDeliveries.length > 0 && (
                    <div className="mt-2 text-[11px] text-muted-foreground">
                      Post-service review invitations dispatched: {reviewDeliveries.length}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  {workspace.feedback.length === 0 ? (
                    <BoardInnerCard className="p-4 text-xs text-muted-foreground">
                      No post-service reviews captured yet. Reviews triggered after completed visits appear here automatically.
                    </BoardInnerCard>
                  ) : (
                    workspace.feedback.map((rev) => {
                      const isComplaining = rev.sentiment === 'Negative' || rev.rating <= 2;
                      return (
                        <BoardInnerCard
                          key={rev.id}
                          className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">{rev.customerName}</span>
                              <Badge
                                variant={isComplaining ? 'destructive' : 'success'}
                                className="font-mono text-[10px]"
                              >
                                {isComplaining ? 'Complaining' : 'Satisfied'} · {rev.qualityScore}/100
                              </Badge>
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {rev.rating.toFixed(1)} ★ · {rev.channel}
                              </span>
                            </div>
                            <p className="mt-1 text-muted-foreground">&ldquo;{rev.comment}&rdquo;</p>
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground">{rev.date}</span>
                        </BoardInnerCard>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}
        </BoardTrayCard>
      )}

      {/* TAB 3: COUPON QUOTE & ATOMIC REDEEM */}
      {activeTab === 'coupons' && (
        <BoardTrayCard
          title="Coupon Quote & Atomic Redeem"
          description="Verify server-priced service discounts via /api/discounts/quote and execute idempotent atomic redemptions via /api/discounts/redeem."
          icon={RiCoupon3Line}
          iconTone="success"
          bodyVariant="plain"
        >
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="coupon-tenant-id"
                    className="text-xs font-medium text-text-primary"
                  >
                    Tenant ID
                  </label>
                  <input
                    id="coupon-tenant-id"
                    type="text"
                    readOnly
                    value={workspace.id}
                    className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-secondary-default px-3 py-2 font-mono text-xs text-text-secondary ${controlFocusClass}`}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="coupon-service-id"
                    className="text-xs font-medium text-text-primary"
                  >
                    Service
                  </label>
                  <select
                    id="coupon-service-id"
                    value={couponServiceId}
                    onChange={(e) => setCouponServiceId(e.target.value)}
                    className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-sm text-text-primary ${controlFocusClass}`}
                  >
                    {SERVICE_OPTIONS.map((svc) => (
                      <option key={svc.id} value={svc.id}>
                        {svc.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="coupon-code-input"
                    className="text-xs font-medium text-text-primary"
                  >
                    Coupon Code
                  </label>
                  <input
                    id="coupon-code-input"
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder="CARE15"
                    className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 font-mono text-sm text-text-primary ${controlFocusClass}`}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="coupon-customer-id"
                    className="text-xs font-medium text-text-primary"
                  >
                    Customer ID
                  </label>
                  <input
                    id="coupon-customer-id"
                    type="text"
                    value={couponCustomerId}
                    onChange={(e) => setCouponCustomerId(e.target.value)}
                    className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 font-mono text-sm text-text-primary ${controlFocusClass}`}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="coupon-idempotency-key"
                  className="text-xs font-medium text-text-primary"
                >
                  Idempotency Key (protects retries &amp; double-use)
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="coupon-idempotency-key"
                    type="text"
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                    className={`min-h-[44px] flex-1 rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 font-mono text-xs text-text-primary ${controlFocusClass}`}
                  />
                  <button
                    type="button"
                    onClick={() => setIdempotencyKey(generateIdempotencyKey())}
                    className={`min-h-[44px] rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 text-xs font-medium text-text-primary hover:bg-background-primary-hover ${controlFocusClass}`}
                  >
                    New Key
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={couponBusy || !couponCode.trim()}
                  onClick={() => void handleGetCouponQuote()}
                  className={`min-h-[44px] rounded-lg border border-separator-border bg-background-primary-default px-4 py-2 text-xs font-semibold text-text-primary hover:bg-background-primary-hover disabled:opacity-50 ${controlFocusClass}`}
                >
                  Get Server Quote
                </button>
                <button
                  type="button"
                  disabled={couponBusy || !couponCode.trim() || !couponCustomerId.trim()}
                  onClick={() => redeemDialogRef.current?.showModal()}
                  className={`min-h-[44px] rounded-lg bg-accent-600 px-4 py-2 text-xs font-semibold text-white hover:bg-accent-700 disabled:opacity-50 ${controlFocusClass}`}
                >
                  Atomic Redeem
                </button>
              </div>
            </div>

            {/* Quote & Redemption Receipt */}
            <div className="space-y-3 lg:col-span-5">
              <BoardInnerCard className="space-y-2 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    Quote Breakdown
                  </h3>
                  {quoteResult && (
                    <Badge variant="outline">
                      {quoteResult.mode === 'live' ? 'Live Quote' : 'Demo Quote'}
                    </Badge>
                  )}
                </div>
                {quoteResult ? (
                  <dl className="space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-text-secondary">Subtotal</dt>
                      <dd className="font-mono font-medium text-text-primary">
                        {formatCents(quoteResult.subtotal_cents, quoteResult.currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-text-secondary">Discount</dt>
                      <dd className="font-mono font-medium text-emerald-700">
                        -{formatCents(quoteResult.discount_cents, quoteResult.currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-separator-border pt-1.5">
                      <dt className="font-semibold text-text-primary">Total</dt>
                      <dd className="font-mono font-bold text-text-primary">
                        {formatCents(quoteResult.total_cents, quoteResult.currency)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-text-secondary">
                    Run Get Server Quote to preview integer-rounded minor-unit pricing.
                  </p>
                )}
              </BoardInnerCard>

              {redeemResult && (
                <BoardInnerCard className="space-y-1.5 border-emerald-500/40 bg-notification-success-background p-4 text-xs text-notification-success-foreground">
                  <div className="flex items-center justify-between font-semibold">
                    <span>
                      {redeemResult.status === 'already_redeemed'
                        ? 'Idempotent Replay Receipt'
                        : 'Atomic Redemption Confirmed'}
                    </span>
                    <RiCheckboxCircleLine className="size-4" aria-hidden="true" />
                  </div>
                  <p className="font-mono">ID: {redeemResult.redemption_id}</p>
                  <p className="font-mono">Key: {redeemResult.idempotency_key}</p>
                  <p>
                    Final Total:{' '}
                    <strong>
                      {formatCents(redeemResult.total_cents, redeemResult.currency)}
                    </strong>
                  </p>
                </BoardInnerCard>
              )}
            </div>
          </div>
        </BoardTrayCard>
      )}

      {/* NATIVE <dialog>: Clerk Bearer Token */}
      <dialog
        ref={tokenDialogRef}
        aria-labelledby="clerk-token-dialog-title"
        className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-separator-border bg-background-primary-default p-5 text-text-primary shadow-xl backdrop:bg-black/45"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="clerk-token-dialog-title" className="text-base font-semibold">
            Live Clerk Session Token
          </h2>
          <button
            type="button"
            aria-label="Close token dialog"
            onClick={() => tokenDialogRef.current?.close()}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-text-secondary hover:bg-background-secondary-default ${controlFocusClass}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1 text-xs text-text-secondary">
          Optional: paste a Clerk organization admin Bearer token to query{' '}
          <code>/api/owner/call-reports</code> directly. Leave blank for demo fixtures.
        </p>
        <div className="mt-3 space-y-1">
          <label htmlFor="clerk-bearer-input" className="text-xs font-medium">
            Bearer JWT
          </label>
          <input
            id="clerk-bearer-input"
            type="password"
            value={bearerToken}
            onChange={(e) => setBearerToken(e.target.value)}
            placeholder="eyJhbGciOiJSUzI1NiIs..."
            className={`min-h-[44px] w-full rounded-lg border border-separator-border bg-background-primary-default px-3 py-2 font-mono text-xs ${controlFocusClass}`}
          />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => tokenDialogRef.current?.close()}
            className={`min-h-[44px] rounded-lg border border-separator-border px-3.5 py-2 text-xs font-medium ${controlFocusClass}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              tokenDialogRef.current?.close();
              void loadReports(bearerToken);
            }}
            className={`min-h-[44px] rounded-lg bg-accent-600 px-4 py-2 text-xs font-semibold text-white hover:bg-accent-700 ${controlFocusClass}`}
          >
            Save &amp; Reload
          </button>
        </div>
      </dialog>

      {/* NATIVE <dialog>: Video Record & Preview */}
      <dialog
        ref={videoDialogRef}
        aria-labelledby="video-dialog-title"
        className="m-auto w-[min(94vw,36rem)] rounded-2xl border border-separator-border bg-background-primary-default p-5 text-text-primary shadow-xl backdrop:bg-black/45"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="video-dialog-title" className="text-base font-semibold">
            Private Owner Video Studio
          </h2>
          <button
            type="button"
            aria-label="Close video dialog"
            onClick={() => {
              if (recordingActive) handleStopRecording();
              videoDialogRef.current?.close();
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-text-secondary hover:bg-background-secondary-default ${controlFocusClass}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 space-y-3">
          {recordingError && (
            <p
              role="alert"
              className="rounded-lg bg-notification-error-background p-2.5 text-xs text-notification-error-foreground"
            >
              {recordingError}
            </p>
          )}

          {recordingActive ? (
            <video
              ref={liveVideoRef}
              muted
              playsInline
              className="aspect-video w-full rounded-xl bg-black object-cover"
            />
          ) : selectedCase?.video_signed_url && !selectedCase.video_revoked ? (
            <video
              src={selectedCase.video_signed_url}
              controls
              playsInline
              className="aspect-video w-full rounded-xl bg-black"
            />
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-dashed border-separator-border bg-background-secondary-default p-4 text-center text-xs text-text-secondary">
              <Video className="mb-2 size-6" aria-hidden="true" />
              <span>
                {selectedCase?.video_revoked
                  ? 'Video link has been revoked.'
                  : 'Record a quick owner apology clip or upload an MP4/WebM file.'}
              </span>
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-2">
            {!recordingActive ? (
              <button
                type="button"
                onClick={() => void handleStartRecording()}
                className={`min-h-[44px] rounded-lg bg-accent-600 px-4 py-2 text-xs font-semibold text-white hover:bg-accent-700 ${controlFocusClass}`}
              >
                Start Camera Recording
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopRecording}
                className={`min-h-[44px] rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 ${controlFocusClass}`}
              >
                Stop &amp; Attach Clip
              </button>
            )}
            <button
              type="button"
              onClick={() => videoDialogRef.current?.close()}
              className={`min-h-[44px] rounded-lg border border-separator-border px-4 py-2 text-xs font-medium ${controlFocusClass}`}
            >
              Done
            </button>
          </div>
        </div>
      </dialog>

      {/* NATIVE <dialog>: Revoke Video Confirmation */}
      <dialog
        ref={revokeDialogRef}
        aria-labelledby="revoke-dialog-title"
        className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-separator-border bg-background-primary-default p-5 text-text-primary shadow-xl backdrop:bg-black/45"
      >
        <h2 id="revoke-dialog-title" className="text-base font-semibold">
          Revoke Private Video Link?
        </h2>
        <p className="mt-1.5 text-xs text-text-secondary">
          This immediately invalidates the signed expiring link for{' '}
          <strong>{selectedCase?.customer_name}</strong>. They will no longer be able to
          stream the video.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => revokeDialogRef.current?.close()}
            className={`min-h-[44px] rounded-lg border border-separator-border px-3.5 py-2 text-xs font-medium ${controlFocusClass}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleRevokeVideoConfirmed}
            className={`min-h-[44px] rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 ${controlFocusClass}`}
          >
            Revoke Access
          </button>
        </div>
      </dialog>

      {/* NATIVE <dialog>: Atomic Coupon Redeem Confirmation */}
      <dialog
        ref={redeemDialogRef}
        aria-labelledby="redeem-dialog-title"
        className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-separator-border bg-background-primary-default p-5 text-text-primary shadow-xl backdrop:bg-black/45"
      >
        <h2 id="redeem-dialog-title" className="text-base font-semibold">
          Confirm Atomic Coupon Redemption
        </h2>
        <p className="mt-1.5 text-xs text-text-secondary">
          Redeeming <strong>{couponCode.trim().toUpperCase()}</strong> for{' '}
          <strong>{couponCustomerId}</strong> uses idempotency key{' '}
          <code className="break-all">{idempotencyKey}</code>.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => redeemDialogRef.current?.close()}
            className={`min-h-[44px] rounded-lg border border-separator-border px-3.5 py-2 text-xs font-medium ${controlFocusClass}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmAtomicRedeem()}
            className={`min-h-[44px] rounded-lg bg-accent-600 px-4 py-2 text-xs font-semibold text-white hover:bg-accent-700 ${controlFocusClass}`}
          >
            Confirm Redeem
          </button>
        </div>
      </dialog>
    </section>
  );
}
