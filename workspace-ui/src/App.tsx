import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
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
import { BookAppointmentSection } from './components/BookAppointmentSection';
import { CaseStudiesAndIndustriesSection } from './components/CaseStudiesAndIndustriesSection';
import { CtaSection } from './components/CtaSection';
import { DevDataToggle } from './components/DevDataToggle';
import { FaqSection } from './components/FaqSection';
import { Footer } from './components/Footer';
import { HeroSimulator } from './components/HeroSimulator';
import { IntegrationsSection } from './components/IntegrationsSection';
import { LiveConciergeBanner } from './components/LiveConciergeBanner';
import {
  BookingSummaryModal,
  ChannelModal,
  OnboardingModal,
  RoiReportModal,
  SignInModal,
} from './components/Modals';
import { Navbar } from './components/Navbar';
import { NotFoundView } from './components/NotFoundView';
import { RoiCalculator } from './components/RoiCalculator';
import { TaglineRevealSection } from './components/TaglineRevealSection';
import { TrustAndPressSection } from './components/TrustAndPressSection';
import { ValueAndRoiStatsSection } from './components/ValueAndRoiStatsSection';
import {
  ApiKeysView,
  BillingView,
  SettingsView,
} from './components/workspace/AccountViews';
import { AgentsView } from './components/workspace/AgentsView';
import { AnalyticsView } from './components/workspace/AnalyticsView';
import { CallLogsView } from './components/workspace/CallLogsView';
import { ConversationsView } from './components/workspace/ConversationsView';
import { CrmView } from './components/workspace/CrmView';
import { CustomerCareView } from './components/workspace/CustomerCareView';
import { CustomerPortalView } from './components/workspace/CustomerPortalView';
import { DashboardView } from './components/workspace/DashboardView';
import { ClerkAuthGate } from './components/workspace/ClerkAuthGate';
import { CollaborationView } from './components/workspace/CollaborationView';
import { ExecutiveAssistantView } from './components/workspace/ExecutiveAssistantView';
import { JiraKanbanView } from './components/workspace/JiraKanbanView';
import { CreditsView, SupportView } from './components/workspace/SupportAndCreditsView';
import { EnterpriseSuiteView } from './components/workspace/EnterpriseSuiteView';
import { FeedbackView } from './components/workspace/FeedbackView';
import { MarketingHubView } from './components/workspace/MarketingHubView';
import { PhoneNumbersView } from './components/workspace/PhoneNumbersView';
import { RealtimeCallModal } from './components/workspace/RealtimeCallModal';
import { TeamView } from './components/workspace/TeamView';
import { WorkspaceShell } from './components/workspace/WorkspaceShell';
import { dispatchBookingConfirmationApi } from './data/apiClient';
import {
  CHANNEL_META,
  DEFAULT_BOOKING_DETAILS,
  INITIAL_EVENTS,
  INITIAL_MESSAGES,
} from './data/omnibookData';
import { createBlankOwnerWorkspace, INITIAL_WORKSPACES } from './data/workspaceData';
import { ensureClerkLoaded, extractClerkProfile } from './lib/clerkAuth';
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
  ClerkUserProfile,
  WorkspaceRole,
  WorkspaceSection,
  WorkspaceTenant,
} from './types/workspace';

