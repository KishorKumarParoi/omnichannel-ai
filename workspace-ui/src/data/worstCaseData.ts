import { INITIAL_WORKSPACES } from './workspaceData';
import {
  CallLogRecord,
  CrmCustomer,
  FeedbackRecord,
  OmnichannelThread,
  WorkspaceTenant,
} from '../types/workspace';

export type DataFixtureMode = 'demo' | 'worst' | 'empty' | 'one' | 'huge';

const LONG_TRANSCRIPT_TEXT =
  'Thank you for calling Northwind Enterprise Medical & Surgical Aesthetics Holdings International. ' +
  'We received your inquiry regarding the multi-session laser resurfacing consultation, pre-op lab clearance, ' +
  'and insurance pre-authorization for both Downtown Manhattan and Brooklyn Heights clinics. ' +
  'Please review the full intake packet at https://example.com/workspaces/northwind/patients/intake-forms/9f8e7d6c5b4a?tab=consent&filter=pending-signature&locale=en-US ' +
  'or email bartholomew.fitzgerald@northwind-industries-holdings.example.com before Thursday 4:15 PM EST.';

const BENGALI_MESSAGE =
  'নমস্কার! আমি আগামী বৃহস্পতিবার বিকাল ৪:১৫ টায় ডাঃ তানভীর আহমেদ চৌধুরীর সাথে অ্যাপয়েন্টমেন্ট বুক করতে চাই। ' +
  'অনুগ্রহ করে হোয়াটসঅ্যাপ এবং ইমেইলে রিমাইন্ডার পাঠাবেন। ধন্যবাদ! 🙏';

const WORST_CUSTOMERS: CrmCustomer[] = [
  {
    id: 'wc-cust-1',
    name: 'Aleksandra Wiśniewska-Kowalczyk',
    phone: '+1 (212) 555-0199',
    email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    companyOrSegment: 'Senior Product Design Engineer, Platform Infrastructure & Enterprise VIP',
    status: 'VIP',
    tags: [
      'enterprise-onboarding',
      'customer-feedback-from-enterprise-onboarding',
      'q4-vip',
      'needs-review',
      'whatsapp-opt-in',
      'bilingual-bn-en',
      'laser-consult',
      'priority-slot',
      'insurance-verified',
      'morning-preference',
      'multi-location',
      'legal-approved',
    ],
    lastInteraction: '2026-11-26',
    totalInteractions: 14892,
    notes: [
      {
        id: 'wn-1',
        date: 'Just now',
        author: 'Christopher Alexander Montgomery III',
        text: 'Confirmed patient prefers written follow-ups via https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved and <script>alert(1)</script> should render literally as plain text without HTML interpretation. ' +
          'Additional context: '.repeat(12) +
          'Long-form intake note preserved for stress testing card wrapping and line clamping.',
      },
    ],
    activities: [
      {
        id: 'wa-1',
        date: 'Just now',
        type: 'Call',
        summary: 'Completed 18m intake call with Aleksandra Wiśniewska-Kowalczyk regarding multi-clinic scheduling.',
      },
    ],
  },
  {
    id: 'wc-cust-2',
    name: 'ডাঃ তানভীর আহমেদ চৌধুরী (Dr. Tanvir)',
    phone: '+880 1711-000999',
    email: 'first.last+billing-notifications@example.com',
    companyOrSegment: 'Dhaka & NYC Cross-Border Referral Partner',
    status: 'Active',
    tags: ['bengali-support', 'referral-partner', 'vip'],
    lastInteraction: '12 days ago',
    totalInteractions: 1,
    notes: [],
    activities: [
      {
        id: 'wa-2',
        date: '12 days ago',
        type: 'WhatsApp',
        summary: BENGALI_MESSAGE,
      },
    ],
  },
  {
    id: 'wc-cust-3',
    name: 'Christopher Alexander Montgomery III',
    phone: '+44 20 7946 0921',
    email: 'ops@sub.department.region.example.test',
    companyOrSegment: 'Paramètres de confidentialité et de sécurité',
    status: 'Lead',
    tags: ['Benachrichtigungseinstellungen'],
    lastInteraction: 'Nov 25, 2026',
    totalInteractions: 0,
    notes: [],
    activities: [],
  },
  {
    id: 'wc-cust-4',
    name: 'نور الهدى عبد الرحمن',
    phone: '+1 (415) 555-0102',
    email: 'a@b.test',
    companyOrSegment: '',
    status: 'Inactive',
    tags: [],
    lastInteraction: '11 months ago',
    totalInteractions: 42,
    notes: [],
    activities: [],
  },
  {
    id: 'wc-cust-5',
    name: '👩🏽‍💻 Priya',
    phone: '+1 (646) 555-0144',
    email: 'priya.sharma@example.org',
    companyOrSegment: 'Đặng Thị Ngọc Hân — Aesthetics',
    status: 'Active',
    tags: ['emoji-name', 'diacritics'],
    lastInteraction: 'Yesterday',
    totalInteractions: 1284,
    notes: [],
    activities: [],
  },
  {
    id: 'wc-cust-6',
    name: 'J',
    phone: '+1 (212) 555-0101',
    email: 'j@example.com',
    companyOrSegment: 'Single-letter name check',
    status: 'Lead',
    tags: ['edge-case'],
    lastInteraction: 'Today',
    totalInteractions: 1,
    notes: [],
    activities: [],
  },
];

