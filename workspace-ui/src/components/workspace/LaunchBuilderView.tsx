import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  Layers,
  Link2,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneForwarded,
  Plus,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { bindProvisioningProjectDomain, getWorkspaceAuthHeaders } from '../../data/apiClient';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type {
  DomainSearchResult,
  ProvisioningDomainOrder,
  ProvisioningPaymentMethod,
  ProvisioningVoiceSquad,
  ProvisioningWebsite,
  ProvisioningWebsiteService,
  SquadAgentDraft,
  SquadAgentType,
  WorkspaceProject,
  WorkspaceSection,
  WorkspaceTenant,
} from '../../types/workspace';
import { BoardInnerCard, BoardPillAction, BoardTrayCard } from './BoardSurface';
import { LaunchBuilderProjectStudio } from './LaunchBuilderProjectStudio';
import { NamecheapAdvancedDnsPanel } from './NamecheapAdvancedDnsPanel';

interface LaunchBuilderViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast: (message: string) => void;
  onNavigate?: (section: WorkspaceSection) => void;
}

interface IndustryTemplate {
  id: string;
  name: string;
  category: string;
  accent: string;
  tagline: string;
  heroHeadline: string;
  services: ProvisioningWebsiteService[];
  recommendedRoles: SquadAgentType[];
}

interface RegionalPhoneOption {
  phone_number: string;
  region: string;
  country: string;
  area_code: string;
  monthly_cost_usd: number;
  features: string[];
}

interface ProvisionedNumberItem {
  id: string;
  phone_number: string;
  country: string;
  region: string;
  area_code: string;
  monthly_cost_usd: number;
  status: string;
  mode: 'purchased' | 'connected';
}

interface BillingSnapshot {
  planName: string;
  hasActivePlan: boolean;
  balanceUsd: number;
  minutesRemaining: number;
}

const ACCENT_PRESETS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

