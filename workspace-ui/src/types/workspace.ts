export type WorkspaceRole = 'FOUNDER' | 'Owner' | 'Admin' | 'Manager' | 'Member';

export interface ClerkUserProfile {
  userId?: string;
  email: string;
  phoneNumber?: string;
  firstName: string;
  lastName: string;
  referenceCode?: string;
  signedInAt?: string;
}

export type WorkspaceSection =
  | 'dashboard'
  | 'owner'
  | 'manager'
  | 'admin'
  | 'member'
  | 'founder'
  | 'launch-builder'
  | 'agents'
  | 'numbers'
  | 'call-logs'
  | 'conversations'
  | 'crm'
  | 'feedback'
  | 'customer-care'
  | 'customer-portal'
  | 'analytics'
  | 'team'
  | 'marketing'
  | 'jira-kanban'
  | 'collaboration'
  | 'exec-assistant'
  | 'ai-assistant'
  | 'connections'
  | 'agent-brain'
  | 'enterprise-suite'
  | 'api-keys'
  | 'billing'
  | 'credits'
  | 'support'
  | 'settings';

export type AgentStatus = 'Active' | 'Paused' | 'Inactive';

export type CallStatus = 'Answered' | 'Missed' | 'Escalated';

export type CallOutcome =
  | 'Appointment Booked'
  | 'Rescheduled'
  | 'Info Provided'
  | 'Transferred'
  | 'Voicemail';

export type Sentiment = 'Positive' | 'Neutral' | 'Negative';

export interface VapiSquadHandoffDestination {
  target_field: string;
  assistant_name: string;
  transfer_message: string;
  condition: string;
}

export interface VapiSquadConfig {
  squad_name?: string;
  squad_role?: string;
  voice_provider?: string;
  voice_id?: string;
  voice_model?: string;
  llm_provider?: string;
  llm_model?: string;
  transcriber_provider?: string;
  transcriber_model?: string;
  first_message_mode?: string;
  barge_in_enabled?: boolean;
  background_denoising?: boolean;
  recording_enabled?: boolean;
  max_duration_seconds?: number;
  silence_timeout_seconds?: number;
  latency_target_ms?: number;
  handoff_targets?: string[];
  handoff_destinations?: VapiSquadHandoffDestination[];
  tools?: string[];
  vapi_member_payload?: Record<string, unknown>;
}

export interface AgentMarketplaceMeta {
  slug?: string;
  field?: string;
  field_label?: string;
  tagline?: string;
  price_monthly_usd?: number;
  setup_fee_usd?: number;
  tier?: string;
  badge?: string;
  is_listed_for_sale?: boolean;
  capabilities?: string[];
}

export interface MarketplaceAgentTemplate {
  slug: string;
  name: string;
  field: string;
  field_label: string;
  agent_type: string;
  role_title: string;
  tagline: string;
  description: string;
  price_monthly_usd: number;
  setup_fee_usd: number;
  tier: string;
  badge: string;
  is_listed_for_sale: boolean;
  channels: ('Voice' | 'WhatsApp' | 'Instagram' | 'Messenger' | 'Web')[];
  voice_model: string;
  language: string;
  working_hours: string;
  escalation_threshold: string;
  greeting_script: string;
  instructions: string;
  capabilities: string[];
  target_metrics: {
    ai_resolution_rate: number;
    csat: number;
    avg_handle_time: string;
    latency_ms: number;
  };
  vapi_squad_config: VapiSquadConfig;
  is_deployed?: boolean;
  deployed_agent_id?: string | null;
}

export interface AgentMarketplaceCatalogResponse {
  catalog: MarketplaceAgentTemplate[];
  total_templates: number;
  filtered_count: number;
  installed_count: number;
  total_catalog_monthly_usd: number;
  fields: { id: string; label: string }[];
}

export interface AIAgent {
  id: string;
  name: string;
  roleTitle: string;
  agentType?: string;
  status: AgentStatus;
  assignedNumber: string;
  channels: ('Voice' | 'WhatsApp' | 'Instagram' | 'Messenger' | 'Web')[];
  callsHandled: number;
  aiResolutionRate: number;
  avgHandleTime: string;
  csat: number;
  voiceModel: string;
  language: string;
  greetingScript: string;
  instructions?: string;
  workingHours: string;
  escalationThreshold: string;
  autoWhatsAppReminder: boolean;
  autoEmailReminder: boolean;
  vapiSquadConfig?: VapiSquadConfig;
  marketplaceMeta?: AgentMarketplaceMeta;
  activityHistory: {
    id: string;
    timestamp: string;
    action: string;
    detail: string;
  }[];
}

export interface PhoneNumberRecord {
  id: string;
  number: string;
  country: string;
  region: string;
  status: 'Active' | 'Paused';
  assignedAgentId: string | null;
  assignedAgentName: string;
  type: 'Local' | 'Toll-Free';
  monthlyVolume: number;
  provisionedAt: string;
  isPrimary?: boolean;
}

