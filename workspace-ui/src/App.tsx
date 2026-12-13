import { FormEvent, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CreateOrganization,
  useAuth,
  useOrganization,
  useOrganizationList,
  useUser,
} from '@clerk/react';
import { MotionConfig } from 'motion/react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { DevDataToggle } from './components/DevDataToggle';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotFoundView } from './components/NotFoundView';
import { ClerkAuthGate } from './components/workspace/ClerkAuthGate';
import { WorkspaceLoader } from './components/workspace/WorkspaceLoader';
import { WorkspaceShell } from './components/workspace/WorkspaceShell';
import type { ImpersonationSessionInfo } from './components/workspace/FounderWhiteGlovePanel';

// Lazy-loaded landing sections (never downloaded on /workspace boot)
const BookAppointmentSection = lazy(() =>
  import('./components/BookAppointmentSection').then((m) => ({ default: m.BookAppointmentSection }))
);
const CaseStudiesAndIndustriesSection = lazy(() =>
  import('./components/CaseStudiesAndIndustriesSection').then((m) => ({ default: m.CaseStudiesAndIndustriesSection }))
);
const CtaSection = lazy(() =>
  import('./components/CtaSection').then((m) => ({ default: m.CtaSection }))
);
const FaqSection = lazy(() =>
  import('./components/FaqSection').then((m) => ({ default: m.FaqSection }))
);
const Footer = lazy(() =>
  import('./components/Footer').then((m) => ({ default: m.Footer }))
);
const HeroSimulator = lazy(() =>
  import('./components/HeroSimulator').then((m) => ({ default: m.HeroSimulator }))
);
const IntegrationsSection = lazy(() =>
  import('./components/IntegrationsSection').then((m) => ({ default: m.IntegrationsSection }))
);
const LiveConciergeBanner = lazy(() =>
  import('./components/LiveConciergeBanner').then((m) => ({ default: m.LiveConciergeBanner }))
);
const BookingSummaryModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.BookingSummaryModal }))
);
const ChannelModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.ChannelModal }))
);
const OnboardingModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.OnboardingModal }))
);
const RoiReportModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.RoiReportModal }))
);
const SignInModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.SignInModal }))
);
const Navbar = lazy(() =>
  import('./components/Navbar').then((m) => ({ default: m.Navbar }))
);
const RoiCalculator = lazy(() =>
  import('./components/RoiCalculator').then((m) => ({ default: m.RoiCalculator }))
);
const TaglineRevealSection = lazy(() =>
  import('./components/TaglineRevealSection').then((m) => ({ default: m.TaglineRevealSection }))
);
const TrustAndPressSection = lazy(() =>
  import('./components/TrustAndPressSection').then((m) => ({ default: m.TrustAndPressSection }))
);
const ValueAndRoiStatsSection = lazy(() =>
  import('./components/ValueAndRoiStatsSection').then((m) => ({ default: m.ValueAndRoiStatsSection }))
);