const WORST_CALL_LOGS: CallLogRecord[] = [
  {
    id: 'wc-call-1',
    callerName: 'Aleksandra Wiśniewska-Kowalczyk',
    phoneNumber: '+1 (212) 555-0199',
    customerId: 'wc-cust-1',
    dateTime: '2026-11-26 14:32',
    timestampMs: Date.now(),
    durationSec: 4620,
    durationLabel: '77m 00s',
    status: 'Escalated',
    agentId: 'wc-ag-1',
    agentName: 'Aria — Senior Enterprise Concierge & Multilingual Intake Desk',
    outcome: 'Appointment Booked',
    sentiment: 'Positive',
    summary:
      'Long-running consultation call covering Q3 Board Deck — FINAL (revised) v12 [approved by legal].pdf, insurance pre-authorization, and https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved.',
    transcript: [
      {
        id: 'wt-1',
        speaker: 'AI Agent',
        time: '00:00',
        text: LONG_TRANSCRIPT_TEXT,
      },
      {
        id: 'wt-2',
        speaker: 'Caller',
        time: '00:42',
        text: BENGALI_MESSAGE,
      },
      {
        id: 'wt-3',
        speaker: 'AI Agent',
        time: '01:15',
        text: 'Confirmed! Your literal reference code is <script>alert(1)</script> &amp; **priority** — please keep bartholomew.fitzgerald@northwind-industries-holdings.example.com on file.',
      },
    ],
    timeline: [
      { time: '00:00', label: 'Inbound SIP call answered in 180ms' },
      { time: '00:42', label: 'Detected bilingual Bengali + English inquiry' },
      { time: '01:15', label: 'Booked slot & dispatched WhatsApp + Email reminders' },
    ],
  },
  {
    id: 'wc-call-2',
    callerName: 'نور الهدى عبد الرحمن',
    phoneNumber: '+1 (415) 555-0102',
    customerId: 'wc-cust-4',
    dateTime: '2026-11-25 09:10',
    timestampMs: Date.now() - 86400000,
    durationSec: 45,
    durationLabel: '0m 45s',
    status: 'Missed',
    agentId: 'wc-ag-1',
    agentName: 'Aria — Senior Enterprise Concierge & Multilingual Intake Desk',
    outcome: 'Voicemail',
    sentiment: 'Negative',
    summary: 'Caller hung up during carrier transfer; voicemail fallback queued.',
    transcript: [],
    timeline: [{ time: '00:00', label: 'Inbound call missed; voicemail created' }],
  },
];

const WORST_CONVERSATIONS: OmnichannelThread[] = [
  {
    id: 'wc-conv-1',
    customerName: 'Aleksandra Wiśniewska-Kowalczyk',
    customerId: 'wc-cust-1',
    channel: 'WhatsApp',
    handle: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    agentName: 'Aria — Senior Enterprise Concierge & Multilingual Intake Desk',
    status: 'Needs Human',
    lastUpdated: 'Just now',
    unread: true,
    messages: [
      {
        id: 'wcm-1',
        sender: 'Customer',
        time: '14:20',
        text: 'Hi! Please check https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved&token=9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f for my intake.',
      },
      {
        id: 'wcm-2',
        sender: 'Customer',
        time: '14:21',
        text: BENGALI_MESSAGE,
      },
      {
        id: 'wcm-3',
        sender: 'AI Agent',
        time: '14:22',
        text: 'অবশ্যই! আপনার বুকিং কনফার্ম করা হয়েছে। Reference: Q3_Board_Deck_FINAL_revised_v12_approved_by_legal_9f8e7d6c5b4a.pdf',
      },
      {
        id: 'wcm-4',
        sender: 'Team',
        time: '14:24',
        text: 'نور الهدى عبد الرحمن — RTL directionality check & literal <script>alert(1)</script> safety check.',
      },
    ],
  },
  {
    id: 'wc-conv-2',
    customerName: '👩🏽‍💻 Priya',
    customerId: 'wc-cust-5',
    channel: 'Instagram',
    handle: '@thisisaverylongusernamethatisallowed',
    agentName: 'Nova',
    status: 'Booked',
    lastUpdated: '12d ago',
    unread: false,
    messages: [
      {
        id: 'wcm-5',
        sender: 'Customer',
        time: 'Yesterday',
        text: 'Đặng Thị Ngọc Hân — checking if diacritics clip at the top or bottom.',
      },
    ],
  },
];