export interface NumberAssignmentEvent {
  id: string;
  number: string;
  event: string;
  agentName: string;
  timestamp: string;
}

export interface TranscriptLine {
  id: string;
  speaker: 'Caller' | 'AI Agent';
  time: string;
  text: string;
}

export interface CallLogInsights {
  leadPotential?: 'High' | 'Medium' | 'Low' | string;
  positiveSignals?: string[];
  customerReport?: string;
  sentimentScore?: number;
}

export interface CallLogRecord {
  id: string;
  callerName: string;
  phoneNumber: string;
  customerId: string;
  dateTime: string;
  timestampMs: number;
  durationSec: number;
  durationLabel: string;
  status: CallStatus;
  agentId: string;
  agentName: string;
  assignedAgent?: string;
  assignedTeammate?: string;
  appointmentTime?: string;
  appointmentEndTime?: string;
  appointmentStatus?: string;
  serviceName?: string;
  outcome: CallOutcome;
  sentiment: Sentiment;
  summary: string;
  recordingUrl?: string;
  insights?: CallLogInsights;
  transcript: TranscriptLine[];
  timeline: { time: string; label: string }[];
}

export interface OmnichannelThread {
  id: string;
  customerName: string;
  customerId: string;
  channel: 'WhatsApp' | 'Instagram' | 'Messenger' | 'Web';
  handle: string;
  agentName: string;
  status: 'AI Handling' | 'Booked' | 'Needs Human';
  lastUpdated: string;
  unread: boolean;
  messages: {
    id: string;
    sender: 'Customer' | 'AI Agent' | 'Team';
    time: string;
    text: string;
  }[];
}

export interface CrmCustomer {
  id: string;
  name: string;
  phone: string;
  email: string;
  companyOrSegment: string;
  status: 'Active' | 'VIP' | 'Lead' | 'Inactive';
  tags: string[];
  lastInteraction: string;
  totalInteractions: number;
  notes: { id: string; date: string; author: string; text: string }[];
  activities: { id: string; date: string; type: string; summary: string }[];
}

export interface FeedbackRecord {
  id: string;
  customerName: string;
  customerId: string;
  callId: string;
  agentName: string;
  channel: 'Voice' | 'WhatsApp' | 'Instagram' | 'Web';
  sentiment: Sentiment;
  engagementStatus?: 'Active' | 'Inactive';
  temperature?: 'Hot' | 'Warm' | 'Cold';
  rating: number;
  qualityScore: number;
  date: string;
  comment: string;
  aiCallSummary: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  status: 'Active' | 'Pending';
  lastActive: string;
  department: string;
  invite_url?: string | null;
  email_channel?: string;
  clerk_invited?: boolean;
  invited_by?: string;
  clerk_org_id?: string | null;
  accepted_at?: string | null;
  is_platform_founder?: boolean;
  exclude_from_count?: boolean;
}

export interface ApiKeyItem {
  id: string;
  label: string;
  maskedKey: string;
  prefix: string;
  createdAt: string;
  lastUsed: string;
  status: 'Active' | 'Revoked';
  requests30d: number;
}

export interface BillingInvoice {
  id: string;
  date: string;
  amount: string;
  plan: string;
  status: 'Paid' | 'Pending';
}

export interface SocialPost {
  id: string;
  title: string;
  content: string;
  platforms: ('Instagram' | 'Facebook' | 'LinkedIn' | 'X')[];
  status: 'Scheduled' | 'Draft' | 'Published';
  scheduledFor: string;
  campaign: string;
  estimatedReach: number;
}

export interface EmailCampaign {
  id: string;
  name: string;
  subject: string;
  template: string;
  segment: string;
  recipientCount: number;
  status: 'Active' | 'Scheduled' | 'Completed' | 'Draft';
  scheduledDate: string;
  openRate: number;
  clickRate: number;
  bookedReplies: number;
}

export interface WorkspaceTenant {
  id: string;
  name: string;
  assignedRole?: WorkspaceRole;
  industry: string;
  planName: string;
  planPrice: string;
  planTier?: 'free' | 'standard' | 'advanced' | 'premium';
  subscriptionStatus: 'Free' | 'Active' | 'Trial';
  trialExpiresAt?: string;
  trialRemainingSeconds?: number;
  trialExpired?: boolean;
  referenceCode?: string;
  requestedTier?: 'standard' | 'advanced' | 'premium' | '';
  hasPaymentMethod?: boolean;
  country: string;
  timezone: string;
  businessEmail: string;
  contactPhone: string;
  companyBio: string;
  apiUsageCount: number;
  apiUsageLimit: number;
  voiceMinutesUsed: number;
  voiceMinutesLimit: number;
  agents: AIAgent[];
  phoneNumbers: PhoneNumberRecord[];
  numberHistory: NumberAssignmentEvent[];
  callLogs: CallLogRecord[];
  conversations: OmnichannelThread[];
  customers: CrmCustomer[];
  feedback: FeedbackRecord[];
  team: TeamMember[];
  teamActivity: { id: string; timestamp: string; actor: string; action: string }[];
  apiKeys: ApiKeyItem[];
  invoices: BillingInvoice[];
  activeSessions: { id: string; device: string; location: string; lastSeen: string; current?: boolean }[];
  socialPosts: SocialPost[];
  emailCampaigns: EmailCampaign[];
  marketingTimeline: { id: string; date: string; channel: string; event: string }[];
}