// Lazy-loaded workspace views (code-split per tab so initial /workspace load stays ultra-fast)
const ApiKeysView = lazy(() =>
  import('./components/workspace/AccountViews').then((m) => ({ default: m.ApiKeysView }))
);
const BillingView = lazy(() =>
  import('./components/workspace/AccountViews').then((m) => ({ default: m.BillingView }))
);
const SettingsView = lazy(() =>
  import('./components/workspace/AccountViews').then((m) => ({ default: m.SettingsView }))
);
const AgentBrainView = lazy(() =>
  import('./components/workspace/AgentBrainView').then((m) => ({ default: m.AgentBrainView }))
);
const AgentsView = lazy(() =>
  import('./components/workspace/AgentsView').then((m) => ({ default: m.AgentsView }))
);
const AnalyticsView = lazy(() =>
  import('./components/workspace/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const CallLogsView = lazy(() =>
  import('./components/workspace/CallLogsView').then((m) => ({ default: m.CallLogsView }))
);
const ConversationsView = lazy(() =>
  import('./components/workspace/ConversationsView').then((m) => ({ default: m.ConversationsView }))
);
const CrmView = lazy(() =>
  import('./components/workspace/CrmView').then((m) => ({ default: m.CrmView }))
);
const CustomerCareView = lazy(() =>
  import('./components/workspace/CustomerCareView').then((m) => ({ default: m.CustomerCareView }))
);
const CustomerPortalView = lazy(() =>
  import('./components/workspace/CustomerPortalView').then((m) => ({ default: m.CustomerPortalView }))
);
const DashboardView = lazy(() =>
  import('./components/workspace/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const LaunchBuilderView = lazy(() =>
  import('./components/workspace/LaunchBuilderView').then((m) => ({ default: m.LaunchBuilderView }))
);
const CollaborationView = lazy(() =>
  import('./components/workspace/CollaborationView').then((m) => ({ default: m.CollaborationView }))
);
const ConnectionsHubView = lazy(() =>
  import('./components/workspace/ConnectionsHubView').then((m) => ({ default: m.ConnectionsHubView }))
);
const ExecutiveAssistantView = lazy(() =>
  import('./components/workspace/ExecutiveAssistantView').then((m) => ({ default: m.ExecutiveAssistantView }))
);
const RealtimeAIAssistantView = lazy(() =>
  import('./components/workspace/RealtimeAIAssistantView').then((m) => ({ default: m.RealtimeAIAssistantView }))
);
const JiraKanbanView = lazy(() =>
  import('./components/workspace/JiraKanbanView').then((m) => ({ default: m.JiraKanbanView }))
);
const CreditsView = lazy(() =>
  import('./components/workspace/SupportAndCreditsView').then((m) => ({ default: m.CreditsView }))
);
const SupportView = lazy(() =>
  import('./components/workspace/SupportAndCreditsView').then((m) => ({ default: m.SupportView }))
);
const EnterpriseSuiteView = lazy(() =>
  import('./components/workspace/EnterpriseSuiteView').then((m) => ({ default: m.EnterpriseSuiteView }))
);
const FeedbackView = lazy(() =>
  import('./components/workspace/FeedbackView').then((m) => ({ default: m.FeedbackView }))
);
const FounderView = lazy(() =>
  import('./components/workspace/FounderView').then((m) => ({ default: m.FounderView }))
);
const FounderMasterConsole = lazy(() =>
  import('./components/workspace/FounderMasterConsole').then((m) => ({
    default: m.FounderMasterConsole,
  }))
);
const ManagerView = lazy(() =>
  import('./components/workspace/ManagerView').then((m) => ({ default: m.ManagerView }))
);
const AdminView = lazy(() =>
  import('./components/workspace/AdminView').then((m) => ({ default: m.AdminView }))
);
const MemberView = lazy(() =>
  import('./components/workspace/MemberView').then((m) => ({ default: m.MemberView }))
);
const MarketingHubView = lazy(() =>
  import('./components/workspace/MarketingHubView').then((m) => ({ default: m.MarketingHubView }))
);
const PhoneNumbersView = lazy(() =>
  import('./components/workspace/PhoneNumbersView').then((m) => ({ default: m.PhoneNumbersView }))
);
const RealtimeCallModal = lazy(() =>
  import('./components/workspace/RealtimeCallModal').then((m) => ({ default: m.RealtimeCallModal }))
);
const TeamView = lazy(() =>
  import('./components/workspace/TeamView').then((m) => ({ default: m.TeamView }))
);
import {
  dispatchBookingConfirmationApi,
  fetchWorkspaceBootstrap,
  formatPlanDisplayMeta,
  getPlatformBillingSummary,
  getWorkspaceAuthHeaders,
  TIER_MAX_ORGANIZATIONS,
  type PaidPlanTier,
  type PlanTier,
} from './data/apiClient';
import {
  CHANNEL_META,
  DEFAULT_BOOKING_DETAILS,
  INITIAL_EVENTS,
  INITIAL_MESSAGES,
} from './data/omnibookData';
import {
  createBlankOwnerWorkspace,
  getCountableMembers,
  INITIAL_WORKSPACES,
} from './data/workspaceData';
import { DataFixtureMode, getWorkspacesForMode } from './data/worstCaseData';
import {
  BookingDetails,
  ChannelDetailInfo,
  ChannelKey,
  ChatMessage,
  EventLogEntry,
  ToastType,
} from './types/omnibook';
import {
  buildWorkspacePath,
  formatUserIdSlug,
  formatUserNameSlug,
  isClerkAuthCallbackLocation,
  parseAppRoute,
  SECTION_TITLES,
  syncBrowserUrl,
} from './lib/workspaceRouter';
import {
  ClerkUserProfile,
  WorkspaceRole,
  WorkspaceSection,
  WorkspaceTenant,
} from './types/workspace';

function normalizeWorkspaceRole(raw: string | undefined): WorkspaceRole {
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'founder') return 'FOUNDER';
  if (clean === 'owner') return 'Owner';
  if (clean === 'admin') return 'Admin';
  if (clean === 'manager') return 'Manager';
  return 'Member';
}

interface InvitedWorkspacePayload {
  tenant_id: string;
  workspace_name?: string;
  role?: string;
  department?: string;
  clerk_org_id?: string | null;
  just_accepted?: boolean;
}

function getCurrentTimeStamp(): string {
  return new Date().toTimeString().split(' ')[0];
}

const ORG_LIST_PARAMS = {
  userMemberships: { infinite: true, pageSize: 50 },
  userInvitations: { infinite: true, pageSize: 50 },
} as const;

function WorkspaceSuitePlaceholder({
  title,
  description,
  workspaceName,
}: {
  title: string;
  description: string;
  workspaceName: string;
}) {
  return (
    <div className="rounded-3xl border bg-card p-6 shadow-xs">
      <div className="text-xs font-semibold tracking-wider text-brand uppercase">
        Workspace Suite Module
      </div>
      <h2 className="mt-1 font-display text-xl font-bold text-foreground">{title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {description} ({workspaceName})
      </p>
    </div>
  );
}

function hasStoredToken(): boolean {
  try {
    return Boolean(window.localStorage.getItem('paroi_auth_token'));
  } catch {
    return false;
  }
}

export default function App() {
  const [currentChannel, setCurrentChannel] = useState<ChannelKey>('whatsapp');
  const [messagesByChannel, setMessagesByChannel] =
    useState<Record<ChannelKey, ChatMessage[]>>(INITIAL_MESSAGES);
  const [events, setEvents] = useState<EventLogEntry[]>(INITIAL_EVENTS);
  const [isSlotCommitted, setIsSlotCommitted] = useState(false);
  const [selectedSlotTime, setSelectedSlotTime] = useState<'2:30 PM' | '4:15 PM'>('2:30 PM');
  const [bookingDetails, setBookingDetails] = useState<BookingDetails>(DEFAULT_BOOKING_DETAILS);
  const [simInput, setSimInput] = useState('');

  // ROI state
  const [calls, setCalls] = useState(500);
  const [ticket, setTicket] = useState(120);

  // Modals state
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [bookingModalStep, setBookingModalStep] = useState<'review' | 'confirmed'>('review');
  const [signInOpen, setSignInOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingTitle, setOnboardingTitle] = useState('Start 14-Day Free Practice Trial');
  const [activeChannelModal, setActiveChannelModal] = useState<ChannelDetailInfo['key'] | null>(null);
  const [roiModalOpen, setRoiModalOpen] = useState(false);
  const [realtimeCallOpen, setRealtimeCallOpen] = useState(false);
  const [autoOpenPlanModal, setAutoOpenPlanModal] = useState(false);
  const [clerkSignInOpen, setClerkSignInOpen] = useState(false);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [impersonationSession, setImpersonationSession] = useState<ImpersonationSessionInfo | null>(() => {
    try {
      const raw = window.sessionStorage.getItem('omnivoice_impersonation_session');
      return raw ? (JSON.parse(raw) as ImpersonationSessionInfo) : null;
    } catch {
      return null;
    }
  });
  const [serverVerifiedPlatformFounder, setServerVerifiedPlatformFounder] = useState<boolean | null>(
    null
  );
  const [authTokenVersion, setAuthTokenVersion] = useState(0);
  const [premiumTrialBanner, setPremiumTrialBanner] = useState<{
    expiresAt: string;
    remainingMinutes: number;
  } | null>(null);
  const { isLoaded: clerkLoaded, isSignedIn: clerkSignedIn, orgRole: clerkOrgRole, userId: clerkAuthUserId } = useAuth();
  const { isLoaded: clerkUserLoaded, user: clerkSdkUser } = useUser();
  const { organization: clerkActiveOrg } = useOrganization();
  const { userMemberships, userInvitations, setActive: setActiveClerkOrg } = useOrganizationList(ORG_LIST_PARAMS);
  const lastSyncedOrgRef = useRef<string | null>(null);
  const lastAppliedClerkStateRef = useRef<string | null>(null);
  const membershipsRef = useRef(userMemberships?.data ?? []);
  membershipsRef.current = userMemberships?.data ?? [];
  const [fallbackAuthenticated, setFallbackAuthenticated] = useState(false);
  const [fallbackSessionChecked, setFallbackSessionChecked] = useState(false);
  const [clerkUser, setClerkUser] = useState<ClerkUserProfile | null>(null);
  const hasActiveClerkSession = Boolean(clerkLoaded && clerkSignedIn && clerkSdkUser);
  const clerkUserId = clerkSdkUser?.id ?? clerkAuthUserId ?? '';
  const clerkPrimaryEmail =
    clerkSdkUser?.primaryEmailAddress?.emailAddress ||
    clerkSdkUser?.emailAddresses?.[0]?.emailAddress ||
    '';
  const clerkFirstName =
    clerkSdkUser?.firstName || clerkPrimaryEmail.split('@')[0] || 'Workspace';
  const clerkLastName = clerkSdkUser?.lastName || 'Owner';
  const clerkFullName =
    clerkSdkUser?.fullName || `${clerkFirstName} ${clerkLastName}`.trim();
  const clerkPrimaryPhone = clerkSdkUser?.primaryPhoneNumber?.phoneNumber || '';
  const clerkActiveOrgId = clerkActiveOrg?.id ?? '';
  const clerkActiveOrgName = clerkActiveOrg?.name ?? '';
  const clerkActiveOrgSlug = clerkActiveOrg?.slug ?? '';
  const membershipSignature = (userMemberships?.data || [])
    .filter((m) => Boolean(m?.organization?.id))
    .map((m) => `${m.organization.id}\0${m.organization.name}\0${m.organization.slug || ''}`)
    .join('|');
  const [clerkEmailInput, setClerkEmailInput] = useState('');
  const [clerkFirstInput, setClerkFirstInput] = useState('');
  const [clerkLastInput, setClerkLastInput] = useState('');

  // Multi-Tenant SaaS Workspace State
  const [dataMode, setDataMode] = useState<DataFixtureMode>(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return 'demo';
    const param = new URLSearchParams(window.location.search).get('data');
    if (param === 'worst' || param === 'empty' || param === 'one' || param === 'huge') {
      return param;
    }
    return 'demo';
  });
  const initialRoute = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseAppRoute(window.location.pathname, window.location.search)
        : parseAppRoute('/', ''),
    []
  );
  const [viewMode, setViewMode] = useState<'landing' | 'workspace'>(
    () => initialRoute.viewMode
  );
  const [isSampleMode, setIsSampleMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('sample') === '1' ||
      (import.meta.env.DEV && Boolean(params.get('data')))
    );
  });

  const [workspaces, setWorkspaces] = useState<WorkspaceTenant[]>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const isSample =
        params.get('sample') === '1' ||
        (import.meta.env.DEV && Boolean(params.get('data')));
      if (isSample) {
        const loaded = getWorkspacesForMode(dataMode);
        return loaded.length > 0 ? loaded : [createBlankOwnerWorkspace(null)];
      }
      const urlBusiness = params.get('business') || undefined;
      const urlTenant = params.get('tenant') || undefined;
      return [createBlankOwnerWorkspace(null, urlBusiness, urlTenant)];
    }
    return [createBlankOwnerWorkspace(null)];
  });
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(
    () => workspaces[0]?.id ?? INITIAL_WORKSPACES[0].id
  );
  const [activeSection, setActiveSection] = useState<WorkspaceSection>(
    () => initialRoute.section
  );
  const [activeRole, setActiveRole] = useState<WorkspaceRole>('Owner');
  const [inspectedCallId, setInspectedCallId] = useState<string | null>(
    () => initialRoute.callId
  );
  const [inspectedCustomerId, setInspectedCustomerId] = useState<string | null>(
    () => initialRoute.customerId
  );
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const rawActiveUserId = clerkUserId || clerkUser?.userId || (isSampleMode ? 'demo' : '');
  const activeUserId = formatUserIdSlug(rawActiveUserId);
  const rawActiveUserName = clerkSdkUser
    ? clerkFullName
    : clerkUser
      ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim() || clerkUser.email.split('@')[0]
      : isSampleMode
        ? 'sample_user'
        : '';
  const activeUserName = formatUserNameSlug(rawActiveUserName);
  const activeUserIdRef = useRef(activeUserId);
  activeUserIdRef.current = activeUserId;
  const activeUserNameRef = useRef(activeUserName);
  activeUserNameRef.current = activeUserName;

  const navigateToSection = useCallback(
    (
      section: WorkspaceSection,
      options?: { callId?: string | null; customerId?: string | null; replace?: boolean }
    ) => {
      const nextCallId = section === 'call-logs' ? (options?.callId ?? null) : null;
      const nextCustomerId = section === 'crm' ? (options?.customerId ?? null) : null;
      setViewMode('workspace');
      setActiveSection(section);
      setInspectedCallId(nextCallId);
      setInspectedCustomerId(nextCustomerId);
      if (typeof window !== 'undefined') {
        const nextUrl = buildWorkspacePath(section, {
          userId: activeUserIdRef.current || initialRoute.userId || null,
          userName: activeUserNameRef.current || initialRoute.userName || null,
          callId: nextCallId,
          customerId: nextCustomerId,
          search: window.location.search,
        });
        syncBrowserUrl(nextUrl, options?.replace ? 'replace' : 'push');
        setPathname(window.location.pathname);
        document.title = `${SECTION_TITLES[section]} — OmniVoice Workspace`;
      }
    },
    [initialRoute.userId, initialRoute.userName]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const parsed = parseAppRoute(window.location.pathname, window.location.search);
      setPathname(window.location.pathname);
      setViewMode(parsed.viewMode);
      setActiveSection(parsed.section);
      setInspectedCallId(parsed.callId);
      setInspectedCustomerId(parsed.customerId);
      if (parsed.viewMode === 'workspace') {
        document.title = `${SECTION_TITLES[parsed.section]} — OmniVoice Workspace`;
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || viewMode !== 'workspace') return;
    document.title = `${SECTION_TITLES[activeSection]} — OmniVoice Workspace`;
    if (isClerkAuthCallbackLocation(window.location.search, window.location.hash)) {
      return;
    }
    const parsed = parseAppRoute(window.location.pathname, window.location.search);
    const targetUserId = activeUserId || formatUserIdSlug(parsed.userId) || null;
    const targetUserName = activeUserName || formatUserNameSlug(parsed.userName) || null;
    const expectedUrl = buildWorkspacePath(activeSection, {
      userId: targetUserId,
      userName: targetUserName,
      callId: inspectedCallId,
      customerId: inspectedCustomerId,
      search: window.location.search,
      hash: window.location.hash,
    });
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (
      parsed.shouldCanonicalize ||
      (targetUserId && parsed.userId !== targetUserId) ||
      (targetUserName && parsed.userName !== targetUserName) ||
      expectedUrl !== currentUrl
    ) {
      syncBrowserUrl(expectedUrl, 'replace');
      setPathname(window.location.pathname);
    }
  }, [viewMode, activeSection, inspectedCallId, inspectedCustomerId, activeUserId, activeUserName]);

  useEffect(() => {
    if (!clerkUser) return;
    const fullName = `${clerkUser.firstName} ${clerkUser.lastName}`.trim();
    setBookingDetails((prev) => {
      const nextName = fullName || prev.clientName;
      const nextEmail = clerkUser.email || prev.clientEmail;
      if (prev.clientName === nextName && prev.clientEmail === nextEmail) {
        return prev;
      }
      return {
        ...prev,
        clientName: nextName,
        clientEmail: nextEmail,
      };
    });
  }, [clerkUser]);

  // Restore a stored email/password (fallback) session on reload via GET /api/auth/me
  const hasActiveClerkSessionRef = useRef(false);
  hasActiveClerkSessionRef.current = hasActiveClerkSession;
  useEffect(() => {
    if (isSampleMode) {
      setFallbackSessionChecked(true);
      return;
    }
    let token = '';
    try {
      token = window.localStorage.getItem('paroi_auth_token') || '';
    } catch {
      token = '';
    }
    if (!token) {
      setFallbackSessionChecked(true);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    void (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => ({}))) as {
          user?: {
            id?: string;
            email?: string;
            first_name?: string;
            last_name?: string;
            name?: string;
            tenant_id?: string;
            company_name?: string;
            plan?: string;
          };
        };
        const u = data?.user;
        if (cancelled || !u || hasActiveClerkSessionRef.current) return;
        const email = u.email || '';
        const fallbackName = u.company_name || email.split('@')[0] || 'Workspace';
        const restoredProfile: ClerkUserProfile = {
          userId: u.id || undefined,
          email,
          firstName: u.first_name || fallbackName.split(/\s+/)[0] || 'Workspace',
          lastName: u.last_name || fallbackName.split(/\s+/).slice(1).join(' ') || 'Owner',
          signedInAt: new Date().toISOString(),
        };
        try {
          window.localStorage.setItem('omnivoice_clerk_user', JSON.stringify(restoredProfile));
        } catch {
          // Ignore storage failures
        }
        const safeCompany =
          u.company_name && u.company_name !== 'Sample Workspace' ? u.company_name : undefined;
        const restored = createBlankOwnerWorkspace(restoredProfile, safeCompany, u.tenant_id);
        const bp = (data as { billing_plan?: { plan_tier?: string; is_trial_active?: boolean; trial_expires_at?: string; trial_remaining_seconds?: number; trial_expired?: boolean; reference_code?: string; requested_tier?: string; has_payment_method?: boolean } })?.billing_plan;
        const rawPlan = (bp?.plan_tier || u.plan || 'free').toLowerCase();
        const resolvedTier: PlanTier =
          rawPlan === 'premium' || rawPlan === 'advanced' || rawPlan === 'standard'
            ? rawPlan
            : 'free';
        const planMeta = formatPlanDisplayMeta(resolvedTier, Boolean(bp?.is_trial_active));
        restored.planTier = resolvedTier;
        restored.planName = planMeta.planName;
        restored.planPrice = planMeta.planPrice;
        restored.subscriptionStatus = planMeta.subscriptionStatus;
        restored.apiUsageLimit = planMeta.apiUsageLimit;
        restored.voiceMinutesLimit = planMeta.voiceMinutesLimit;
        restored.trialExpiresAt = bp?.trial_expires_at || '';
        restored.trialRemainingSeconds = bp?.trial_remaining_seconds || 0;
        restored.trialExpired = Boolean(bp?.trial_expired);
        restored.referenceCode = bp?.reference_code || '';
        restored.hasPaymentMethod = Boolean(bp?.has_payment_method);
        setClerkUser(restoredProfile);
        setFallbackAuthenticated(true);
        setWorkspaces([restored]);
        setActiveWorkspaceId(restored.id);
      } catch {
        // Network failure: leave signed-out state
      } finally {
        window.clearTimeout(timeoutId);
        if (!cancelled) setFallbackSessionChecked(true);
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clear stale cached Clerk profile when Clerk finishes loading with no active session
  useEffect(() => {
    if (!clerkLoaded || !fallbackSessionChecked || clerkSignedIn || fallbackAuthenticated) return;
    lastSyncedOrgRef.current = null;
    lastAppliedClerkStateRef.current = null;
    setClerkUser(null);
    try {
      window.localStorage.removeItem('omnivoice_clerk_user');
      window.localStorage.removeItem('paroi_auth_token');
    } catch {
      // Ignore storage failures
    }
  }, [clerkLoaded, fallbackSessionChecked, clerkSignedIn, fallbackAuthenticated]);

  const mergeInvitedWorkspaces = useCallback(
    (
      invitedList: InvitedWorkspacePayload[],
      profile: ClerkUserProfile,
      options?: { preferSelectFirst?: boolean; autoSelect?: boolean }
    ) => {
      if (!Array.isArray(invitedList) || invitedList.length === 0) return;
      const valid = invitedList.filter((item) => Boolean(item?.tenant_id));
      if (valid.length === 0) return;

      setWorkspaces((prev) => {
        const hasClerkOrgs =
          membershipsRef.current.length > 0 || prev.some((w) => w.id.startsWith('org_'));
        const nextList = [...prev];
        for (const item of valid) {
          const canonicalId = (item.clerk_org_id || item.tenant_id || '').trim();
          // When real Clerk orgs exist, never append synthetic/legacy non-org slugs
          // (e.g. tenant_*, kishor_kumar_s_organization_*) that aren't real organizations.
          if (hasClerkOrgs && !canonicalId.startsWith('org_')) {
            continue;
          }
          const role = normalizeWorkspaceRole(item.role);
          const idx = nextList.findIndex(
            (w) =>
              w.id === canonicalId ||
              w.id === item.tenant_id ||
              (Boolean(item.clerk_org_id) && w.id === item.clerk_org_id)
          );
          if (idx >= 0) {
            nextList[idx] = {
              ...nextList[idx],
              name:
                item.workspace_name && item.workspace_name !== item.tenant_id
                  ? item.workspace_name
                  : nextList[idx].name,
              assignedRole: nextList[idx].assignedRole ?? role,
            };
          } else {
            const ws = createBlankOwnerWorkspace(
              profile,
              item.workspace_name || canonicalId,
              canonicalId
            );
            nextList.push({ ...ws, id: canonicalId, assignedRole: role });
          }
        }
        return nextList;
      });

      const primary = valid[0];
      const primaryRole = normalizeWorkspaceRole(primary.role);
      const hasInviteQuery =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).has('invite');
      const allowAutoSelect = options?.autoSelect !== false;
      if (
        allowAutoSelect &&
        (options?.preferSelectFirst || hasInviteQuery || membershipsRef.current.length === 0)
      ) {
        setActiveWorkspaceId(primary.clerk_org_id || primary.tenant_id);
        setActiveRole(primaryRole);
      }
      if (primary.just_accepted) {
        toast.success(
          `Joined ${primary.workspace_name || primary.tenant_id} as ${primaryRole}.`
        );
      }
    },
    []
  );

  const acceptedInviteTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || viewMode !== 'workspace') return;
    if (!hasActiveClerkSession && !fallbackAuthenticated) return;
    const params = new URLSearchParams(window.location.search);
    const inviteToken = (params.get('invite') || '').trim();
    if (!inviteToken || acceptedInviteTokenRef.current === inviteToken) return;
    acceptedInviteTokenRef.current = inviteToken;

    const cleanEmail = (
      clerkPrimaryEmail ||
      clerkUser?.email ||
      ''
    ).trim().toLowerCase();
    const profile: ClerkUserProfile = clerkUser ?? {
      userId: clerkUserId || undefined,
      email: cleanEmail,
      firstName: clerkFirstName,
      lastName: clerkLastName,
    };

    void fetch('/api/workspace/team/accept-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invite_token: inviteToken,
        email: cleanEmail,
        clerk_user_id: clerkUserId || '',
        user_id: clerkUser?.userId || '',
      }),
    })
      .then((res) => res.json().then((body) => ({ ok: res.ok, body })).catch(() => ({ ok: false, body: {} })))
      .then(({ ok, body }) => {
        if (!ok || !body?.workspace?.tenant_id) {
          if (typeof body?.detail === 'string') {
            toast.warning(body.detail);
          }
          return;
        }
        mergeInvitedWorkspaces(
          [{ ...body.workspace, just_accepted: true }],
          profile,
          { preferSelectFirst: true }
        );
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('invite');
        cleanUrl.searchParams.delete('email');
        syncBrowserUrl(
          `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`,
          'replace'
        );
      })
      .catch(() => {});
  }, [
    viewMode,
    hasActiveClerkSession,
    fallbackAuthenticated,
    clerkPrimaryEmail,
    clerkUser,
    clerkUserId,
    clerkFirstName,
    clerkLastName,
    mergeInvitedWorkspaces,
  ]);

  // Sync Clerk user + active Clerk Organization into workspace state & backend
  useEffect(() => {
    if (!clerkLoaded || !clerkSignedIn || !clerkUserId) return;
    const stateSig = [
      clerkUserId,
      clerkPrimaryEmail,
      clerkFirstName,
      clerkLastName,
      clerkActiveOrgId,
      clerkActiveOrgName,
      clerkActiveOrgSlug,
      clerkOrgRole || '',
      membershipSignature,
    ].join('||');
    if (lastAppliedClerkStateRef.current === stateSig) return;
    lastAppliedClerkStateRef.current = stateSig;

    setFallbackAuthenticated(false);
    setIsSampleMode(false);
    const nextProfile: ClerkUserProfile = {
      userId: clerkUserId || undefined,
      email: clerkPrimaryEmail,
      firstName: clerkFirstName,
      lastName: clerkLastName,
      signedInAt: new Date().toISOString(),
    };
    setClerkUser((prev) =>
      prev?.userId === clerkUserId &&
      prev?.email === clerkPrimaryEmail &&
      prev?.firstName === clerkFirstName &&
      prev?.lastName === clerkLastName
        ? prev
        : nextProfile
    );
    try {
      window.localStorage.setItem('omnivoice_clerk_user', JSON.stringify(nextProfile));
    } catch {
      // Ignore storage failures
    }

    const orgList = membershipsRef.current
      .filter((m) => Boolean(m?.organization?.id))
      .map((m) => {
        const org = m.organization;
        const ws = createBlankOwnerWorkspace(nextProfile, org.name, org.slug || org.id);
        return { ...ws, id: org.id };
      });

    if (orgList.length > 0) {
      const orgIds = new Set(orgList.map((o) => o.id));
      setWorkspaces((prev) => {
        const preservedExtras = prev.filter(
          (w) =>
            Boolean(w.id) &&
            w.id.startsWith('org_') &&
            !orgIds.has(w.id) &&
            w.name !== 'Sample Workspace'
        );
        return [...orgList, ...preservedExtras];
      });
      const targetId = clerkActiveOrgId || orgList[0].id;
      setActiveWorkspaceId(targetId);
    } else if (clerkActiveOrgId) {
      const activeWs = {
        ...createBlankOwnerWorkspace(
          nextProfile,
          clerkActiveOrgName || 'Workspace',
          clerkActiveOrgSlug || clerkActiveOrgId
        ),
        id: clerkActiveOrgId,
      };
      setWorkspaces([activeWs]);
      setActiveWorkspaceId(activeWs.id);
    } else {
      const personalWs = createBlankOwnerWorkspace(
        nextProfile,
        `${clerkFirstName}'s Workspace`,
        `personal_${clerkUserId.slice(0, 12)}`
      );
      setWorkspaces([personalWs]);
      setActiveWorkspaceId(personalWs.id);
    }

    if (clerkOrgRole === 'org:admin') {
      setActiveRole('Owner');
    } else if (clerkOrgRole === 'org:manager') {
      setActiveRole('Manager');
    } else if (clerkOrgRole === 'org:member') {
      setActiveRole('Member');
    }

    const syncKey = `${clerkUserId}:${clerkActiveOrgId || 'personal'}`;
    if (lastSyncedOrgRef.current !== syncKey) {
      lastSyncedOrgRef.current = syncKey;
      let pendingRefCode = '';
      let pendingPhone = '';
      try {
        pendingRefCode = (window.localStorage.getItem('omnivoice_pending_reference_code') || '').trim();
        pendingPhone = (window.localStorage.getItem('omnivoice_pending_phone_number') || '').trim();
      } catch {
        // Ignore storage errors
      }
      const externalAccounts = (clerkSdkUser?.externalAccounts || []).map((acc) => ({
        provider: acc.provider,
        emailAddress: acc.emailAddress || '',
        username: acc.username || '',
        firstName: acc.firstName || '',
        lastName: acc.lastName || '',
      }));
      const effectivePhone = clerkPrimaryPhone || pendingPhone;
      const socialAccountPayload = {
        auth_provider: 'clerk',
        clerk_user_id: clerkUserId,
        providers: [
          ...new Set([
            ...externalAccounts.map((a) => a.provider).filter(Boolean),
            ...(clerkPrimaryEmail ? ['email'] : []),
            ...(effectivePhone ? ['phone'] : []),
          ]),
        ],
        external_accounts: externalAccounts,
        email: clerkPrimaryEmail,
        phone: effectivePhone,
      };
      const syncController = new AbortController();
      const syncTimeoutId = window.setTimeout(() => syncController.abort(), 8000);
      void fetch('/api/auth/clerk-sync', {
        method: 'POST',
        signal: syncController.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clerk_user_id: clerkUserId,
          email: clerkPrimaryEmail,
          phone: effectivePhone,
          name: clerkFullName,
          first_name: clerkFirstName,
          last_name: clerkLastName,
          reference_code: pendingRefCode,
          credential_social_account: socialAccountPayload,
          company_name: clerkActiveOrgName || `${clerkFirstName}'s Workspace`,
          org_id: clerkActiveOrgId,
          org_name: clerkActiveOrgName,
          org_slug: clerkActiveOrgSlug,
          org_role: clerkOrgRole || '',
        }),
      })
        .then((res) => res.json().catch(() => ({})))
        .then(
          (data: {
            token?: string;
            is_platform_founder?: boolean;
            user?: { tenant_id?: string; company_name?: string; plan?: string };
            tenant?: { id?: string; business_name?: string };
            billing_plan?: {
              plan_tier?: string;
              is_trial_active?: boolean;
              trial_expires_at?: string;
              trial_remaining_seconds?: number;
              trial_expired?: boolean;
              reference_code?: string;
              requested_tier?: string;
              has_payment_method?: boolean;
              approved?: boolean;
            };
            invited_workspaces?: InvitedWorkspacePayload[];
            member_workspaces?: InvitedWorkspacePayload[];
          }) => {
            if (data?.token) {
              try {
                window.localStorage.setItem('paroi_auth_token', data.token);
              } catch {
                // Ignore storage failures
              }
              setAuthTokenVersion((v) => v + 1);
            }
            if (data?.is_platform_founder === true) {
              setServerVerifiedPlatformFounder(true);
            }
            if (pendingRefCode || pendingPhone) {
              try {
                window.localStorage.removeItem('omnivoice_pending_reference_code');
                window.localStorage.removeItem('omnivoice_pending_phone_number');
              } catch {
                // Ignore storage errors
              }
            }
            const serverTenantId = data?.user?.tenant_id || data?.tenant?.id;
            const bp = data?.billing_plan;
            const bpTierRaw = (bp?.plan_tier || data?.user?.plan || 'free').toLowerCase();
            const bpTier: PlanTier =
              bpTierRaw === 'premium' || bpTierRaw === 'advanced' || bpTierRaw === 'standard'
                ? bpTierRaw
                : 'free';
            const planMeta = formatPlanDisplayMeta(bpTier, Boolean(bp?.is_trial_active));
            const reqTierRaw = (bp?.requested_tier || '').toLowerCase();
            const reqTier: PaidPlanTier | '' =
              reqTierRaw === 'standard' || reqTierRaw === 'advanced' || reqTierRaw === 'premium'
                ? reqTierRaw
                : '';
            const hasInvited =
              Array.isArray(data?.invited_workspaces) && data.invited_workspaces.length > 0;
            const targetWorkspaceId = clerkActiveOrgId || serverTenantId || '';
            setWorkspaces((prev) =>
              prev.map((ws) => {
                const isTarget =
                  (!clerkActiveOrgId && prev.length === 1) || ws.id === targetWorkspaceId;
                if (!isTarget) return ws;
                const serverName = data?.tenant?.business_name || data?.user?.company_name;
                const safeName =
                  serverName && serverName !== 'Sample Workspace' ? serverName : undefined;
                return {
                  ...ws,
                  id: !clerkActiveOrgId && serverTenantId && !hasInvited ? serverTenantId : ws.id,
                  name: !clerkActiveOrgId && safeName && !hasInvited ? safeName : ws.name,
                  planTier: bpTier,
                  planName: planMeta.planName,
                  planPrice: planMeta.planPrice,
                  subscriptionStatus: planMeta.subscriptionStatus,
                  apiUsageLimit: planMeta.apiUsageLimit,
                  voiceMinutesLimit: planMeta.voiceMinutesLimit,
                  trialExpiresAt: bp?.trial_expires_at || '',
                  trialRemainingSeconds: bp?.trial_remaining_seconds || 0,
                  trialExpired: Boolean(bp?.trial_expired),
                  referenceCode: bp?.reference_code || '',
                  requestedTier: reqTier,
                  hasPaymentMethod: Boolean(bp?.has_payment_method),
                };
              })
            );
            if (!clerkActiveOrgId && serverTenantId && !hasInvited) {
              setActiveWorkspaceId(serverTenantId);
            }
            if (bp?.is_trial_active && bp?.approved) {
              toast.success('Approved reference code applied — Premium Tier unlocked free for 10 minutes!');
            }
            if (hasInvited && data.invited_workspaces) {
              mergeInvitedWorkspaces(data.invited_workspaces, nextProfile);
            }
            if (Array.isArray(data?.member_workspaces) && data.member_workspaces.length > 0) {
              mergeInvitedWorkspaces(data.member_workspaces, nextProfile, { autoSelect: false });
            }
            const syncedExtras = [
              ...(Array.isArray(data?.invited_workspaces) ? data.invited_workspaces : []),
              ...(Array.isArray(data?.member_workspaces) ? data.member_workspaces : []),
            ];
            if (syncedExtras.length > 0) {
              const knownClerkIds = new Set(
                membershipsRef.current.map((m) => m?.organization?.id).filter(Boolean)
              );
              const needsRevalidate = syncedExtras.some((item) => {
                const candidate = item?.clerk_org_id || item?.tenant_id || '';
                return candidate.startsWith('org_') && !knownClerkIds.has(candidate);
              });
              if (needsRevalidate) {
                void userMemberships?.revalidate?.();
              }
            }
          }
        )
        .catch(() => {})
        .finally(() => window.clearTimeout(syncTimeoutId));

      if (clerkActiveOrgId) {
        void fetch('/api/blueprint/sync-workspace', {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(clerkActiveOrgId, true),
          body: JSON.stringify({
            org_id: clerkActiveOrgId,
            org_name: clerkActiveOrgName,
            org_slug: clerkActiveOrgSlug,
            owner_email: clerkPrimaryEmail,
            clerk_user_id: clerkUserId,
          }),
        }).catch(() => {});
      }
    }
  }, [
    clerkLoaded,
    clerkSignedIn,
    clerkUserId,
    clerkPrimaryEmail,
    clerkFirstName,
    clerkLastName,
    clerkFullName,
    clerkPrimaryPhone,
    clerkActiveOrgId,
    clerkActiveOrgName,
    clerkActiveOrgSlug,
    clerkOrgRole,
    membershipSignature,
  ]);

  useEffect(() => {
    if (workspaces.length > 0) return;
    const fallbackWs = createBlankOwnerWorkspace(clerkUser);
    setWorkspaces([fallbackWs]);
    setActiveWorkspaceId(fallbackWs.id);
  }, [workspaces.length, clerkUser]);

  const handleOpenClerkAuth = useCallback(() => {
    setClerkEmailInput(clerkUser?.email ?? '');
    setClerkFirstInput(clerkUser?.firstName ?? '');
    setClerkLastInput(clerkUser?.lastName ?? '');
    setClerkSignInOpen(true);
  }, [clerkUser]);

  const simInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    if (type === 'warning') {
      toast.warning(message);
    } else if (type === 'info') {
      toast.info(message);
    } else {
      toast.success(message);
    }
  }, []);

  const handleChangeDataMode = useCallback((nextMode: DataFixtureMode) => {
    setDataMode(nextMode);
    const nextWorkspaces = getWorkspacesForMode(nextMode);
    const safeWorkspaces =
      nextWorkspaces.length > 0 ? nextWorkspaces : [createBlankOwnerWorkspace(clerkUser)];
    setWorkspaces(safeWorkspaces);
    setActiveWorkspaceId(safeWorkspaces[0].id);
    setInspectedCallId(null);
    setInspectedCustomerId(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (nextMode === 'demo') {
        url.searchParams.delete('data');
      } else {
        url.searchParams.set('data', nextMode);
      }
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const appendEvent = useCallback(
    (code: string, status: string, tone: EventLogEntry['tone'] = 'secondary') => {
      setEvents((prev) => [
        {
          id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: getCurrentTimeStamp(),
          code,
          status,
          tone,
        },
        ...prev.slice(0, 14),
      ]);
    },
    []
  );

  const handleSwitchChannel = useCallback(
    (channel: ChannelKey) => {
      setCurrentChannel(channel);
      const meta = CHANNEL_META[channel];
      appendEvent(meta.eventCode, meta.eventStatus, 'secondary');
    },
    [appendEvent]
  );

  const handleConfirmInChatSlot = useCallback(() => {
    setIsSlotCommitted(true);
    appendEvent('ATOMIC_MUTEX_LOCK_COMMITTED', 'SLOT_LOCKED_#8841-B', 'success');
    if (bookingDetails.sendWhatsAppReminder) {
      appendEvent('WHATSAPP_REMINDER_DISPATCHED', bookingDetails.clientPhone, 'success');
    }
    if (bookingDetails.sendEmailReminder) {
      appendEvent('EMAIL_REMINDER_DISPATCHED', bookingDetails.clientEmail, 'secondary');
    }

    void dispatchBookingConfirmationApi({
      token: bookingDetails.token,
      customerName: clerkUser
        ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim()
        : bookingDetails.clientName,
      firstName: clerkUser?.firstName,
      lastName: clerkUser?.lastName,
      email: clerkUser?.email || bookingDetails.clientEmail,
      clerkEmail: clerkUser?.email,
      phone: bookingDetails.clientPhone,
      service: bookingDetails.service,
      dateLabel: bookingDetails.date,
      timeSlot: selectedSlotTime,
    });

    const activeReminders = [
      bookingDetails.sendWhatsAppReminder ? 'WhatsApp' : null,
      bookingDetails.sendEmailReminder ? 'Email' : null,
    ]
      .filter(Boolean)
      .join(' & ');

    showToast(
      activeReminders
        ? `Meeting booked! Reminders sent via ${activeReminders}.`
        : 'Appointment atomically locked into calendar!',
      'success'
    );
  }, [appendEvent, bookingDetails, clerkUser, selectedSlotTime, showToast]);

  const handleSelectSlotTime = useCallback(
    (slot: '2:30 PM' | '4:15 PM') => {
      if (isSlotCommitted) return;
      setSelectedSlotTime(slot);
      appendEvent(
        `SLOT_RETARGETED_${slot.replace(/[: ]/g, '_')}`,
        'BUFFER_VERIFIED',
        'secondary'
      );
      showToast(`Consultation slot updated to Thursday ${slot}.`, 'info');
    },
    [appendEvent, isSlotCommitted, showToast]
  );

  const handleResetSlot = useCallback(() => {
    setIsSlotCommitted(false);
    setBookingModalStep('review');
    appendEvent('SANDBOX_SLOT_RESET', 'READY', 'muted');
    showToast('Demo slot unlocked for another test booking.', 'info');
  }, [appendEvent, showToast]);

  const handleSendMessage = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      const trimmed = simInput.trim();
      if (!trimmed) return;

      const activeChannel = currentChannel;
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        sender: 'customer',
        text: trimmed,
        meta: 'Just now • Delivered',
      };

      setMessagesByChannel((prev) => ({
        ...prev,
        [activeChannel]: [...prev[activeChannel], userMsg],
      }));
      setSimInput('');
      appendEvent('INBOUND_USER_QUERY_PARSED', 'INTENT_EXTRACTED', 'muted');

      const lower = trimmed.toLowerCase();
      window.setTimeout(() => {
        let reply =
          "I've checked Sarah's live calendar! Once you confirm the slot, we'll automatically send your WhatsApp and email reminders. Would you like to lock it in?";
        let highlights: string[] = [];

        if (lower.includes('friday')) {
          reply =
            'Sarah has 10:00 AM and 1:30 PM open this Friday for a consultation. Shall I reserve 10:00 AM and queue your WhatsApp & email reminders?';
          highlights = ['10:00 AM', '1:30 PM'];
        } else if (lower.includes('cancel') || lower.includes('reschedule')) {
          reply =
            'Under our 24h flexible policy, you can reschedule or cancel at zero fee directly from your WhatsApp or email reminder link.';
        } else if (lower.includes('4:15')) {
          reply =
            'Switched your consultation hold to 4:15 PM this Thursday with Sarah Jenkins (Room #3, turnover buffer verified).';
          highlights = ['4:15 PM'];
          if (!isSlotCommitted) {
            setSelectedSlotTime('4:15 PM');
          }
        } else if (lower.includes('reminder') || lower.includes('whatsapp') || lower.includes('email')) {
          reply = `Every booked meeting sends an automated WhatsApp reminder to ${bookingDetails.clientPhone} and an email invite to ${bookingDetails.clientEmail}.`;
          highlights = [bookingDetails.clientPhone, bookingDetails.clientEmail];
        } else if (lower.includes('price') || lower.includes('cost') || lower.includes('how much')) {
          reply =
            'A 60-min Consultation & Session with Sarah Jenkins is $145.00, payable at check-in with no deposit required.';
          highlights = ['$145.00'];
        }

        const aiMsg: ChatMessage = {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          text: reply,
          highlights,
          meta: 'Instant AI Orchestration • WhatsApp + Email Ready',
        };

        setMessagesByChannel((prev) => ({
          ...prev,
          [activeChannel]: [...prev[activeChannel], aiMsg],
        }));
        appendEvent('SYNCHRONIZED_AI_DISPATCH_SENT', '200 OK', 'secondary');
      }, 450);
    },
    [appendEvent, bookingDetails.clientEmail, bookingDetails.clientPhone, currentChannel, isSlotCommitted, simInput]
  );

  const handleTriggerDemo = useCallback(() => {
    const el = document.getElementById('simulator');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    handleSwitchChannel('whatsapp');
    showToast('Simulation initiated! Interactive WhatsApp & Calendar engine ready.', 'info');
    window.setTimeout(() => {
      setSimInput('Can I book a consultation with Sarah for Thursday at 2:30 PM?');
      simInputRef.current?.focus();
    }, 500);
  }, [handleSwitchChannel, showToast]);

  const handleAppointmentBooked = useCallback(
    (summary: {
      name: string;
      dateLabel: string;
      timeSlot: string;
      whatsapp: string;
      email: string;
    }) => {
      appendEvent(
        `CONSULTATION_BOOKED_${summary.dateLabel.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
        summary.timeSlot,
        'success'
      );
      appendEvent('WHATSAPP_REMINDER_DISPATCHED', summary.whatsapp, 'success');
      appendEvent('EMAIL_REMINDER_DISPATCHED', clerkUser?.email || summary.email, 'secondary');
      void dispatchBookingConfirmationApi({
        token: `OV-${Date.now().toString().slice(-4)}`,
        customerName: clerkUser
          ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim()
          : summary.name,
        firstName: clerkUser?.firstName,
        lastName: clerkUser?.lastName,
        email: clerkUser?.email || summary.email,
        clerkEmail: clerkUser?.email,
        phone: summary.whatsapp,
        service: bookingDetails.service,
        dateLabel: summary.dateLabel,
        timeSlot: summary.timeSlot,
      });
    },
    [appendEvent, bookingDetails.service, clerkUser]
  );

  const handleTestIntegration = useCallback(
    (name: string, latencyMs: number) => {
      appendEvent(
        `INTEGRATION_PROBE_${name.toUpperCase().replace(/\s+/g, '_')}`,
        `HEALTHY (${latencyMs}ms)`,
        'success'
      );
      showToast(`${name} 2-Way Sync active: Latency verified at ${latencyMs}ms.`, 'success');
    },
    [appendEvent, showToast]
  );

  const handleOpenOnboarding = useCallback((title: string) => {
    setOnboardingTitle(title);
    setOnboardingOpen(true);
  }, []);

  const handleOpenWorkspace = useCallback(() => {
    navigateToSection(activeSection || 'dashboard');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeSection, navigateToSection]);

  const handleLaunchChannelInSimulator = useCallback(
    (channel: ChannelKey) => {
      handleSwitchChannel(channel);
      document.getElementById('simulator')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast(`Switched live simulator to ${CHANNEL_META[channel].tabLabel}.`, 'info');
    },
    [handleSwitchChannel, showToast]
  );

  const signedInEmailLower = (clerkPrimaryEmail || clerkUser?.email || '').trim().toLowerCase();
  const isPlatformFounder =
    signedInEmailLower === 'kishor.ruet.cse@gmail.com' &&
    serverVerifiedPlatformFounder !== false;

  const activeWorkspace = useMemo(() => {
    const base =
      workspaces.find((w) => w.id === activeWorkspaceId) ??
      workspaces[0] ??
      createBlankOwnerWorkspace(clerkUser);
    const applyFounderPremium = (ws: WorkspaceTenant): WorkspaceTenant => {
      if (signedInEmailLower === 'kishor.ruet.cse@gmail.com' && ws.planTier !== 'premium') {
        const premiumMeta = formatPlanDisplayMeta('premium', false);
        return {
          ...ws,
          planTier: 'premium' as PlanTier,
          planName: premiumMeta.planName,
          planPrice: premiumMeta.planPrice,
          subscriptionStatus: premiumMeta.subscriptionStatus,
          apiUsageLimit: premiumMeta.apiUsageLimit,
          voiceMinutesLimit: premiumMeta.voiceMinutesLimit,
          trialExpired: false,
        };
      }
      return ws;
    };
    if (impersonationSession) {
      return applyFounderPremium({
        ...base,
        id: impersonationSession.target_tenant_id,
        name: impersonationSession.target_workspace_name || impersonationSession.target_tenant_id,
      });
    }
    return applyFounderPremium(base);
  }, [workspaces, activeWorkspaceId, clerkUser, impersonationSession, signedInEmailLower]);

  // Global real DB bootstrap hydration for every authenticated workspace
  useEffect(() => {
    let cancelled = false;
    if (!clerkUser || clerkUser.userId === 'sample_user') return;
    const tid = activeWorkspace.id;
    if (!tid || tid.startsWith('ws-')) return;
    const authHeaders = getWorkspaceAuthHeaders(tid, false);
    if (!authHeaders.Authorization) return;

    void fetchWorkspaceBootstrap(tid).then((boot) => {
      if (cancelled || !boot) return;
      setWorkspaces((prev) =>
        prev.map((ws) => {
          if (ws.id !== tid) return ws;
          const mappedAgents: WorkspaceTenant['agents'] = boot.agents.map((a) => {
            const metrics = (a.metrics && typeof a.metrics === 'object' ? a.metrics : {}) as Record<string, unknown>;
            const rawStatus = String(a.status || 'Active');
            const status: WorkspaceTenant['agents'][number]['status'] =
              rawStatus === 'Paused' ? 'Paused' : rawStatus === 'Inactive' ? 'Inactive' : 'Active';
            const rawChannels = Array.isArray(a.channels) ? a.channels : ['Voice', 'Web'];
            const allowedCh = new Set(['Voice', 'WhatsApp', 'Instagram', 'Messenger', 'Web']);
            const channels = rawChannels
              .map((c) => String(c))
              .filter((c) => allowedCh.has(c)) as WorkspaceTenant['agents'][number]['channels'];
            return {
              id: String(a.id || ''),
              name: String(a.name || 'AI Receptionist'),
              roleTitle: String(a.role_title || a.role || 'AI Receptionist'),
              agentType: String(a.agent_type || 'custom'),
              status,
              assignedNumber: String(a.assigned_number || ''),
              channels: channels.length > 0 ? channels : ['Voice', 'Web'],
              voiceModel: String(a.voice_model || 'Studio Neural HD'),
              language: String(a.language || 'English (US)'),
              greetingScript: String(a.greeting_script || ''),
              instructions: String(a.instructions || ''),
              workingHours: String(a.working_hours || '24/7'),
              escalationThreshold: String(a.escalation_threshold || '2 failed turns'),
              autoWhatsAppReminder: Boolean(a.auto_whatsapp_reminder ?? true),
              autoEmailReminder: Boolean(a.auto_email_reminder ?? true),
              callsHandled: Number(metrics.callsHandled ?? a.calls_handled ?? 0),
              aiResolutionRate: Number(metrics.aiResolutionRate ?? a.ai_resolution_rate ?? 0),
              avgHandleTime: String(metrics.avgHandleTime ?? '—'),
              csat: Number(metrics.csat ?? 0),
              activityHistory: [],
            };
          });

          const mappedNumbers: WorkspaceTenant['phoneNumbers'] = boot.phone_numbers.map((n, idx) => ({
            id: String(n.id || `num-${idx}`),
            number: String(n.phone_number || ''),
            country: String(n.country_code || 'US'),
            region: String(n.region || 'North America'),
            status: String(n.status || 'Active').toLowerCase() === 'paused' ? 'Paused' : 'Active',
            assignedAgentId: n.assigned_agent ? String(n.assigned_agent) : null,
            assignedAgentName: String(n.assigned_agent || 'Unassigned'),
            type: String(n.number_type || 'Local') === 'Toll-Free' ? 'Toll-Free' : 'Local',
            monthlyVolume: 0,
            provisionedAt: String(n.created_at || '').slice(0, 10),
            isPrimary: idx === 0,
          }));

          const mappedCallLogs: WorkspaceTenant['callLogs'] = boot.call_logs.map((c, idx) => {
            const tsStr = String(c.created_at || '');
            const parsedMs = Date.parse(tsStr);
            const durSec = Number(c.duration_seconds || 0);
            const mins = Math.floor(durSec / 60);
            const secs = durSec % 60;
            const rawSent = String(c.sentiment || 'Neutral');
            const sentiment: WorkspaceTenant['callLogs'][number]['sentiment'] =
              /pos/i.test(rawSent) ? 'Positive' : /neg|ang|frus|dis/i.test(rawSent) ? 'Negative' : 'Neutral';
            const rawOutcome = String(c.call_outcome || 'Info Provided');
            const outcome: WorkspaceTenant['callLogs'][number]['outcome'] =
              /book|appoint/i.test(rawOutcome)
                ? 'Appointment Booked'
                : /resched/i.test(rawOutcome)
                  ? 'Rescheduled'
                  : /escalat|transfer/i.test(rawOutcome)
                    ? 'Transferred'
                    : /voicemail|miss/i.test(rawOutcome)
                      ? 'Voicemail'
                      : 'Info Provided';
            return {
              id: String(c.call_id || c.id || `call-${idx}`),
              callerName: String(c.caller_name || 'Guest'),
              phoneNumber: String(c.caller_phone || ''),
              customerId: String(c.customer_id || ''),
              dateTime: tsStr || 'Recent',
              timestampMs: Number.isFinite(parsedMs) ? parsedMs : Date.now(),
              durationSec: durSec,
              durationLabel: `${mins}m ${secs}s`,
              status: outcome === 'Voicemail' ? 'Missed' : outcome === 'Transferred' ? 'Escalated' : 'Answered',
              agentId: mappedAgents[0]?.id || '',
              agentName: String(c.agent_name || mappedAgents[0]?.name || 'AI Receptionist'),
              outcome,
              sentiment,
              summary: String(c.summary || ''),
              recordingUrl: String(c.recording_url || ''),
              transcript: String(c.transcript || '')
                .split('\n')
                .filter(Boolean)
                .map((line, lIdx) => ({
                  id: `tr-${idx}-${lIdx}`,
                  speaker: (line.toLowerCase().startsWith('caller') ? 'Caller' : 'AI Agent') as 'Caller' | 'AI Agent',
                  text: line.replace(/^(caller|ai agent|assistant):\s*/i, ''),
                  time: '',
                })),
              timeline: [],
            };
          });

          const mappedConversations: WorkspaceTenant['conversations'] = boot.conversations.map((t, idx) => {
            const rawCh = String(t.channel || 'WhatsApp');
            const ch: WorkspaceTenant['conversations'][number]['channel'] =
              rawCh === 'Instagram' || rawCh === 'Messenger' || rawCh === 'Web' ? rawCh : 'WhatsApp';
            const rawSt = String(t.status || 'AI Handling');
            const st: WorkspaceTenant['conversations'][number]['status'] =
              rawSt === 'Booked' ? 'Booked' : rawSt === 'Needs Human' ? 'Needs Human' : 'AI Handling';
            return {
              id: String(t.id || `conv-${idx}`),
              customerName: String(t.customer_name || 'Customer'),
              customerId: String(t.customer_id || ''),
              channel: ch,
              handle: String(t.customer_handle || ''),
              agentName: String(t.assigned_member_name || mappedAgents[0]?.name || 'AI Receptionist'),
              status: st,
              lastUpdated: String(t.updated_at || ''),
              unread: Boolean(t.unread),
              messages: [],
            };
          });

          const mappedCustomers: WorkspaceTenant['customers'] = boot.customers.map((cu, idx) => {
            const rawSt = String(cu.status || 'Lead');
            const st: WorkspaceTenant['customers'][number]['status'] =
              rawSt === 'Active' || rawSt === 'VIP' || rawSt === 'Inactive' ? rawSt : 'Lead';
            return {
              id: String(cu.id || `cust-${idx}`),
              name: String(cu.name || cu.full_name || 'Customer'),
              phone: String(cu.phone || ''),
              email: String(cu.email || ''),
              companyOrSegment: String(cu.company_or_segment || cu.segment || 'Customer'),
              status: st,
              tags: Array.isArray(cu.tags) ? (cu.tags as string[]) : [],
              totalInteractions: Number(cu.total_interactions || 0),
              lastInteraction: String(cu.updated_at || '').slice(0, 10),
              notes: [],
              activities: [],
            };
          });

          const mappedTeam: WorkspaceTenant['team'] = getCountableMembers(
            boot.team_members.map((m, idx) => ({
              id: String(m.id || `tm-${idx}`),
              name: String(m.name || m.email || 'Member'),
              email: String(m.email || ''),
              role: normalizeWorkspaceRole(String(m.role || 'Member')),
              status: (
                String(m.status || 'Active').toLowerCase() === 'pending' ||
                String(m.status || '').toLowerCase() === 'invited'
                  ? 'Pending'
                  : 'Active'
              ) as 'Active' | 'Pending',
              department: String(m.department || 'Operations'),
              lastActive: String(m.last_active || 'Active'),
              is_platform_founder: Boolean(m.is_platform_founder),
              exclude_from_count: Boolean(m.exclude_from_count),
            }))
          );

          const mappedInvoices: WorkspaceTenant['invoices'] = boot.invoices.map((inv, idx) => ({
            id: String(inv.invoice_number || inv.id || `inv-${idx}`),
            date: String(inv.created_at || '').slice(0, 10),
            plan: String(inv.description || inv.plan_tier || 'Subscription'),
            amount: `$${(Number(inv.amount_cents || 0) / 100).toFixed(2)}`,
            status: String(inv.status || 'paid').toLowerCase() === 'paid' ? 'Paid' : 'Pending',
          }));

          const mappedCampaigns: WorkspaceTenant['emailCampaigns'] = boot.email_campaigns.map((camp, idx) => ({
            id: String(camp.id || `camp-${idx}`),
            name: String(camp.campaign_name || 'Outreach Campaign'),
            subject: String(camp.subject_template || ''),
            template: String(camp.subject_template || ''),
            segment: 'Persisted Recipients',
            recipientCount: Number(camp.total_recipients || 0),
            openRate: 0,
            clickRate: 0,
            bookedReplies: 0,
            status: (camp.dry_run ? 'Draft' : 'Completed') as WorkspaceTenant['emailCampaigns'][number]['status'],
            scheduledDate: String(camp.created_at || '').slice(0, 10),
          }));

          const bs = boot.business_settings;
          const ps = boot.plan_summary;
          const rawTier = String(ps.plan_tier || ps.tier || ws.planTier || 'free').toLowerCase() as PlanTier;
          const effectiveTier: PlanTier =
            signedInEmailLower === 'kishor.ruet.cse@gmail.com' ? 'premium' : rawTier;
          const planMeta = formatPlanDisplayMeta(
            effectiveTier,
            signedInEmailLower === 'kishor.ruet.cse@gmail.com' ? false : Boolean(ps.is_trial_active)
          );

          return {
            ...ws,
            name: bs?.configured && bs.business_name ? bs.business_name : ws.name,
            industry: bs?.configured && bs.industry ? bs.industry : ws.industry,
            timezone: bs?.configured && bs.timezone ? bs.timezone : ws.timezone,
            businessEmail: bs?.configured && bs.owner_email ? bs.owner_email : ws.businessEmail,
            contactPhone: bs?.configured && bs.owner_phone ? bs.owner_phone : ws.contactPhone,
            companyBio:
              bs?.configured && typeof bs.notifications?.company_bio === 'string' && bs.notifications.company_bio
                ? String(bs.notifications.company_bio)
                : ws.companyBio,
            planTier: effectiveTier,
            planName: planMeta.planName,
            planPrice: planMeta.planPrice,
            subscriptionStatus: planMeta.subscriptionStatus,
            apiUsageLimit: planMeta.apiUsageLimit,
            voiceMinutesLimit: planMeta.voiceMinutesLimit,
            agents: mappedAgents.length > 0 ? mappedAgents : ws.agents,
            phoneNumbers: mappedNumbers.length > 0 ? mappedNumbers : ws.phoneNumbers,
            callLogs: mappedCallLogs.length > 0 ? mappedCallLogs : ws.callLogs,
            conversations: mappedConversations.length > 0 ? mappedConversations : ws.conversations,
            customers: mappedCustomers.length > 0 ? mappedCustomers : ws.customers,
            team: mappedTeam.length > 0 ? mappedTeam : ws.team,
            invoices: mappedInvoices.length > 0 ? mappedInvoices : ws.invoices,
            emailCampaigns: mappedCampaigns.length > 0 ? mappedCampaigns : ws.emailCampaigns,
          };
        })
      );
    });

    return () => {
      cancelled = true;
    };
  }, [activeWorkspace.id, clerkUser, authTokenVersion, signedInEmailLower]);

  useEffect(() => {
    let cancelled = false;
    if (signedInEmailLower !== 'kishor.ruet.cse@gmail.com') {
      setServerVerifiedPlatformFounder(false);
      return;
    }
    // Clear any stale `false` from initial pre-auth mount while Clerk & session token finish syncing.
    setServerVerifiedPlatformFounder((prev) => (prev === false ? null : prev));
    const authHeaders = getWorkspaceAuthHeaders(activeWorkspaceId, false);
    if (!authHeaders.Authorization) {
      return;
    }
    void (async () => {
      try {
        const res = await fetch('/api/workspace/founder/me', {
          headers: {
            ...authHeaders,
            'X-Actor-Email': signedInEmailLower,
          },
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { is_platform_founder?: boolean };
        if (!cancelled) {
          setServerVerifiedPlatformFounder(Boolean(json.is_platform_founder));
        }
      } catch {
        // Fallback to email check if offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signedInEmailLower, activeWorkspaceId, authTokenVersion]);

  useEffect(() => {
    if (!isPlatformFounder && activeSection === 'founder') {
      navigateToSection('dashboard');
    }
  }, [isPlatformFounder, activeSection, navigateToSection]);

  const handleStartImpersonation = useCallback((session: ImpersonationSessionInfo) => {
    setImpersonationSession(session);
    try {
      window.sessionStorage.setItem('omnivoice_impersonation_session', JSON.stringify(session));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleExitImpersonation = useCallback(async () => {
    const current = impersonationSession;
    setImpersonationSession(null);
    try {
      window.sessionStorage.removeItem('omnivoice_impersonation_session');
    } catch {
      // Ignore
    }
    if (current) {
      try {
        await fetch('/api/workspace/founder/impersonate/exit', {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(activeWorkspaceId, true),
          body: JSON.stringify({
            audit_id: current.audit_id,
            target_tenant_id: current.target_tenant_id,
          }),
        });
      } catch {
        // Non-fatal
      }
      toast.info(`Exited support session for ${current.target_workspace_name}.`);
    }
  }, [impersonationSession, activeWorkspaceId]);

  // Auto-redeem 1-Hour Premium Testing Link (?premium_trial=<token>)
  useEffect(() => {
    if (typeof window === 'undefined' || !activeWorkspace?.id) return;
    const params = new URLSearchParams(window.location.search);
    const trialToken = params.get('premium_trial')?.trim();
    if (!trialToken) return;

    let cancelled = false;
    fetch(`/api/workspace/trial/redeem/${encodeURIComponent(trialToken)}`, {
      method: 'POST',
      headers: getWorkspaceAuthHeaders(activeWorkspace.id, true),
      body: JSON.stringify({
        tenant_id: activeWorkspace.id,
        customer_email: clerkSdkUser?.primaryEmailAddress?.emailAddress || '',
      }),
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (ok) {
          setWorkspaces((prev) =>
            prev.map((w) =>
              w.id === activeWorkspace.id
                ? { ...w, planTier: 'premium', planName: 'Premium (1-Hr Trial)' }
                : w
            )
          );
          setPremiumTrialBanner({
            expiresAt: String(data?.trial_expires_at || ''),
            remainingMinutes: Number(data?.remaining_minutes || 60),
          });
          toast.success(
            String(data?.message || 'Premium features unlocked for 1 hour! Enjoy testing.')
          );
        } else {
          toast.warning(String(data?.detail || 'This 1-hour Premium trial link is invalid or expired.'));
        }
      })
      .catch(() => {
        if (!cancelled) toast.warning('Could not validate Premium trial link.');
      })
      .finally(() => {
        params.delete('premium_trial');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace?.id, clerkSdkUser?.primaryEmailAddress?.emailAddress]);

  const currentOrgCount = Math.max(userMemberships?.data?.length ?? 0, workspaces.length);
  const activePlanTier: PlanTier = activeWorkspace.planTier ?? 'free';
  const maxOrganizations = TIER_MAX_ORGANIZATIONS[activePlanTier] ?? 3;
  const canCreateOrg = currentOrgCount < maxOrganizations;

  const handleCreateBlankWorkspace = useCallback(() => {
    if (!canCreateOrg) {
      toast.warning(
        `Organization limit reached (${currentOrgCount}/${maxOrganizations}) on ${activeWorkspace.planName}. Upgrade your plan (Free: 3, Standard: 3, Advanced: 10, Premium: 30) to create more organizations.`
      );
      setAutoOpenPlanModal(true);
      navigateToSection('billing');
      return;
    }
    if (clerkSignedIn) {
      void fetch(
        `/api/workspace/organizations/check-create?tenant_id=${encodeURIComponent(activeWorkspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(activeWorkspace.id, true),
          body: JSON.stringify({ current_org_count: currentOrgCount }),
        }
      )
        .then(async (res) => {
          if (!res.ok) {
            const payload = (await res.json().catch(() => ({}))) as { detail?: string };
            toast.warning(
              payload.detail ||
                `Organization limit reached (${currentOrgCount}/${maxOrganizations}). Upgrade your plan to create more organizations.`
            );
            setAutoOpenPlanModal(true);
            navigateToSection('billing');
            return;
          }
          setCreateOrgOpen(true);
        })
        .catch(() => {
          setCreateOrgOpen(true);
        });
      return;
    }
    const newWs = createBlankOwnerWorkspace(clerkUser, undefined, undefined);
    setWorkspaces((prev) => [newWs, ...prev]);
    setActiveWorkspaceId(newWs.id);
    navigateToSection('dashboard');
    toast.success(`Created blank workspace "${newWs.name}".`);
  }, [
    activeWorkspace.id,
    activeWorkspace.planName,
    canCreateOrg,
    clerkSignedIn,
    clerkUser,
    currentOrgCount,
    maxOrganizations,
    navigateToSection,
  ]);

  const handleUpdateActiveWorkspace = useCallback(
    (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => {
      setWorkspaces((prevList) =>
        prevList.map((ws) => (ws.id === activeWorkspace.id ? updater(ws) : ws))
      );
    },
    [activeWorkspace.id]
  );

  // Sync live Active Plan (Free Tier / 10-min Premium Trial / Paid Tier) from backend
  useEffect(() => {
    if (viewMode !== 'workspace' || isSampleMode) return;
    if (!hasActiveClerkSession && !fallbackAuthenticated) return;
    if (!activeWorkspace.id) return;
    let cancelled = false;
    void getPlatformBillingSummary(activeWorkspace.id).then(({ data, source }) => {
      if (cancelled || source !== 'live') return;
      const meta = formatPlanDisplayMeta(data.tier, data.isTrialActive);
      setWorkspaces((prevList) =>
        prevList.map((ws) =>
          ws.id === activeWorkspace.id
            ? {
                ...ws,
                planTier: data.tier,
                planName: meta.planName,
                planPrice: meta.planPrice,
                subscriptionStatus: meta.subscriptionStatus,
                apiUsageLimit: meta.apiUsageLimit,
                voiceMinutesLimit: meta.voiceMinutesLimit,
                trialExpiresAt: data.trialExpiresAt,
                trialRemainingSeconds: data.trialRemainingSeconds,
                trialExpired: data.trialExpired,
                referenceCode: data.referenceCode,
                requestedTier: data.requestedTier,
                hasPaymentMethod: data.hasPaymentMethod,
              }
            : ws
        )
      );
    });
    return () => {
      cancelled = true;
    };
  }, [viewMode, isSampleMode, hasActiveClerkSession, fallbackAuthenticated, activeWorkspace.id]);

  // Sync authoritative server-assigned role (never self-assigned; assigned only by Owner)
  useEffect(() => {
    if (viewMode !== 'workspace' || isSampleMode) return;
    if (!hasActiveClerkSession && !fallbackAuthenticated) return;
    if (!activeWorkspace.id) return;
    let cancelled = false;
    void fetch(`/api/workspace/me/role?tenant_id=${encodeURIComponent(activeWorkspace.id)}`, {
      headers: getWorkspaceAuthHeaders(activeWorkspace.id),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { role?: string } | null) => {
        if (cancelled || !data?.role) return;
        const resolvedRole = normalizeWorkspaceRole(data.role);
        setActiveRole(resolvedRole);
        setWorkspaces((prevList) =>
          prevList.map((ws) =>
            ws.id === activeWorkspace.id && ws.assignedRole !== resolvedRole
              ? { ...ws, assignedRole: resolvedRole }
              : ws
          )
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [viewMode, isSampleMode, hasActiveClerkSession, fallbackAuthenticated, activeWorkspace.id]);

  // Live 1-second countdown for 10-minute Free Premium trial -> auto-revert to Free Tier on expiry
  useEffect(() => {
    if (
      viewMode !== 'workspace' ||
      isSampleMode ||
      activeWorkspace.subscriptionStatus !== 'Trial' ||
      !activeWorkspace.trialExpiresAt
    ) {
      return;
    }
    const expiresMs = Date.parse(activeWorkspace.trialExpiresAt);
    if (!Number.isFinite(expiresMs)) return;

    const tick = () => {
      const remaining = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
      if (remaining <= 0) {
        const freeMeta = formatPlanDisplayMeta('free', false);
        setWorkspaces((prevList) =>
          prevList.map((ws) =>
            ws.id === activeWorkspace.id
              ? {
                  ...ws,
                  planTier: 'free',
                  planName: freeMeta.planName,
                  planPrice: freeMeta.planPrice,
                  subscriptionStatus: freeMeta.subscriptionStatus,
                  apiUsageLimit: freeMeta.apiUsageLimit,
                  voiceMinutesLimit: freeMeta.voiceMinutesLimit,
                  trialRemainingSeconds: 0,
                  trialExpired: true,
                }
              : ws
          )
        );
        toast.info(
          'Your 10-minute Free Premium Trial has ended. Active Plan is now Free Tier.'
        );
        void getPlatformBillingSummary(activeWorkspace.id);
        return false;
      }
      setWorkspaces((prevList) =>
        prevList.map((ws) =>
          ws.id === activeWorkspace.id && ws.trialRemainingSeconds !== remaining
            ? { ...ws, trialRemainingSeconds: remaining }
            : ws
        )
      );
      return true;
    };

    if (!tick()) return;
    const intervalId = window.setInterval(() => {
      if (!tick()) {
        window.clearInterval(intervalId);
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [
    viewMode,
    isSampleMode,
    activeWorkspace.id,
    activeWorkspace.subscriptionStatus,
    activeWorkspace.trialExpiresAt,
  ]);

  const handleSelectWorkspace = useCallback(
    (workspaceId: string) => {
      setActiveWorkspaceId(workspaceId);
      setInspectedCallId(null);
      setInspectedCustomerId(null);
      const isClerkOrg = membershipsRef.current.some((m) => m.organization.id === workspaceId);
      if (isClerkOrg && setActiveClerkOrg) {
        void setActiveClerkOrg({ organization: workspaceId });
      }
      const next = workspaces.find((w) => w.id === workspaceId);
      if (next) {
        setActiveRole(next.assignedRole ?? 'Owner');
        showToast(`Switched workspace to ${next.name}.`, 'info');
      }
    },
    [setActiveClerkOrg, showToast, workspaces]
  );

  const pendingOrgInvitations = useMemo(
    () =>
      (userInvitations?.data || [])
        .filter((inv) => inv && inv.status === 'pending')
        .map((inv) => ({
          id: inv.id,
          orgId: inv.publicOrganizationData?.id || '',
          orgName: inv.publicOrganizationData?.name || 'Organization Invite',
          role: inv.role === 'org:admin' ? 'Admin' : 'Member',
        })),
    [userInvitations?.data]
  );

  const handleAcceptOrgInvitation = useCallback(
    async (invitationId: string) => {
      const target = (userInvitations?.data || []).find((inv) => inv.id === invitationId);
      if (!target) return;
      try {
        await target.accept();
        await Promise.allSettled([
          userMemberships?.revalidate?.(),
          userInvitations?.revalidate?.(),
        ]);
        const targetOrgId = target.publicOrganizationData?.id;
        if (targetOrgId && setActiveClerkOrg) {
          await setActiveClerkOrg({ organization: targetOrgId });
        }
        toast.success(
          `Joined ${target.publicOrganizationData?.name || 'organization'}!`
        );
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Could not accept organization invitation.'
        );
      }
    },
    [setActiveClerkOrg, userInvitations, userMemberships]
  );

  const handleInspectCall = useCallback(
    (callId: string) => {
      navigateToSection('call-logs', { callId });
    },
    [navigateToSection]
  );

  const handleInspectCustomer = useCallback(
    (customerId: string) => {
      navigateToSection('crm', { customerId });
    },
    [navigateToSection]
  );

  const handleOpenCustomerPortal = useCallback(() => {
    navigateToSection('customer-portal');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [navigateToSection]);

  const handleLogout = useCallback(() => {
    lastSyncedOrgRef.current = null;
    lastAppliedClerkStateRef.current = null;
    activeUserIdRef.current = '';
    activeUserNameRef.current = '';
    setClerkUser(null);
    setFallbackAuthenticated(false);
    setIsSampleMode(false);
    const blank = createBlankOwnerWorkspace(null);
    setWorkspaces([blank]);
    setActiveWorkspaceId(blank.id);
    setViewMode('workspace');
    setActiveSection('dashboard');
    setInspectedCallId(null);
    setInspectedCustomerId(null);
    if (typeof window !== 'undefined') {
      syncBrowserUrl(buildWorkspacePath('dashboard'), 'replace');
      setPathname(window.location.pathname);
      document.title = `${SECTION_TITLES.dashboard} — OmniVoice Workspace`;
    }
    try {
      window.localStorage.removeItem('omnivoice_clerk_user');
      window.localStorage.removeItem('paroi_auth_token');
    } catch {
      // Ignore storage failures
    }
  }, []);

  const handleClerkGateAuthenticated = useCallback(
    (profile: ClerkUserProfile, businessName?: string, tenantId?: string) => {
      if (profile.userId) {
        activeUserIdRef.current = formatUserIdSlug(profile.userId);
      }
      const nextNameSlug = formatUserNameSlug(
        `${profile.firstName} ${profile.lastName}`.trim() || profile.email.split('@')[0]
      );
      if (nextNameSlug) {
        activeUserNameRef.current = nextNameSlug;
      }
      setClerkUser(profile);
      setIsSampleMode(false);
      if (hasActiveClerkSession) {
        return;
      }
      setFallbackAuthenticated(true);
      const safeBiz =
        businessName && businessName !== 'Sample Workspace' ? businessName : undefined;
      const blank = createBlankOwnerWorkspace(profile, safeBiz, tenantId);
      setWorkspaces([blank]);
      setActiveWorkspaceId(blank.id);
      const currentParsed =
        typeof window !== 'undefined'
          ? parseAppRoute(window.location.pathname, window.location.search)
          : null;
      navigateToSection(
        currentParsed?.viewMode === 'workspace' ? currentParsed.section : 'dashboard',
        {
          callId: currentParsed?.callId,
          customerId: currentParsed?.customerId,
          replace: true,
        }
      );
    },
    [hasActiveClerkSession, navigateToSection]
  );

  const handleExploreSample = useCallback(() => {
    setIsSampleMode(true);
    setWorkspaces(getWorkspacesForMode('demo'));
    setActiveWorkspaceId(INITIAL_WORKSPACES[0].id);
  }, []);

  const isKnownRoute = pathname === '/' || pathname === '/index.html' || pathname === '';

  return (
    <TooltipProvider>
      <MotionConfig reducedMotion="user">
        <Toaster position="bottom-right" />

        {viewMode === 'workspace' &&
        ((clerkLoaded &&
          clerkSignedIn &&
          (!clerkUserLoaded || !clerkSdkUser) &&
          !fallbackAuthenticated &&
          !isSampleMode) ||
          (!fallbackSessionChecked && !hasActiveClerkSession && !isSampleMode && !fallbackAuthenticated && hasStoredToken())) ? (
          <WorkspaceLoader
            title="Opening your workspace..."
            subtitle="Loading your profile and organization..."
          />
        ) : viewMode === 'workspace' && !hasActiveClerkSession && !fallbackAuthenticated && !isSampleMode ? (
          <ClerkAuthGate
            onAuthenticated={handleClerkGateAuthenticated}
            onExploreSample={handleExploreSample}
          />
        ) : viewMode === 'workspace' ? (
          <>
            <WorkspaceShell
              workspaces={workspaces}
              activeWorkspace={activeWorkspace}
              activeSection={activeSection}
              activeRole={activeRole}
              assignedRole={activeWorkspace.assignedRole ?? 'Owner'}
              clerkActiveOrgId={clerkActiveOrgId || undefined}
              orgQuota={{
                current: currentOrgCount,
                max: maxOrganizations,
                canCreate: canCreateOrg,
              }}
              pendingOrgInvitations={pendingOrgInvitations}
              onAcceptOrgInvitation={handleAcceptOrgInvitation}
              activeUserId={activeUserId || null}
              activeUserName={activeUserName || null}
              clerkUser={clerkUser}
              isPlatformFounder={isPlatformFounder}
              isSampleMode={isSampleMode}
              onOpenRealtimeCall={() => setRealtimeCallOpen(true)}
              onOpenPlansModal={() => {
                setAutoOpenPlanModal(true);
                navigateToSection('billing');
              }}
              onOpenClerkSignIn={() => {
                void handleOpenClerkAuth();
              }}
              onLogout={handleLogout}
              onCreateWorkspace={handleCreateBlankWorkspace}
              onSelectWorkspace={handleSelectWorkspace}
              onSelectSection={(sec) => {
                navigateToSection(sec);
              }}
              onSelectRole={setActiveRole}
              onExitToLanding={() => {
                if (typeof window !== 'undefined' && window.location.pathname.includes('workspace')) {
                  window.location.href = '/';
                  return;
                }
                setViewMode('landing');
              }}
            >
              <ErrorBoundary key={`${activeWorkspace.id}-${activeSection}`}>
                <Suspense
                  fallback={
                    <div className="flex min-h-[50vh] items-center justify-center p-8">
                      <WorkspaceLoader title="Loading view..." compact />
                    </div>
                  }
                >
                <div key={`${activeWorkspace.id}-${dataMode}`}>
                {impersonationSession && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-block size-2 animate-pulse rounded-full bg-amber-500" />
                      <strong>FOUNDER MASTER MODE (Acting on Behalf of Customer):</strong>
                      <span>
                        {impersonationSession.target_workspace_name}
                        {impersonationSession.target_customer_email
                          ? ` (${impersonationSession.target_customer_email})`
                          : ''}
                      </span>
                      <code className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px]">
                        {impersonationSession.target_tenant_id}
                      </code>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => navigateToSection('launch-builder')}
                      >
                        Website
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => navigateToSection('connections')}
                      >
                        Models &amp; Socials
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => navigateToSection('agents')}
                      >
                        Voice Agent
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => navigateToSection('crm')}
                      >
                        CRM
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => navigateToSection('owner')}
                      >
                        Owner P&amp;L
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 border-amber-600/40 bg-background/80 text-xs font-semibold"
                        onClick={() => void handleExitImpersonation()}
                      >
                        Exit Master Mode
                      </Button>
                    </div>
                  </div>
                )}
                {premiumTrialBanner && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-500/40 bg-purple-500/10 px-4 py-2.5 text-xs text-purple-950 dark:text-purple-200">
                    <span>
                      <strong>1-Hour Premium Testing Active:</strong> All Premium features are unlocked ({premiumTrialBanner.remainingMinutes} min remaining).
                    </span>
                    <button
                      type="button"
                      onClick={() => setPremiumTrialBanner(null)}
                      className="text-[11px] underline opacity-80 hover:opacity-100"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
                {activeSection === 'dashboard' && (
                  <DashboardView
                    workspace={activeWorkspace}
                    activeRole={activeRole}
                    currentUserEmail={clerkPrimaryEmail || clerkUser?.email || ''}
                    currentUserName={
                      clerkFullName ||
                      (clerkUser ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim() : '')
                    }
                    onNavigate={navigateToSection}
                    onInspectCall={handleInspectCall}
                    onInspectCustomer={handleInspectCustomer}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'owner' && (
                  <FounderView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'manager' && (
                  <ManagerView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'admin' && (
                  <AdminView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'member' && (
                  <MemberView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'founder' && (
                  <FounderMasterConsole
                    workspace={activeWorkspace}
                    isPlatformFounder={isPlatformFounder}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                    onStartImpersonation={handleStartImpersonation}
                  />
                )}
                {activeSection === 'launch-builder' && (
                  <LaunchBuilderView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                    onNavigate={navigateToSection}
                  />
                )}
                {activeSection === 'agents' && (
                  <AgentsView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'numbers' && (
                  <PhoneNumbersView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'call-logs' && (
                  <CallLogsView
                    workspace={activeWorkspace}
                    selectedCallId={inspectedCallId}
                    onSelectCall={(callId) => navigateToSection('call-logs', { callId })}
                    onOpenCustomer={handleInspectCustomer}
                  />
                )}
                {activeSection === 'conversations' && (
                  <ConversationsView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onOpenCustomer={handleInspectCustomer}
                    onShowToast={showToast}
                    onNavigate={navigateToSection}
                  />
                )}
                {activeSection === 'crm' && (
                  <CrmView
                    workspace={activeWorkspace}
                    selectedCustomerId={inspectedCustomerId}
                    onSelectCustomer={(customerId) => navigateToSection('crm', { customerId })}
                    onInspectCall={handleInspectCall}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'feedback' && (
                  <FeedbackView
                    workspace={activeWorkspace}
                    onInspectCall={handleInspectCall}
                    onInspectCustomer={handleInspectCustomer}
                  />
                )}
                {activeSection === 'customer-care' && (
                  <CustomerCareView
                    workspace={activeWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'customer-portal' && (
                  <CustomerPortalView
                    workspace={activeWorkspace}
                    clerkUser={clerkUser}
                    onOpenClerkSignIn={() => {
                      setClerkEmailInput(clerkUser?.email ?? '');
                      setClerkFirstInput(clerkUser?.firstName ?? '');
                      setClerkLastInput(clerkUser?.lastName ?? '');
                      setClerkSignInOpen(true);
                    }}
                    onOpenRealtimeCall={() => setRealtimeCallOpen(true)}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'analytics' && (
                  <AnalyticsView
                    workspace={activeWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'team' && (
                  <TeamView
                    workspace={activeWorkspace}
                    activeRole={activeRole}
                    onSelectRole={setActiveRole}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'marketing' && (
                  <MarketingHubView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'jira-kanban' && (
                  <JiraKanbanView
                    workspace={activeWorkspace}
                    activeRole={activeRole}
                    currentUserEmail={clerkPrimaryEmail || clerkUser?.email || ''}
                    currentUserName={
                      clerkFullName ||
                      (clerkUser ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim() : '')
                    }
                    isSampleMode={isSampleMode}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'collaboration' && (
                  <CollaborationView
                    workspace={activeWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'exec-assistant' && (
                  <ExecutiveAssistantView
                    workspace={activeWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'ai-assistant' && (
                  <RealtimeAIAssistantView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'connections' && (
                  <ConnectionsHubView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'agent-brain' && (
                  <AgentBrainView
                    workspace={activeWorkspace}
                    clerkUserId={rawActiveUserId || activeUserId}
                    activeRole={activeRole}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'enterprise-suite' && (
                  <EnterpriseSuiteView
                    workspace={activeWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'api-keys' && (
                  <ApiKeysView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'billing' && (
                  <BillingView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                    onNavigate={navigateToSection}
                    autoOpenPlanModal={autoOpenPlanModal}
                    onPlanModalAutoOpened={() => setAutoOpenPlanModal(false)}
                  />
                )}
                {activeSection === 'credits' && (
                  <CreditsView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'support' && (
                  <SupportView
                    workspace={activeWorkspace}
                    onNavigate={navigateToSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'settings' && (
                  <SettingsView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onShowToast={showToast}
                  />
                )}
                </div>
                </Suspense>
              </ErrorBoundary>
            </WorkspaceShell>
            <DevDataToggle mode={dataMode} onChange={handleChangeDataMode} />
          </>
        ) : !isKnownRoute ? (
          <NotFoundView
            pathname={pathname}
            onGoHome={() => {
              if (typeof window !== 'undefined') {
                window.history.pushState({}, '', '/');
              }
              setPathname('/');
            }}
            onOpenWorkspace={handleOpenWorkspace}
          />
        ) : (
          <Suspense fallback={<WorkspaceLoader title="Loading OmniVoice..." />}>
          <div className="min-h-dvh bg-background text-foreground">
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
            >
              Skip to content
            </a>

            <Navbar
              onShowToast={showToast}
              onOpenSignIn={() => setSignInOpen(true)}
              onOpenWorkspace={handleOpenWorkspace}
            />

            <main id="main-content" className="min-h-dvh w-full">
              <HeroSimulator
                currentChannel={currentChannel}
                messages={messagesByChannel[currentChannel]}
                events={events}
                isSlotCommitted={isSlotCommitted}
                selectedSlotTime={selectedSlotTime}
                bookingDetails={bookingDetails}
                simInput={simInput}
                onSimInputChange={setSimInput}
                onSwitchChannel={handleSwitchChannel}
                onSendMessage={handleSendMessage}
                onConfirmInChatSlot={handleConfirmInChatSlot}
                onSelectSlotTime={handleSelectSlotTime}
                onResetSlot={handleResetSlot}
                onOpenBookingModal={() => setBookingModalOpen(true)}
                onTriggerDemo={handleTriggerDemo}
                simInputRef={simInputRef}
              />

              <ValueAndRoiStatsSection />

              <LiveConciergeBanner onLaunchChannel={handleLaunchChannelInSimulator} />

              <TaglineRevealSection />

              <CaseStudiesAndIndustriesSection
                onOpenOnboarding={handleOpenOnboarding}
                onTriggerDemo={handleTriggerDemo}
              />

              <RoiCalculator
                calls={calls}
                ticket={ticket}
                onCallsChange={setCalls}
                onTicketChange={setTicket}
                onOpenReportModal={() => setRoiModalOpen(true)}
              />

              <IntegrationsSection
                onTestIntegration={handleTestIntegration}
                onOpenWorkspace={handleOpenWorkspace}
              />

              <TrustAndPressSection onShowToast={showToast} />

              <BookAppointmentSection
                onShowToast={showToast}
                onAppointmentBooked={handleAppointmentBooked}
                onOpenCustomerPortal={handleOpenCustomerPortal}
              />

              <FaqSection />

              <CtaSection
                onTriggerDemo={handleTriggerDemo}
              />
            </main>

            <Footer
              onShowToast={showToast}
              onSelectChannel={(key) => setActiveChannelModal(key)}
              onOpenOnboarding={handleOpenOnboarding}
              onOpenWorkspace={handleOpenWorkspace}
            />

            <BookingSummaryModal
              open={bookingModalOpen}
              step={bookingModalStep}
              selectedSlotTime={selectedSlotTime}
              bookingDetails={bookingDetails}
              onUpdateBookingDetails={(next) => {
                setBookingDetails(next);
                showToast('Booking and reminder preferences updated.', 'info');
              }}
              onClose={() => setBookingModalOpen(false)}
              onConfirm={() => {
                setBookingModalStep('confirmed');
                handleConfirmInChatSlot();
              }}
              onReset={() => setBookingModalStep('review')}
              onOpenCustomerPortal={handleOpenCustomerPortal}
            />

            <SignInModal
              open={signInOpen}
              onClose={() => setSignInOpen(false)}
              onShowToast={showToast}
              onAuthenticated={handleOpenWorkspace}
            />

            <OnboardingModal
              open={onboardingOpen}
              title={onboardingTitle}
              onClose={() => setOnboardingOpen(false)}
              onShowToast={showToast}
            />

            <ChannelModal
              channelKey={activeChannelModal}
              onClose={() => setActiveChannelModal(null)}
              onTestInSimulator={(simKey, title) => {
                setActiveChannelModal(null);
                handleSwitchChannel(simKey);
                document
                  .getElementById('simulator')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                showToast(`Switched Simulator to ${title}!`, 'info');
              }}
            />

            <RoiReportModal
              open={roiModalOpen}
              calls={calls}
              ticket={ticket}
              onClose={() => setRoiModalOpen(false)}
              onClaimPlan={() => {
                setRoiModalOpen(false);
                document
                  .getElementById('book-appointment')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
          </div>
          </Suspense>
        )}

        {realtimeCallOpen && (
          <Suspense fallback={null}>
            <RealtimeCallModal
              open={realtimeCallOpen}
              onClose={() => setRealtimeCallOpen(false)}
              workspace={activeWorkspace}
              clerkUser={clerkUser}
              onShowToast={showToast}
            />
          </Suspense>
        )}

        <Dialog open={createOrgOpen} onOpenChange={setCreateOrgOpen}>
          <DialogContent className="p-4 sm:max-w-md flex flex-col items-center">
            <DialogHeader className="w-full">
              <DialogTitle>Create Organization Workspace</DialogTitle>
              <DialogDescription>
                {canCreateOrg
                  ? `Create a new Clerk Organization (${currentOrgCount} of ${maxOrganizations} used on ${activeWorkspace.planName}) to isolate agents, CRM, call logs, and teammates.`
                  : `Your ${activeWorkspace.planName} allows up to ${maxOrganizations} organization${maxOrganizations === 1 ? '' : 's'} (currently ${currentOrgCount}).`}
              </DialogDescription>
            </DialogHeader>
            {canCreateOrg ? (
              <CreateOrganization
                afterCreateOrganizationUrl={buildWorkspacePath('dashboard', {
                  userId: activeUserId || null,
                  userName: activeUserName || null,
                })}
                skipInvitationScreen={false}
              />
            ) : (
              <div className="w-full space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs">
                <p className="font-medium text-foreground">
                  Organization quota reached ({currentOrgCount} / {maxOrganizations}).
                </p>
                <p className="text-muted-foreground">
                  Tier organization limits: Free (1) · Standard (3) · Advanced (10) · Premium (30).
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setCreateOrgOpen(false);
                    setAutoOpenPlanModal(true);
                    navigateToSection('billing');
                  }}
                >
                  View Plans &amp; Upgrade
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>

        <Dialog open={clerkSignInOpen} onOpenChange={setClerkSignInOpen}>
          <DialogContent className="p-6 sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Clerk Email &amp; Profile Sync</DialogTitle>
              <DialogDescription>
                Sign in with your Clerk email and name to auto-fill bookings and receive WhatsApp, email, and calendar confirmations.
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!clerkEmailInput.trim() || !clerkFirstInput.trim()) {
                  showToast('Enter your Clerk email and first name.', 'warning');
                  return;
                }
                const nextProfile: ClerkUserProfile = {
                  email: clerkEmailInput.trim(),
                  firstName: clerkFirstInput.trim(),
                  lastName: clerkLastInput.trim(),
                  signedInAt: new Date().toISOString(),
                };
                setClerkUser(nextProfile);
                try {
                  window.localStorage.setItem(
                    'omnivoice_clerk_user',
                    JSON.stringify(nextProfile)
                  );
                } catch {
                  // Ignore storage failures
                }
                setClerkSignInOpen(false);
                showToast(
                  `Signed in as ${nextProfile.firstName} ${nextProfile.lastName} (${nextProfile.email}).`,
                  'success'
                );
              }}
              className="flex flex-col gap-3 text-xs"
            >
              <FieldGroup className="gap-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="clerk-first-name">First Name</FieldLabel>
                    <Input
                      id="clerk-first-name"
                      required
                      value={clerkFirstInput}
                      onChange={(e) => setClerkFirstInput(e.target.value)}
                      placeholder="Elena"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="clerk-last-name">Last Name</FieldLabel>
                    <Input
                      id="clerk-last-name"
                      value={clerkLastInput}
                      onChange={(e) => setClerkLastInput(e.target.value)}
                      placeholder="Rostova"
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="clerk-email">Clerk Email</FieldLabel>
                  <Input
                    id="clerk-email"
                    type="email"
                    required
                    value={clerkEmailInput}
                    onChange={(e) => setClerkEmailInput(e.target.value)}
                    placeholder="elena.rostova@example.com"
                  />
                </Field>
                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setClerkSignInOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Save Clerk Profile
                  </Button>
                </div>
              </FieldGroup>
            </form>
          </DialogContent>
        </Dialog>
      </MotionConfig>
    </TooltipProvider>
  );
}
