import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  RiCheckboxCircleLine,
  RiEmotionHappyLine,
  RiPhoneLine,
  RiSparkling2Line,
} from '@remixicon/react';
import {
  ArrowLeft,
  BellRing,
  Bot,
  Check,
  Code2,
  Copy,
  Layers,
  ListTodo,
  Pause,
  Play,
  Plus,
  PowerOff,
  Radio,
  Save,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  assignAgentTask,
  createWorkspaceAgent,
  deleteWorkspaceAgent,
  deployMarketplaceAgent,
  deployMarketplaceBundle,
  listAgentMarketplaceCatalog,
  listWorkspaceAgents,
  updateWorkspaceAgent,
} from '../../data/apiClient';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { ToastType } from '../../types/omnibook';
import {
  AgentStatus,
  AIAgent,
  MarketplaceAgentTemplate,
  WorkspaceTenant,
} from '../../types/workspace';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import MatrixOrb from '@/components/ui/matrix-orb';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

interface AgentsViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const AGENT_STATUS_OPTIONS: Array<'All' | AgentStatus> = [
  'All',
  'Active',
  'Paused',
  'Inactive',
];

const AGENT_STATUS_VALUES: AgentStatus[] = ['Active', 'Paused', 'Inactive'];

const BASE_VOICE_MODELS = [
  'Neural Clarity v3 (Warm)',
  'Neural Studio (Calm)',
  'Conversational Crisp',
  'Neural British Studio',
];

const NEW_VOICE_ITEMS = [
  { label: 'Neural Clarity v3 (Warm)', value: 'Neural Clarity v3 (Warm)' },
  { label: 'Neural Studio (Calm)', value: 'Neural Studio (Calm)' },
  { label: 'Conversational Crisp', value: 'Conversational Crisp' },
];

const GREETING_PLAYBOOK_PRESETS = [
  {
    id: 'medspa',
    name: 'Medical Spa Concierge',
    script:
      'Thank you for calling! I can help book HydraFacial, laser, or consultation appointments right now across our open rooms.',
  },
  {
    id: 'dental',
    name: 'Dental Clinic Intake',
    script:
      'Welcome to the dental desk! Tell me if you need a routine hygiene cleaning, emergency toothache triage, or insurance check.',
  },
  {
    id: 'salon',
    name: 'Salon VIP Booking',
    script:
      'Hi there! Would you like to reserve a haircut, balayage session, or check same-day stylist openings?',
  },
  {
    id: 'after-hours',
    name: '24/7 After-Hours Priority',
    script:
      'Our front desk is closed for the evening, but I have live calendar access to lock your appointment and text a confirmation.',
  },
];

function getAgentStatusBadge(status: AgentStatus) {
  if (status === 'Active') return 'success' as const;
  if (status === 'Paused') return 'warning' as const;
  return 'secondary' as const;
}

