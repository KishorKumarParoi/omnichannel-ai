import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';

dotenv.config();

interface InquiryRecord {
  id: string;
  name: string;
  email: string;
  company: string;
  message: string;
  source?: string;
  submittedAt: string;
}

export type LeadStatus = 'New' | 'Qualified' | 'Demo Scheduled' | 'Won' | 'Archived';
export type TeamRole = 'Admin' | 'Engineer' | 'Operator' | 'Viewer';
export type PlanId = 'starter' | 'growth' | 'enterprise';

interface LeadRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  vertical: string;
  domain: string;
  channel: 'Voice AI' | 'WhatsApp' | 'Web Chat' | 'API' | 'Contact Form';
  status: LeadStatus;
  score: number;
  dealValue: number;
  assignedTo: string;
  summary: string;
  notes: string;
  createdAt: string;
}

interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  status: 'Active' | 'Invited';
  specialty: string;
  invitedAt: string;
}

interface ApiKeyRecord {
  id: string;
  label: string;
  prefix: string;
  token: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string;
  requestsToday: number;
}

interface AutomationAgent {
  id: string;
  name: string;
  role: string;
  domain: string;
  enabled: boolean;
  runsToday: number;
  avgLatencyMs: number;
  description: string;
}

interface ActivityItem {
  id: string;
  actor: string;
  action: string;
  target: string;
  timestamp: string;
}

interface SubscriptionState {
  planId: PlanId;
  billingCycle: 'monthly' | 'annual';
  status: 'Active';
  seatsLimit: number;
  apiQuotaMonthly: number;
  apiUsedMonthly: number;
  paymentMethod: string;
  updatedAt: string;
}

interface SaasState {
  leads: LeadRecord[];
  team: TeamMember[];
  apiKeys: ApiKeyRecord[];
  automations: AutomationAgent[];
  subscription: SubscriptionState;
  activities: ActivityItem[];
}

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const INQUIRIES_FILE = path.resolve(DATA_DIR, 'inquiries.json');
const SAAS_STATE_FILE = path.resolve(DATA_DIR, 'saas-state.json');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PLAN_LIMITS: Record<PlanId, { seats: number; quota: number }> = {
  starter: { seats: 3, quota: 25000 },
  growth: { seats: 15, quota: 250000 },
  enterprise: { seats: 100, quota: 2500000 },
};