const WORST_FEEDBACK: FeedbackRecord[] = [
  {
    id: 'wc-fb-1',
    customerName: 'Aleksandra Wiśniewska-Kowalczyk',
    customerId: 'wc-cust-1',
    callId: 'wc-call-1',
    agentName: 'Aria — Senior Enterprise Concierge & Multilingual Intake Desk',
    channel: 'Voice',
    sentiment: 'Positive',
    rating: 4.5,
    qualityScore: 98,
    date: 'Nov 26, 2026',
    comment: BENGALI_MESSAGE + ' Everything worked smoothly even with a very long email address!',
    aiCallSummary: 'Multilingual consultation booked without escalation.',
  },
  {
    id: 'wc-fb-2',
    customerName: 'J',
    customerId: 'wc-cust-6',
    callId: 'wc-call-2',
    agentName: 'Aria',
    channel: 'Web',
    sentiment: 'Negative',
    rating: 1,
    qualityScore: 42,
    date: 'Nov 25, 2026',
    comment: 'Literal escaping check: <script>alert(1)</script> &amp; **markdown**.',
    aiCallSummary: 'Short single-character caller name & negative rating check.',
  },
];

function buildHugeCustomers(base: CrmCustomer[], count: number): CrmCustomer[] {
  const statuses: CrmCustomer['status'][] = ['VIP', 'Active', 'Lead', 'Inactive'];
  return Array.from({ length: count }, (_, idx) => {
    const template = base[idx % base.length];
    return {
      ...template,
      id: `huge-cust-${idx + 1}`,
      name:
        idx === 0
          ? 'Aleksandra Wiśniewska-Kowalczyk'
          : idx === 1
          ? 'ডাঃ তানভীর আহমেদ চৌধুরী'
          : `${template.name} #${idx + 1}`,
      email:
        idx === 0
          ? 'bartholomew.fitzgerald@northwind-industries-holdings.example.com'
          : `contact.${idx + 1}@example.com`,
      status: statuses[idx % statuses.length],
      totalInteractions: (idx + 1) * 17,
    };
  });
}

function buildHugeCallLogs(base: CallLogRecord[], count: number): CallLogRecord[] {
  const statuses: CallLogRecord['status'][] = ['Answered', 'Escalated', 'Missed'];
  return Array.from({ length: count }, (_, idx) => {
    const template = base[idx % base.length];
    return {
      ...template,
      id: `huge-call-${idx + 1}`,
      callerName:
        idx === 0
          ? 'Christopher Alexander Montgomery III'
          : `${template.callerName} #${idx + 1}`,
      status: statuses[idx % statuses.length],
      timestampMs: Date.now() - idx * 3600_000,
    };
  });
}

