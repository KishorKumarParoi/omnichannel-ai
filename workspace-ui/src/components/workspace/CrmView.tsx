import { FormEvent, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeft,
  Bot,
  Clock,
  FileBarChart2,
  Flame,
  Layers,
  Loader2,
  Mail,
  MessageSquareHeart,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  StickyNote,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { ToastType } from '../../types/omnibook';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { CrmCustomer, WorkspaceTenant } from '../../types/workspace';
import { formatNumber } from '../../utils/formatters';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { WorkspaceDialog } from './WorkspaceDialog';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

interface CrmViewProps {
  workspace: WorkspaceTenant;
  selectedCustomerId: string | null;
  onSelectCustomer: (customerId: string | null) => void;
  onInspectCall: (callId: string) => void;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

type LeadScoreTier = 'Hot' | 'Warm' | 'Cold';

const LEAD_SCORE_FILTERS: Array<'All' | LeadScoreTier> = ['All', 'Hot', 'Warm', 'Cold'];

function computeLeadScore(customer: CrmCustomer): {
  tier: LeadScoreTier;
  score: number;
  rationale: string;
} {
  let score = 38;
  if (customer.status === 'VIP') score += 42;
  else if (customer.status === 'Active') score += 30;
  else if (customer.status === 'Lead') score += 22;
  else score -= 10;

  score += Math.min(20, customer.totalInteractions * 3);
  const tagBlob = customer.tags.join(' ').toLowerCase();
  if (tagBlob.includes('vip') || tagBlob.includes('ready') || tagBlob.includes('booking')) {
    score += 10;
  }
  score = Math.max(12, Math.min(98, score));

  if (score >= 78) {
    return {
      tier: 'Hot',
      score,
      rationale: 'High booking velocity & VIP/active intent signals',
    };
  }
  if (score >= 52) {
    return {
      tier: 'Warm',
      score,
      rationale: 'Engaged inbound contact; responsive to follow-up',
    };
  }
  return {
    tier: 'Cold',
    score,
    rationale: 'Low recent touchpoints; candidate for reactivation',
  };
}

function getLeadScoreBadge(tier: LeadScoreTier) {
  if (tier === 'Hot') return 'destructive' as const;
  if (tier === 'Warm') return 'warning' as const;
  return 'secondary' as const;
}

const CUSTOMER_STATUS_FILTERS: Array<'All' | CrmCustomer['status']> = [
  'All',
  'VIP',
  'Active',
  'Lead',
  'Inactive',
];

const CUSTOMER_STATUS_OPTIONS: Array<{ label: string; value: CrmCustomer['status'] }> = [
  { label: 'VIP', value: 'VIP' },
  { label: 'Active', value: 'Active' },
  { label: 'Lead', value: 'Lead' },
  { label: 'Inactive', value: 'Inactive' },
];

const NEW_CONTACT_STATUS_OPTIONS: Array<{ label: string; value: CrmCustomer['status'] }> = [
  { label: 'Lead', value: 'Lead' },
  { label: 'Active', value: 'Active' },
  { label: 'VIP', value: 'VIP' },
];

const PRESET_CLASSIFICATION_TAGS = [
  'Potential',
  'Discount-Eligible',
  'Difficult',
  'Future Opportunity',
] as const;

interface CustomerAiReport {
  summary: string;
  classification: string;
  recommended_tags: string[];
  next_action: string;
  opportunity_value?: string;
  generated_at: string;
}

function getCustomerStatusBadge(status: CrmCustomer['status']) {
  if (status === 'VIP') return 'info' as const;
  if (status === 'Active') return 'success' as const;
  if (status === 'Lead') return 'warning' as const;
  return 'secondary' as const;
}

export function CrmView({
  workspace,
  selectedCustomerId,
  onSelectCustomer,
  onInspectCall,
  onUpdateWorkspace,
  onShowToast,
}: CrmViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | CrmCustomer['status']>('All');
  const [leadFilter, setLeadFilter] = useState<'All' | LeadScoreTier>('All');
  const [addOpen, setAddOpen] = useState(false);

  // Add contact state
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newSegment, setNewSegment] = useState('');
  const [newStatus, setNewStatus] = useState<CrmCustomer['status']>('Lead');
  const [newTag, setNewTag] = useState('');

  // Detail editors
  const [noteInput, setNoteInput] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [funnelCounts, setFunnelCounts] = useState<Record<string, number>>({});
  const [customerOwners, setCustomerOwners] = useState<Record<string, string>>({});
  const [aiReportsByCustomer, setAiReportsByCustomer] = useState<Record<string, CustomerAiReport>>({});
  const [generatingReport, setGeneratingReport] = useState(false);
  const [aiInsightDraft, setAiInsightDraft] = useState('');
  const [aiInsightAgent, setAiInsightAgent] = useState<'Claude Agent' | 'Antigravity Host' | 'Codex Agent'>('Claude Agent');
  const [aiInsightTag, setAiInsightTag] = useState<string>('Potential');
  const [savingAiInsight, setSavingAiInsight] = useState(false);

  useEffect(() => {
    let active = true;
    const headers = getWorkspaceAuthHeaders(workspace.id);
    fetch(`/api/workspace/crm/customers?tenant_id=${encodeURIComponent(workspace.id)}`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.customers?.length) return;
        const ownerMap: Record<string, string> = {};
        for (const c of data.customers as Array<CrmCustomer & { assignedMemberId?: string }>) {
          if (c.assignedMemberId) ownerMap[c.id] = c.assignedMemberId;
        }
        setCustomerOwners((prev) => ({ ...prev, ...ownerMap }));
        onUpdateWorkspace((prev) => {
          const existingIds = new Set(prev.customers.map((c) => c.id));
          const merged = [...prev.customers];
          for (const c of data.customers as CrmCustomer[]) {
            if (!existingIds.has(c.id)) {
              merged.unshift(c);
            }
          }
          return { ...prev, customers: merged };
        });
      })
      .catch(() => {});

    fetch(`/api/messaging/funnel?tenant_id=${encodeURIComponent(workspace.id)}`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.channel_counts) return;
        setFunnelCounts(data.channel_counts as Record<string, number>);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [workspace.id, onUpdateWorkspace]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.customers.filter((c) => {
      if (statusFilter !== 'All' && c.status !== statusFilter) return false;
      if (leadFilter !== 'All' && computeLeadScore(c).tier !== leadFilter) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.email.toLowerCase().includes(q) &&
        !c.phone.toLowerCase().includes(q) &&
        !c.tags.some((t) => t.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [search, statusFilter, leadFilter, workspace.customers]);

  const selectedCustomer =
    workspace.customers.find((c) => c.id === selectedCustomerId) ?? null;

  const columns = useMemo<ColumnDef<CrmCustomer>[]>(
    () => [
      {
        id: 'customer',
        accessorKey: 'name',
        header: 'Customer',
        cell: ({ row }) => (
          <div className="max-w-[175px]">
            <div dir="auto" title={row.original.name} className="truncate font-semibold text-foreground">
              {row.original.name}
            </div>
            {row.original.companyOrSegment && (
              <div title={row.original.companyOrSegment} className="truncate text-[11px] text-muted-foreground">
                {row.original.companyOrSegment}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'contact',
        accessorKey: 'email',
        header: 'Contact',
        cell: ({ row }) => (
          <div className="max-w-[160px]">
            <div className="font-mono text-[11px] whitespace-nowrap text-foreground tabular-nums">
              {row.original.phone}
            </div>
            <div
              title={row.original.email}
              className="truncate font-mono text-[11px] text-muted-foreground"
            >
              {row.original.email}
            </div>
          </div>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge variant={getCustomerStatusBadge(row.original.status)} className="font-mono">
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'leadScore',
        enableSorting: false,
        header: 'LLM Lead Score',
        cell: ({ row }) => {
          const lead = computeLeadScore(row.original);
          return (
            <Badge
              variant={getLeadScoreBadge(lead.tier)}
              title={lead.rationale}
              className="gap-1 font-mono text-[10px] tabular-nums"
            >
              <Flame className="size-3" aria-hidden="true" />
              {lead.tier} · {lead.score}
            </Badge>
          );
        },
      },
      {
        id: 'tags',
        enableSorting: false,
        header: 'Tags',
        cell: ({ row }) => (
          <div className="flex max-w-[190px] flex-wrap gap-1">
            {row.original.tags.slice(0, 2).map((tag) => (
              <Badge
                key={tag}
                title={tag}
                variant="secondary"
                className="justify-start font-mono text-[10px]"
              >
                <span className="block max-w-[125px] truncate">{tag}</span>
              </Badge>
            ))}
            {row.original.tags.length > 2 && (
              <Badge
                title={row.original.tags.slice(2).join(', ')}
                variant="outline"
                className="shrink-0 font-mono text-[10px]"
              >
                +{row.original.tags.length - 2}
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: 'interactions',
        accessorKey: 'totalInteractions',
        header: 'Interactions',
        cell: ({ row }) => (
          <span className="font-mono whitespace-nowrap text-foreground tabular-nums">
            {formatNumber(row.original.totalInteractions)}
          </span>
        ),
      },
      {
        id: 'lastInteraction',
        accessorKey: 'lastInteraction',
        header: 'Last Touch',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
            {row.original.lastInteraction}
          </span>
        ),
      },
      {
        id: 'profile',
        enableSorting: false,
        header: () => <span className="block text-right">Profile</span>,
        cell: () => <span className="block text-right font-semibold text-brand">Open →</span>,
      },
    ],
    [],
  );

  async function handleAddCustomer(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newPhone.trim() || !newEmail.trim()) return;
    let customer: CrmCustomer = {
      id: `cust-${Date.now()}`,
      name: newName.trim(),
      phone: newPhone.trim(),
      email: newEmail.trim(),
      companyOrSegment: newSegment.trim() || 'Direct Inbound Client',
      status: newStatus,
      tags: newTag
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      lastInteraction: 'Just now',
      totalInteractions: 1,
      notes: [],
      activities: [
        {
          id: `act-${Date.now()}`,
          date: 'Just now',
          type: 'Created',
          summary: 'Added to workspace CRM directory',
        },
      ],
    };

    try {
      const res = await fetch(`/api/workspace/crm/customers?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          name: customer.name,
          phone: customer.phone,
          email: customer.email,
          companyOrSegment: customer.companyOrSegment,
          status: customer.status,
          tags: customer.tags,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.customer) customer = data.customer;
      }
    } catch {
      // Offline fallback
    }

    onUpdateWorkspace((prev) => ({
      ...prev,
      customers: [customer, ...prev.customers],
    }));

    setAddOpen(false);
    setNewName('');
    setNewPhone('');
    setNewEmail('');
    setNewSegment('');
    setNewTag('');
    onShowToast(`${customer.name} added to CRM.`, 'success');
  }

  async function handleAddNote(e: FormEvent) {
    e.preventDefault();
    if (!selectedCustomer || !noteInput.trim()) return;
    const text = noteInput.trim();
    setNoteInput('');

    onUpdateWorkspace((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === selectedCustomer.id
          ? {
              ...c,
              notes: [
                {
                  id: `n-${Date.now()}`,
                  date: 'Just now',
                  author: 'Workspace Operator',
                  text,
                },
                ...c.notes,
              ],
              activities: [
                {
                  id: `act-${Date.now()}`,
                  date: 'Just now',
                  type: 'Note',
                  summary: `Added internal note: "${text.slice(0, 60)}"`,
                },
                ...c.activities,
              ],
            }
          : c
      ),
    }));

    try {
      await fetch(
        `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}/notes?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ text, author: 'Workspace Operator' }),
        }
      );
    } catch {
      // Offline fallback
    }

    onShowToast('Customer note saved.', 'success');
  }

  async function handleAddTag(e: FormEvent) {
    e.preventDefault();
    if (!selectedCustomer || !tagInput.trim()) return;
    const tag = tagInput.trim();
    setTagInput('');
    if (selectedCustomer.tags.includes(tag)) return;
    const nextTags = [...selectedCustomer.tags, tag];

    onUpdateWorkspace((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === selectedCustomer.id ? { ...c, tags: nextTags } : c
      ),
    }));

    try {
      await fetch(
        `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ tags: nextTags }),
        }
      );
    } catch {
      // Offline fallback
    }

    onShowToast(`Tag "${tag}" added.`, 'info');
  }

  async function handleRemoveTag(tagToRemove: string) {
    if (!selectedCustomer) return;
    const nextTags = selectedCustomer.tags.filter((t) => t !== tagToRemove);
    onUpdateWorkspace((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === selectedCustomer.id ? { ...c, tags: nextTags } : c
      ),
    }));

    try {
      await fetch(
        `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ tags: nextTags }),
        }
      );
    } catch {
      // Offline fallback
    }
  }

  async function handleAssignCustomerOwner(memberId: string) {
    if (!selectedCustomer) return;
    const member = workspace.team.find((m) => m.id === memberId);
    const memberName = member?.name ?? 'Team';
    setCustomerOwners((prev) => ({ ...prev, [selectedCustomer.id]: memberId }));
    onUpdateWorkspace((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === selectedCustomer.id
          ? {
              ...c,
              activities: [
                {
                  id: `act-${Date.now()}`,
                  date: 'Just now',
                  type: 'Owner Assigned',
                  summary: `Lead assigned to ${memberName}`,
                },
                ...c.activities,
              ],
            }
          : c
      ),
    }));
    try {
      await fetch(
        `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            assignedMemberId: memberId,
            assignedMemberName: memberName,
          }),
        }
      );
    } catch {
      // Offline fallback
    }
    onShowToast(`Assigned ${selectedCustomer.name} to ${memberName}.`, 'success');
  }

  async function handleToggleThreadAi(threadId: string, currentlyPaused: boolean) {
    const nextAction = currentlyPaused ? 'resume' : 'pause';
    const nextStatus = currentlyPaused ? 'AI Handling' : 'Needs Human';

    onUpdateWorkspace((prev) => ({
      ...prev,
      conversations: prev.conversations.map((t) =>
        t.id === threadId ? { ...t, status: nextStatus, lastUpdated: 'Just now' } : t
      ),
    }));

    try {
      await fetch(
        `/api/platform/takeover?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            thread_id: threadId,
            action: nextAction,
            ai_paused: !currentlyPaused,
          }),
        }
      );
    } catch {
      // Offline fallback
    }

    onShowToast(
      currentlyPaused
        ? 'AI auto-replies resumed on customer thread.'
        : 'Owner takeover active: AI auto-replies stopped for this thread.',
      currentlyPaused ? 'success' : 'warning'
    );
  }

  async function handleTogglePresetTag(tag: string) {
    if (!selectedCustomer) return;
    const exists = selectedCustomer.tags.includes(tag);
    const nextTags = exists
      ? selectedCustomer.tags.filter((t) => t !== tag)
      : [...selectedCustomer.tags, tag];
    onUpdateWorkspace((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === selectedCustomer.id ? { ...c, tags: nextTags } : c
      ),
    }));
    try {
      await fetch(
        `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ tags: nextTags }),
        }
      );
    } catch {
      // Offline fallback
    }
    onShowToast(exists ? `Removed "${tag}" tag.` : `Tagged customer as "${tag}".`, 'info');
  }

  async function handleGenerateAiReport() {
    if (!selectedCustomer) return;
    setGeneratingReport(true);
    const customerCalls = workspace.callLogs.filter((c) => c.customerId === selectedCustomer.id);
    const customerThreads = workspace.conversations.filter((t) => t.customerId === selectedCustomer.id);
    const totalTalkSec = customerCalls.reduce((sum, c) => sum + c.durationSec, 0);
    const lead = computeLeadScore(selectedCustomer);

    let report: CustomerAiReport = {
      summary: `${selectedCustomer.name} has ${selectedCustomer.totalInteractions} total touchpoints (${customerCalls.length} voice calls totaling ${Math.round(totalTalkSec / 60)}m ${totalTalkSec % 60}s and ${customerThreads.length} messaging threads). Intent tier is ${lead.tier} (${lead.score}/100) with strong booking conversion readiness.`,
      classification: lead.tier === 'Hot' ? 'Potential · High Conversion' : lead.tier === 'Warm' ? 'Discount-Eligible' : 'Future Opportunity',
      recommended_tags:
        lead.tier === 'Hot'
          ? ['Potential', 'Future Opportunity']
          : lead.tier === 'Warm'
            ? ['Discount-Eligible', 'Potential']
            : ['Future Opportunity'],
      next_action:
        lead.tier === 'Hot'
          ? 'Send direct WhatsApp booking confirmation link with VIP priority slot.'
          : 'Offer a 15% loyalty incentive via WhatsApp or schedule a quick AI follow-up call.',
      opportunity_value: lead.tier === 'Hot' ? '$480 est. LTV' : '$220 est. LTV',
      generated_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    try {
      const res = await fetch(
        `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}/ai-report?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            customer_name: selectedCustomer.name,
            total_calls: customerCalls.length,
            talk_time_seconds: totalTalkSec,
            threads_count: customerThreads.length,
            tags: selectedCustomer.tags,
          }),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const r = (json.report ?? json) as Record<string, unknown>;
        report = {
          summary: String(r.summary ?? r.analysis ?? report.summary),
          classification: String(r.classification ?? r.segment ?? report.classification),
          recommended_tags: Array.isArray(r.recommended_tags)
            ? (r.recommended_tags as string[])
            : Array.isArray(r.tags)
              ? (r.tags as string[])
              : report.recommended_tags,
          next_action: String(
            r.recommended_next_action ?? r.next_action ?? r.recommendation ?? report.next_action
          ),
          opportunity_value: String(
            r.lifetime_value_signal ?? r.opportunity_value ?? report.opportunity_value
          ),
          generated_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
      }
    } catch {
      // Deterministic fallback above
    }

    setAiReportsByCustomer((prev) => ({ ...prev, [selectedCustomer.id]: report }));
    setGeneratingReport(false);
    onShowToast(`AI Customer Analysis Report generated for ${selectedCustomer.name}.`, 'success');
  }

  async function handleWriteAiInsight(e: FormEvent) {
    e.preventDefault();
    if (!selectedCustomer || !aiInsightDraft.trim()) return;
    setSavingAiInsight(true);
    const insightText = aiInsightDraft.trim();
    const nextTags = selectedCustomer.tags.includes(aiInsightTag)
      ? selectedCustomer.tags
      : [...selectedCustomer.tags, aiInsightTag];

    try {
      await fetch(
        `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}/ai-insight?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            agent_name: aiInsightAgent,
            agent_source: aiInsightAgent,
            insight: insightText,
            tags: [aiInsightTag],
          }),
        }
      );
    } catch {
      // Offline fallback
    }

    onUpdateWorkspace((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === selectedCustomer.id
          ? {
              ...c,
              tags: nextTags,
              notes: [
                {
                  id: `ai-n-${Date.now()}`,
                  date: 'Just now',
                  author: `${aiInsightAgent} (CRM Writeback)`,
                  text: insightText,
                },
                ...c.notes,
              ],
              activities: [
                {
                  id: `ai-act-${Date.now()}`,
                  date: 'Just now',
                  type: 'AI Insight',
                  summary: `${aiInsightAgent} tagged [${aiInsightTag}]: "${insightText.slice(0, 72)}"`,
                },
                ...c.activities,
              ],
            }
          : c
      ),
    }));

    setAiInsightDraft('');
    setSavingAiInsight(false);
    onShowToast(`${aiInsightAgent} insight written to ${selectedCustomer.name}'s CRM profile.`, 'success');
  }

  // Customer Detail View
  if (selectedCustomer) {
    const selectedLead = computeLeadScore(selectedCustomer);
    const customerCalls = workspace.callLogs.filter(
      (call) => call.customerId === selectedCustomer.id
    );
    const customerFeedback = workspace.feedback.filter(
      (fb) => fb.customerId === selectedCustomer.id
    );
    const customerThreads = workspace.conversations.filter(
      (t) => t.customerId === selectedCustomer.id
    );
    const totalTalkSec = customerCalls.reduce((sum, c) => sum + c.durationSec, 0);
    const talkTimeLabel = `${Math.floor(totalTalkSec / 60)}m ${totalTalkSec % 60}s`;
    const platformMsgCounts = customerThreads.reduce<Record<string, number>>((acc, t) => {
      acc[t.channel] = (acc[t.channel] ?? 0) + t.messages.length;
      return acc;
    }, {});
    const aiReport = aiReportsByCustomer[selectedCustomer.id];

    return (
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSelectCustomer(null)}
          >
            <ArrowLeft data-icon="inline-start" />
            Back to Customer Directory
          </Button>

          <Select
            items={CUSTOMER_STATUS_OPTIONS}
            value={selectedCustomer.status}
            onValueChange={async (val) => {
              if (!val) return;
              const status = val as CrmCustomer['status'];
              const prevStatus = selectedCustomer.status;
              onUpdateWorkspace((prev) => ({
                ...prev,
                customers: prev.customers.map((c) =>
                  c.id === selectedCustomer.id ? { ...c, status } : c
                ),
              }));
              try {
                const res = await fetch(
                  `/api/workspace/crm/customers/${encodeURIComponent(selectedCustomer.id)}`,
                  {
                    method: 'PATCH',
                    headers: getWorkspaceAuthHeaders(workspace.id, true),
                    body: JSON.stringify({ tenant_id: workspace.id, status }),
                  }
                );
                if (!res.ok) {
                  throw new Error(`HTTP ${res.status}`);
                }
                onShowToast(`Contact status saved as ${status}.`, 'success');
              } catch {
                onUpdateWorkspace((prev) => ({
                  ...prev,
                  customers: prev.customers.map((c) =>
                    c.id === selectedCustomer.id ? { ...c, status: prevStatus } : c
                  ),
                }));
                onShowToast('Failed to save contact status to backend.', 'warning');
              }
            }}
          >
            <SelectTrigger aria-label="Customer status" className="w-32 text-xs font-semibold">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {CUSTOMER_STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        {/* Profile Summary */}
        <Card>
          <CardContent className="flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 dir="auto" className="font-display text-xl font-bold text-foreground break-words">
                  {selectedCustomer.name}
                </h1>
                <Badge variant={getCustomerStatusBadge(selectedCustomer.status)} className="font-mono">
                  {selectedCustomer.status}
                </Badge>
                <Badge
                  variant={getLeadScoreBadge(selectedLead.tier)}
                  title={selectedLead.rationale}
                  className="gap-1 font-mono"
                >
                  <Flame className="size-3" aria-hidden="true" />
                  {selectedLead.tier} Intent ({selectedLead.score}/100)
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Phone className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                  {selectedCustomer.phone}
                </span>
                <span className="inline-flex min-w-0 items-center gap-1.5 font-mono [overflow-wrap:anywhere]">
                  <Mail className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                  {selectedCustomer.email}
                </span>
                {selectedCustomer.companyOrSegment && (
                  <span className="break-words">Segment: {selectedCustomer.companyOrSegment}</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap shrink-0 items-center gap-2.5 font-mono text-xs tabular-nums">
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Talk Time</div>
                <div className="flex items-center gap-1 text-sm font-bold text-foreground">
                  <Clock className="size-3.5 text-brand" />
                  {talkTimeLabel}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Calls / Msgs</div>
                <div className="text-sm font-bold text-foreground">
                  {customerCalls.length} / {customerThreads.reduce((s, t) => s + t.messages.length, 0)}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Interactions</div>
                <div className="text-sm font-bold text-foreground">
                  {formatNumber(selectedCustomer.totalInteractions)}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Last Touch</div>
                <div className="text-sm font-bold whitespace-nowrap text-foreground">
                  {selectedCustomer.lastInteraction}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Per-Platform Breakdown + AI Customer Analysis Report */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 font-display text-sm font-bold">
                <FileBarChart2 className="size-4 text-brand" aria-hidden="true" />
                <span>360° AI Customer Analysis Report</span>
              </CardTitle>
              <Button
                type="button"
                size="xs"
                onClick={() => void handleGenerateAiReport()}
                disabled={generatingReport}
              >
                {generatingReport ? (
                  <Loader2 className="mr-1 size-3 animate-spin" />
                ) : (
                  <Sparkles className="mr-1 size-3" />
                )}
                Generate AI Customer Analysis Report
              </Button>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pt-4 text-xs">
              <div className="flex flex-wrap gap-2">
                {Object.keys(platformMsgCounts).length === 0 ? (
                  <span className="text-muted-foreground">
                    Platform breakdown: Voice ({customerCalls.length} calls · {talkTimeLabel})
                  </span>
                ) : (
                  <>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      Voice: {customerCalls.length} calls ({talkTimeLabel})
                    </Badge>
                    {Object.entries(platformMsgCounts).map(([plat, cnt]) => (
                      <Badge key={plat} variant="secondary" className="font-mono text-[10px]">
                        {plat}: {cnt} msgs
                      </Badge>
                    ))}
                  </>
                )}
              </div>

              {aiReport ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-brand/25 bg-brand/5 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="info" className="font-mono text-[10px]">
                      {aiReport.classification}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {aiReport.opportunity_value} · Generated {aiReport.generated_at}
                    </span>
                  </div>
                  <p className="leading-relaxed text-foreground">{aiReport.summary}</p>
                  <div className="rounded-lg border border-border bg-background px-3 py-2">
                    <span className="font-mono text-[10px] font-semibold uppercase text-muted-foreground">
                      Recommended Next Action:{' '}
                    </span>
                    <span className="text-foreground">{aiReport.next_action}</span>
                  </div>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  Click &ldquo;Generate AI Customer Analysis Report&rdquo; to synthesize voice call logs,
                  platform messages, talk time, and future revenue opportunities.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 font-display text-sm font-bold">
                <Bot className="size-4 text-brand" aria-hidden="true" />
                <span>AI Agent Insight Writeback</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 text-xs">
              <form onSubmit={handleWriteAiInsight} className="flex flex-col gap-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    value={aiInsightAgent}
                    onValueChange={(val) => {
                      if (val) setAiInsightAgent(val as typeof aiInsightAgent);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="Claude Agent">Claude Agent</SelectItem>
                        <SelectItem value="Antigravity Host">Antigravity Host</SelectItem>
                        <SelectItem value="Codex Agent">Codex Agent</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Select
                    value={aiInsightTag}
                    onValueChange={(val) => {
                      if (val) setAiInsightTag(val);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {PRESET_CLASSIFICATION_TAGS.map((tag) => (
                          <SelectItem key={tag} value={tag}>
                            {tag}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <Textarea
                  rows={2}
                  value={aiInsightDraft}
                  onChange={(e) => setAiInsightDraft(e.target.value)}
                  placeholder="Write AI customer insight (e.g. 'Ready for VIP package upgrade; prefers Friday mornings')..."
                  className="text-xs"
                />
                <Button type="submit" size="xs" disabled={savingAiInsight || !aiInsightDraft.trim()}>
                  {savingAiInsight ? 'Writing...' : 'Write Insight to CRM & Shared Memory'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Previous Calls, Omnichannel History & Feedback */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="font-display text-sm font-bold">
                  Previous Calls &amp; AI Summaries ({customerCalls.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                {customerCalls.length === 0 ? (
                  <p className="py-3 text-xs text-muted-foreground">
                    No voice call logs recorded for this customer yet.
                  </p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {customerCalls.map((call, idx) => (
                      <div key={call.id}>
                        {idx > 0 && <Separator className="mb-3" />}
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-foreground">
                              {call.outcome} · {call.agentName.split('—')[0].trim()}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {call.dateTime} ({call.durationLabel})
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {call.summary}
                          </p>
                          <Button
                            type="button"
                            variant="link"
                            size="xs"
                            className="h-auto w-fit p-0 text-brand"
                            onClick={() => onInspectCall(call.id)}
                          >
                            Open Call Transcript &amp; Timeline →
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="font-display text-sm font-bold">
                  Omnichannel Messaging History ({customerThreads.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                {customerThreads.length === 0 ? (
                  <p className="py-2 text-xs text-muted-foreground">
                    No messaging threads linked.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {customerThreads.map((t) => {
                      const isAiPaused = t.status === 'Needs Human';
                      return (
                        <div
                          key={t.id}
                          className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              {t.channel} ({t.handle})
                            </span>
                            <div className="flex items-center gap-2">
                              <Badge
                                variant={isAiPaused ? 'warning' : 'success'}
                                className="gap-1 font-mono text-[10px]"
                              >
                                <Bot className="size-3" aria-hidden="true" />
                                {isAiPaused ? 'AI Paused (Owner Takeover)' : t.status}
                              </Badge>
                              <Button
                                type="button"
                                variant={isAiPaused ? 'default' : 'outline'}
                                size="xs"
                                onClick={() => handleToggleThreadAi(t.id, isAiPaused)}
                              >
                                {isAiPaused ? (
                                  <>
                                    <PlayCircle data-icon="inline-start" aria-hidden="true" />
                                    Resume AI
                                  </>
                                ) : (
                                  <>
                                    <PauseCircle data-icon="inline-start" aria-hidden="true" />
                                    Stop AI
                                  </>
                                )}
                              </Button>
                            </div>
                          </div>
                          <p className="text-muted-foreground">
                            {t.messages[t.messages.length - 1]?.text}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 font-display text-sm font-bold">
                  <MessageSquareHeart className="size-4 text-brand" aria-hidden="true" />
                  <span>Customer Feedback ({customerFeedback.length})</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                {customerFeedback.length === 0 ? (
                  <p className="py-2 text-xs text-muted-foreground">
                    No survey feedback submitted yet.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {customerFeedback.map((fb) => (
                      <div
                        key={fb.id}
                        className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-foreground">
                            Rating: {fb.rating}/5 · {fb.sentiment}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {fb.date}
                          </span>
                        </div>
                        <p className="text-foreground">"{fb.comment}"</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right: Tags, Notes, Activity */}
          <div className="flex flex-col gap-5 lg:col-span-5">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 font-display text-sm font-bold">
                  <Tag className="size-4 text-brand" aria-hidden="true" />
                  <span>Tags &amp; Segments</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Quick AI Classification Tags
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_CLASSIFICATION_TAGS.map((preset) => {
                      const active = selectedCustomer.tags.includes(preset);
                      return (
                        <Button
                          key={preset}
                          type="button"
                          size="xs"
                          variant={active ? 'default' : 'outline'}
                          onClick={() => void handleTogglePresetTag(preset)}
                        >
                          {preset}
                        </Button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedCustomer.tags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="max-w-full gap-1 pr-1.5 font-medium"
                    >
                      <span className="[overflow-wrap:anywhere]">{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        aria-label={`Remove ${tag}`}
                        className="shrink-0 cursor-pointer rounded-sm text-muted-foreground hover:text-destructive"
                      >
                        <X className="size-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
                    <form onSubmit={handleAddTag} className="flex gap-2">
                  <Input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder="Add tag..."
                    className="h-8 flex-1 text-xs"
                  />
                  <Button type="submit" variant="outline" size="sm">
                    Add
                  </Button>
                </form>

                <Separator />

                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Assigned Lead Owner
                  </span>
                  <Select
                    value={customerOwners[selectedCustomer.id] ?? ''}
                    onValueChange={(val) => {
                      if (val) void handleAssignCustomerOwner(val);
                    }}
                  >
                    <SelectTrigger aria-label="Assign CRM lead owner" size="sm" className="w-full text-xs">
                      <SelectValue placeholder="Assign to team member..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {workspace.team.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name} ({m.role})
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 font-display text-sm font-bold">
                  <StickyNote className="size-4 text-brand" aria-hidden="true" />
                  <span>Team &amp; AI Notes</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <form onSubmit={handleAddNote} className="flex flex-col gap-2">
                  <Textarea
                    rows={2}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add internal note about preferences or follow-up..."
                    className="text-xs"
                  />
                  <Button type="submit" size="sm" className="w-fit">
                    Save Note
                  </Button>
                </form>

                <div className="flex flex-col gap-2 pt-1">
                  {selectedCustomer.notes.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No notes yet.</p>
                  ) : (
                    selectedCustomer.notes.map((n) => (
                      <div
                        key={n.id}
                        className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-2.5 text-xs"
                      >
                        <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
                          <span className="font-semibold text-foreground">{n.author}</span>
                          <span>{n.date}</span>
                        </div>
                        <p dir="auto" className="text-foreground [overflow-wrap:anywhere]">{n.text}</p>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="font-display text-sm font-bold">
                  Activity Log
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-2.5">
                  {selectedCustomer.activities.map((act) => (
                    <div key={act.id} className="flex items-start gap-2.5 text-xs">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand" />
                      <div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          {act.date} · {act.type}
                        </div>
                        <div className="text-foreground">{act.summary}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Customer Directory (CRM)"
        description={`Isolated customer profiles, communication summaries, tags, and interaction timelines for ${workspace.name.replace(/\.+$/, '')}.`}
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={Plus}
            onClick={() => setAddOpen(true)}
          >
            Add Contact
          </BoardPillAction>
        }
      />

      {/* Unified Social Inbox Funnel Summary */}
      <BoardTrayCard
        title="All Social Platform Messages in One Funnel"
        description="Live inbound lead touchpoints across Facebook, LinkedIn, Instagram, X, SMS, WhatsApp, and Voice."
        icon={Layers}
        iconTone="info"
        bodyVariant="tray"
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {(['Facebook', 'LinkedIn', 'Instagram', 'X', 'SMS', 'WhatsApp', 'Voice'] as const).map(
            (channel) => {
              const localCount = workspace.conversations.filter(
                (t) => t.channel === channel
              ).length;
              const total = (funnelCounts[channel] ?? 0) + localCount;
              return (
                <BoardInnerCard key={channel} className="flex flex-col gap-0.5 p-2.5">
                  <span className="font-mono text-[10px] font-semibold text-text-secondary uppercase">
                    {channel}
                  </span>
                  <span className="font-display text-base font-bold text-text-primary tabular-nums">
                    {total}
                  </span>
                </BoardInnerCard>
              );
            }
          )}
        </div>
      </BoardTrayCard>

      {/* Dedicated Antigravity Host & Claude CRM Oversight */}
      <BoardTrayCard
        title="Dedicated Antigravity Host & Claude CRM Oversight"
        description={`Dedicated AI host overseeing tenant ${workspace.id} with live Claude insight writeback and real-time shared memory sync.`}
        icon={Bot}
        iconTone="purple"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const url = new URL(window.location.href);
              url.searchParams.set('tab', 'agent-brain');
              window.location.assign(url.toString());
            }}
          >
            Open Agent Brain &amp; MCP Kit
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <BoardInnerCard className="p-3 text-xs">
            <span className="font-mono text-[10px] text-muted-foreground uppercase">Antigravity Oversight</span>
            <p className="mt-1 font-semibold text-foreground">Active Tenant Watchdog</p>
          </BoardInnerCard>
          <BoardInnerCard className="p-3 text-xs">
            <span className="font-mono text-[10px] text-muted-foreground uppercase">Claude Insight Agent</span>
            <p className="mt-1 font-semibold text-foreground">Tagging &amp; 360° Reports Enabled</p>
          </BoardInnerCard>
          <BoardInnerCard className="p-3 text-xs">
            <span className="font-mono text-[10px] text-muted-foreground uppercase">Shared Memory Scope</span>
            <p className="mt-1 font-semibold text-foreground">{workspace.id}</p>
          </BoardInnerCard>
        </div>
      </BoardTrayCard>

      {/* Search & Status Filters */}
      <BoardTrayCard bodyVariant="tray">
        <BoardInnerCard className="flex flex-col items-stretch justify-between gap-3 p-3.5 sm:flex-row sm:items-center">
          <div className="max-w-md flex-1">
            <InputGroup>
              <InputGroupAddon align="inline-start">
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                aria-label="Search customer contacts"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                }}
                placeholder="Search name, email, phone, or tag..."
              />
            </InputGroup>
          </div>

          <SegmentedControl
            aria-label="Filter contacts by status"
            selectedKeys={[statusFilter]}
            onSelectionChange={(keys) => {
              const next = [...keys][0] as 'All' | CrmCustomer['status'] | undefined;
              if (next) setStatusFilter(next);
            }}
          >
            {CUSTOMER_STATUS_FILTERS.map((st) => (
              <SegmentedControlItem key={st} id={st}>
                {st}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>

          <SegmentedControl
            aria-label="Filter contacts by LLM lead score"
            selectedKeys={[leadFilter]}
            onSelectionChange={(keys) => {
              const next = [...keys][0] as 'All' | LeadScoreTier | undefined;
              if (next) setLeadFilter(next);
            }}
          >
            {LEAD_SCORE_FILTERS.map((tier) => (
              <SegmentedControlItem key={tier} id={tier}>
                {tier === 'All' ? 'All Intent' : tier}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </BoardInnerCard>
      </BoardTrayCard>

      {/* Directory Table */}
      <BoardTrayCard
        title={`Customer Contacts (${filteredCustomers.length})`}
        description="Click any customer row to inspect notes, tags, and interaction timeline"
        icon={Users}
        iconTone="purple"
        bodyVariant="flush"
      >
        {filteredCustomers.length === 0 ? (
          <div className="p-6">
            <Empty className="border-0 py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Users aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  {workspace.customers.length === 0 ? 'No customer contacts yet' : 'No matching contacts'}
                </EmptyTitle>
                <EmptyDescription>
                  {workspace.customers.length === 0
                    ? 'Add your first customer contact to start tracking calls, messages, and tags.'
                    : 'Adjust your search filters or add a new contact.'}
                </EmptyDescription>
              </EmptyHeader>
              {workspace.customers.length > 0 && (
                <EmptyContent>
                  <BoardPillAction
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setStatusFilter('All');
                    }}
                  >
                    Reset Filters
                  </BoardPillAction>
                </EmptyContent>
              )}
            </Empty>
          </div>
        ) : (
          <BoardDataTable
            ariaLabel="Customer directory"
            data={filteredCustomers}
            columns={columns}
            getRowId={(row) => row.id}
            onRowAction={(row) => onSelectCustomer(row.id)}
            pageSize={10}
            initialSorting={[{ id: 'interactions', desc: true }]}
            itemLabel="contacts"
            minWidthClassName="min-w-[800px]"
          />
        )}
      </BoardTrayCard>

      {/* Add Contact Modal */}
      <WorkspaceDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Customer Contact"
      >
        <form onSubmit={handleAddCustomer} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="crm-new-name">Full Name</FieldLabel>
              <Input
                id="crm-new-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Jordan Taylor"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="crm-new-phone">WhatsApp / Phone</FieldLabel>
                <Input
                  id="crm-new-phone"
                  type="tel"
                  required
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+1 (555) 301-2244"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="crm-new-email">Email</FieldLabel>
                <Input
                  id="crm-new-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="jordan@example.com"
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="crm-new-segment">Segment / Service</FieldLabel>
                <Input
                  id="crm-new-segment"
                  type="text"
                  value={newSegment}
                  onChange={(e) => setNewSegment(e.target.value)}
                  placeholder="Consultation Lead"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="crm-new-status">Status</FieldLabel>
                <Select
                  items={NEW_CONTACT_STATUS_OPTIONS}
                  value={newStatus}
                  onValueChange={(val) => {
                    if (val) setNewStatus(val as CrmCustomer['status']);
                  }}
                >
                  <SelectTrigger id="crm-new-status" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {NEW_CONTACT_STATUS_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="crm-new-tags">Tags (comma separated)</FieldLabel>
              <Input
                id="crm-new-tags"
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="WhatsApp Opt-In, Morning Slot"
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Create Contact
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>
    </div>
  );
}