function createDefaultSaasState(): SaasState {
  const now = new Date().toISOString();
  return {
    leads: [
      {
        id: 'LD-9041',
        name: 'Elena Vance',
        email: 'elena@luxesalon.co',
        phone: '+1 (617) 555-0148',
        company: 'Luxe Salon & Spa',
        vertical: 'OmniVoice Receptionist',
        domain: 'omnivoice.chat',
        channel: 'Voice AI',
        status: 'Demo Scheduled',
        score: 96,
        dealValue: 4800,
        assignedTo: 'Tasnim Chowdhury',
        summary: 'Requested 24/7 Vapi + WhatsApp appointment booking across 3 Boston locations.',
        notes: 'Tested WebRTC studio live; wants Google Calendar two-way sync and Telnyx fallback.',
        createdAt: '2026-12-03T14:20:00.000Z',
      },
      {
        id: 'LD-9042',
        name: 'Dr. Marcus Chen',
        email: 'm.chen@aurahealth.org',
        phone: '+1 (415) 555-0192',
        company: 'Aura Health Clinics',
        vertical: 'ClinicTriage AI',
        domain: 'clinictriage.aisoln.biz',
        channel: 'WhatsApp',
        status: 'Qualified',
        score: 91,
        dealValue: 12000,
        assignedTo: 'Kishor Kumar',
        summary: 'Needs HIPAA-aware symptom triage + doctor slot booking over voice & WhatsApp.',
        notes: 'Interested in Growth API tier + custom EHR webhook integration.',
        createdAt: '2026-12-03T16:45:00.000Z',
      },
      {
        id: 'LD-9043',
        name: 'Sara & Zain',
        email: 'zain@velvetevents.io',
        phone: '+1 (212) 555-0175',
        company: 'Velvet Events Studio',
        vertical: 'Wedding Photo Finder',
        domain: 'photos.aisoln.biz',
        channel: 'Web Chat',
        status: 'Won',
        score: 98,
        dealValue: 3200,
        assignedTo: 'Raiyan Ahmed',
        summary: 'Deployed face-matched guest photo gallery for 450-guest reception.',
        notes: 'Live in production; upgrading to include WhatsApp guest photo delivery.',
        createdAt: '2026-12-02T19:10:00.000Z',
      },
      {
        id: 'LD-9044',
        name: 'David Morales',
        email: 'dmorales@summitrealty.com',
        phone: '+1 (305) 555-0134',
        company: 'Summit Realty Group',
        vertical: 'PropTour Concierge',
        domain: 'proptour.aisoln.biz',
        channel: 'API',
        status: 'New',
        score: 84,
        dealValue: 6500,
        assignedTo: 'Unassigned',
        summary: 'Inbound API trial for automated property tour scheduling and SMS follow-ups.',
        notes: 'Generated sandbox inquiry from API pricing section.',
        createdAt: '2026-12-04T01:12:00.000Z',
      },
      {
        id: 'LD-9045',
        name: 'Hannah Lindqvist',
        email: 'hannah@nordicfreight.eu',
        phone: '+46 70 555 0189',
        company: 'Nordic Freight Ops',
        vertical: 'FleetDispatch AI',
        domain: 'fleet.aisoln.biz',
        channel: 'Voice AI',
        status: 'Qualified',
        score: 88,
        dealValue: 18500,
        assignedTo: 'Tasnim Chowdhury',
        summary: 'Evaluating Enterprise API for driver check-in voice agents and shipment alerts.',
        notes: 'Requires dedicated SLA and multi-region Neon PostgreSQL failover.',
        createdAt: '2026-12-03T22:05:00.000Z',
      },
    ],
    team: [
      {
        id: 'TM-101',
        name: 'Tasnim Chowdhury',
        email: 'tasnim@aisoln.biz',
        role: 'Admin',
        status: 'Active',
        specialty: 'Founder & Product Strategy',
        invitedAt: '2026-11-10T09:00:00.000Z',
      },
      {
        id: 'TM-102',
        name: 'Kishor Kumar Paroi',
        email: 'kishor@aisoln.biz',
        role: 'Engineer',
        status: 'Active',
        specialty: 'Voice AI & OmniVoice Architect',
        invitedAt: '2026-11-12T10:30:00.000Z',
      },
      {
        id: 'TM-103',
        name: 'Raiyan Ahmed',
        email: 'raiyan@aisoln.biz',
        role: 'Engineer',
        status: 'Active',
        specialty: 'Frontend & Motion Systems',
        invitedAt: '2026-11-18T14:15:00.000Z',
      },
      {
        id: 'TM-104',
        name: 'Maya Patel',
        email: 'maya@aisoln.biz',
        role: 'Operator',
        status: 'Invited',
        specialty: 'B2B Onboarding & RevOps',
        invitedAt: '2026-12-02T11:20:00.000Z',
      },
    ],
    apiKeys: [
      {
        id: 'KEY-1',
        label: 'OmniVoice Production Key',
        prefix: 'aisoln_live_9f4a',
        token: 'aisoln_live_9f4a7c2e1b8d40f3a91e52c870d3b61a',
        scopes: ['omnivoice:calls', 'whatsapp:webhook', 'leads:write', 'calendar:sync'],
        createdAt: '2026-11-23T08:00:00.000Z',
        lastUsedAt: now,
        requestsToday: 1482,
      },
    ],
    automations: [
      {
        id: 'AUTO-1',
        name: 'OmniVoice Sub-500ms Receptionist',
        role: 'Voice & Booking Agent',
        domain: 'omnivoice.chat',
        enabled: true,
        runsToday: 312,
        avgLatencyMs: 380,
        description: 'Handles inbound PSTN/WebRTC calls, books Google Calendar slots, and fires WhatsApp confirmations.',
      },
      {
        id: 'AUTO-2',
        name: 'Meta WhatsApp & Telnyx Router',
        role: 'Omnichannel Chat Sync',
        domain: 'omnivoice.chat',
        enabled: true,
        runsToday: 648,
        avgLatencyMs: 210,
        description: 'Syncs WhatsApp Business messages, quick replies, and SMS fallback directly to customer bookings.',
      },
      {
        id: 'AUTO-3',
        name: 'Lead Qualifier & CRM Scorer',
        role: 'B2B Revenue Ops',
        domain: 'aisoln.biz',
        enabled: true,
        runsToday: 194,
        avgLatencyMs: 420,
        description: 'Scores inbound leads across all 10 specialist sites and assigns follow-up tasks automatically.',
      },
      {
        id: 'AUTO-4',
        name: 'AI Software Team Swarm (Planner + Verifier)',
        role: 'Engineering Delivery',
        domain: 'aisoln.biz',
        enabled: true,
        runsToday: 47,
        avgLatencyMs: 890,
        description: 'Splits feature tickets into scoped API, UI, and test tracks with automated verifier gates.',
      },
      {
        id: 'AUTO-5',
        name: '24h / 1h Reminder & No-Show Guard',
        role: 'Retention Automation',
        domain: 'omnivoice.chat',
        enabled: true,
        runsToday: 129,
        avgLatencyMs: 165,
        description: 'Dispatches automated WhatsApp/SMS reminders with one-tap Confirm, Reschedule, and Cancel.',
      },
      {
        id: 'AUTO-6',
        name: 'Wedding Photo Face-Match Pipeline',
        role: 'Vision & Delivery',
        domain: 'photos.aisoln.biz',
        enabled: false,
        runsToday: 0,
        avgLatencyMs: 540,
        description: 'Matches guest selfies to event galleries and delivers private albums via WhatsApp.',
      },
    ],
    subscription: {
      planId: 'growth',
      billingCycle: 'monthly',
      status: 'Active',
      seatsLimit: 15,
      apiQuotaMonthly: 250000,
      apiUsedMonthly: 42810,
      paymentMethod: 'Visa •••• 4242',
      updatedAt: now,
    },
    activities: [
      {
        id: 'ACT-1',
        actor: 'OmniVoice Receptionist',
        action: 'Booked demo & sent WhatsApp confirmation',
        target: 'Elena Vance (Luxe Salon & Spa)',
        timestamp: '2026-12-04T01:05:00.000Z',
      },
      {
        id: 'ACT-2',
        actor: 'Lead Qualifier Agent',
        action: 'Scored new API trial lead (84/100)',
        target: 'David Morales (Summit Realty Group)',
        timestamp: '2026-12-04T01:12:00.000Z',
      },
      {
        id: 'ACT-3',
        actor: 'Kishor Kumar Paroi',
        action: 'Synced Vapi assistants to omnivoice.chat',
        target: 'Sophia & Marcus Squad',
        timestamp: '2026-12-03T23:47:00.000Z',
      },
    ],
  };
}