function getCurrentTimeStamp(): string {
  return new Date().toTimeString().split(' ')[0];
}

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
  const [clerkSignInOpen, setClerkSignInOpen] = useState(false);
  const [clerkUser, setClerkUser] = useState<ClerkUserProfile | null>(() => {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
      Clerk?: {
        user?: {
          firstName?: string | null;
          lastName?: string | null;
          primaryEmailAddress?: { emailAddress?: string };
        };
      };
    };
    const liveClerk = win.Clerk?.user;
    if (liveClerk?.primaryEmailAddress?.emailAddress) {
      return {
        email: liveClerk.primaryEmailAddress.emailAddress,
        firstName: liveClerk.firstName ?? 'Salon',
        lastName: liveClerk.lastName ?? 'Guest',
      };
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const urlEmail = params.get('email');
      const urlName = params.get('name');
      if (urlEmail) {
        const parts = (urlName || '').trim().split(/\s+/);
        const profile: ClerkUserProfile = {
          email: urlEmail.trim(),
          firstName: parts[0] || 'Owner',
          lastName: parts.slice(1).join(' ') || 'Workspace',
        };
        window.localStorage.setItem('omnivoice_clerk_user', JSON.stringify(profile));
        return profile;
      }
      const saved = window.localStorage.getItem('omnivoice_clerk_user');
      return saved ? (JSON.parse(saved) as ClerkUserProfile) : null;
    } catch {
      return null;
    }
  });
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
  const [viewMode, setViewMode] = useState<'landing' | 'workspace'>(() => {
    if (typeof window !== 'undefined') {
      const pathNow = window.location.pathname;
      if (pathNow.endsWith('/workspace.html') || pathNow === '/workspace' || pathNow === '/workspace/') {
        return 'workspace';
      }
      if (import.meta.env.DEV) {
        const param = new URLSearchParams(window.location.search).get('data');
        if (param && param !== 'demo') return 'workspace';
      }
    }
    return 'landing';
  });
  const [isSampleMode, setIsSampleMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('sample') === '1' || params.get('data') === 'demo';
  });

  const [workspaces, setWorkspaces] = useState<WorkspaceTenant[]>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const isSample = params.get('sample') === '1' || params.get('data') === 'demo';
      const urlEmail = params.get('email');
      const urlBusiness = params.get('business') || undefined;
      const urlTenant = params.get('tenant') || undefined;
      if (!isSample && (urlEmail || clerkUser)) {
        const blank = createBlankOwnerWorkspace(clerkUser, urlBusiness, urlTenant);
        return [blank];
      }
    }
    return getWorkspacesForMode(dataMode);
  });
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(
    () => workspaces[0]?.id ?? INITIAL_WORKSPACES[0].id
  );
  const [activeSection, setActiveSection] = useState<WorkspaceSection>(() => {
    if (typeof window !== 'undefined') {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'team') return 'team';
      if (tab === 'customer-portal') return 'customer-portal';
      if (tab === 'enterprise-suite') return 'enterprise-suite';
    }
    return 'dashboard';
  });
  const [activeRole, setActiveRole] = useState<WorkspaceRole>('Owner');
  const [inspectedCallId, setInspectedCallId] = useState<string | null>(null);
  const [inspectedCustomerId, setInspectedCustomerId] = useState<string | null>(null);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!clerkUser) return;
    const fullName = `${clerkUser.firstName} ${clerkUser.lastName}`.trim();
    setBookingDetails((prev) => ({
      ...prev,
      clientName: fullName || prev.clientName,
      clientEmail: clerkUser.email || prev.clientEmail,
    }));
  }, [clerkUser]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    ensureClerkLoaded().then((clerk) => {
      if (!active || !clerk) return;
      const profile = extractClerkProfile(clerk);
      if (profile) {
        setClerkUser(profile);
        const params = new URLSearchParams(window.location.search);
        if (params.get('sample') !== '1') {
          const blank = createBlankOwnerWorkspace(
            profile,
            params.get('business') || undefined,
            params.get('tenant') || undefined
          );
          setWorkspaces((prev) => (prev.some((w) => w.id === blank.id) ? prev : [blank, ...prev]));
          setActiveWorkspaceId(blank.id);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCreateBlankWorkspace = useCallback(() => {
    const newWs = createBlankOwnerWorkspace(clerkUser, undefined, undefined);
    setWorkspaces((prev) => [newWs, ...prev]);
    setActiveWorkspaceId(newWs.id);
    setActiveSection('dashboard');
    toast.success(`Created blank workspace "${newWs.name}".`);
  }, [clerkUser]);

  const handleOpenClerkAuth = useCallback(async () => {
    const clerk = await ensureClerkLoaded();
    if (clerk && typeof clerk.openSignIn === 'function' && !clerk.user) {
      try {
        clerk.openSignIn();
        return;
      } catch {
        // Fallback to local Clerk email/profile sync modal
      }
    }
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
    setWorkspaces(nextWorkspaces);
    setActiveWorkspaceId(nextWorkspaces[0]?.id ?? INITIAL_WORKSPACES[0].id);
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
    setViewMode('workspace');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleLaunchChannelInSimulator = useCallback(
    (channel: ChannelKey) => {
      handleSwitchChannel(channel);
      document.getElementById('simulator')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast(`Switched live simulator to ${CHANNEL_META[channel].tabLabel}.`, 'info');
    },
    [handleSwitchChannel, showToast]
  );

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0];

  const handleUpdateActiveWorkspace = useCallback(
    (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => {
      setWorkspaces((prevList) =>
        prevList.map((ws) => (ws.id === activeWorkspace.id ? updater(ws) : ws))
      );
    },
    [activeWorkspace.id]
  );

  const handleSelectWorkspace = useCallback(
    (workspaceId: string) => {
      setActiveWorkspaceId(workspaceId);
      setInspectedCallId(null);
      setInspectedCustomerId(null);
      const next = workspaces.find((w) => w.id === workspaceId);
      if (next) {
        showToast(`Switched workspace to ${next.name}.`, 'info');
      }
    },
    [showToast, workspaces]
  );

  const handleInspectCall = useCallback((callId: string) => {
    setInspectedCallId(callId);
    setActiveSection('call-logs');
  }, []);

  const handleInspectCustomer = useCallback((customerId: string) => {
    setInspectedCustomerId(customerId);
    setActiveSection('crm');
  }, []);

  const handleOpenCustomerPortal = useCallback(() => {
    setViewMode('workspace');
    setActiveSection('customer-portal');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const isKnownRoute = pathname === '/' || pathname === '/index.html' || pathname === '';

  return (
    <TooltipProvider>
      <MotionConfig reducedMotion="user">
        <Toaster position="bottom-right" />

        {viewMode === 'workspace' && !clerkUser && !isSampleMode ? (
          <ClerkAuthGate
            onAuthenticated={(profile) => {
              setClerkUser(profile);
              const blank = createBlankOwnerWorkspace(profile);
              setWorkspaces([blank]);
              setActiveWorkspaceId(blank.id);
              setActiveSection('dashboard');
            }}
            onExploreSample={() => {
              setIsSampleMode(true);
              setWorkspaces(getWorkspacesForMode('demo'));
              setActiveWorkspaceId(INITIAL_WORKSPACES[0].id);
            }}
          />
        ) : viewMode === 'workspace' ? (
          <>
            <WorkspaceShell
              workspaces={workspaces}
              activeWorkspace={activeWorkspace}
              activeSection={activeSection}
              activeRole={activeRole}
              clerkUser={clerkUser}
              onOpenRealtimeCall={() => setRealtimeCallOpen(true)}
              onOpenClerkSignIn={() => {
                void handleOpenClerkAuth();
              }}
              onCreateWorkspace={handleCreateBlankWorkspace}
              onSelectWorkspace={handleSelectWorkspace}
              onSelectSection={(sec) => {
                setActiveSection(sec);
                if (sec !== 'call-logs') setInspectedCallId(null);
                if (sec !== 'crm') setInspectedCustomerId(null);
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
              <div key={`${activeWorkspace.id}-${dataMode}`}>
                {activeSection === 'dashboard' && (
                  <DashboardView
                    workspace={activeWorkspace}
                    activeRole={activeRole}
                    onNavigate={setActiveSection}
                    onInspectCall={handleInspectCall}
                    onInspectCustomer={handleInspectCustomer}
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
                    onSelectCall={setInspectedCallId}
                    onOpenCustomer={handleInspectCustomer}
                  />
                )}
                {activeSection === 'conversations' && (
                  <ConversationsView
                    workspace={activeWorkspace}
                    onUpdateWorkspace={handleUpdateActiveWorkspace}
                    onOpenCustomer={handleInspectCustomer}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'crm' && (
                  <CrmView
                    workspace={activeWorkspace}
                    selectedCustomerId={inspectedCustomerId}
                    onSelectCustomer={setInspectedCustomerId}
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
                  />
                )}
                {activeSection === 'credits' && (
                  <CreditsView
                    workspace={activeWorkspace}
                    onNavigate={setActiveSection}
                    onShowToast={showToast}
                  />
                )}
                {activeSection === 'support' && (
                  <SupportView
                    workspace={activeWorkspace}
                    onNavigate={setActiveSection}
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
        )}

        <RealtimeCallModal
          open={realtimeCallOpen}
          onClose={() => setRealtimeCallOpen(false)}
          workspace={activeWorkspace}
          clerkUser={clerkUser}
          onShowToast={showToast}
        />

        <Dialog open={clerkSignInOpen} onOpenChange={setClerkSignInOpen}>
          <DialogContent className="p-6 sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Clerk Email &amp; Profile Sync</DialogTitle>
              <DialogDescription>
                Sign in with your Clerk email and name to auto-fill bookings and receive Telnyx
                WhatsApp, email, and calendar confirmations.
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