export type SquadAgentType =
  | 'receptionist'
  | 'booking'
  | 'support'
  | 'sales'
  | 'triage'
  | 'custom';

export interface ProvisioningWebsiteService {
  name: string;
  price?: string;
  description?: string;
}

export interface ProvisioningWebsite {
  tenant_id: string;
  slug: string;
  business_name: string;
  tagline: string;
  hero_headline: string;
  services: ProvisioningWebsiteService[];
  primary_color: string;
  published_url: string;
  html_content?: string;
  status: 'draft' | 'published';
  updated_at: string;
}

export interface ProvisioningPaymentMethod {
  id: string;
  tenant_id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  billing_email: string;
  cardholder_name: string;
  is_default: boolean;
  created_at: string;
}

export interface DomainSearchResult {
  domain: string;
  available: boolean;
  price_usd: number;
  registrar: string;
  tld: string;
}

export interface ProvisioningDomainOrder {
  id: string;
  tenant_id: string;
  domain_name: string;
  registrar: string;
  price_usd: number;
  payment_method_id: string;
  status: string;
  dns_configured: boolean;
  created_at: string;
}

export interface TelnyxAvailableNumber {
  phone_number: string;
  country: string;
  area_code: string;
  region?: string;
  monthly_cost_usd: number;
  features: string[];
}

export interface ProvisioningTelnyxNumber {
  id: string;
  tenant_id: string;
  phone_number: string;
  telnyx_number_id: string;
  country: string;
  area_code: string;
  monthly_cost_usd: number;
  status: string;
  created_at: string;
}

export interface SquadAgentDraft {
  name: string;
  agent_type: SquadAgentType;
  voice: string;
  instructions: string;
}

export interface ProvisioningVoiceSquad {
  id: string;
  tenant_id: string;
  squad_name: string;
  agent_count: number;
  agents: SquadAgentDraft[];
  telnyx_number: string;
  website_url: string;
  vapi_squad_id: string;
  vapi_member_ids: string[];
  status: string;
  created_at: string;
}

export type AvailablePhoneNumber = TelnyxAvailableNumber;
export type ProvisioningPhoneNumber = ProvisioningTelnyxNumber;

export interface ProvisioningState {
  website: ProvisioningWebsite | null;
  projects?: WorkspaceProject[];
  payment_methods: ProvisioningPaymentMethod[];
  domains: ProvisioningDomainOrder[];
  telnyx_numbers: ProvisioningTelnyxNumber[];
  voice_squads: ProvisioningVoiceSquad[];
}

export type ProjectAiProvider = 'claude' | 'codex' | 'antigravity' | 'gemini';

export interface ProjectDnsRecord {
  type: string;
  host: string;
  fqdn?: string;
  value: string;
  ttl?: string;
  status?: 'verified' | 'mismatch' | 'missing' | 'error' | 'unchecked';
  observed_values?: string[];
  message?: string;
}

export interface ProjectDnsVerificationResult {
  status: string;
  domain: string;
  verified: boolean;
  routing_verified: boolean;
  txt_verified: boolean;
  all_verified: boolean;
  records: ProjectDnsRecord[];
  checked_at: string;
  project?: WorkspaceProject;
  synced_count?: number;
  preserved_count?: number;
}

export interface WorkspaceProject {
  id: string;
  tenant_id: string;
  project_name: string;
  slug: string;
  source_type: 'template' | 'github';
  github_repo_url: string;
  github_branch: string;
  framework: string;
  root_directory: string;
  build_command: string;
  domain_mode: 'subdomain' | 'custom';
  custom_domain: string;
  domain_verified: boolean;
  dns_target: string;
  dns_records: ProjectDnsRecord[];
  subdomain_url: string;
  live_url: string;
  published_url: string;
  ai_provider: ProjectAiProvider;
  business_name: string;
  tagline: string;
  hero_headline: string;
  primary_color: string;
  services: ProvisioningWebsiteService[];
  html_content?: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface WebsiteAiSuggestion {
  ai_provider: ProjectAiProvider;
  provider_label: string;
  connected_providers: Record<
    ProjectAiProvider,
    { connected: boolean; status: string; account_email: string }
  >;
  brain_context_used: {
    documents: number;
    memories: number;
    snippets: string[];
  };
  suggested_slug: string;
  subdomain_url: string;
  subdomain_available: boolean;
  suggested_headline: string;
  suggested_tagline: string;
  suggested_primary_color: string;
  suggested_services: ProvisioningWebsiteService[];
  ai_recommendations: string[];
}