function sanitizeText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

function assertConfinedPath(targetPath: string, baseDir: string): void {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Resolved storage path escapes data directory');
  }
}

async function readInquiries(): Promise<InquiryRecord[]> {
  assertConfinedPath(INQUIRIES_FILE, DATA_DIR);
  try {
    const raw = await fs.readFile(INQUIRIES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InquiryRecord[]) : [];
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

async function readSaasState(): Promise<SaasState> {
  assertConfinedPath(SAAS_STATE_FILE, DATA_DIR);
  try {
    const raw = await fs.readFile(SAAS_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SaasState>;
    const defaults = createDefaultSaasState();
    return {
      leads: Array.isArray(parsed.leads) ? parsed.leads : defaults.leads,
      team: Array.isArray(parsed.team) ? parsed.team : defaults.team,
      apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : defaults.apiKeys,
      automations: Array.isArray(parsed.automations) ? parsed.automations : defaults.automations,
      subscription: parsed.subscription ?? defaults.subscription,
      activities: Array.isArray(parsed.activities) ? parsed.activities : defaults.activities,
    };
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      const defaults = createDefaultSaasState();
      await writeSaasStateDirect(defaults);
      return defaults;
    }
    throw err;
  }
}

async function writeSaasStateDirect(state: SaasState): Promise<void> {
  assertConfinedPath(SAAS_STATE_FILE, DATA_DIR);
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempFile = path.resolve(DATA_DIR, `saas-state.${crypto.randomUUID()}.tmp`);
  assertConfinedPath(tempFile, DATA_DIR);
  await fs.writeFile(tempFile, JSON.stringify(state, null, 2) + '\n', 'utf8');
  await fs.rename(tempFile, SAAS_STATE_FILE);
}

let writeQueue: Promise<void> = Promise.resolve();

function enqueueSaasMutation<T>(mutator: (state: SaasState) => T | Promise<T>): Promise<T> {
  const run = writeQueue.then(async () => {
    const state = await readSaasState();
    const result = await mutator(state);
    await writeSaasStateDirect(state);
    return result;
  });
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function appendInquiry(record: InquiryRecord): Promise<void> {
  const run = writeQueue.then(async () => {
    assertConfinedPath(INQUIRIES_FILE, DATA_DIR);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const existing = await readInquiries();
    existing.push(record);
    const tempFile = path.resolve(DATA_DIR, `inquiries.${crypto.randomUUID()}.tmp`);
    assertConfinedPath(tempFile, DATA_DIR);
    await fs.writeFile(tempFile, JSON.stringify(existing, null, 2) + '\n', 'utf8');
    await fs.rename(tempFile, INQUIRIES_FILE);

    const state = await readSaasState();
    state.leads.unshift({
      id: record.id,
      name: record.name,
      email: record.email,
      phone: 'Not provided',
      company: record.company || 'Direct Inquiry',
      vertical: record.source || 'AISOLN Platform',
      domain: record.source?.toLowerCase().includes('omnivoice') ? 'omnivoice.chat' : 'aisoln.biz',
      channel: 'Contact Form',
      status: 'New',
      score: 82,
      dealValue: 4500,
      assignedTo: 'Unassigned',
      summary: record.message.slice(0, 140),
      notes: record.message,
      createdAt: record.submittedAt,
    });
    state.activities.unshift({
      id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      actor: 'Contact Intake',
      action: 'Captured new B2B lead',
      target: `${record.name} (${record.company || record.email})`,
      timestamp: record.submittedAt,
    });
    state.activities = state.activities.slice(0, 25);
    await writeSaasStateDirect(state);
  });
  writeQueue = run.catch(() => undefined);
  return run;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'aisoln.biz', flagship: 'omnivoice.chat', timestamp: new Date().toISOString() });
  });

  app.get('/api/saas/state', async (_req: Request, res: Response) => {
    try {
      const state = await readSaasState();
      res.json({ ok: true, state });
    } catch (err) {
      console.error('Failed to read SaaS state:', err);
      res.status(500).json({ ok: false, error: 'Failed to load workspace state.' });
    }
  });

  app.post('/api/saas/leads', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const name = sanitizeText(body.name, 100);
      const email = sanitizeText(body.email, 160).toLowerCase();
      const company = sanitizeText(body.company, 120) || 'Inbound Prospect';
      const phone = sanitizeText(body.phone, 40) || 'Not provided';
      const vertical = sanitizeText(body.vertical, 80) || 'OmniVoice Receptionist';
      const domain = sanitizeText(body.domain, 80) || 'omnivoice.chat';
      const summary = sanitizeText(body.summary, 300) || 'Requested live AI automation walkthrough.';
      const dealValue = Number(body.dealValue) > 0 ? Math.min(Number(body.dealValue), 500000) : 4800;

      if (name.length < 2 || !EMAIL_PATTERN.test(email)) {
        res.status(400).json({ ok: false, error: 'Valid name and email are required.' });
        return;
      }

      const lead = await enqueueSaasMutation((state) => {
        const created: LeadRecord = {
          id: `LD-${crypto.randomInt(1000, 9999)}`,
          name,
          email,
          phone,
          company,
          vertical,
          domain,
          channel: 'API',
          status: 'New',
          score: 85,
          dealValue,
          assignedTo: state.team[0]?.name ?? 'Unassigned',
          summary,
          notes: summary,
          createdAt: new Date().toISOString(),
        };
        state.leads.unshift(created);
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'Workspace User',
          action: 'Added new lead',
          target: `${created.name} (${created.company})`,
          timestamp: created.createdAt,
        });
        state.activities = state.activities.slice(0, 25);
        return created;
      });

      res.status(201).json({ ok: true, lead });
    } catch (err) {
      console.error('Failed to create lead:', err);
      res.status(500).json({ ok: false, error: 'Unable to create lead.' });
    }
  });

  app.patch('/api/saas/leads/:id', async (req: Request, res: Response) => {
    try {
      const leadId = sanitizeText(req.params.id, 40);
      const body = (req.body || {}) as Record<string, unknown>;
      const allowedStatuses: LeadStatus[] = ['New', 'Qualified', 'Demo Scheduled', 'Won', 'Archived'];
      const nextStatus = typeof body.status === 'string' && allowedStatuses.includes(body.status as LeadStatus)
        ? (body.status as LeadStatus)
        : undefined;
      const nextNotes = typeof body.notes === 'string' ? sanitizeText(body.notes, 2000) : undefined;
      const nextAssigned = typeof body.assignedTo === 'string' ? sanitizeText(body.assignedTo, 80) : undefined;

      const updated = await enqueueSaasMutation((state) => {
        const lead = state.leads.find((item) => item.id === leadId);
        if (!lead) {
          return null;
        }
        if (nextStatus) {
          lead.status = nextStatus;
        }
        if (nextNotes !== undefined) {
          lead.notes = nextNotes;
        }
        if (nextAssigned !== undefined) {
          lead.assignedTo = nextAssigned;
        }
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'Workspace User',
          action: `Updated lead ${nextStatus ? `to ${nextStatus}` : 'details'}`,
          target: `${lead.name} (${lead.id})`,
          timestamp: new Date().toISOString(),
        });
        state.activities = state.activities.slice(0, 25);
        return lead;
      });

      if (!updated) {
        res.status(404).json({ ok: false, error: 'Lead not found.' });
        return;
      }
      res.json({ ok: true, lead: updated });
    } catch (err) {
      console.error('Failed to update lead:', err);
      res.status(500).json({ ok: false, error: 'Unable to update lead.' });
    }
  });

  app.post('/api/saas/team/invite', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const name = sanitizeText(body.name, 80);
      const email = sanitizeText(body.email, 160).toLowerCase();
      const specialty = sanitizeText(body.specialty, 100) || 'Product & Automation';
      const allowedRoles: TeamRole[] = ['Admin', 'Engineer', 'Operator', 'Viewer'];
      const role = typeof body.role === 'string' && allowedRoles.includes(body.role as TeamRole)
        ? (body.role as TeamRole)
        : 'Operator';

      if (name.length < 2 || !EMAIL_PATTERN.test(email)) {
        res.status(400).json({ ok: false, error: 'Please provide a valid member name and email.' });
        return;
      }

      const result = await enqueueSaasMutation((state) => {
        if (state.team.length >= state.subscription.seatsLimit) {
          return { error: `Seat limit (${state.subscription.seatsLimit}) reached on ${state.subscription.planId} plan. Upgrade to invite more members.` };
        }
        if (state.team.some((member) => member.email.toLowerCase() === email)) {
          return { error: 'This team member is already in the workspace.' };
        }
        const member: TeamMember = {
          id: `TM-${crypto.randomInt(100, 999)}`,
          name,
          email,
          role,
          status: 'Invited',
          specialty,
          invitedAt: new Date().toISOString(),
        };
        state.team.push(member);
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'Team Admin',
          action: `Invited ${role}`,
          target: `${member.name} (${member.email})`,
          timestamp: member.invitedAt,
        });
        state.activities = state.activities.slice(0, 25);
        return { member };
      });

      if ('error' in result) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }
      res.status(201).json({ ok: true, member: result.member });
    } catch (err) {
      console.error('Failed to invite team member:', err);
      res.status(500).json({ ok: false, error: 'Unable to invite team member.' });
    }
  });

  app.delete('/api/saas/team/:id', async (req: Request, res: Response) => {
    try {
      const memberId = sanitizeText(req.params.id, 40);
      const removed = await enqueueSaasMutation((state) => {
        const idx = state.team.findIndex((item) => item.id === memberId);
        if (idx === -1) {
          return null;
        }
        const [member] = state.team.splice(idx, 1);
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'Team Admin',
          action: 'Removed team member',
          target: member.email,
          timestamp: new Date().toISOString(),
        });
        state.activities = state.activities.slice(0, 25);
        return member;
      });
      if (!removed) {
        res.status(404).json({ ok: false, error: 'Member not found.' });
        return;
      }
      res.json({ ok: true, removed });
    } catch (err) {
      console.error('Failed to remove team member:', err);
      res.status(500).json({ ok: false, error: 'Unable to remove team member.' });
    }
  });

  app.post('/api/saas/keys', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const label = sanitizeText(body.label, 80) || 'Production API Key';
      const rawScopes = Array.isArray(body.scopes)
        ? body.scopes.map((s) => sanitizeText(s, 40)).filter(Boolean)
        : ['omnivoice:calls', 'whatsapp:webhook', 'leads:write'];

      const key = await enqueueSaasMutation((state) => {
        const rawHex = crypto.randomBytes(16).toString('hex');
        const token = `aisoln_live_${rawHex}`;
        const created: ApiKeyRecord = {
          id: `KEY-${crypto.randomInt(100, 999)}`,
          label,
          prefix: token.slice(0, 16),
          token,
          scopes: rawScopes.length > 0 ? rawScopes : ['omnivoice:calls'],
          createdAt: new Date().toISOString(),
          lastUsedAt: new Date().toISOString(),
          requestsToday: 0,
        };
        state.apiKeys.unshift(created);
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'API Security',
          action: 'Provisioned new API key',
          target: created.label,
          timestamp: created.createdAt,
        });
        state.activities = state.activities.slice(0, 25);
        return created;
      });

      res.status(201).json({ ok: true, key });
    } catch (err) {
      console.error('Failed to create API key:', err);
      res.status(500).json({ ok: false, error: 'Unable to provision API key.' });
    }
  });

  app.delete('/api/saas/keys/:id', async (req: Request, res: Response) => {
    try {
      const keyId = sanitizeText(req.params.id, 40);
      const removed = await enqueueSaasMutation((state) => {
        const idx = state.apiKeys.findIndex((item) => item.id === keyId);
        if (idx === -1) {
          return null;
        }
        const [key] = state.apiKeys.splice(idx, 1);
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'API Security',
          action: 'Revoked API key',
          target: key.label,
          timestamp: new Date().toISOString(),
        });
        state.activities = state.activities.slice(0, 25);
        return key;
      });
      if (!removed) {
        res.status(404).json({ ok: false, error: 'API key not found.' });
        return;
      }
      res.json({ ok: true, removed });
    } catch (err) {
      console.error('Failed to revoke API key:', err);
      res.status(500).json({ ok: false, error: 'Unable to revoke API key.' });
    }
  });

  app.post('/api/saas/billing/checkout', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const planId = body.planId as PlanId;
      if (planId !== 'starter' && planId !== 'growth' && planId !== 'enterprise') {
        res.status(400).json({ ok: false, error: 'Invalid planId. Choose starter, growth, or enterprise.' });
        return;
      }
      const billingCycle = body.billingCycle === 'annual' ? 'annual' : 'monthly';
      const paymentMethod = sanitizeText(body.paymentMethod, 60) || 'Visa •••• 4242';

      const subscription = await enqueueSaasMutation((state) => {
        const limits = PLAN_LIMITS[planId];
        state.subscription = {
          planId,
          billingCycle,
          status: 'Active',
          seatsLimit: limits.seats,
          apiQuotaMonthly: limits.quota,
          apiUsedMonthly: state.subscription.apiUsedMonthly,
          paymentMethod,
          updatedAt: new Date().toISOString(),
        };
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'Billing & Plans',
          action: `Activated ${planId.toUpperCase()} (${billingCycle})`,
          target: paymentMethod,
          timestamp: state.subscription.updatedAt,
        });
        state.activities = state.activities.slice(0, 25);
        return state.subscription;
      });

      res.json({ ok: true, subscription });
    } catch (err) {
      console.error('Failed to update billing plan:', err);
      res.status(500).json({ ok: false, error: 'Unable to process plan selection.' });
    }
  });

  app.patch('/api/saas/automations/:id', async (req: Request, res: Response) => {
    try {
      const autoId = sanitizeText(req.params.id, 40);
      const body = (req.body || {}) as Record<string, unknown>;
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : undefined;

      const updated = await enqueueSaasMutation((state) => {
        const item = state.automations.find((a) => a.id === autoId);
        if (!item) {
          return null;
        }
        item.enabled = enabled !== undefined ? enabled : !item.enabled;
        state.activities.unshift({
          id: `ACT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          actor: 'Ops Automation',
          action: item.enabled ? 'Enabled AI agent' : 'Paused AI agent',
          target: item.name,
          timestamp: new Date().toISOString(),
        });
        state.activities = state.activities.slice(0, 25);
        return item;
      });

      if (!updated) {
        res.status(404).json({ ok: false, error: 'Automation not found.' });
        return;
      }
      res.json({ ok: true, automation: updated });
    } catch (err) {
      console.error('Failed to toggle automation:', err);
      res.status(500).json({ ok: false, error: 'Unable to update automation.' });
    }
  });

  app.post('/api/contact', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ ok: false, error: 'Invalid request payload.' });
        return;
      }

      const name = sanitizeText(body.name, 100);
      const email = sanitizeText(body.email, 160).toLowerCase();
      const company = sanitizeText(body.company, 120);
      const message = sanitizeText(body.message, 2000);
      const source = sanitizeText(body.source, 80);

      if (name.length < 2) {
        res.status(400).json({ ok: false, error: 'Please enter your name (at least 2 characters).' });
        return;
      }
      if (!EMAIL_PATTERN.test(email)) {
        res.status(400).json({ ok: false, error: 'Please provide a valid work email address.' });
        return;
      }
      if (message.length < 10) {
        res.status(400).json({
          ok: false,
          error: 'Please share a brief description of what you would like to solve (at least 10 characters).',
        });
        return;
      }

      const record: InquiryRecord = {
        id: `AIS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        name,
        email,
        company,
        message,
        ...(source ? { source } : {}),
        submittedAt: new Date().toISOString(),
      };

      await appendInquiry(record);

      res.status(201).json({
        ok: true,
        id: record.id,
        submittedAt: record.submittedAt,
        message: 'Inquiry received and logged in your AISOLN Leads Dashboard.',
      });
    } catch (err) {
      console.error('Failed to process contact submission:', err);
      res.status(500).json({
        ok: false,
        error: 'Unable to save your inquiry right now. Please email hello@aisoln.biz directly.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AISOLN server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
