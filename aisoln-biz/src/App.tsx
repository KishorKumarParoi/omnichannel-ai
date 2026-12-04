import { useCallback, useEffect, useState } from 'react';
import { ApiAndPricingSection } from './components/ApiAndPricingSection';
import { ApplicationsSection } from './components/ApplicationsSection';
import { ApproachSection } from './components/ApproachSection';
import { CapabilityStrip } from './components/CapabilityStrip';
import { ContactSection } from './components/ContactSection';
import { FaqSection } from './components/FaqSection';
import { FloatingReviewsSection } from './components/FloatingReviewsSection';
import { Footer } from './components/Footer';
import { HeroSection } from './components/HeroSection';
import { Navbar } from './components/Navbar';
import { NotFoundView } from './components/NotFoundView';
import { PhilosophySection } from './components/PhilosophySection';
import { ProductLabSection } from './components/ProductLabSection';
import { SaasDashboardSection } from './components/SaasDashboardSection';
import { ServicesSection } from './components/ServicesSection';
import { SpecialistNetworkSection } from './components/SpecialistNetworkSection';
import { TaglineRevealSection } from './components/TaglineRevealSection';
import { TechStackSection } from './components/TechStackSection';
import type { LeadStatus, PlanId, SaasState, TeamRole } from './data/saasData';

const FALLBACK_SAAS_STATE: SaasState = {
  leads: [],
  team: [],
  apiKeys: [],
  automations: [],
  subscription: {
    planId: 'growth',
    billingCycle: 'monthly',
    status: 'Active',
    seatsLimit: 15,
    apiQuotaMonthly: 250000,
    apiUsedMonthly: 42810,
    paymentMethod: 'Visa •••• 4242',
    updatedAt: '',
  },
  activities: [],
};

export default function App() {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [saasState, setSaasState] = useState<SaasState>(FALLBACK_SAAS_STATE);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );

  const loadSaasState = useCallback(async () => {
    try {
      const resp = await fetch('/api/saas/state');
      if (!resp.ok) return;
      const data = (await resp.json()) as { ok?: boolean; state?: SaasState };
      if (data.ok && data.state) {
        setSaasState(data.state);
      }
    } catch {
      // Keep fallback state if server is offline
    }
  }, []);

  useEffect(() => {
    void loadSaasState();
  }, [loadSaasState]);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleSelectPlan = async (
    planId: PlanId,
    billingCycle: 'monthly' | 'annual',
    paymentMethod: string,
  ) => {
    const resp = await fetch('/api/saas/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId, billingCycle, paymentMethod }),
    });
    if (!resp.ok) throw new Error('Failed to update plan.');
    await loadSaasState();
  };

  const handleCreateKey = async (label: string) => {
    const resp = await fetch('/api/saas/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label }),
    });
    if (!resp.ok) throw new Error('Failed to create API key.');
    await loadSaasState();
  };

  const handleRevokeKey = async (id: string) => {
    const resp = await fetch(`/api/saas/keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!resp.ok) throw new Error('Failed to revoke API key.');
    await loadSaasState();
  };

  const handleCreateLead = async (payload: {
    name: string;
    email: string;
    company: string;
    phone: string;
    vertical: string;
    summary: string;
  }) => {
    const resp = await fetch('/api/saas/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const err = (await resp.json()) as { error?: string };
      throw new Error(err.error || 'Failed to create lead.');
    }
    await loadSaasState();
  };

  const handleUpdateLead = async (
    id: string,
    patch: { status?: LeadStatus; notes?: string; assignedTo?: string },
  ) => {
    const resp = await fetch(`/api/saas/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!resp.ok) throw new Error('Failed to update lead.');
    await loadSaasState();
  };

  const handleInviteMember = async (payload: {
    name: string;
    email: string;
    role: TeamRole;
    specialty: string;
  }) => {
    const resp = await fetch('/api/saas/team/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const err = (await resp.json()) as { error?: string };
      throw new Error(err.error || 'Failed to invite team member.');
    }
    await loadSaasState();
  };

  const handleRemoveMember = async (id: string) => {
    const resp = await fetch(`/api/saas/team/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!resp.ok) throw new Error('Failed to remove member.');
    await loadSaasState();
  };

  const handleToggleAutomation = async (id: string) => {
    const resp = await fetch(`/api/saas/automations/${encodeURIComponent(id)}`, { method: 'PATCH' });
    if (!resp.ok) throw new Error('Failed to toggle automation.');
    await loadSaasState();
  };

  const isKnownRoute = pathname === '/' || pathname === '/index.html';

  if (!isKnownRoute) {
    return (
      <NotFoundView
        onGoHome={() => {
          window.history.pushState({}, '', '/');
          setPathname('/');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-background text-ink-secondary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[60] focus:bg-navy-deep focus:text-white focus:px-4 focus:py-2 focus:rounded-lg button-sm"
      >
        Skip to content
      </a>

      <Navbar
        isDrawerOpen={isDrawerOpen}
        onOpenDrawer={() => setIsDrawerOpen(true)}
        onCloseDrawer={() => setIsDrawerOpen(false)}
      />

      <main id="main-content" className="flex-1 w-full pt-24">
        <HeroSection />
        <CapabilityStrip />
        <FloatingReviewsSection />
        <SpecialistNetworkSection
          onOpenDashboard={() => scrollToSection('dashboard')}
          onJumpToApi={() => scrollToSection('api-pricing')}
        />
        <ApiAndPricingSection
          apiKeys={saasState.apiKeys}
          subscription={saasState.subscription}
          onSelectPlan={handleSelectPlan}
          onCreateKey={handleCreateKey}
        />
        <SaasDashboardSection
          saasState={saasState}
          onCreateLead={handleCreateLead}
          onUpdateLead={handleUpdateLead}
          onInviteMember={handleInviteMember}
          onRemoveMember={handleRemoveMember}
          onCreateKey={handleCreateKey}
          onRevokeKey={handleRevokeKey}
          onToggleAutomation={handleToggleAutomation}
          onSelectPlan={handleSelectPlan}
        />
        <ServicesSection onSelectCapability={(topic) => setSelectedTopic(topic)} />
        <ProductLabSection onSelectProductTopic={(topic) => setSelectedTopic(topic)} />
        <TaglineRevealSection />
        <TechStackSection />
        <ApproachSection />
        <ApplicationsSection />
        <PhilosophySection />
        <FaqSection />
        <ContactSection
          selectedTopic={selectedTopic}
          onSelectTopic={(topic) => setSelectedTopic(topic)}
          onClearTopic={() => setSelectedTopic(null)}
        />
      </main>

      <Footer />
    </div>
  );
}