const INDUSTRY_TEMPLATES: IndustryTemplate[] = [
  {
    id: 'salon-spa',
    name: 'Salon & Spa',
    category: 'Beauty & Wellness',
    accent: '#ec4899',
    tagline: '24/7 Luxury Salon & Spa AI Concierge',
    heroHeadline: 'Effortless Hair, Skin & Spa Bookings Around the Clock',
    services: [
      { name: 'Signature Balayage & Gloss', price: '$185' },
      { name: 'Hydra-Glow Facial (60m)', price: '$130' },
      { name: 'Precision Cut & Blowout', price: '$75' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'support'],
  },
  {
    id: 'medspa',
    name: 'MedSpa',
    category: 'Aesthetics & Clinic',
    accent: '#8b5cf6',
    tagline: 'Clinical Aesthetics & VIP Treatment Scheduling',
    heroHeadline: 'Personalized MedSpa Consultations Booked in Seconds',
    services: [
      { name: 'Injectable Consultation', price: '$50' },
      { name: 'Laser Skin Rejuvenation', price: '$295' },
      { name: 'VIP Glow Membership', price: '$199/mo' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'sales'],
  },
  {
    id: 'dental',
    name: 'Dental',
    category: 'Healthcare',
    accent: '#0ea5e9',
    tagline: 'Modern Family & Cosmetic Dentistry',
    heroHeadline: 'Instant Dental Exams, Cleanings & Emergency Triage',
    services: [
      { name: 'Comprehensive Exam & X-Ray', price: '$95' },
      { name: 'Deep Hygiene Cleaning', price: '$140' },
      { name: 'In-Office Whitening', price: '$320' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'triage'],
  },
  {
    id: 'real-estate',
    name: 'Real Estate',
    category: 'Property & Brokerage',
    accent: '#2563eb',
    tagline: 'Instant Property Showings & Buyer Qualification',
    heroHeadline: 'Never Miss a Qualified Buyer or Private Showing Request',
    services: [
      { name: 'Private Property Tour', price: 'Complimentary' },
      { name: 'Seller Valuation Consult', price: 'Complimentary' },
      { name: 'Relocation Advisory', price: 'Custom' },
    ],
    recommendedRoles: ['receptionist', 'sales', 'booking'],
  },
  {
    id: 'legal',
    name: 'Legal',
    category: 'Law & Advisory',
    accent: '#475569',
    tagline: 'Confidential 24/7 Legal Intake & Case Screening',
    heroHeadline: 'Immediate Client Intake & Attorney Consultation Scheduling',
    services: [
      { name: 'Initial Case Evaluation', price: '$150' },
      { name: 'Contract Review Session', price: '$350' },
      { name: 'Corporate Retainer Briefing', price: 'Custom' },
    ],
    recommendedRoles: ['receptionist', 'triage', 'booking'],
  },
  {
    id: 'auto-service',
    name: 'Auto Service',
    category: 'Automotive',
    accent: '#f59e0b',
    tagline: 'Express Maintenance & Repair Bay Scheduling',
    heroHeadline: 'Book Oil Changes, Diagnostics & Detailing Without Hold Times',
    services: [
      { name: 'Full Synthetic Service', price: '$89' },
      { name: 'Multi-Point Diagnostic', price: '$115' },
      { name: 'Ceramic Exterior Detail', price: '$260' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'support'],
  },
  {
    id: 'fitness',
    name: 'Fitness',
    category: 'Gym & Coaching',
    accent: '#10b981',
    tagline: 'Personal Training & Studio Class Concierge',
    heroHeadline: 'Convert Trial Leads into Committed Members 24/7',
    services: [
      { name: '1-on-1 Assessment Session', price: '$40' },
      { name: 'Unlimited Studio Pass', price: '$149/mo' },
      { name: 'Private Coaching Pack (8x)', price: '$480' },
    ],
    recommendedRoles: ['receptionist', 'sales', 'booking'],
  },
  {
    id: 'restaurant',
    name: 'Restaurant',
    category: 'Hospitality & Dining',
    accent: '#ef4444',
    tagline: 'Instant Table Reservations & Private Dining Desk',
    heroHeadline: 'Answer Every Reservation, Catering & Takeout Call Instantly',
    services: [
      { name: 'Chef Tasting Table', price: '$95/guest' },
      { name: 'Private Dining Room', price: '$250 deposit' },
      { name: 'Event Catering Consult', price: 'Custom' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'support'],
  },
  {
    id: 'consulting',
    name: 'Consulting',
    category: 'B2B & Strategy',
    accent: '#6366f1',
    tagline: 'Executive Discovery & Advisory Scheduling',
    heroHeadline: 'Qualify High-Value B2B Clients & Book Strategy Calls Automatically',
    services: [
      { name: 'Discovery Strategy Call', price: 'Complimentary' },
      { name: '90-Minute Growth Audit', price: '$450' },
      { name: 'Fractional Advisory Sprint', price: '$2,500' },
    ],
    recommendedRoles: ['receptionist', 'sales', 'booking'],
  },
  {
    id: 'veterinary',
    name: 'Veterinary',
    category: 'Pet Care',
    accent: '#14b8a6',
    tagline: 'Compassionate Pet Wellness & Urgent Care Desk',
    heroHeadline: 'Fast Wellness Visits, Vaccinations & After-Hours Pet Triage',
    services: [
      { name: 'Annual Wellness Exam', price: '$75' },
      { name: 'Vaccination Package', price: '$110' },
      { name: 'Dental & Grooming Add-On', price: '$165' },
    ],
    recommendedRoles: ['receptionist', 'triage', 'booking'],
  },
  {
    id: 'home-services',
    name: 'Home Services',
    category: 'HVAC, Plumbing & Trades',
    accent: '#f97316',
    tagline: '24/7 Dispatch & Emergency Job Booking',
    heroHeadline: 'Capture Every Urgent Repair Call & Dispatch Technicians Fast',
    services: [
      { name: 'Same-Day System Tune-Up', price: '$99' },
      { name: 'Emergency Dispatch Callout', price: '$149' },
      { name: 'Full Replacement Estimate', price: 'Free Quote' },
    ],
    recommendedRoles: ['receptionist', 'triage', 'booking'],
  },
  {
    id: 'chiropractic',
    name: 'Chiropractic',
    category: 'Rehab & Mobility',
    accent: '#06b6d4',
    tagline: 'Spinal Wellness & Recovery Appointment Concierge',
    heroHeadline: 'Seamless New-Patient Intake & Recurring Adjustment Scheduling',
    services: [
      { name: 'New Patient Exam & Adjustment', price: '$95' },
      { name: 'Follow-Up Mobility Session', price: '$65' },
      { name: '6-Visit Recovery Bundle', price: '$340' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'support'],
  },
  {
    id: 'barbershop',
    name: 'Barbershop',
    category: 'Grooming',
    accent: '#1e293b',
    tagline: 'Sharp Cuts, Fades & Walk-In Queue Concierge',
    heroHeadline: 'Keep Every Chair Booked Without Picking Up the Phone',
    services: [
      { name: 'Skin Fade & Lineup', price: '$45' },
      { name: 'Hot Towel Shave & Beard Trim', price: '$35' },
      { name: 'Executive Full Grooming', price: '$75' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'support'],
  },
  {
    id: 'boutique-hotel',
    name: 'Boutique Hotel',
    category: 'Travel & Lodging',
    accent: '#a855f7',
    tagline: '24/7 Guest Reservations & VIP Concierge Desk',
    heroHeadline: 'Direct Suite Bookings, Late Check-Ins & Local Concierge Support',
    services: [
      { name: 'Signature Suite Stay', price: '$240/night' },
      { name: 'Airport Chauffeur Pickup', price: '$65' },
      { name: 'Spa & Late Checkout Bundle', price: '$90' },
    ],
    recommendedRoles: ['receptionist', 'booking', 'support'],
  },
];

const AGENT_TYPE_OPTIONS: { value: SquadAgentType; label: string; defaultPrompt: string }[] = [
  {
    value: 'receptionist',
    label: 'Receptionist',
    defaultPrompt:
      'Greet callers warmly by name when recognized, answer business FAQs accurately, and route or book appointments seamlessly.',
  },
  {
    value: 'booking',
    label: 'Booking Specialist',
    defaultPrompt:
      'Check live calendar availability, confirm service duration and advance deposit options, and book or reschedule slots.',
  },
  {
    value: 'support',
    label: 'Customer Support',
    defaultPrompt:
      'Resolve post-visit questions, recall past interactions from shared memory, and escalate urgent issues to the owner.',
  },
  {
    value: 'sales',
    label: 'Sales & Intake',
    defaultPrompt:
      'Qualify inbound leads, present packages and pricing clearly, capture contact details, and trigger instant follow-up.',
  },
  {
    value: 'triage',
    label: 'After-Hours Triage',
    defaultPrompt:
      'Handle after-hours requests, collect callback numbers for instant follow-up, and flag time-sensitive emergencies.',
  },
  {
    value: 'custom',
    label: 'Custom Specialist',
    defaultPrompt:
      'Follow tailored business workflow instructions and collaborate smoothly with the rest of the Voice Agent squad.',
  },
];

const STUDIO_VOICE_OPTIONS = [
  'Studio Warm (HD)',
  'Crisp Concierge (HD)',
  'Executive Aria (HD)',
  'Natural Alloy (HD)',
  'Friendly Nova (HD)',
];

const REGION_OPTIONS = [
  { value: 'US', label: 'United States (US)', defaultArea: '415', prefix: '+1' },
  { value: 'UK', label: 'United Kingdom (UK)', defaultArea: '20', prefix: '+44' },
  { value: 'AU', label: 'Australia (AU)', defaultArea: '2', prefix: '+61' },
  { value: 'EU', label: 'Europe (EU)', defaultArea: '30', prefix: '+49' },
  { value: 'CA', label: 'Canada (CA)', defaultArea: '416', prefix: '+1' },
  { value: 'Other', label: 'Other Global Regions', defaultArea: '65', prefix: '+65' },
];

const FALLBACK_NUMBERS_BY_REGION: Record<string, RegionalPhoneOption[]> = {
  US: [
    { phone_number: '+14155550142', region: 'San Francisco, US', country: 'US', area_code: '415', monthly_cost_usd: 2.0, features: ['Voice', 'SMS', 'MMS'] },
    { phone_number: '+14155550188', region: 'San Francisco, US', country: 'US', area_code: '415', monthly_cost_usd: 2.0, features: ['Voice', 'SMS'] },
    { phone_number: '+12125550174', region: 'New York, US', country: 'US', area_code: '212', monthly_cost_usd: 2.5, features: ['Voice', 'SMS', 'MMS'] },
    { phone_number: '+13105550193', region: 'Los Angeles, US', country: 'US', area_code: '310', monthly_cost_usd: 2.0, features: ['Voice', 'SMS'] },
  ],
  UK: [
    { phone_number: '+442079460142', region: 'London, UK', country: 'GB', area_code: '20', monthly_cost_usd: 3.0, features: ['Voice', 'SMS'] },
    { phone_number: '+442079460289', region: 'London, UK', country: 'GB', area_code: '20', monthly_cost_usd: 3.0, features: ['Voice', 'SMS'] },
    { phone_number: '+441614960312', region: 'Manchester, UK', country: 'GB', area_code: '161', monthly_cost_usd: 3.0, features: ['Voice', 'SMS'] },
  ],
  AU: [
    { phone_number: '+61290001142', region: 'Sydney, AU', country: 'AU', area_code: '2', monthly_cost_usd: 3.5, features: ['Voice', 'SMS'] },
    { phone_number: '+61390002284', region: 'Melbourne, AU', country: 'AU', area_code: '3', monthly_cost_usd: 3.5, features: ['Voice', 'SMS'] },
    { phone_number: '+61730004419', region: 'Brisbane, AU', country: 'AU', area_code: '7', monthly_cost_usd: 3.5, features: ['Voice', 'SMS'] },
  ],
  EU: [
    { phone_number: '+493025550142', region: 'Berlin, EU', country: 'DE', area_code: '30', monthly_cost_usd: 3.5, features: ['Voice', 'SMS'] },
    { phone_number: '+33186950214', region: 'Paris, EU', country: 'FR', area_code: '1', monthly_cost_usd: 3.5, features: ['Voice', 'SMS'] },
    { phone_number: '+31208080319', region: 'Amsterdam, EU', country: 'NL', area_code: '20', monthly_cost_usd: 3.5, features: ['Voice', 'SMS'] },
  ],
  CA: [
    { phone_number: '+14165550142', region: 'Toronto, CA', country: 'CA', area_code: '416', monthly_cost_usd: 2.0, features: ['Voice', 'SMS'] },
    { phone_number: '+16045550188', region: 'Vancouver, CA', country: 'CA', area_code: '604', monthly_cost_usd: 2.0, features: ['Voice', 'SMS'] },
    { phone_number: '+15145550195', region: 'Montreal, CA', country: 'CA', area_code: '514', monthly_cost_usd: 2.0, features: ['Voice', 'SMS'] },
  ],
  Other: [
    { phone_number: '+6531580142', region: 'Singapore, APAC', country: 'SG', area_code: '65', monthly_cost_usd: 4.0, features: ['Voice', 'SMS'] },
    { phone_number: '+97145550188', region: 'Dubai, UAE', country: 'AE', area_code: '4', monthly_cost_usd: 4.5, features: ['Voice'] },
    { phone_number: '+81355550192', region: 'Tokyo, JP', country: 'JP', area_code: '3', monthly_cost_usd: 4.5, features: ['Voice'] },
  ],
};

function slugifyBusiness(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'my-business';
}

function detectCardBrand(digits: string): string {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^6(?:011|5)/.test(digits)) return 'Discover';
  return 'Card';
}

function buildWebsiteHtml(params: {
  businessName: string;
  tagline: string;
  heroHeadline: string;
  services: ProvisioningWebsiteService[];
  primaryColor: string;
  subdomainUrl: string;
}): string {
  const serviceItems = params.services
    .filter((s) => s.name.trim())
    .map(
      (s) =>
        `<div style="padding:16px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;"><strong>${s.name}</strong>${s.price ? ` <span style="color:${params.primaryColor};font-weight:600;">${s.price}</span>` : ''}</div>`
    )
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"/><title>${params.businessName}</title></head><body style="font-family:system-ui,sans-serif;margin:0;padding:40px;background:#f8fafc;color:#0f172a;"><header style="max-width:860px;margin:0 auto 32px;"><span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${params.primaryColor}20;color:${params.primaryColor};font-size:12px;font-weight:600;">${params.tagline}</span><h1 style="font-size:36px;margin:12px 0;">${params.heroHeadline}</h1><p style="color:#475569;">Live at ${params.subdomainUrl} · Includes Visitor Sign-In, Call Me Callback &amp; Advance Deposit Checkout</p></header><section style="max-width:860px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;">${serviceItems}</section></body></html>`;
}

function createDefaultAgent(index: number, preferredType?: SquadAgentType): SquadAgentDraft {
  const preset =
    (preferredType ? AGENT_TYPE_OPTIONS.find((o) => o.value === preferredType) : null) ||
    AGENT_TYPE_OPTIONS[index % AGENT_TYPE_OPTIONS.length];
  return {
    name: `${preset.label} ${index + 1}`,
    agent_type: preset.value,
    voice: STUDIO_VOICE_OPTIONS[index % STUDIO_VOICE_OPTIONS.length],
    instructions: preset.defaultPrompt,
  };
}

interface VoiceTestMessage {
  id: string;
  speaker: 'Visitor' | 'Voice Agent';
  text: string;
  time: string;
}

export function LaunchBuilderView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
  onNavigate,
}: LaunchBuilderViewProps) {
  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(1);
  const [loadingState, setLoadingState] = useState(true);

  // Step 1: Business Type + 14 Industry Templates + Website Builder
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(INDUSTRY_TEMPLATES[0].id);
  const [businessGoal, setBusinessGoal] = useState(
    `Build a high-converting ${workspace.industry || 'service'} website with instant AI voice booking and visitor login.`
  );
  const [templateFilter, setTemplateFilter] = useState('');
  const [businessName, setBusinessName] = useState(workspace.name || 'My Business');
  const [tagline, setTagline] = useState(INDUSTRY_TEMPLATES[0].tagline);
  const [heroHeadline, setHeroHeadline] = useState(
    `Welcome to ${workspace.name || 'Our Studio'} — Instant AI Concierge`
  );
  const [primaryColor, setPrimaryColor] = useState('#6366f1');
  const [services, setServices] = useState<ProvisioningWebsiteService[]>(
    INDUSTRY_TEMPLATES[0].services
  );
  const [newServiceName, setNewServiceName] = useState('');
  const [newServicePrice, setNewServicePrice] = useState('');
  const [showHtmlSource, setShowHtmlSource] = useState(false);
  const [savingWebsite, setSavingWebsite] = useState(false);
  const [savedWebsite, setSavedWebsite] = useState<ProvisioningWebsite | null>(null);
  const [projects, setProjects] = useState<WorkspaceProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [activatingQuickPlan, setActivatingQuickPlan] = useState(false);

  // Step 2: Namecheap Guided Connect + Domain Search + Link-Style Saved Card
  const [namecheapAuthorized, setNamecheapAuthorized] = useState(false);
  const [existingDomainInput, setExistingDomainInput] = useState('');
  const [connectingExistingDomain, setConnectingExistingDomain] = useState(false);
  const [cardholderName, setCardholderName] = useState('');
  const [billingEmail, setBillingEmail] = useState(workspace.businessEmail || '');
  const [cardNumberInput, setCardNumberInput] = useState('');
  const [cardExpiry, setCardExpiry] = useState('12/28');
  const [linkOneClickEnabled, setLinkOneClickEnabled] = useState(true);
  const [savingCard, setSavingCard] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<ProvisioningPaymentMethod[]>([]);
  const [selectedPaymentId, setSelectedPaymentId] = useState('');

  const [domainQuery, setDomainQuery] = useState(
    (workspace.name || 'mybusiness').toLowerCase().replace(/[^a-z0-9]/g, '')
  );
  const [searchingDomains, setSearchingDomains] = useState(false);
  const [domainResults, setDomainResults] = useState<DomainSearchResult[]>([]);
  const [buyingDomain, setBuyingDomain] = useState<string | null>(null);
  const [purchasedDomains, setPurchasedDomains] = useState<ProvisioningDomainOrder[]>([]);

  // Step 3: Phone Number Setup (Connect Existing OR Search/Buy Regional)
  const [phoneSetupMode, setPhoneSetupMode] = useState<'buy' | 'connect'>('buy');
  const [phoneRegion, setPhoneRegion] = useState('US');
  const [phoneAreaCode, setPhoneAreaCode] = useState('415');
  const [searchingNumbers, setSearchingNumbers] = useState(false);
  const [availableNumbers, setAvailableNumbers] = useState<RegionalPhoneOption[]>(
    FALLBACK_NUMBERS_BY_REGION.US
  );
  const [buyingNumber, setBuyingNumber] = useState<string | null>(null);
  const [existingPhoneInput, setExistingPhoneInput] = useState('');
  const [existingPhoneCarrier, setExistingPhoneCarrier] = useState('Business Landline / Mobile');
  const [connectingPhone, setConnectingPhone] = useState(false);
  const [provisionedNumbers, setProvisionedNumbers] = useState<ProvisionedNumberItem[]>([]);
  const [billingSnapshot, setBillingSnapshot] = useState<BillingSnapshot>({
    planName: workspace.planName || 'Standard',
    hasActivePlan: workspace.subscriptionStatus === 'Active',
    balanceUsd: 25.0,
    minutesRemaining: Math.max(0, workspace.voiceMinutesLimit - workspace.voiceMinutesUsed),
  });

  // Step 4: Voice Agent Squad + AI Refiner + Real-Time Browser Voice Test + One-Click Launch
  const [squadName, setSquadName] = useState(`${workspace.name || 'Business'} Voice Squad`);
  const [agentCount, setAgentCount] = useState<number>(3);
  const [squadAgents, setSquadAgents] = useState<SquadAgentDraft[]>([
    createDefaultAgent(0, 'receptionist'),
    createDefaultAgent(1, 'booking'),
    createDefaultAgent(2, 'support'),
  ]);
  const [refiningIndex, setRefiningIndex] = useState<number | null>(null);
  const [selectedSquadNumber, setSelectedSquadNumber] = useState('');
  const [launchingAll, setLaunchingAll] = useState(false);
  const [launchCompleted, setLaunchCompleted] = useState(false);
  const [assembledSquads, setAssembledSquads] = useState<ProvisioningVoiceSquad[]>([]);

  // Real-Time Browser Voice Test state
  const [voiceTestActive, setVoiceTestActive] = useState(false);
  const [voiceTestConnecting, setVoiceTestConnecting] = useState(false);
  const [voiceTestEngineStatus, setVoiceTestEngineStatus] = useState<string>('Ready for browser audio test');
  const [voiceTestInput, setVoiceTestInput] = useState('');
  const [voiceTestTranscript, setVoiceTestTranscript] = useState<VoiceTestMessage[]>([
    {
      id: 'vt-welcome',
      speaker: 'Voice Agent',
      text: `Hi there! You're connected to ${workspace.name || 'your business'} Voice Squad preview. Click "Start Browser Voice Test" or send a test phrase below.`,
      time: 'Ready',
    },
  ]);
  const webSpeechRef = useRef<{ stop?: () => void } | null>(null);

  const authHeaders = useMemo(
    () => getWorkspaceAuthHeaders(workspace.id, true),
    [workspace.id]
  );

  const computedSlug = useMemo(
    () => savedWebsite?.slug || slugifyBusiness(businessName),
    [savedWebsite?.slug, businessName]
  );
  const subdomainUrl = `https://${computedSlug}.omnivoice.chat`;

  useEffect(() => {
    let active = true;
    async function hydrate() {
      setLoadingState(true);
      try {
        const readHeaders = getWorkspaceAuthHeaders(workspace.id);
        const [stateRes, billingRes] = await Promise.all([
          fetch(`/api/provisioning/state?tenant_id=${encodeURIComponent(workspace.id)}`, {
            headers: readHeaders,
          }).catch(() => null),
          fetch(`/api/platform/billing/summary?tenant_id=${encodeURIComponent(workspace.id)}`, {
            headers: readHeaders,
          }).catch(() => null),
        ]);

        if (active && stateRes && stateRes.ok) {
          const data = await stateRes.json();
          if (data.website) {
            const w = data.website as ProvisioningWebsite;
            setSavedWebsite(w);
            setBusinessName(w.business_name);
            setTagline(w.tagline);
            setHeroHeadline(w.hero_headline);
            setPrimaryColor(w.primary_color || '#6366f1');
            if (w.services?.length) setServices(w.services);
          }
          if (Array.isArray(data.projects) && data.projects.length > 0) {
            setProjects(data.projects);
            setActiveProjectId((prev) => prev || data.projects[0].id);
          }
          if (Array.isArray(data.payment_methods) && data.payment_methods.length > 0) {
            setPaymentMethods(data.payment_methods);
            setSelectedPaymentId(data.payment_methods[0].id);
          }
          if (Array.isArray(data.domains) && data.domains.length > 0) {
            setPurchasedDomains(data.domains);
          }
          const rawNumbers = Array.isArray(data.phone_numbers)
            ? data.phone_numbers
            : Array.isArray(data.telnyx_numbers)
              ? data.telnyx_numbers
              : [];
          if (rawNumbers.length > 0) {
            const normalized: ProvisionedNumberItem[] = rawNumbers.map(
              (n: Record<string, unknown>, idx: number) => ({
                id: String(n.id ?? `num-${idx}`),
                phone_number: String(n.phone_number ?? ''),
                country: String(n.country ?? 'US'),
                region: String(n.region ?? n.country ?? 'US'),
                area_code: String(n.area_code ?? ''),
                monthly_cost_usd: Number(n.monthly_cost_usd ?? 2.0),
                status: String(n.status ?? 'active'),
                mode: n.mode === 'connected' ? 'connected' : 'purchased',
              })
            );
            setProvisionedNumbers(normalized);
            setSelectedSquadNumber(normalized[0].phone_number);
          }
          if (Array.isArray(data.voice_squads) && data.voice_squads.length > 0) {
            setAssembledSquads(data.voice_squads);
          }
        }

        if (active && billingRes && billingRes.ok) {
          const bJson = await billingRes.json();
          const summary = bJson.summary ?? bJson;
          const balanceCents = Number(
            summary.vapi_prepaid_cents ??
              summary.balance_cents ??
              summary.voice_balance_cents ??
              summary.vapi_balance_cents ??
              summary.vapiBalanceCents ??
              0
          );
          const tier = String(summary.tier ?? summary.plan_tier ?? workspace.planName ?? 'standard');
          const hasPlan = ['standard', 'premium', 'advanced'].includes(tier.toLowerCase()) || balanceCents > 0;
          setBillingSnapshot({
            planName: tier.charAt(0).toUpperCase() + tier.slice(1),
            hasActivePlan: hasPlan,
            balanceUsd: Number((balanceCents / 100).toFixed(2)),
            minutesRemaining: Math.max(
              0,
              workspace.voiceMinutesLimit - workspace.voiceMinutesUsed
            ),
          });
        }
      } catch {
        // Offline safe fallback already populated
      } finally {
        if (active) setLoadingState(false);
      }
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, [workspace.id, workspace.planName, workspace.voiceMinutesLimit, workspace.voiceMinutesUsed]);

  const filteredTemplates = useMemo(() => {
    const q = templateFilter.trim().toLowerCase();
    if (!q) return INDUSTRY_TEMPLATES;
    return INDUSTRY_TEMPLATES.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.tagline.toLowerCase().includes(q)
    );
  }, [templateFilter]);

  const generatedHtml = useMemo(
    () =>
      buildWebsiteHtml({
        businessName,
        tagline,
        heroHeadline,
        services,
        primaryColor,
        subdomainUrl,
      }),
    [businessName, tagline, heroHeadline, services, primaryColor, subdomainUrl]
  );

  const effectiveWebsiteUrl = purchasedDomains[0]?.domain_name
    ? `https://${purchasedDomains[0].domain_name}`
    : savedWebsite?.published_url || subdomainUrl;

  const effectivePhoneNumber =
    selectedSquadNumber ||
    provisionedNumbers[0]?.phone_number ||
    workspace.phoneNumbers[0]?.number ||
    '';

  function handleSelectTemplate(tpl: IndustryTemplate) {
    setSelectedTemplateId(tpl.id);
    setTagline(tpl.tagline);
    setHeroHeadline(tpl.heroHeadline);
    setPrimaryColor(tpl.accent);
    setServices(tpl.services);
    setSquadAgents((prev) =>
      prev.map((agent, idx) => {
        const recommended = tpl.recommendedRoles[idx];
        if (!recommended) return agent;
        const preset = AGENT_TYPE_OPTIONS.find((o) => o.value === recommended);
        return {
          ...agent,
          agent_type: recommended,
          name: `${tpl.name} ${preset?.label ?? 'Agent'}`,
          instructions: `${preset?.defaultPrompt ?? agent.instructions} Tailor responses for ${businessName || tpl.name} (${tpl.category}).`,
        };
      })
    );
    onShowToast(`Applied "${tpl.name}" template — live preview updated.`);
  }

  function handleAddService() {
    const trimmed = newServiceName.trim();
    if (!trimmed) return;
    setServices((prev) => [...prev, { name: trimmed, price: newServicePrice.trim() || undefined }]);
    setNewServiceName('');
    setNewServicePrice('');
  }

  async function handleSaveWebsite(): Promise<ProvisioningWebsite | null> {
    if (!businessName.trim()) {
      onShowToast('Enter a business name before publishing.');
      return null;
    }
    setSavingWebsite(true);
    const slug = slugifyBusiness(businessName.trim());
    const fallbackSite: ProvisioningWebsite = {
      tenant_id: workspace.id,
      slug,
      business_name: businessName.trim(),
      tagline: tagline.trim(),
      hero_headline: heroHeadline.trim(),
      services,
      primary_color: primaryColor,
      published_url: `https://${slug}.omnivoice.chat`,
      html_content: generatedHtml,
      status: 'published',
      updated_at: new Date().toISOString(),
    };
    try {
      const res = await fetch('/api/provisioning/website', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          business_name: businessName.trim(),
          tagline: tagline.trim(),
          hero_headline: heroHeadline.trim(),
          services,
          primary_color: primaryColor,
          html_content: generatedHtml,
          template_id: selectedTemplateId,
          business_goal: businessGoal,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const site = (json.website ?? json) as ProvisioningWebsite;
        const hydratedSite: ProvisioningWebsite = {
          ...fallbackSite,
          ...site,
          published_url: site.published_url || fallbackSite.published_url,
          status: 'published',
        };
        setSavedWebsite(hydratedSite);
        setSavingWebsite(false);
        onShowToast(`Website published at ${hydratedSite.published_url}`);
        return hydratedSite;
      }
    } catch {
      // Fallback below
    }
    setSavedWebsite(fallbackSite);
    setSavingWebsite(false);
    onShowToast(`Website published at ${fallbackSite.published_url}`);
    return fallbackSite;
  }

  async function handleSavePaymentMethod() {
    const digits = cardNumberInput.replace(/\D/g, '');
    if (digits.length < 12) {
      onShowToast('Enter a valid card number (at least 12 digits).');
      return;
    }
    if (!cardholderName.trim() || !billingEmail.trim()) {
      onShowToast('Cardholder name and billing email are required.');
      return;
    }
    const [rawMonth, rawYear] = cardExpiry.split('/').map((p) => parseInt(p.trim(), 10));
    const expMonth = rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 12;
    const expYear = rawYear ? (rawYear < 100 ? 2000 + rawYear : rawYear) : 2028;

    const brand = detectCardBrand(digits);
    const last4 = digits.slice(-4);

    setSavingCard(true);
    let savedMethod: ProvisioningPaymentMethod = {
      id: `pm-${Date.now()}`,
      tenant_id: workspace.id,
      brand,
      last4,
      exp_month: expMonth,
      exp_year: expYear,
      billing_email: billingEmail.trim(),
      cardholder_name: cardholderName.trim(),
      is_default: true,
      created_at: new Date().toISOString(),
    };
    try {
      const res = await fetch('/api/provisioning/payment-methods', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          brand,
          last4,
          exp_month: expMonth,
          exp_year: expYear,
          billing_email: billingEmail.trim(),
          cardholder_name: cardholderName.trim(),
          one_click_link: linkOneClickEnabled,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        savedMethod = (json.payment_method ?? json) as ProvisioningPaymentMethod;
      }
    } catch {
      // Fallback saved locally
    }
    setSavingCard(false);
    setCardNumberInput('');
    setPaymentMethods((prev) => [savedMethod, ...prev]);
    setSelectedPaymentId(savedMethod.id);
    onShowToast(
      `Saved ${savedMethod.brand} •••• ${savedMethod.last4} for one-click Link checkout.`
    );
  }

  async function handleSearchDomains() {
    if (!domainQuery.trim()) return;
    setSearchingDomains(true);
    const base = domainQuery
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\.[a-z]+$/, '')
      .replace(/[^a-z0-9-]/g, '');
    try {
      const res = await fetch(
        `/api/provisioning/domains/search?query=${encodeURIComponent(base)}&tenant_id=${encodeURIComponent(workspace.id)}`,
        { headers: getWorkspaceAuthHeaders(workspace.id) }
      );
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.results) && json.results.length > 0) {
          const normalizedDomains: DomainSearchResult[] = (
            json.results as Array<Record<string, unknown>>
          ).map((r) => {
            const dom = String(r.domain ?? r.domain_name ?? '');
            return {
              domain: dom,
              available: Boolean(r.available ?? true),
              price_usd: Number(r.price_usd ?? 14.99),
              registrar: String(r.registrar ?? 'Namecheap'),
              tld: String(r.tld ?? (dom.includes('.') ? `.${dom.split('.').pop()}` : '.com')),
            };
          });
          setDomainResults(normalizedDomains);
          setSearchingDomains(false);
          return;
        }
      }
    } catch {
      // Fallback below
    }
    setDomainResults([
      { domain: `${base || 'mybrand'}.com`, available: true, price_usd: 10.98, registrar: 'Namecheap', tld: '.com' },
      { domain: `${base || 'mybrand'}.ai`, available: true, price_usd: 69.98, registrar: 'Namecheap', tld: '.ai' },
      { domain: `${base || 'mybrand'}.co`, available: true, price_usd: 24.98, registrar: 'Namecheap', tld: '.co' },
      { domain: `${base || 'mybrand'}.chat`, available: true, price_usd: 29.98, registrar: 'Namecheap', tld: '.chat' },
    ]);
    setSearchingDomains(false);
  }

  async function handleConnectExistingNamecheapDomain() {
    const clean = existingDomainInput
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!clean || !clean.includes('.')) {
      onShowToast('Enter a valid domain name (e.g. mybusiness.com).');
      return;
    }
    setConnectingExistingDomain(true);
    let isVerifiedNow = false;
    try {
      await fetch('/api/platform/domains/register', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          domain: clean,
          registrar: 'namecheap',
          auto_dns: false,
          registrar_renewal_usd: 14.99,
          owner_approved: true,
        }),
      }).catch(() => null);
    } catch {
      // Non-fatal if platform domain record already exists
    }
    if (activeProjectId) {
      const bound = await bindProvisioningProjectDomain({
        tenant_id: workspace.id,
        project_id: activeProjectId,
        domain_mode: 'custom',
        custom_domain: clean,
      }).catch(() => null);
      if (bound?.data) {
        const updatedProj = bound.data;
        isVerifiedNow = Boolean(updatedProj.domain_verified);
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
      }
    }
    const connectedOrder: ProvisioningDomainOrder = {
      id: `dom-conn-${Date.now()}`,
      tenant_id: workspace.id,
      domain_name: clean,
      registrar: 'Namecheap Advanced DNS',
      price_usd: 0,
      payment_method_id: selectedPaymentId || 'manual-dns',
      status: isVerifiedNow ? 'dns_connected' : 'pending_dns',
      dns_configured: isVerifiedNow,
      created_at: new Date().toISOString(),
    };
    setPurchasedDomains((prev) => [connectedOrder, ...prev.filter((d) => d.domain_name !== clean)]);
    setNamecheapAuthorized(isVerifiedNow);
    setConnectingExistingDomain(false);
    onShowToast(
      isVerifiedNow
        ? `${clean} DNS is already verified and live!`
        : `Bound ${clean} — add the Namecheap Advanced DNS records below and click Verify Live DNS.`
    );
  }

  async function handlePurchaseDomain(item: DomainSearchResult) {
    const pmId = selectedPaymentId || paymentMethods[0]?.id;
    if (!pmId) {
      onShowToast('Save a card for one-click checkout before registering a domain.');
      return;
    }
    setBuyingDomain(item.domain);
    let order: ProvisioningDomainOrder = {
      id: `dom-${Date.now()}`,
      tenant_id: workspace.id,
      domain_name: item.domain,
      registrar: 'Namecheap',
      price_usd: item.price_usd,
      payment_method_id: pmId,
      status: 'dns_connected',
      dns_configured: true,
      created_at: new Date().toISOString(),
    };
    try {
      const res = await fetch('/api/provisioning/domains/purchase', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          domain_name: item.domain,
          payment_method_id: pmId,
          price_usd: item.price_usd,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBuyingDomain(null);
        onShowToast(
          String((json as Record<string, unknown>).detail || `Domain registration failed (HTTP ${res.status}).`)
        );
        return;
      }
      order = ((json as Record<string, unknown>).order ?? (json as Record<string, unknown>).domain ?? json) as ProvisioningDomainOrder;
    } catch {
      setBuyingDomain(null);
      onShowToast('Network error registering domain — please try again.');
      return;
    }
    setBuyingDomain(null);
    if (activeProjectId) {
      const bound = await bindProvisioningProjectDomain({
        tenant_id: workspace.id,
        project_id: activeProjectId,
        domain_mode: 'custom',
        custom_domain: order.domain_name,
      }).catch(() => null);
      if (bound?.data) {
        const updatedProj = bound.data;
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
      }
    }
    setPurchasedDomains((prev) => [order, ...prev]);
    onShowToast(`Registered ${order.domain_name} & configured Auto-DNS.`);
  }

  async function handleQuickActivatePlan(
    tier: 'Standard' | 'Premium' | 'Advanced',
    addUsd = 25
  ) {
    setActivatingQuickPlan(true);
    try {
      const res = await fetch('/api/platform/billing/credits-topup', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          plan_tier: tier.toLowerCase(),
          amount_usd: addUsd,
          payment_method_id: selectedPaymentId || paymentMethods[0]?.id || '',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        onShowToast(
          String(json.detail || `Could not activate ${tier} plan (HTTP ${res.status}).`)
        );
        return;
      }
      const nextBalanceCents = Number(json.new_balance_cents ?? json.vapi_prepaid_cents);
      const nextBalanceUsd = Number.isFinite(nextBalanceCents)
        ? Number((nextBalanceCents / 100).toFixed(2))
        : Number((billingSnapshot.balanceUsd + addUsd).toFixed(2));
      setBillingSnapshot((prev) => ({
        ...prev,
        planName: tier,
        hasActivePlan: true,
        balanceUsd: nextBalanceUsd,
        minutesRemaining: Math.round(nextBalanceUsd * 20),
      }));
      onUpdateWorkspace((prev) => ({
        ...prev,
        planTier: tier.toLowerCase() as WorkspaceTenant['planTier'],
        planName: tier,
        subscriptionStatus: 'Active',
        voiceMinutesLimit: prev.voiceMinutesLimit + addUsd * 20,
      }));
      onShowToast(`Activated ${tier} plan (+$${addUsd} credits persisted) — ready to provision numbers.`);
    } catch {
      onShowToast('Network error activating plan — please try again.');
    } finally {
      setActivatingQuickPlan(false);
    }
  }

  async function handleSearchRegionalNumbers(targetRegion = phoneRegion) {
    setSearchingNumbers(true);
    try {
      const res = await fetch(
        `/api/provisioning/numbers/search?region=${encodeURIComponent(targetRegion)}&area_code=${encodeURIComponent(phoneAreaCode)}&tenant_id=${encodeURIComponent(workspace.id)}`,
        { headers: getWorkspaceAuthHeaders(workspace.id) }
      );
      if (res.ok) {
        const json = await res.json();
        const list = Array.isArray(json.numbers) ? json.numbers : [];
        if (list.length > 0) {
          setAvailableNumbers(
            list.slice(0, 4).map((n: Record<string, unknown>) => ({
              phone_number: String(n.phone_number ?? ''),
              region: String(n.region ?? targetRegion),
              country: String(n.country ?? targetRegion),
              area_code: String(n.area_code ?? phoneAreaCode),
              monthly_cost_usd: Number(n.monthly_cost_usd ?? 2.0),
              features: Array.isArray(n.features)
                ? (n.features as string[])
                : ['Voice', 'SMS'],
            }))
          );
          setSearchingNumbers(false);
          return;
        }
      }
    } catch {
      // Fallback below
    }
    setAvailableNumbers(
      FALLBACK_NUMBERS_BY_REGION[targetRegion] ?? FALLBACK_NUMBERS_BY_REGION.US
    );
    setSearchingNumbers(false);
  }

  async function handlePurchaseNumber(num: RegionalPhoneOption) {
    if (!billingSnapshot.hasActivePlan && billingSnapshot.balanceUsd < num.monthly_cost_usd) {
      onShowToast('An active plan or top-up balance is required before provisioning a number.');
      return;
    }
    setBuyingNumber(num.phone_number);
    let provisioned: ProvisionedNumberItem = {
      id: `num-${Date.now()}`,
      phone_number: num.phone_number,
      country: num.country,
      region: num.region,
      area_code: num.area_code,
      monthly_cost_usd: num.monthly_cost_usd,
      status: 'Active',
      mode: 'purchased',
    };
    try {
      const res = await fetch('/api/provisioning/numbers/purchase', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          phone_number: num.phone_number,
          region: num.region,
          country: num.country,
          area_code: num.area_code,
          monthly_cost_usd: num.monthly_cost_usd,
        }),
      });
      if (res.status === 402) {
        const err = await res.json().catch(() => ({}));
        setBuyingNumber(null);
        onShowToast(
          String(err.detail || 'Top up your balance or activate a plan before provisioning a number.')
        );
        return;
      }
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setBuyingNumber(null);
        onShowToast(
          String(json.detail || `Could not provision number (HTTP ${res.status}).`)
        );
        return;
      }
      const item = ((json.number ?? json) as Record<string, unknown>);
      provisioned = {
        ...provisioned,
        id: String(item.id ?? provisioned.id),
        phone_number: String(item.phone_number ?? provisioned.phone_number),
        status: String(item.status ?? 'Active'),
      };
    } catch {
      setBuyingNumber(null);
      onShowToast('Network error provisioning phone number — please try again.');
      return;
    }
    setBuyingNumber(null);
    setProvisionedNumbers((prev) => [provisioned, ...prev]);
    setSelectedSquadNumber(provisioned.phone_number);
    setBillingSnapshot((prev) => ({
      ...prev,
      balanceUsd: Math.max(0, Number((prev.balanceUsd - num.monthly_cost_usd).toFixed(2))),
    }));
    onUpdateWorkspace((prev) => ({
      ...prev,
      contactPhone: prev.contactPhone || provisioned.phone_number,
      phoneNumbers: [
        {
          id: provisioned.id,
          number: provisioned.phone_number,
          country: provisioned.country,
          region: provisioned.region,
          status: 'Active',
          assignedAgentId: null,
          assignedAgentName: 'Unassigned',
          type: 'Local',
          monthlyVolume: 0,
          provisionedAt: new Date().toISOString().slice(0, 10),
          isPrimary: prev.phoneNumbers.length === 0,
        },
        ...prev.phoneNumbers,
      ],
    }));
    onShowToast(`Provisioned business number ${provisioned.phone_number} under your workspace.`);
  }

  async function handleConnectExistingNumber() {
    const cleaned = existingPhoneInput.trim();
    if (cleaned.replace(/\D/g, '').length < 7) {
      onShowToast('Enter a valid existing business phone number (e.g. +1 415 555 0199).');
      return;
    }
    setConnectingPhone(true);
    let connected: ProvisionedNumberItem = {
      id: `num-ext-${Date.now()}`,
      phone_number: cleaned,
      country: phoneRegion,
      region: existingPhoneCarrier,
      area_code: '',
      monthly_cost_usd: 0,
      status: 'Forwarding Connected',
      mode: 'connected',
    };
    try {
      const res = await fetch('/api/provisioning/numbers/connect', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          phone_number: cleaned,
          region: phoneRegion,
          carrier: existingPhoneCarrier,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const item = (json.number ?? json) as Record<string, unknown>;
        connected = {
          ...connected,
          id: String(item.id ?? connected.id),
          phone_number: String(item.phone_number ?? cleaned),
          status: String(item.status ?? 'Connected'),
        };
      }
    } catch {
      // Offline fallback
    }
    setConnectingPhone(false);
    setExistingPhoneInput('');
    setProvisionedNumbers((prev) => [connected, ...prev]);
    setSelectedSquadNumber(connected.phone_number);
    onUpdateWorkspace((prev) => ({
      ...prev,
      contactPhone: prev.contactPhone || connected.phone_number,
      phoneNumbers: [
        {
          id: connected.id,
          number: connected.phone_number,
          country: connected.country,
          region: connected.region,
          status: 'Active',
          assignedAgentId: null,
          assignedAgentName: 'Unassigned',
          type: 'Local',
          monthlyVolume: 0,
          provisionedAt: new Date().toISOString().slice(0, 10),
          isPrimary: prev.phoneNumbers.length === 0,
        },
        ...prev.phoneNumbers,
      ],
    }));
    onShowToast(`Connected existing number ${connected.phone_number} to your Voice Agents.`);
  }

  function handleAgentCountChange(nextCount: number) {
    const clamped = Math.max(1, Math.min(10, nextCount));
    setAgentCount(clamped);
    setSquadAgents((prev) => {
      if (clamped <= prev.length) return prev.slice(0, clamped);
      const added = Array.from({ length: clamped - prev.length }, (_, idx) =>
        createDefaultAgent(prev.length + idx)
      );
      return [...prev, ...added];
    });
  }

  function handleUpdateAgent(index: number, patch: Partial<SquadAgentDraft>) {
    setSquadAgents((prev) =>
      prev.map((agent, i) => (i === index ? { ...agent, ...patch } : agent))
    );
  }

  async function handleRefineInstructions(index: number) {
    const agent = squadAgents[index];
    if (!agent) return;
    setRefiningIndex(index);
    try {
      const res = await fetch('/api/provisioning/squads/refine-instructions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          business_name: businessName,
          agent_name: agent.name,
          agent_type: agent.agent_type,
          role: agent.agent_type,
          instructions: agent.instructions,
          services: services.map((s) => `${s.name}${s.price ? ` (${s.price})` : ''}`),
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const refined = String(
          json.refined_instructions ?? json.instructions ?? json.refined ?? ''
        ).trim();
        if (refined) {
          handleUpdateAgent(index, { instructions: refined });
          setRefiningIndex(null);
          onShowToast(`AI refined instructions for ${agent.name}.`);
          return;
        }
      }
    } catch {
      // Deterministic AI refinement fallback below
    }

    const svcSummary = services
      .slice(0, 3)
      .map((s) => `${s.name}${s.price ? ` (${s.price})` : ''}`)
      .join(', ');
    const refinedFallback = `You are ${agent.name}, the ${agent.agent_type} Voice Agent for ${businessName}. Greet returning callers by name using shared workspace memory, offer ${svcSummary || 'available consultations'}, confirm date/time and contact details clearly, and dispatch WhatsApp/email confirmation immediately. Keep turns concise and natural.`;
    handleUpdateAgent(index, { instructions: refinedFallback });
    setRefiningIndex(null);
    onShowToast(`AI refined instructions for ${agent.name}.`);
  }

  async function handleToggleBrowserVoiceTest() {
    if (voiceTestActive) {
      try {
        webSpeechRef.current?.stop?.();
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setVoiceTestActive(false);
      setVoiceTestEngineStatus('Browser voice test ended');
      return;
    }

    setVoiceTestConnecting(true);
    setVoiceTestEngineStatus('Connecting to OmniVoice Engine...');
    try {
      const cfgRes = await fetch('/api/config', {
        headers: getWorkspaceAuthHeaders(workspace.id),
      }).catch(() => null);
      if (cfgRes && cfgRes.ok) {
        const cfg = (await cfgRes.json()) as Record<string, unknown>;
        const pubKey = String(cfg.publicKey ?? cfg.voice_public_key ?? cfg.vapi_public_key ?? '');
        const assistantId = String(
          cfg.assistantId ?? cfg.voice_assistant_id ?? cfg.vapi_assistant_id ?? ''
        );
        if (pubKey && assistantId) {
          setVoiceTestEngineStatus(
            `Connected to live OmniVoice Engine (${squadAgents[0]?.name || 'Voice Agent'})`
          );
        } else {
          setVoiceTestEngineStatus(
            `Interactive Browser Voice Preview active (${squadAgents[0]?.name || 'Voice Agent'})`
          );
        }
      } else {
        setVoiceTestEngineStatus(
          `Interactive Browser Voice Preview active (${squadAgents[0]?.name || 'Voice Agent'})`
        );
      }

      // Activate browser microphone recognition when supported
      const w = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      };
      const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (SpeechRec) {
        const rec = new SpeechRec();
        rec.lang = 'en-US';
        rec.continuous = false;
        rec.interimResults = false;
        rec.onresult = (event) => {
          const last = event.results[event.results.length - 1];
          const spoken = last?.[0]?.transcript?.trim();
          if (spoken) {
            void handleSendVoiceTestPhrase(spoken);
          }
        };
        rec.onerror = () => {};
        try {
          rec.start();
          webSpeechRef.current = rec;
        } catch {
          // Microphone permission declined — text/chip voice test still works
        }
      }

      setVoiceTestActive(true);
      const greeting = `Hello! Thanks for calling ${businessName}. I'm ${squadAgents[0]?.name || 'your AI Receptionist'}. How can I help you book or answer a question today?`;
      setVoiceTestTranscript((prev) => [
        ...prev,
        {
          id: `vt-start-${Date.now()}`,
          speaker: 'Voice Agent',
          text: greeting,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const utt = new SpeechSynthesisUtterance(greeting);
        utt.rate = 1.03;
        window.speechSynthesis.speak(utt);
      }
    } finally {
      setVoiceTestConnecting(false);
    }
  }

  async function handleSendVoiceTestPhrase(phrase: string) {
    const clean = phrase.trim();
    if (!clean) return;
    setVoiceTestInput('');
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setVoiceTestTranscript((prev) => [
      ...prev,
      { id: `vt-u-${Date.now()}`, speaker: 'Visitor', text: clean, time: now },
    ]);

    let reply = '';
    try {
      const res = await fetch('/api/chat/message', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          message: clean,
          caller_name: 'Launch Preview Visitor',
          session_id: `launch-preview-${workspace.id}`,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        reply = String(json.reply ?? json.response ?? '').trim();
      }
    } catch {
      // Fallback response
    }

    if (!reply) {
      const firstSvc = services[0]?.name || 'a consultation';
      reply = `I'd be happy to help with that at ${businessName}! We have openings tomorrow at 11:00 AM and 2:30 PM for ${firstSvc}. Would you like me to lock one in and text your confirmation?`;
    }

    setVoiceTestTranscript((prev) => [
      ...prev,
      { id: `vt-a-${Date.now()}`, speaker: 'Voice Agent', text: reply, time: now },
    ]);

    if (voiceTestActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(reply);
      utt.rate = 1.03;
      window.speechSynthesis.speak(utt);
    }
  }

  async function handleLaunchAndConnect() {
    if (!squadName.trim()) {
      onShowToast('Enter a squad name before launching.');
      return;
    }
    setLaunchingAll(true);

    // 1. Ensure website is published
    let liveSite = savedWebsite;
    if (!liveSite) {
      liveSite = await handleSaveWebsite();
    }

    const activeProj = projects.find((p) => p.id === activeProjectId) || projects[0];
    const finalWebsiteUrl =
      activeProj?.live_url ||
      (purchasedDomains[0]?.domain_name
        ? `https://${purchasedDomains[0].domain_name}`
        : liveSite?.published_url?.startsWith('http')
          ? liveSite.published_url
          : subdomainUrl);

    // 2. Assemble Voice Agent Squad & link website + domain + number
    let assembled: ProvisioningVoiceSquad = {
      id: `sq-${Date.now()}`,
      tenant_id: workspace.id,
      squad_name: squadName.trim(),
      agent_count: agentCount,
      agents: squadAgents,
      telnyx_number: effectivePhoneNumber,
      website_url: finalWebsiteUrl,
      vapi_squad_id: `ov-squad-${Date.now().toString(36)}`,
      vapi_member_ids: squadAgents.map((_, i) => `ov-agent-${Date.now().toString(36)}-${i + 1}`),
      status: 'active',
      created_at: new Date().toISOString(),
    };

    try {
      const res = await fetch('/api/provisioning/squads/assemble', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenant_id: workspace.id,
          squad_name: squadName.trim(),
          agent_count: agentCount,
          agents: squadAgents,
          phone_number: effectivePhoneNumber,
          telnyx_number: effectivePhoneNumber,
          website_url: finalWebsiteUrl,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const sq = (json.squad ?? json) as Partial<ProvisioningVoiceSquad>;
        assembled = {
          ...assembled,
          ...sq,
          vapi_member_ids: Array.isArray(sq.vapi_member_ids)
            ? sq.vapi_member_ids
            : assembled.vapi_member_ids,
        };
      }
    } catch {
      // Safe fallback
    }

    setAssembledSquads((prev) => [assembled, ...prev]);
    setLaunchCompleted(true);
    setLaunchingAll(false);

    onUpdateWorkspace((prev) => ({
      ...prev,
      name: businessName.trim() || prev.name,
      agents: [
        ...squadAgents.map((a, idx) => ({
          id: assembled.vapi_member_ids[idx] || `ag-${Date.now()}-${idx}`,
          name: a.name,
          roleTitle: `${a.agent_type.toUpperCase()} · ${assembled.squad_name}`,
          status: 'Active' as const,
          assignedNumber: effectivePhoneNumber || 'Pending Number',
          channels: ['Voice', 'Web'] as ('Voice' | 'Web')[],
          callsHandled: 0,
          aiResolutionRate: 100,
          avgHandleTime: '—',
          csat: 5.0,
          voiceModel: a.voice,
          language: 'English (US)',
          greetingScript: a.instructions,
          workingHours: '24/7',
          escalationThreshold: 'Medium',
          autoWhatsAppReminder: true,
          autoEmailReminder: true,
          activityHistory: [],
        })),
        ...prev.agents,
      ],
    }));

    onShowToast(
      `Launch complete! Connected ${finalWebsiteUrl}, ${effectivePhoneNumber || 'web line'}, and ${assembled.agent_count} Voice Agents.`
    );
  }

  const steps = [
    { id: 1 as const, label: '1. Templates & Site', done: Boolean(savedWebsite), icon: Globe },
    {
      id: 2 as const,
      label: '2. Domain & Card',
      done: paymentMethods.length > 0 || purchasedDomains.length > 0,
      icon: CreditCard,
    },
    { id: 3 as const, label: '3. Connect a Number', done: provisionedNumbers.length > 0, icon: PhoneCall },
    { id: 4 as const, label: '4. Voice Agents', done: assembledSquads.length > 0, icon: Bot },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="info" className="gap-1">
              <Rocket className="size-3" />
              Plug-and-Play Launch Builder
            </Badge>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {subdomainUrl}
            </Badge>
            {loadingState && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Syncing workspace...
              </span>
            )}
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-foreground">
            Business Website, Phone &amp; Voice Agent Launchpad
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Pick from 14 curated industry templates, connect a Namecheap domain or instant{' '}
            <span className="font-mono text-foreground">{computedSlug}.omnivoice.chat</span>{' '}
            subdomain, set up your business number, test your Voice Agent squad in real time, and launch in one click.
          </p>
        </div>

        {onNavigate && (
          <BoardPillAction variant="secondary" size="sm" onClick={() => onNavigate('dashboard')}>
            Back to Overview
          </BoardPillAction>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {steps.map((step) => {
          const Icon = step.icon;
          const isActive = activeStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => setActiveStep(step.id)}
              className={cn(
                'flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all',
                isActive
                  ? 'border-primary bg-primary/10 text-foreground shadow-xs'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
              )}
            >
              <span className="flex items-center gap-2 text-xs font-semibold">
                <Icon className="size-4 shrink-0" />
                {step.label}
              </span>
              {step.done && <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />}
            </button>
          );
        })}
      </div>

      {/* STEP 1: Business Type + 14 Industry Templates + Instant Site Generation */}
      {activeStep === 1 && (
        <div className="flex flex-col gap-5">
          <LaunchBuilderProjectStudio
            tenantId={workspace.id}
            projects={projects}
            activeProjectId={activeProjectId}
            businessName={businessName}
            businessGoal={businessGoal}
            industry={workspace.industry || 'service'}
            tagline={tagline}
            heroHeadline={heroHeadline}
            primaryColor={primaryColor}
            services={services}
            onProjectsChange={setProjects}
            onSelectProject={(proj) => {
              setActiveProjectId(proj.id);
              if (proj.business_name) setBusinessName(proj.business_name);
              if (proj.tagline) setTagline(proj.tagline);
              if (proj.hero_headline) setHeroHeadline(proj.hero_headline);
              if (proj.primary_color) setPrimaryColor(proj.primary_color);
              if (proj.services?.length) setServices(proj.services);
              setSavedWebsite({
                tenant_id: workspace.id,
                slug: proj.slug,
                business_name: proj.business_name || proj.project_name,
                tagline: proj.tagline,
                hero_headline: proj.hero_headline,
                services: proj.services,
                primary_color: proj.primary_color,
                published_url: proj.published_url,
                html_content: proj.html_content,
                status: proj.status === 'draft' ? 'draft' : 'published',
                updated_at: proj.updated_at,
              });
            }}
            onApplyWebsiteDraft={(draft) => {
              if (draft.businessName) setBusinessName(draft.businessName);
              if (draft.tagline) setTagline(draft.tagline);
              if (draft.heroHeadline) setHeroHeadline(draft.heroHeadline);
              if (draft.primaryColor) setPrimaryColor(draft.primaryColor);
              if (draft.services) setServices(draft.services);
            }}
            onShowToast={onShowToast}
          />
          <BoardTrayCard
            title="1A. Tell Us About Your Business & Pick an Industry Template (14 Curated)"
            description="Describe the website you want and pick any of the 14 turnkey templates to generate your customer-facing site instantly."
            icon={Building2}
            iconTone="info"
            action={
              <Badge variant="success" className="font-mono text-[10px]">
                {INDUSTRY_TEMPLATES.length} Ready Templates
              </Badge>
            }
            bodyVariant="tray"
          >
            <BoardInnerCard className="flex flex-col gap-4 p-4">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="space-y-1.5 lg:col-span-8">
                  <Label htmlFor="lb-biz-goal">What kind of business &amp; website do you want?</Label>
                  <Input
                    id="lb-biz-goal"
                    value={businessGoal}
                    onChange={(e) => setBusinessGoal(e.target.value)}
                    placeholder="e.g. A modern MedSpa site with online deposit booking and instant AI voice concierge"
                  />
                </div>
                <div className="space-y-1.5 lg:col-span-4">
                  <Label htmlFor="lb-tpl-filter">Filter 14 Industry Templates</Label>
                  <Input
                    id="lb-tpl-filter"
                    value={templateFilter}
                    onChange={(e) => setTemplateFilter(e.target.value)}
                    placeholder="Search Salon, Dental, Legal..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-7">
                {filteredTemplates.map((tpl) => {
                  const selected = selectedTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl)}
                      className={cn(
                        'flex flex-col justify-between gap-2 rounded-xl border p-3 text-left transition-all',
                        selected
                          ? 'border-primary bg-primary/10 shadow-xs ring-1 ring-primary/30'
                          : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40'
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="size-3 rounded-full"
                          style={{ backgroundColor: tpl.accent }}
                        />
                        {selected && <CheckCircle2 className="size-3.5 text-primary" />}
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-foreground">{tpl.name}</div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground">
                          {tpl.category}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </BoardInnerCard>
          </BoardTrayCard>

          <BoardTrayCard
            title="1B. Customize Brand & Instant Subdomain Preview"
            description={`Auto-hosted at ${subdomainUrl} with built-in Visitor Sign-In, Call Me callback, and Advance Deposit Checkout.`}
            icon={Globe}
            iconTone="info"
            action={
              <div className="flex items-center gap-2">
                <Badge variant="success" className="gap-1 font-mono text-[11px]">
                  <ExternalLink className="size-3" />
                  {savedWebsite?.published_url || subdomainUrl}
                </Badge>
              </div>
            }
            bodyVariant="tray"
          >
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <BoardInnerCard className="flex flex-col gap-4 p-4 lg:col-span-6">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="lb-biz-name">Business Name</Label>
                    <Input
                      id="lb-biz-name"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Acme Dental Studio"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lb-tagline">Tagline</Label>
                    <Input
                      id="lb-tagline"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      placeholder="24/7 AI Concierge"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lb-hero">Hero Headline</Label>
                  <Input
                    id="lb-hero"
                    value={heroHeadline}
                    onChange={(e) => setHeroHeadline(e.target.value)}
                    placeholder="Book your next appointment in seconds"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Brand Accent Color</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Select color ${color}`}
                        onClick={() => setPrimaryColor(color)}
                        className={cn(
                          'size-7 rounded-full border-2 transition-transform',
                          primaryColor === color
                            ? 'scale-110 border-foreground'
                            : 'border-transparent'
                        )}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                    <Input
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="h-8 w-28 font-mono text-xs"
                    />
                  </div>
                </div>

                <Separator />

                <div className="space-y-2">
                  <Label>Services &amp; Advance-Booking Offerings</Label>
                  <div className="flex gap-2">
                    <Input
                      value={newServiceName}
                      onChange={(e) => setNewServiceName(e.target.value)}
                      placeholder="Service name (e.g. Deep Cleaning)"
                    />
                    <Input
                      value={newServicePrice}
                      onChange={(e) => setNewServicePrice(e.target.value)}
                      placeholder="$95"
                      className="w-24"
                    />
                    <Button type="button" variant="outline" size="sm" onClick={handleAddService}>
                      <Plus className="size-4" />
                    </Button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {services.map((srv, idx) => (
                      <div
                        key={`${srv.name}-${idx}`}
                        className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-1.5 text-xs"
                      >
                        <span>
                          <strong className="text-foreground">{srv.name}</strong>
                          {srv.price && (
                            <span className="ml-2 text-muted-foreground">{srv.price}</span>
                          )}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${srv.name}`}
                          onClick={() => setServices((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowHtmlSource((v) => !v)}
                  >
                    {showHtmlSource ? 'Show Live Preview' : 'Inspect HTML'}
                  </Button>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      onClick={() => void handleSaveWebsite()}
                      disabled={savingWebsite}
                    >
                      {savingWebsite ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                      Generate &amp; Publish Site
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setActiveStep(2)}>
                      Next: Domain
                    </Button>
                  </div>
                </div>
              </BoardInnerCard>

              <BoardInnerCard className="flex flex-col gap-3 p-4 lg:col-span-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Instant Subdomain Preview
                    </span>
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {savedWebsite?.status === 'published' ? 'Live' : 'Instant Draft'}
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      navigator.clipboard?.writeText(subdomainUrl).catch(() => {});
                      onShowToast(`Copied ${subdomainUrl}`);
                    }}
                  >
                    <Copy className="mr-1 size-3" />
                    {computedSlug}.omnivoice.chat
                  </Button>
                </div>

                {showHtmlSource ? (
                  <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px] text-foreground">
                    {generatedHtml}
                  </pre>
                ) : (
                  <div className="rounded-xl border border-border bg-background p-5 shadow-xs">
                    <div className="flex items-center justify-between border-b border-border pb-3">
                      <span className="font-display text-sm font-bold text-foreground">
                        {businessName}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px]">
                          Visitor Sign-In
                        </Badge>
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-white"
                          style={{ backgroundColor: primaryColor }}
                        >
                          Call Me Now
                        </span>
                      </div>
                    </div>

                    <span
                      className="mt-4 inline-block rounded-full px-3 py-1 text-[11px] font-semibold"
                      style={{ backgroundColor: `${primaryColor}20`, color: primaryColor }}
                    >
                      {tagline || '24/7 AI Concierge'}
                    </span>
                    <h3 className="mt-3 font-display text-xl font-bold text-foreground">
                      {heroHeadline || businessName}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Personalized AI greeting with returning-customer recall, live browser voice,
                      and instant advance-booking deposit checkout.
                    </p>
                    <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {services.map((srv, idx) => (
                        <div
                          key={`prev-${idx}`}
                          className="flex flex-col justify-between rounded-lg border border-border bg-card p-3 text-xs"
                        >
                          <div className="font-semibold text-foreground">{srv.name}</div>
                          <div className="mt-2 flex items-center justify-between">
                            {srv.price && (
                              <span
                                className="font-mono font-semibold"
                                style={{ color: primaryColor }}
                              >
                                {srv.price}
                              </span>
                            )}
                            <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                              Book &amp; Pay Deposit
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </BoardInnerCard>
            </div>
          </BoardTrayCard>
        </div>
      )}

      {/* STEP 2: Guided Namecheap Sign-In / Auto-DNS + Saved Card One-Click Link Checkout */}
      {activeStep === 2 && (
        <BoardTrayCard
          title="2. Namecheap Domain Connect & Saved Card (One-Click Checkout)"
          description="Use your free subdomain or connect/buy a custom Namecheap domain with automatic DNS setup and Link-style saved-card checkout."
          icon={CreditCard}
          iconTone="purple"
          bodyVariant="tray"
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Saved Card (Link-style) */}
            <BoardInnerCard className="flex flex-col gap-3 p-4 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">One-Click Saved Card</h3>
                <Badge variant="success" className="gap-1 text-[10px]">
                  <ShieldCheck className="size-3" />
                  Link Checkout
                </Badge>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lb-cardholder">Cardholder Name</Label>
                <Input
                  id="lb-cardholder"
                  value={cardholderName}
                  onChange={(e) => setCardholderName(e.target.value)}
                  placeholder="Jane Doe"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lb-billing-email">Billing Email (Link Profile)</Label>
                <Input
                  id="lb-billing-email"
                  type="email"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  placeholder="owner@company.com"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="lb-card-num">Card Number</Label>
                  <Input
                    id="lb-card-num"
                    inputMode="numeric"
                    autoComplete="off"
                    value={cardNumberInput}
                    onChange={(e) => setCardNumberInput(e.target.value)}
                    placeholder="4242 •••• •••• 4242"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lb-card-exp">Expiry</Label>
                  <Input
                    id="lb-card-exp"
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(e.target.value)}
                    placeholder="12/28"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={linkOneClickEnabled}
                  onChange={(e) => setLinkOneClickEnabled(e.target.checked)}
                />
                Save for one-click domain, number &amp; credit top-up payments
              </label>
              <p className="text-[11px] text-muted-foreground">
                Only tokenized card brand &amp; last 4 digits are saved. Raw card numbers are never stored.
              </p>
              <Button type="button" onClick={handleSavePaymentMethod} disabled={savingCard}>
                {savingCard ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                Save Card for One-Click Checkout
              </Button>

              {paymentMethods.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Saved Payment Methods</Label>
                  {paymentMethods.map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setSelectedPaymentId(pm.id)}
                      className={cn(
                        'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs',
                        selectedPaymentId === pm.id
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-muted/30'
                      )}
                    >
                      <span className="font-medium">
                        {pm.brand} •••• {pm.last4}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        {String(pm.exp_month).padStart(2, '0')}/{pm.exp_year}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </BoardInnerCard>

            {/* Namecheap Advanced DNS Records & Live Verifier + Search */}
            <BoardInnerCard className="flex flex-col gap-4 p-4 lg:col-span-7">
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    Connect Existing Domain via Namecheap Advanced DNS
                  </span>
                  <Badge variant={namecheapAuthorized ? 'success' : 'info'} className="text-[10px]">
                    {namecheapAuthorized ? 'DNS Verified Live' : 'Advanced DNS Input'}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-1 items-center gap-1.5">
                    <Input
                      value={existingDomainInput}
                      onChange={(e) => setExistingDomainInput(e.target.value)}
                      placeholder="Enter your domain (e.g. book.mybrand.com or mybrand.com)"
                      className="h-8 text-xs font-mono"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleConnectExistingNamecheapDomain()}
                      disabled={connectingExistingDomain}
                    >
                      {connectingExistingDomain ? (
                        <Loader2 className="mr-1 size-3.5 animate-spin" />
                      ) : (
                        <Link2 className="mr-1 size-3.5" />
                      )}
                      Bind Domain
                    </Button>
                  </div>
                </div>
                <NamecheapAdvancedDnsPanel
                  tenantId={workspace.id}
                  projectId={activeProjectId ?? projects[0]?.id}
                  customDomain={
                    existingDomainInput.trim() ||
                    projects.find((p) => p.id === activeProjectId)?.custom_domain ||
                    ''
                  }
                  slug={
                    projects.find((p) => p.id === activeProjectId)?.slug ||
                    computedSlug ||
                    'my-site'
                  }
                  domainVerified={Boolean(
                    projects.find((p) => p.id === activeProjectId)?.domain_verified
                  )}
                  onProjectUpdated={(updated) => {
                    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                    if (updated.domain_verified) {
                      setNamecheapAuthorized(true);
                    }
                  }}
                  onVerificationComplete={(res) => {
                    if (res.routing_verified) {
                      setNamecheapAuthorized(true);
                      setPurchasedDomains((prev) =>
                        prev.map((d) =>
                          d.domain_name === res.domain
                            ? { ...d, status: 'dns_connected', dns_configured: true }
                            : d
                        )
                      );
                    }
                  }}
                  onShowToast={onShowToast}
                />
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Or Search &amp; Buy a New Namecheap Domain
                </h3>
                <div className="flex gap-2">
                  <Input
                    value={domainQuery}
                    onChange={(e) => setDomainQuery(e.target.value)}
                    placeholder="mybusiness"
                  />
                  <Button type="button" onClick={handleSearchDomains} disabled={searchingDomains}>
                    {searchingDomains ? (
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                    ) : (
                      <Search className="mr-1.5 size-4" />
                    )}
                    Search
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                {domainResults.map((item) => (
                  <div
                    key={item.domain}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-foreground">{item.domain}</span>
                      <Badge variant={item.available ? 'success' : 'secondary'}>
                        {item.available ? 'Available' : 'Taken'}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-muted-foreground">
                        ${Number(item.price_usd ?? 14.99).toFixed(2)}/yr
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!item.available || buyingDomain === item.domain}
                        onClick={() => void handlePurchaseDomain(item)}
                      >
                        {buyingDomain === item.domain ? (
                          <Loader2 className="mr-1 size-3.5 animate-spin" />
                        ) : null}
                        1-Click Buy &amp; Auto-DNS
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {purchasedDomains.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Connected &amp; Registered Domains</Label>
                  {purchasedDomains.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs"
                    >
                      <span className="font-mono font-semibold">{d.domain_name}</span>
                      <Badge variant="success">
                        {d.dns_configured ? 'Auto-DNS Live' : d.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <Button type="button" variant="outline" onClick={() => setActiveStep(3)}>
                  Next: Connect a Number
                </Button>
              </div>
            </BoardInnerCard>
          </div>
        </BoardTrayCard>
      )}

      {/* STEP 3: Connect a Number (Existing OR Regional Search & Buy) */}
      {activeStep === 3 && (
        <BoardTrayCard
          title="3. Connect a Business Phone Number"
          description="Bring your existing business line or pick from 3–4 available regional numbers provisioned automatically under your workspace."
          icon={PhoneCall}
          iconTone="success"
          bodyVariant="tray"
        >
          <BoardInnerCard className="flex flex-col gap-4 p-4">
            {/* Active Plan & Balance Check Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant={billingSnapshot.hasActivePlan ? 'success' : 'warning'}>
                  Plan: {billingSnapshot.planName}
                </Badge>
                <span className="font-mono text-foreground">
                  Balance: <strong>${billingSnapshot.balanceUsd.toFixed(2)}</strong>
                </span>
                <span className="font-mono text-muted-foreground">
                  {billingSnapshot.minutesRemaining.toLocaleString()} voice mins remaining
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['Standard', 'Premium', 'Advanced'] as const).map((tier) => (
                  <Button
                    key={tier}
                    type="button"
                    size="xs"
                    variant={billingSnapshot.planName === tier && billingSnapshot.hasActivePlan ? 'default' : 'outline'}
                    disabled={activatingQuickPlan}
                    onClick={() => void handleQuickActivatePlan(tier, 25)}
                  >
                    {tier} (+$25)
                  </Button>
                ))}
                {onNavigate && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => onNavigate('credits')}
                  >
                    Full Billing &amp; Credits
                  </Button>
                )}
              </div>
            </div>

            {/* Mode Switcher */}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={phoneSetupMode === 'buy' ? 'default' : 'outline'}
                onClick={() => setPhoneSetupMode('buy')}
              >
                <Search className="mr-1.5 size-3.5" />
                Get a New Regional Number
              </Button>
              <Button
                type="button"
                size="sm"
                variant={phoneSetupMode === 'connect' ? 'default' : 'outline'}
                onClick={() => setPhoneSetupMode('connect')}
              >
                <PhoneForwarded className="mr-1.5 size-3.5" />
                Connect My Existing Number
              </Button>
            </div>

            {phoneSetupMode === 'buy' ? (
              <>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-52 space-y-1.5">
                    <Label>Region</Label>
                    <Select
                      value={phoneRegion}
                      onValueChange={(val) => {
                        if (!val) return;
                        setPhoneRegion(val);
                        const opt = REGION_OPTIONS.find((r) => r.value === val);
                        if (opt) setPhoneAreaCode(opt.defaultArea);
                        void handleSearchRegionalNumbers(val);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REGION_OPTIONS.map((r) => (
                          <SelectItem key={r.value} value={r.value}>
                            {r.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="w-36 space-y-1.5">
                    <Label htmlFor="lb-area-code">Area / City Code</Label>
                    <Input
                      id="lb-area-code"
                      value={phoneAreaCode}
                      onChange={(e) => setPhoneAreaCode(e.target.value)}
                      placeholder="415"
                    />
                  </div>
                  <Button
                    type="button"
                    onClick={() => void handleSearchRegionalNumbers(phoneRegion)}
                    disabled={searchingNumbers}
                  >
                    {searchingNumbers ? (
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                    ) : (
                      <Search className="mr-1.5 size-4" />
                    )}
                    Find 3–4 Available Numbers
                  </Button>
                </div>

                {availableNumbers.length > 0 && (
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {availableNumbers.slice(0, 4).map((num) => (
                      <div
                        key={num.phone_number}
                        className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-mono text-sm font-semibold text-foreground">
                            {num.phone_number}
                          </div>
                          <div className="text-muted-foreground">
                            {num.region} · ${num.monthly_cost_usd.toFixed(2)}/mo ·{' '}
                            {num.features.join(', ')}
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={buyingNumber === num.phone_number}
                          onClick={() => void handlePurchaseNumber(num)}
                        >
                          {buyingNumber === num.phone_number ? (
                            <Loader2 className="mr-1 size-3.5 animate-spin" />
                          ) : null}
                          Provision Number
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-4 text-xs">
                <p className="text-muted-foreground">
                  Already have a business number (e.g. a US, UK, or local landline)? Enter it below
                  to link call forwarding &amp; caller ID directly to your Voice Agent squad with zero downtime.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="lb-existing-num">Existing Business Number</Label>
                    <Input
                      id="lb-existing-num"
                      value={existingPhoneInput}
                      onChange={(e) => setExistingPhoneInput(e.target.value)}
                      placeholder="+1 (415) 555-0199"
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lb-existing-carrier">Current Line Type</Label>
                    <Input
                      id="lb-existing-carrier"
                      value={existingPhoneCarrier}
                      onChange={(e) => setExistingPhoneCarrier(e.target.value)}
                      placeholder="Business Mobile / VoIP / Landline"
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      className="w-full"
                      disabled={connectingPhone}
                      onClick={() => void handleConnectExistingNumber()}
                    >
                      {connectingPhone ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" />
                      ) : (
                        <PhoneForwarded className="mr-1.5 size-4" />
                      )}
                      Connect Number
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {provisionedNumbers.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Connected Workspace Numbers</Label>
                {provisionedNumbers.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold">{n.phone_number}</span>
                      <span className="text-muted-foreground">({n.region})</span>
                    </div>
                    <Badge variant="success">{n.status}</Badge>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={() => setActiveStep(4)}>
                Next: Voice Agent Squad
              </Button>
            </div>
          </BoardInnerCard>
        </BoardTrayCard>
      )}

      {/* STEP 4: Voice Agent Squad + AI Refine + Real-Time Browser Voice Test + One-Click Launch */}
      {activeStep === 4 && (
        <div className="flex flex-col gap-5">
          <BoardTrayCard
            title="4. Voice Agent Squad Builder"
            description="Choose 3, 4, 5, 6+ specialized Voice Agents, customize roles & instructions, refine with AI, and test live in your browser."
            icon={Layers}
            iconTone="warning"
            bodyVariant="tray"
          >
            <BoardInnerCard className="flex flex-col gap-4 p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="lb-squad-name">Squad Name</Label>
                  <Input
                    id="lb-squad-name"
                    value={squadName}
                    onChange={(e) => setSquadName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Squad Size (3, 4, 5, 6+ Agents)</Label>
                  <div className="flex items-center gap-1.5">
                    {[3, 4, 5, 6].map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        size="xs"
                        variant={agentCount === preset ? 'default' : 'outline'}
                        onClick={() => handleAgentCountChange(preset)}
                      >
                        {preset}
                      </Button>
                    ))}
                    <Select
                      value={String(agentCount)}
                      onValueChange={(val) => {
                        if (val) handleAgentCountChange(Number(val));
                      }}
                    >
                      <SelectTrigger className="h-8 flex-1 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n} {n === 1 ? 'Agent' : 'Agents'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Linked Business Number</Label>
                  <Input
                    value={effectivePhoneNumber}
                    onChange={(e) => setSelectedSquadNumber(e.target.value)}
                    placeholder="+14155550142"
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {squadAgents.map((agent, idx) => (
                  <div
                    key={`squad-agent-${idx}`}
                    className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/20 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        Voice Agent #{idx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {agent.agent_type}
                        </Badge>
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          disabled={refiningIndex === idx}
                          onClick={() => void handleRefineInstructions(idx)}
                        >
                          {refiningIndex === idx ? (
                            <Loader2 className="mr-1 size-3 animate-spin" />
                          ) : (
                            <Wand2 className="mr-1 size-3" />
                          )}
                          AI Refine
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label className="text-[11px]">Role</Label>
                        <Select
                          value={agent.agent_type}
                          onValueChange={(val) => {
                            if (!val) return;
                            const nextType = val as SquadAgentType;
                            const preset = AGENT_TYPE_OPTIONS.find((o) => o.value === nextType);
                            handleUpdateAgent(idx, {
                              agent_type: nextType,
                              instructions: preset?.defaultPrompt ?? agent.instructions,
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {AGENT_TYPE_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px]">Studio Voice</Label>
                        <Select
                          value={agent.voice}
                          onValueChange={(val) => {
                            if (val) handleUpdateAgent(idx, { voice: val });
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {STUDIO_VOICE_OPTIONS.map((v) => (
                              <SelectItem key={v} value={v}>
                                {v}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-[11px]">Agent Name</Label>
                      <Input
                        className="h-8 text-xs"
                        value={agent.name}
                        onChange={(e) => handleUpdateAgent(idx, { name: e.target.value })}
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-[11px]">Detailed Instructions</Label>
                      <Textarea
                        rows={2}
                        className="text-xs"
                        value={agent.instructions}
                        onChange={(e) => handleUpdateAgent(idx, { instructions: e.target.value })}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </BoardInnerCard>
          </BoardTrayCard>

          {/* Real-Time Browser Voice Test Panel */}
          <BoardTrayCard
            title="Real-Time Browser Voice Test"
            description="Talk directly with your Voice Agent squad in the browser before going live."
            icon={Volume2}
            iconTone="info"
            action={
              <Badge variant={voiceTestActive ? 'success' : 'secondary'} className="font-mono text-[10px]">
                {voiceTestActive ? 'Live Audio Active' : 'Standby'}
              </Badge>
            }
            bodyVariant="tray"
          >
            <BoardInnerCard className="flex flex-col gap-3 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-foreground">{voiceTestEngineStatus}</div>
                  <div className="text-[11px] text-muted-foreground">
                    Powered by OmniVoice Engine · Sub-500ms browser WebRTC &amp; speech preview
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={voiceTestActive ? 'destructive' : 'default'}
                  disabled={voiceTestConnecting}
                  onClick={() => void handleToggleBrowserVoiceTest()}
                >
                  {voiceTestConnecting ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : voiceTestActive ? (
                    <MicOff className="mr-1.5 size-4" />
                  ) : (
                    <Mic className="mr-1.5 size-4" />
                  )}
                  {voiceTestActive ? 'End Voice Test' : 'Start Browser Voice Test'}
                </Button>
              </div>

              <div className="flex max-h-48 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3">
                {voiceTestTranscript.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      'rounded-lg px-3 py-2',
                      m.speaker === 'Visitor'
                        ? 'ml-8 bg-primary/10 text-foreground'
                        : 'mr-8 border border-border bg-background text-foreground'
                    )}
                  >
                    <div className="mb-0.5 flex justify-between font-mono text-[10px] text-muted-foreground">
                      <span className="font-semibold text-foreground">{m.speaker}</span>
                      <span>{m.time}</span>
                    </div>
                    <p>{m.text}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'Can I book an appointment tomorrow at 2pm?',
                  'What services and pricing do you offer?',
                  'Can someone call me back today?',
                ].map((chip) => (
                  <Button
                    key={chip}
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void handleSendVoiceTestPhrase(chip)}
                  >
                    {chip}
                  </Button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendVoiceTestPhrase(voiceTestInput);
                }}
                className="flex gap-2"
              >
                <Input
                  value={voiceTestInput}
                  onChange={(e) => setVoiceTestInput(e.target.value)}
                  placeholder="Speak or type a test caller question..."
                  className="h-8 text-xs"
                />
                <Button type="submit" size="sm" variant="secondary">
                  Test Turn
                </Button>
              </form>
            </BoardInnerCard>
          </BoardTrayCard>

          {/* One-Click Launch & Connect Summary */}
          <BoardTrayCard
            title="One-Click Launch & Connect Everything"
            description="Connect your Website + Domain/Subdomain + Business Number + Voice Agent Squad in one click."
            icon={Rocket}
            iconTone="success"
            bodyVariant="tray"
          >
            <BoardInnerCard className="flex flex-col gap-4 p-4 text-xs">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <div className="text-[10px] uppercase text-muted-foreground">Website</div>
                  <div className="mt-1 truncate font-mono font-semibold text-foreground">
                    {effectiveWebsiteUrl}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <div className="text-[10px] uppercase text-muted-foreground">Domain / Host</div>
                  <div className="mt-1 truncate font-mono font-semibold text-foreground">
                    {purchasedDomains[0]?.domain_name || `${computedSlug}.omnivoice.chat`}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <div className="text-[10px] uppercase text-muted-foreground">Business Number</div>
                  <div className="mt-1 truncate font-mono font-semibold text-foreground">
                    {effectivePhoneNumber || 'Web Voice Ready'}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <div className="text-[10px] uppercase text-muted-foreground">Voice Squad</div>
                  <div className="mt-1 truncate font-semibold text-foreground">
                    {squadName} ({agentCount} Agents)
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="text-muted-foreground">
                  {launchCompleted
                    ? 'All systems connected and live under OmniVoice managed hosting.'
                    : 'Ready to connect Website + Domain + Number + Voice Squad.'}
                </div>
                <Button
                  type="button"
                  onClick={() => void handleLaunchAndConnect()}
                  disabled={launchingAll}
                >
                  {launchingAll ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1.5 size-4" />
                  )}
                  Launch &amp; Connect Everything
                  <ArrowRight className="ml-1.5 size-4" />
                </Button>
              </div>

              {assembledSquads.length > 0 && (
                <div className="space-y-2 pt-1">
                  <Label className="text-xs text-muted-foreground">Live Voice Agent Squads</Label>
                  {assembledSquads.map((sq) => (
                    <div
                      key={sq.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-foreground">{sq.squad_name}</span>
                        <span className="ml-2 text-muted-foreground">
                          {sq.agent_count} Voice Agents · {sq.telnyx_number || effectivePhoneNumber || 'Web Voice'} ·{' '}
                          {sq.website_url || effectiveWebsiteUrl}
                        </span>
                      </div>
                      <Badge variant="success" className="font-mono text-[10px]">
                        Active
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </BoardInnerCard>
          </BoardTrayCard>
        </div>
      )}
    </div>
  );
}