export function AgentsView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
}: AgentsViewProps) {
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'fleet' | 'marketplace'>('marketplace');
  const [statusFilter, setStatusFilter] = useState<'All' | AgentStatus>('All');
  const [createOpen, setCreateOpen] = useState(false);
  const [presetPickerOpen, setPresetPickerOpen] = useState(false);

  // Marketplace 11-agent catalog state
  const [marketplaceCatalog, setMarketplaceCatalog] = useState<MarketplaceAgentTemplate[]>([]);
  const [marketplaceFields, setMarketplaceFields] = useState<{ id: string; label: string }[]>([]);
  const [marketplaceLoading, setMarketplaceLoading] = useState(false);
  const [marketplaceFieldFilter, setMarketplaceFieldFilter] = useState<string>('all');
  const [marketplaceSearch, setMarketplaceSearch] = useState<string>('');
  const [deployingSlug, setDeployingSlug] = useState<string | null>(null);
  const [deployingBundle, setDeployingBundle] = useState(false);
  const [inspectTemplate, setInspectTemplate] = useState<MarketplaceAgentTemplate | null>(null);
  const [totalCatalogMonthlyUsd, setTotalCatalogMonthlyUsd] = useState(0);

  // Create form state
  const [newName, setNewName] = useState('');
  const [newAgentType, setNewAgentType] = useState<
    'receptionist' | 'sales' | 'crm' | 'business' | 'support'
  >('receptionist');
  const [newRoleTitle, setNewRoleTitle] = useState('Booking & Inquiry Concierge');
  const [newLanguage, setNewLanguage] = useState('English (US)');
  const [newVoiceModel, setNewVoiceModel] = useState('Neural Clarity v3 (Warm)');
  const [newGreeting, setNewGreeting] = useState(
    'Hello! Thank you for reaching us. I can help check availability, book a consultation, or send a reminder.'
  );
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDetail, setTaskDetail] = useState('');
  const [assigningTask, setAssigningTask] = useState(false);

  useEffect(() => {
    let active = true;
    listWorkspaceAgents(workspace.id).then(({ data, source }) => {
      if (!active || source !== 'live' || data.length === 0) return;
      onUpdateWorkspace((prev) => {
        const existingIds = new Set(prev.agents.map((a) => a.id));
        const merged = [...data, ...prev.agents.filter((a) => !data.some((d) => d.id === a.id))];
        if (existingIds.size === merged.length && data.every((d) => existingIds.has(d.id))) {
          return prev;
        }
        return { ...prev, agents: merged };
      });
    });
    return () => {
      active = false;
    };
  }, [workspace.id, onUpdateWorkspace]);

  useEffect(() => {
    let active = true;
    setMarketplaceLoading(true);
    listAgentMarketplaceCatalog(workspace.id).then(({ data }) => {
      if (!active) return;
      setMarketplaceCatalog(data.catalog);
      setMarketplaceFields(data.fields);
      setTotalCatalogMonthlyUsd(data.total_catalog_monthly_usd);
      setMarketplaceLoading(false);
    });
    return () => {
      active = false;
    };
  }, [workspace.id, workspace.agents.length]);

  // Selected agent profile editing state
  const selectedAgent =
    workspace.agents.find((a) => a.id === selectedAgentId) ?? null;

  const [editDraft, setEditDraft] = useState<AIAgent | null>(null);

  const editVoiceItems = useMemo(() => {
    const models = [...BASE_VOICE_MODELS];
    if (editDraft?.voiceModel && !models.includes(editDraft.voiceModel)) {
      models.unshift(editDraft.voiceModel);
    }
    return models.map((m) => ({ label: m, value: m }));
  }, [editDraft?.voiceModel]);

  function openAgentProfile(agent: AIAgent) {
    setSelectedAgentId(agent.id);
    setEditDraft({ ...agent });
  }

  async function handleStatusChange(agentId: string, nextStatus: AgentStatus) {
    const { source } = await updateWorkspaceAgent(workspace.id, agentId, { status: nextStatus });
    onUpdateWorkspace((prev) => ({
      ...prev,
      agents: prev.agents.map((a) =>
        a.id === agentId
          ? {
              ...a,
              status: nextStatus,
              activityHistory: [
                {
                  id: `ah-${Date.now()}`,
                  timestamp: 'Just now',
                  action: `Status → ${nextStatus}`,
                  detail: `Agent status updated to ${nextStatus} (${source}).`,
                },
                ...a.activityHistory,
              ],
            }
          : a
      ),
    }));
    if (editDraft && editDraft.id === agentId) {
      setEditDraft({ ...editDraft, status: nextStatus });
    }
    onShowToast(`Agent status updated to ${nextStatus} (${source}).`, 'info');
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!editDraft) return;
    const { source } = await updateWorkspaceAgent(workspace.id, editDraft.id, editDraft);
    onUpdateWorkspace((prev) => ({
      ...prev,
      agents: prev.agents.map((a) =>
        a.id === editDraft.id
          ? {
              ...editDraft,
              activityHistory: [
                {
                  id: `ah-${Date.now()}`,
                  timestamp: 'Just now',
                  action: 'Profile Saved',
                  detail: `Updated greeting script, working hours (${editDraft.workingHours}), and escalation rules.`,
                },
                ...a.activityHistory,
              ],
            }
          : a
      ),
    }));
    onShowToast(`Saved configuration for ${editDraft.name} (${source}).`, 'success');
  }

  async function handleCreateAgent(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const primaryNumber = workspace.phoneNumbers[0]?.number ?? 'Unassigned';
    const { data: created, source } = await createWorkspaceAgent(workspace.id, {
      name: newName.trim(),
      roleTitle: newRoleTitle.trim() || 'AI Receptionist',
      agentType: newAgentType,
      status: 'Active',
      assignedNumber: primaryNumber,
      channels: ['Voice', 'WhatsApp', 'Web'],
      voiceModel: newVoiceModel,
      language: newLanguage,
      greetingScript: newGreeting.trim(),
      workingHours: '24/7 Autonomous Coverage',
      escalationThreshold: 'Confidence < 80% or VIP Request',
      autoWhatsAppReminder: true,
      autoEmailReminder: true,
    });

    onUpdateWorkspace((prev) => ({
      ...prev,
      agents: [created, ...prev.agents],
    }));
    setCreateOpen(false);
    setNewName('');
    onShowToast(`${created.name} created and activated (${source}).`, 'success');
  }

  async function handleDeleteAgent(agent: AIAgent) {
    const { source } = await deleteWorkspaceAgent(workspace.id, agent.id);
    onUpdateWorkspace((prev) => ({
      ...prev,
      agents: prev.agents.filter((a) => a.id !== agent.id),
    }));
    if (selectedAgentId === agent.id) {
      setSelectedAgentId(null);
      setEditDraft(null);
    }
    onShowToast(`Removed agent "${agent.name}" (${source}).`, 'info');
  }

  async function handleDeployMarketplaceAgent(template: MarketplaceAgentTemplate) {
    setDeployingSlug(template.slug);
    const primaryNumber = workspace.phoneNumbers[0]?.number ?? '';
    const { data: created, source } = await deployMarketplaceAgent(workspace.id, {
      slug: template.slug,
      assignedNumber: primaryNumber,
      listedForSale: true,
    });
    onUpdateWorkspace((prev) => ({
      ...prev,
      agents: [created, ...prev.agents.filter((a) => a.id !== created.id)],
    }));
    setMarketplaceCatalog((prev) =>
      prev.map((item) =>
        item.slug === template.slug
          ? { ...item, is_deployed: true, deployed_agent_id: created.id }
          : item
      )
    );
    setDeployingSlug(null);
    onShowToast(
      `Deployed ${template.name} with OmniVoice Squad settings ($${template.price_monthly_usd}/mo · ${source}).`,
      'success'
    );
  }

  async function handleDeployAllMarketplaceSquad() {
    setDeployingBundle(true);
    const primaryNumber = workspace.phoneNumbers[0]?.number ?? '';
    const { data, source } = await deployMarketplaceBundle(workspace.id, {
      squadName: `${workspace.name.replace(/\.+$/, '')} — 11-Agent OmniVoice Squad`,
      assignedNumber: primaryNumber,
    });
    if (data.agents.length > 0) {
      onUpdateWorkspace((prev) => {
        const incomingIds = new Set(data.agents.map((a) => a.id));
        return {
          ...prev,
          agents: [...data.agents, ...prev.agents.filter((a) => !incomingIds.has(a.id))],
        };
      });
      setMarketplaceCatalog((prev) => prev.map((item) => ({ ...item, is_deployed: true })));
    }
    setDeployingBundle(false);
    onShowToast(
      `Provisioned ${data.agents.length} preconfigured agents into your OmniVoice Squad (${data.newlyCreatedCount} new · ${source}).`,
      'success'
    );
  }

  async function handleCopyVapiJson(payload: unknown) {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      onShowToast('Copied OmniVoice Squad member JSON to clipboard.', 'success');
    } catch {
      onShowToast('Unable to copy automatically; select the JSON block manually.', 'info');
    }
  }

  async function handleAssignTask(e: FormEvent) {
    e.preventDefault();
    if (!selectedAgent || !taskTitle.trim()) return;
    setAssigningTask(true);
    const { data: entry, source } = await assignAgentTask(workspace.id, selectedAgent.id, {
      title: taskTitle.trim(),
      detail: taskDetail.trim() || `Assigned via workspace console to ${selectedAgent.name}`,
    });
    onUpdateWorkspace((prev) => ({
      ...prev,
      agents: prev.agents.map((a) =>
        a.id === selectedAgent.id
          ? { ...a, activityHistory: [entry, ...a.activityHistory] }
          : a
      ),
    }));
    setTaskTitle('');
    setTaskDetail('');
    setAssigningTask(false);
    onShowToast(`Assigned task "${entry.action}" (${source}).`, 'success');
  }

  // Detailed Agent Profile Page
  if (selectedAgent && editDraft) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedAgentId(null);
              setEditDraft(null);
            }}
          >
            <ArrowLeft data-icon="inline-start" />
            Back to AI Agents
          </Button>

          <ToggleGroup
            variant="outline"
            size="sm"
            aria-label="Agent operational status"
            value={[selectedAgent.status]}
            onValueChange={(vals) => {
              if (vals[0]) handleStatusChange(selectedAgent.id, vals[0] as AgentStatus);
            }}
          >
            {AGENT_STATUS_VALUES.map((st) => (
              <ToggleGroupItem key={st} value={st}>
                {st}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {/* Agent Summary Metrics */}
        <Card className="rounded-2xl border border-separator-border bg-bg-primary shadow-card ring-0">
          <CardContent className="flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="shrink-0 rounded-xl border border-border bg-muted/40 p-1.5">
                <MatrixOrb
                  state={
                    selectedAgent.status === 'Active'
                      ? 'listening'
                      : selectedAgent.status === 'Paused'
                        ? 'idle'
                        : 'thinking'
                  }
                  size={44}
                  dots={7}
                  color={selectedAgent.status === 'Active' ? '#066eb4' : '#666c75'}
                  className="gap-0 [&>span]:sr-only"
                />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-xl font-bold text-foreground break-words">
                    {selectedAgent.name}
                  </h1>
                  <Badge variant={getAgentStatusBadge(selectedAgent.status)} className="font-mono">
                    {selectedAgent.status}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground break-words">
                  {selectedAgent.roleTitle} · Assigned Line:{' '}
                  <span className="font-mono font-semibold text-foreground">
                    {selectedAgent.assignedNumber}
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono tabular-nums sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Calls Handled</div>
                <div className="text-sm font-bold text-foreground">
                  {selectedAgent.callsHandled.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">AI Resolution</div>
                <div className="text-sm font-bold text-status-success">
                  {selectedAgent.aiResolutionRate}%
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Avg Duration</div>
                <div className="text-sm font-bold text-foreground">
                  {selectedAgent.avgHandleTime}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">CSAT Score</div>
                <div className="text-sm font-bold text-brand">
                  {selectedAgent.csat} / 5.0
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Editable Agent Settings */}
          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
              <CardTitle className="font-display text-sm font-bold">
                Agent Configuration &amp; Behavior
              </CardTitle>
              <span className="font-mono text-[10px] text-muted-foreground">
                Tenant: {workspace.id}
              </span>
            </CardHeader>

            <CardContent className="pt-4">
              <form onSubmit={handleSaveProfile} className="text-xs">
                <FieldGroup className="gap-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="edit-agent-name">Agent Display Name</FieldLabel>
                      <Input
                        id="edit-agent-name"
                        type="text"
                        required
                        value={editDraft.name}
                        onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="edit-agent-role">Role Title</FieldLabel>
                      <Input
                        id="edit-agent-role"
                        type="text"
                        required
                        value={editDraft.roleTitle}
                        onChange={(e) => setEditDraft({ ...editDraft, roleTitle: e.target.value })}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="edit-agent-voice">Voice Profile</FieldLabel>
                      <Select
                        items={editVoiceItems}
                        value={editDraft.voiceModel}
                        onValueChange={(val) => {
                          if (val) setEditDraft({ ...editDraft, voiceModel: val });
                        }}
                      >
                        <SelectTrigger id="edit-agent-voice" className="w-full text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {editVoiceItems.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="edit-agent-lang">Primary Language</FieldLabel>
                      <Input
                        id="edit-agent-lang"
                        type="text"
                        value={editDraft.language}
                        onChange={(e) => setEditDraft({ ...editDraft, language: e.target.value })}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="edit-agent-hours">Operating Schedule</FieldLabel>
                      <Input
                        id="edit-agent-hours"
                        type="text"
                        value={editDraft.workingHours}
                        onChange={(e) => setEditDraft({ ...editDraft, workingHours: e.target.value })}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="edit-agent-escalation">Escalation Rule</FieldLabel>
                      <Input
                        id="edit-agent-escalation"
                        type="text"
                        value={editDraft.escalationThreshold}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, escalationThreshold: e.target.value })
                        }
                      />
                    </Field>
                  </div>

                  <Field>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor="edit-agent-greeting">Receptionist Greeting Script</FieldLabel>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => setPresetPickerOpen((v) => !v)}
                        className="font-mono text-[11px]"
                      >
                        <Sparkles data-icon="inline-start" className="text-brand" />
                        <span>{presetPickerOpen ? 'Hide playbooks' : 'Insert playbook'}</span>
                      </Button>
                    </div>
                    {presetPickerOpen && (
                      <Command className="mb-2">
                        <CommandInput placeholder="Search greeting script presets..." />
                        <CommandList>
                          <CommandEmpty>No matching greeting playbook.</CommandEmpty>
                          <CommandGroup heading="Industry Playbooks">
                            {GREETING_PLAYBOOK_PRESETS.map((preset) => (
                              <CommandItem
                                key={preset.id}
                                value={preset.name}
                                onSelect={() => {
                                  setEditDraft({ ...editDraft, greetingScript: preset.script });
                                  setPresetPickerOpen(false);
                                  onShowToast(`Applied "${preset.name}" script preset.`, 'info');
                                }}
                                className="flex flex-col items-start gap-0.5"
                              >
                                <span className="font-semibold text-foreground">{preset.name}</span>
                                <span className="line-clamp-1 text-[11px] text-muted-foreground">
                                  {preset.script}
                                </span>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    )}
                    <Textarea
                      id="edit-agent-greeting"
                      rows={3}
                      value={editDraft.greetingScript}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, greetingScript: e.target.value })
                      }
                    />
                  </Field>

                  <FieldSet className="rounded-lg border border-border bg-muted/40 p-3">
                    <FieldLegend variant="label" className="flex items-center gap-1.5 text-xs">
                      <BellRing className="size-3.5 text-channel-whatsapp" aria-hidden="true" />
                      <span>Automated Booking Reminders</span>
                    </FieldLegend>
                    <div className="flex flex-wrap gap-4 pt-1">
                      <Field orientation="horizontal" className="w-auto items-center gap-2">
                        <Checkbox
                          id="agent-whatsapp-reminder"
                          checked={editDraft.autoWhatsAppReminder}
                          onCheckedChange={(checked) =>
                            setEditDraft({
                              ...editDraft,
                              autoWhatsAppReminder: checked === true,
                            })
                          }
                        />
                        <FieldLabel htmlFor="agent-whatsapp-reminder" className="cursor-pointer font-normal">
                          Dispatch WhatsApp reminder upon booking
                        </FieldLabel>
                      </Field>
                      <Field orientation="horizontal" className="w-auto items-center gap-2">
                        <Checkbox
                          id="agent-email-reminder"
                          checked={editDraft.autoEmailReminder}
                          onCheckedChange={(checked) =>
                            setEditDraft({
                              ...editDraft,
                              autoEmailReminder: checked === true,
                            })
                          }
                        />
                        <FieldLabel htmlFor="agent-email-reminder" className="cursor-pointer font-normal">
                          Dispatch Email calendar invite
                        </FieldLabel>
                      </Field>
                    </div>
                  </FieldSet>

                  <FieldSet className="rounded-lg border border-border bg-muted/40 p-3">
                    <FieldLegend variant="label" className="flex items-center gap-1.5 text-xs">
                      <Radio className="size-3.5 text-brand" aria-hidden="true" />
                      <span>OmniVoice Squad Settings &amp; Marketplace Listing</span>
                    </FieldLegend>
                    <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="edit-vapi-squad-name">Voice Squad Name</FieldLabel>
                        <Input
                          id="edit-vapi-squad-name"
                          type="text"
                          value={editDraft.vapiSquadConfig?.squad_name ?? ''}
                          placeholder="OmniVoice Enterprise 11-Agent Squad"
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              vapiSquadConfig: {
                                ...(editDraft.vapiSquadConfig ?? {}),
                                squad_name: e.target.value,
                              },
                            })
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="edit-vapi-squad-role">Voice Squad Role</FieldLabel>
                        <Input
                          id="edit-vapi-squad-role"
                          type="text"
                          value={editDraft.vapiSquadConfig?.squad_role ?? ''}
                          placeholder="primary_router / sales_closer / qa_auditor"
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              vapiSquadConfig: {
                                ...(editDraft.vapiSquadConfig ?? {}),
                                squad_role: e.target.value,
                              },
                            })
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="edit-vapi-llm-model">LLM Model</FieldLabel>
                        <Input
                          id="edit-vapi-llm-model"
                          type="text"
                          value={editDraft.vapiSquadConfig?.llm_model ?? 'gpt-4o-mini'}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              vapiSquadConfig: {
                                ...(editDraft.vapiSquadConfig ?? {}),
                                llm_model: e.target.value,
                              },
                            })
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="edit-vapi-transcriber">Transcriber Model</FieldLabel>
                        <Input
                          id="edit-vapi-transcriber"
                          type="text"
                          value={editDraft.vapiSquadConfig?.transcriber_model ?? 'nova-2'}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              vapiSquadConfig: {
                                ...(editDraft.vapiSquadConfig ?? {}),
                                transcriber_model: e.target.value,
                              },
                            })
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="edit-mp-price">Selling Price ($/mo)</FieldLabel>
                        <Input
                          id="edit-mp-price"
                          type="number"
                          min={0}
                          value={editDraft.marketplaceMeta?.price_monthly_usd ?? 99}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              marketplaceMeta: {
                                ...(editDraft.marketplaceMeta ?? {}),
                                price_monthly_usd: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="edit-mp-field">Marketplace Field</FieldLabel>
                        <Input
                          id="edit-mp-field"
                          type="text"
                          value={editDraft.marketplaceMeta?.field_label ?? editDraft.agentType ?? 'Voice'}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              marketplaceMeta: {
                                ...(editDraft.marketplaceMeta ?? {}),
                                field_label: e.target.value,
                              },
                            })
                          }
                        />
                      </Field>
                    </div>
                    <div className="flex flex-wrap gap-4 pt-2">
                      <Field orientation="horizontal" className="w-auto items-center gap-2">
                        <Checkbox
                          id="agent-listed-for-sale"
                          checked={Boolean(editDraft.marketplaceMeta?.is_listed_for_sale)}
                          onCheckedChange={(checked) =>
                            setEditDraft({
                              ...editDraft,
                              marketplaceMeta: {
                                ...(editDraft.marketplaceMeta ?? {}),
                                is_listed_for_sale: checked === true,
                              },
                            })
                          }
                        />
                        <FieldLabel htmlFor="agent-listed-for-sale" className="cursor-pointer font-normal">
                          Listed for sale in AI Agents Marketplace
                        </FieldLabel>
                      </Field>
                      <Field orientation="horizontal" className="w-auto items-center gap-2">
                        <Checkbox
                          id="agent-vapi-denoising"
                          checked={editDraft.vapiSquadConfig?.background_denoising ?? true}
                          onCheckedChange={(checked) =>
                            setEditDraft({
                              ...editDraft,
                              vapiSquadConfig: {
                                ...(editDraft.vapiSquadConfig ?? {}),
                                background_denoising: checked === true,
                              },
                            })
                          }
                        />
                        <FieldLabel htmlFor="agent-vapi-denoising" className="cursor-pointer font-normal">
                          Studio background denoising &amp; barge-in enabled
                        </FieldLabel>
                      </Field>
                    </div>
                  </FieldSet>

                  <div className="flex justify-end pt-1">
                    <Button type="submit" size="sm">
                      <Save data-icon="inline-start" />
                      Save Agent Profile
                    </Button>
                  </div>
                </FieldGroup>
              </form>
            </CardContent>
          </Card>

          {/* Assign Task + Activity History */}
          <div className="flex flex-col gap-5 lg:col-span-5">
            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 font-display text-sm font-bold">
                  <ListTodo className="size-4 text-brand" />
                  <span>Assign Specialized Task</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <form onSubmit={handleAssignTask} className="flex flex-col gap-3 text-xs">
                  <Field>
                    <FieldLabel htmlFor="agent-task-title">Task Title</FieldLabel>
                    <Input
                      id="agent-task-title"
                      required
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      placeholder="e.g., Follow up on VIP Balayage leads"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="agent-task-detail">Instructions</FieldLabel>
                    <Textarea
                      id="agent-task-detail"
                      rows={2}
                      value={taskDetail}
                      onChange={(e) => setTaskDetail(e.target.value)}
                      placeholder="Check CRM inactive leads from last 14 days and offer 10% return perk."
                    />
                  </Field>
                  <Button type="submit" size="sm" disabled={assigningTask}>
                    {assigningTask ? 'Assigning...' : 'Assign Task to Agent'}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="font-display text-sm font-bold">
                  Agent Activity &amp; Task History
                </CardTitle>
              </CardHeader>

            <CardContent className="pt-4">
              {selectedAgent.activityHistory.length === 0 ? (
                <Empty className="border-0 py-8">
                  <EmptyHeader>
                    <EmptyTitle>No activity logged yet</EmptyTitle>
                    <EmptyDescription>
                      Configuration changes and call handling milestones appear here.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="flex flex-col gap-3">
                  {selectedAgent.activityHistory.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {item.action}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {item.timestamp}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {item.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          </div>
        </div>
      </div>
    );
  }

  const filteredAgents = workspace.agents.filter(
    (a) => statusFilter === 'All' || a.status === statusFilter
  );

  const filteredMarketplace = useMemo(() => {
    const q = marketplaceSearch.trim().toLowerCase();
    return marketplaceCatalog.filter((item) => {
      const matchesField =
        marketplaceFieldFilter === 'all' ||
        item.field.toLowerCase() === marketplaceFieldFilter.toLowerCase();
      if (!matchesField) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.field_label.toLowerCase().includes(q) ||
        item.role_title.toLowerCase().includes(q) ||
        item.tagline.toLowerCase().includes(q) ||
        item.capabilities.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [marketplaceCatalog, marketplaceFieldFilter, marketplaceSearch]);

  const activeAgentCount = workspace.agents.filter((a) => a.status === 'Active').length;
  const totalCallsHandled = workspace.agents.reduce((s, a) => s + a.callsHandled, 0);
  const avgAgentResolution = workspace.agents.length
    ? (
        workspace.agents.reduce((s, a) => s + a.aiResolutionRate, 0) /
        workspace.agents.length
      ).toFixed(1)
    : '0.0';
  const avgAgentCsat = workspace.agents.length
    ? (workspace.agents.reduce((s, a) => s + a.csat, 0) / workspace.agents.length).toFixed(1)
    : '—';

  const agentOverviewStats: Stat[] = [
    {
      icon: RiCheckboxCircleLine,
      label: 'Active AI Agents',
      value: `${activeAgentCount} / ${workspace.agents.length}`,
      delta: 'Live fleet',
      deltaColor: activeAgentCount > 0 ? 'lime' : 'neutral',
      tone: 'emerald',
    },
    {
      icon: RiPhoneLine,
      label: 'Total Calls Handled',
      value: totalCallsHandled.toLocaleString(),
      delta: 'All channels',
      deltaColor: 'lime',
      tone: 'blue',
    },
    {
      icon: RiSparkling2Line,
      label: 'Avg AI Resolution',
      value: `${avgAgentResolution}%`,
      delta: 'Autonomous',
      deltaColor: 'lime',
      tone: 'purple',
    },
    {
      icon: RiEmotionHappyLine,
      label: 'Fleet CSAT Rating',
      value: avgAgentCsat === '—' ? '—' : `${avgAgentCsat} / 5`,
      delta: 'Caller rated',
      deltaColor: 'neutral',
      tone: 'orange',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="AI Agents & Voice Squad Marketplace"
        description={`Deploy or sell preconfigured multi-field OmniVoice Squad AI agents and manage autonomous voice agents for ${workspace.name.replace(/\.+$/, '')}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={Layers}
              disabled={deployingBundle}
              onClick={() => void handleDeployAllMarketplaceSquad()}
            >
              {deployingBundle ? 'Deploying 11-Agent Squad...' : 'Deploy All 11 Voice Squad Agents'}
            </BoardPillAction>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Plus}
              onClick={() => setCreateOpen(true)}
            >
              New AI Agent
            </BoardPillAction>
          </div>
        }
      />

      <StatCards variant="plain" stats={agentOverviewStats} columns={4} />

      {/* Section Mode Switcher: Marketplace (11 For Sale) vs My AI Agents */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          aria-label="AI Agents view mode"
          selectedKeys={[activeTab]}
          onSelectionChange={(keys) => {
            const next = [...keys][0] as 'fleet' | 'marketplace' | undefined;
            if (next) setActiveTab(next);
          }}
        >
          <SegmentedControlItem id="marketplace">
            Marketplace ({marketplaceCatalog.length || 11} For Sale)
          </SegmentedControlItem>
          <SegmentedControlItem id="fleet">
            My AI Agents ({workspace.agents.length})
          </SegmentedControlItem>
        </SegmentedControl>

        {activeTab === 'fleet' ? (
          <SegmentedControl
            aria-label="Filter agents by status"
            selectedKeys={[statusFilter]}
            onSelectionChange={(keys) => {
              const next = [...keys][0] as 'All' | AgentStatus | undefined;
              if (next) setStatusFilter(next);
            }}
          >
            {AGENT_STATUS_OPTIONS.map((status) => (
              <SegmentedControlItem key={status} id={status}>
                {status}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        ) : (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShoppingBag className="size-3.5 text-brand" aria-hidden="true" />
            <span>
              Catalog Value:{' '}
              <strong className="font-mono text-foreground">
                ${totalCatalogMonthlyUsd.toLocaleString()}/mo
              </strong>{' '}
              · All preconfigured with OmniVoice Squad routing
            </span>
          </div>
        )}
      </div>

      {activeTab === 'marketplace' ? (
        <div className="flex flex-col gap-4">
          {/* Field Filter Pills + Search */}
          <div className="flex flex-col gap-3 rounded-2xl border border-separator-border bg-bg-primary p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[220px] flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  value={marketplaceSearch}
                  onChange={(e) => setMarketplaceSearch(e.target.value)}
                  placeholder="Search QA, Sales, Voice, Marketing, Healthcare, IT Ops..."
                  className="pl-8 text-xs"
                />
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                Showing {filteredMarketplace.length} of {marketplaceCatalog.length || 11} preconfigured agents
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setMarketplaceFieldFilter('all')}
                className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                  marketplaceFieldFilter === 'all'
                    ? 'border-brand bg-brand/10 text-foreground'
                    : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
                }`}
              >
                All Fields ({marketplaceCatalog.length || 11})
              </button>
              {marketplaceFields.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMarketplaceFieldFilter(f.id)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                    marketplaceFieldFilter === f.id
                      ? 'border-brand bg-brand/10 text-foreground'
                      : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* 11 Preconfigured OmniVoice Squad Agents Grid */}
          {marketplaceLoading && marketplaceCatalog.length === 0 ? (
            <BoardTrayCard bodyVariant="tray">
              <BoardInnerCard className="p-8 text-center text-xs text-muted-foreground">
                Loading 11 preconfigured Voice Squad agents...
              </BoardInnerCard>
            </BoardTrayCard>
          ) : filteredMarketplace.length === 0 ? (
            <BoardTrayCard bodyVariant="tray">
              <BoardInnerCard className="p-6">
                <Empty className="border-0 py-6">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ShoppingBag aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>No marketplace agents match your search</EmptyTitle>
                    <EmptyDescription>
                      Clear the field filter or search query to view all 11 Voice Squad agents.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </BoardInnerCard>
            </BoardTrayCard>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredMarketplace.map((tpl) => {
                const isDeploying = deployingSlug === tpl.slug;
                const sq = tpl.vapi_squad_config;
                return (
                  <BoardTrayCard
                    key={tpl.slug}
                    title={tpl.name}
                    description={tpl.role_title}
                    icon={Bot}
                    iconTone={tpl.is_deployed ? 'success' : 'info'}
                    action={
                      <div className="flex flex-col items-end gap-1">
                        <Badge variant="success" className="shrink-0 font-mono">
                          ${tpl.price_monthly_usd}/mo
                        </Badge>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {tpl.tier} · For Sale
                        </span>
                      </div>
                    }
                    bodyVariant="tray"
                    bodyClassName="flex flex-col gap-2"
                    footer={
                      <div className="flex items-center justify-between gap-2">
                        <BoardPillAction
                          variant="secondary"
                          size="xs"
                          leadingIcon={Code2}
                          onClick={() => setInspectTemplate(tpl)}
                        >
                          Voice Squad Config
                        </BoardPillAction>

                        <BoardPillAction
                          variant={tpl.is_deployed ? 'secondary' : 'primary'}
                          size="xs"
                          leadingIcon={tpl.is_deployed ? Check : Zap}
                          disabled={isDeploying}
                          onClick={() => void handleDeployMarketplaceAgent(tpl)}
                        >
                          {isDeploying
                            ? 'Deploying...'
                            : tpl.is_deployed
                              ? 'Deploy Copy'
                              : 'Deploy / Buy'}
                        </BoardPillAction>
                      </div>
                    }
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="default" className="font-mono text-[10px]">
                        {tpl.field_label}
                      </Badge>
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {tpl.badge}
                      </Badge>
                      {tpl.is_deployed && (
                        <Badge variant="success" className="font-mono text-[10px]">
                          Deployed
                        </Badge>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-text-secondary">
                      {tpl.tagline}
                    </p>

                    {/* Preconfigured Voice Squad Settings Preview */}
                    <BoardInnerCard className="flex flex-col gap-1.5 py-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1 font-semibold text-text-primary">
                          <Radio className="size-3 text-brand" aria-hidden="true" />
                          Voice Squad Settings
                        </span>
                        <span className="font-mono text-[10px] text-status-success">
                          {sq.latency_target_ms ?? 450}ms · {sq.llm_model ?? 'gpt-4o-mini'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 font-mono text-[10px] text-text-secondary">
                        <span>Role: {sq.squad_role ?? tpl.field}</span>
                        <span>Voice: Neural HD ({sq.voice_id || 'studio'})</span>
                        <span>ASR: Realtime HD ({sq.transcriber_model || 'nova-2'})</span>
                        <span>Tools: {(sq.tools ?? []).length} wired</span>
                      </div>
                      {(sq.handoff_targets ?? []).length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px] text-text-secondary">
                          <span className="font-semibold">Squad Handoffs:</span>
                          {(sq.handoff_targets ?? []).map((target) => (
                            <Badge key={target} variant="secondary" className="font-mono text-[9px]">
                              → {target}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </BoardInnerCard>

                    {/* Key Capabilities */}
                    <BoardInnerCard className="flex flex-col gap-1 py-2 text-[11px] text-text-secondary">
                      {tpl.capabilities.slice(0, 3).map((cap) => (
                        <div key={cap} className="flex items-start gap-1.5">
                          <Check className="mt-0.5 size-3 shrink-0 text-status-success" />
                          <span className="leading-snug">{cap}</span>
                        </div>
                      ))}
                    </BoardInnerCard>

                    <BoardInnerCard className="flex flex-wrap gap-1.5 py-2">
                      {tpl.channels.map((ch) => (
                        <Badge key={ch} variant="secondary" className="font-mono text-[10px]">
                          {ch}
                        </Badge>
                      ))}
                    </BoardInnerCard>
                  </BoardTrayCard>
                );
              })}
            </div>
          )}
        </div>
      ) : filteredAgents.length === 0 ? (
        <BoardTrayCard bodyVariant="tray">
          <BoardInnerCard className="p-6">
            <Empty className="border-0 py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Bot aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No agents match this filter</EmptyTitle>
                <EmptyDescription>
                  Switch status filters or create a new AI receptionist.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </BoardInnerCard>
        </BoardTrayCard>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredAgents.map((agent) => (
            <BoardTrayCard
              key={agent.id}
              title={agent.name}
              description={agent.roleTitle}
              icon={Bot}
              iconTone={
                agent.status === 'Active'
                  ? 'info'
                  : agent.status === 'Paused'
                    ? 'warning'
                    : 'neutral'
              }
              action={
                <Badge variant={getAgentStatusBadge(agent.status)} className="shrink-0 font-mono">
                  {agent.status}
                </Badge>
              }
              bodyVariant="tray"
              bodyClassName="flex flex-col gap-2"
              footer={
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {agent.status !== 'Active' ? (
                      <BoardPillAction
                        variant="secondary"
                        size="xs"
                        iconOnly
                        leadingIcon={Play}
                        onClick={() => handleStatusChange(agent.id, 'Active')}
                        aria-label={`Activate ${agent.name}`}
                        title="Activate agent"
                        className="text-status-success"
                      />
                    ) : (
                      <BoardPillAction
                        variant="secondary"
                        size="xs"
                        iconOnly
                        leadingIcon={Pause}
                        onClick={() => handleStatusChange(agent.id, 'Paused')}
                        aria-label={`Pause ${agent.name}`}
                        title="Pause agent"
                        className="text-status-warning"
                      />
                    )}
                    {agent.status !== 'Inactive' && (
                      <BoardPillAction
                        variant="secondary"
                        size="xs"
                        iconOnly
                        leadingIcon={PowerOff}
                        onClick={() => handleStatusChange(agent.id, 'Inactive')}
                        aria-label={`Deactivate ${agent.name}`}
                        title="Deactivate agent"
                        className="text-text-secondary"
                      />
                    )}
                  </div>

                    <div className="flex items-center gap-1.5">
                      <BoardPillAction
                        variant="secondary"
                        size="xs"
                        iconOnly
                        leadingIcon={Trash2}
                        onClick={() => void handleDeleteAgent(agent)}
                        aria-label={`Delete ${agent.name}`}
                        title="Delete agent"
                        className="text-destructive"
                      />
                      <BoardPillAction
                        variant="secondary"
                        size="xs"
                        onClick={() => openAgentProfile(agent)}
                        className="text-brand"
                      >
                        Open Profile &amp; Settings
                      </BoardPillAction>
                    </div>
                </div>
              }
            >
              <BoardInnerCard className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <span className="shrink-0 text-text-secondary">Assigned Number</span>
                <span
                  title={agent.assignedNumber}
                  className="truncate font-mono font-semibold text-text-primary tabular-nums"
                >
                  {agent.assignedNumber}
                </span>
              </BoardInnerCard>

              <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
                <BoardInnerCard className="px-2 py-2">
                  <div className="text-[10px] text-text-secondary">Calls</div>
                  <div className="text-xs font-bold text-text-primary">
                    {agent.callsHandled.toLocaleString()}
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="px-2 py-2">
                  <div className="text-[10px] text-text-secondary">AI Rate</div>
                  <div className="text-xs font-bold text-status-success">
                    {agent.aiResolutionRate}%
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="px-2 py-2">
                  <div className="text-[10px] text-text-secondary">CSAT</div>
                  <div className="text-xs font-bold text-brand">
                    {agent.csat}
                  </div>
                </BoardInnerCard>
              </div>

              <BoardInnerCard className="flex flex-wrap gap-1.5 py-2.5">
                {agent.marketplaceMeta?.field_label && (
                  <Badge variant="default" className="font-mono text-[10px]">
                    {agent.marketplaceMeta.field_label}
                  </Badge>
                )}
                {agent.vapiSquadConfig?.squad_role && (
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    Voice Squad: {agent.vapiSquadConfig.squad_role}
                  </Badge>
                )}
                {agent.marketplaceMeta?.is_listed_for_sale && (
                  <Badge variant="success" className="font-mono text-[10px]">
                    <Tag className="mr-1 size-2.5" aria-hidden="true" />
                    For Sale · ${agent.marketplaceMeta.price_monthly_usd ?? 99}/mo
                  </Badge>
                )}
                {agent.channels.map((ch) => (
                  <Badge key={ch} variant="secondary" className="font-mono text-[10px]">
                    {ch}
                  </Badge>
                ))}
              </BoardInnerCard>
            </BoardTrayCard>
          ))}
        </div>
      )}

      {/* Inspect Preconfigured Voice Squad Settings Modal */}
      <WorkspaceDialog
        open={Boolean(inspectTemplate)}
        onClose={() => setInspectTemplate(null)}
        maxWidthClass="max-w-2xl"
        title={inspectTemplate ? `${inspectTemplate.name} — Voice Squad Config` : 'Voice Squad Config'}
        icon={<Radio className="size-4 text-brand" />}
      >
        {inspectTemplate && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="default" className="font-mono">
                  {inspectTemplate.field_label}
                </Badge>
                <Badge variant="success" className="font-mono">
                  ${inspectTemplate.price_monthly_usd}/mo · Listed for Sale
                </Badge>
                <Badge variant="secondary" className="font-mono">
                  {inspectTemplate.vapi_squad_config.squad_name}
                </Badge>
              </div>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  void handleCopyVapiJson(
                    inspectTemplate.vapi_squad_config.vapi_member_payload ??
                      inspectTemplate.vapi_squad_config
                  )
                }
              >
                <Copy data-icon="inline-start" className="size-3" />
                Copy Squad JSON
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                <div className="text-[10px] text-muted-foreground">LLM</div>
                <div className="font-semibold text-foreground">
                  {inspectTemplate.vapi_squad_config.llm_provider} /{' '}
                  {inspectTemplate.vapi_squad_config.llm_model}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                <div className="text-[10px] text-muted-foreground">Voice Engine</div>
                <div className="font-semibold text-foreground">
                  OmniVoice Neural / {inspectTemplate.vapi_squad_config.voice_id}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                <div className="text-[10px] text-muted-foreground">Transcriber</div>
                <div className="font-semibold text-foreground">
                  OmniVoice Realtime ASR / {inspectTemplate.vapi_squad_config.transcriber_model}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 font-semibold text-foreground">Greeting Script</div>
              <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-muted-foreground">
                {inspectTemplate.greeting_script}
              </div>
            </div>

            <div>
              <div className="mb-1 font-semibold text-foreground">System Instructions</div>
              <div className="rounded-lg border border-border bg-muted/30 p-2.5 leading-relaxed text-muted-foreground">
                {inspectTemplate.instructions}
              </div>
            </div>

            {(inspectTemplate.vapi_squad_config.handoff_destinations ?? []).length > 0 && (
              <div>
                <div className="mb-1 font-semibold text-foreground">
                  OmniVoice Squad Warm-Transfer Handoff Destinations
                </div>
                <div className="flex flex-col gap-1.5">
                  {(inspectTemplate.vapi_squad_config.handoff_destinations ?? []).map((dest) => (
                    <div
                      key={`${dest.target_field}-${dest.assistant_name}`}
                      className="rounded-lg border border-border bg-muted/30 p-2.5"
                    >
                      <div className="font-semibold text-foreground">
                        → {dest.assistant_name}{' '}
                        <span className="font-mono text-[10px] text-brand">
                          ({dest.target_field})
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        Trigger: {dest.condition}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1 font-semibold text-foreground">OmniVoice Squad Member Payload</div>
              <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[10px] leading-relaxed text-foreground">
                {JSON.stringify(
                  inspectTemplate.vapi_squad_config.vapi_member_payload ??
                    inspectTemplate.vapi_squad_config,
                  null,
                  2
                )}
              </pre>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInspectTemplate(null)}
              >
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={deployingSlug === inspectTemplate.slug}
                onClick={async () => {
                  const tpl = inspectTemplate;
                  setInspectTemplate(null);
                  await handleDeployMarketplaceAgent(tpl);
                }}
              >
                <Zap data-icon="inline-start" aria-hidden="true" />
                Deploy Agent (${inspectTemplate.price_monthly_usd}/mo)
              </Button>
            </div>
          </div>
        )}
      </WorkspaceDialog>

      {/* Create AI Agent Modal */}
      <WorkspaceDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        maxWidthClass="max-w-lg"
        title="Create AI Receptionist Agent"
        icon={<Sparkles className="size-4 text-brand" />}
      >
        <form onSubmit={handleCreateAgent} className="text-xs">
          <FieldGroup className="gap-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(
                [
                  { id: 'receptionist', label: 'Receptionist', role: 'AI Concierge & Booking' },
                  { id: 'sales', label: 'Sales Agent', role: 'Outbound & Pipeline Closer' },
                  { id: 'crm', label: 'CRM Analyst', role: 'Customer Retention & Insights' },
                  { id: 'business', label: 'Business Ops', role: 'ERP, Inventory & Finance Ops' },
                  { id: 'support', label: 'Support Desk', role: '24/7 Customer Care & Triage' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setNewAgentType(preset.id);
                    setNewRoleTitle(preset.role);
                  }}
                  className={`rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors ${
                    newAgentType === preset.id
                      ? 'border-brand bg-brand/10 font-semibold text-foreground'
                      : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <Field>
              <FieldLabel htmlFor="agent-new-name">Agent Name</FieldLabel>
              <Input
                id="agent-new-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g., Chloe — Insurance & Intake Desk"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="agent-new-role">Role / Specialty</FieldLabel>
                <Input
                  id="agent-new-role"
                  type="text"
                  value={newRoleTitle}
                  onChange={(e) => setNewRoleTitle(e.target.value)}
                  placeholder="Sales Closer / CRM Analyst / Voice Receptionist"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="agent-new-lang">Language</FieldLabel>
                <Input
                  id="agent-new-lang"
                  type="text"
                  value={newLanguage}
                  onChange={(e) => setNewLanguage(e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="agent-new-voice">Voice Model</FieldLabel>
              <Select
                items={NEW_VOICE_ITEMS}
                value={newVoiceModel}
                onValueChange={(val) => {
                  if (val) setNewVoiceModel(val);
                }}
              >
                <SelectTrigger id="agent-new-voice" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {NEW_VOICE_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="agent-new-greeting">Initial Greeting Script</FieldLabel>
              <Textarea
                id="agent-new-greeting"
                rows={3}
                value={newGreeting}
                onChange={(e) => setNewGreeting(e.target.value)}
              />
            </Field>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                <Check data-icon="inline-start" aria-hidden="true" />
                Provision Agent
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>
    </div>
  );
}