export function getWorkspacesForMode(mode: DataFixtureMode): WorkspaceTenant[] {
  if (mode === 'demo') {
    return INITIAL_WORKSPACES;
  }

  const base = INITIAL_WORKSPACES[0];

  if (mode === 'empty') {
    return [
      {
        ...base,
        name: 'Empty Practice Workspace',
        apiUsageCount: 0,
        voiceMinutesUsed: 0,
        agents: [],
        phoneNumbers: [],
        numberHistory: [],
        callLogs: [],
        conversations: [],
        customers: [],
        feedback: [],
        team: [],
        teamActivity: [],
        apiKeys: [],
        invoices: [],
        activeSessions: [],
        socialPosts: [],
        emailCampaigns: [],
        marketingTimeline: [],
      },
    ];
  }

  if (mode === 'one') {
    return [
      {
        ...base,
        name: 'Single Record Clinic',
        apiUsageCount: 1,
        voiceMinutesUsed: 1,
        agents: base.agents.slice(0, 1).map((a) => ({ ...a, callsHandled: 1 })),
        phoneNumbers: base.phoneNumbers.slice(0, 1).map((p) => ({ ...p, monthlyVolume: 1 })),
        numberHistory: base.numberHistory.slice(0, 1),
        callLogs: base.callLogs.slice(0, 1),
        conversations: base.conversations.slice(0, 1),
        customers: base.customers.slice(0, 1).map((c) => ({ ...c, totalInteractions: 1 })),
        feedback: base.feedback.slice(0, 1),
        team: base.team.slice(0, 1),
        teamActivity: base.teamActivity.slice(0, 1),
        apiKeys: base.apiKeys.slice(0, 1).map((k) => ({ ...k, requests30d: 1 })),
        invoices: base.invoices.slice(0, 1),
        activeSessions: base.activeSessions.slice(0, 1),
        socialPosts: base.socialPosts.slice(0, 1),
        emailCampaigns: base.emailCampaigns.slice(0, 1).map((c) => ({ ...c, bookedReplies: 1 })),
        marketingTimeline: base.marketingTimeline.slice(0, 1),
      },
    ];
  }

  if (mode === 'huge') {
    return [
      {
        ...base,
        name: 'High-Volume Enterprise Network (150+ Records)',
        apiUsageCount: 142_850,
        apiUsageLimit: 100_000,
        voiceMinutesUsed: 6_420,
        voiceMinutesLimit: 5_000,
        customers: buildHugeCustomers(WORST_CUSTOMERS, 160),
        callLogs: buildHugeCallLogs(WORST_CALL_LOGS, 160),
        conversations: Array.from({ length: 120 }, (_, i) => ({
          ...WORST_CONVERSATIONS[i % WORST_CONVERSATIONS.length],
          id: `huge-conv-${i + 1}`,
          customerName: `${WORST_CONVERSATIONS[i % WORST_CONVERSATIONS.length].customerName} #${i + 1}`,
        })),
        feedback: Array.from({ length: 120 }, (_, i) => ({
          ...WORST_FEEDBACK[i % WORST_FEEDBACK.length],
          id: `huge-fb-${i + 1}`,
        })),
      },
    ];
  }

  // 'worst' mode
  return [
    {
      ...base,
      name: '  🦊 Northwind Enterprise Medical & Surgical Aesthetics Holdings International Ltd.  ',
      industry: 'Benachrichtigungseinstellungen & Multi-Specialty Aesthetics Infrastructure',
      planName: 'Enterprise Global Multi-Region High-Throughput Platform',
      planPrice: '$12,345,678.90 / mo',
      businessEmail: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
      apiUsageCount: 142_850,
      apiUsageLimit: 100_000,
      voiceMinutesUsed: 6_420,
      voiceMinutesLimit: 5_000,
      agents: [
        {
          ...base.agents[0],
          id: 'wc-ag-1',
          name: 'Aria — Senior Enterprise Concierge & Multilingual Intake Desk',
          roleTitle: 'Senior Product Design & Multilingual Intake Concierge, Platform Infrastructure',
          assignedNumber: '+1 (212) 555-0199 (Primary VIP SIP Trunk)',
          callsHandled: 1_284_920,
          aiResolutionRate: 99.4,
          csat: 4.9,
        },
        ...base.agents.slice(1),
      ],
      callLogs: WORST_CALL_LOGS,
      conversations: WORST_CONVERSATIONS,
      customers: WORST_CUSTOMERS,
      feedback: WORST_FEEDBACK,
      team: [
        {
          id: 'wc-tm-1',
          name: 'Aleksandra Wiśniewska-Kowalczyk',
          email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
          role: 'Owner',
          status: 'Active',
          lastActive: 'Just now',
          department: 'Platform Infrastructure & Clinical Operations',
        },
        {
          id: 'wc-tm-2',
          name: 'ডাঃ তানভীর আহমেদ চৌধুরী',
          email: 'first.last+billing-notifications@example.com',
          role: 'Admin',
          status: 'Pending',
          lastActive: '12 days ago',
          department: 'Benachrichtigungseinstellungen',
        },
        {
          id: 'wc-tm-3',
          name: 'J',
          email: 'a@b.test',
          role: 'Member',
          status: 'Active',
          lastActive: 'Yesterday',
          department: 'Intake',
        },
      ],
      apiKeys: [
        {
          id: 'wc-key-1',
          label: 'Q3-report-northwind-enterprise-calendar-bridge-v12-final-legal-approved',
          maskedKey: 'omni_demo_9f8e_••••••••••••7d6c',
          prefix: 'omni_demo_9f8e',
          createdAt: '2026-01-01',
          lastUsed: 'Just now',
          status: 'Active',
          requests30d: 1_284_920,
        },
      ],
    },
  ];
}
