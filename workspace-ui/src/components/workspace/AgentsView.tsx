import { FormEvent, useMemo, useState } from 'react';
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
  Pause,
  Play,
  Plus,
  PowerOff,
  Save,
  Sparkles,
} from 'lucide-react';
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
  const [statusFilter, setStatusFilter] = useState<'All' | AgentStatus>('All');
  const [createOpen, setCreateOpen] = useState(false);
  const [presetPickerOpen, setPresetPickerOpen] = useState(false);

  // Create form state
  const [newName, setNewName] = useState('');
  const [newRoleTitle, setNewRoleTitle] = useState('Booking & Inquiry Concierge');
  const [newLanguage, setNewLanguage] = useState('English (US)');
  const [newVoiceModel, setNewVoiceModel] = useState('Neural Clarity v3 (Warm)');
  const [newGreeting, setNewGreeting] = useState(
    'Hello! Thank you for reaching us. I can help check availability, book a consultation, or send a reminder.'
  );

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

  function handleStatusChange(agentId: string, nextStatus: AgentStatus) {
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
                  detail: `Agent status updated to ${nextStatus} by workspace operator.`,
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
    onShowToast(`Agent status updated to ${nextStatus}.`, 'info');
  }

  function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!editDraft) return;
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
    onShowToast(`Saved configuration for ${editDraft.name}.`, 'success');
  }

  function handleCreateAgent(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const primaryNumber = workspace.phoneNumbers[0]?.number ?? 'Unassigned';
    const created: AIAgent = {
      id: `ag-${Date.now()}`,
      name: newName.trim(),
      roleTitle: newRoleTitle.trim() || 'AI Receptionist',
      status: 'Active',
      assignedNumber: primaryNumber,
      channels: ['Voice', 'WhatsApp', 'Web'],
      callsHandled: 0,
      aiResolutionRate: 92.0,
      avgHandleTime: '0m 00s',
      csat: 5.0,
      voiceModel: newVoiceModel,
      language: newLanguage,
      greetingScript: newGreeting.trim(),
      workingHours: '24/7 Autonomous Coverage',
      escalationThreshold: 'Confidence < 80% or VIP Request',
      autoWhatsAppReminder: true,
      autoEmailReminder: true,
      activityHistory: [
        {
          id: `ah-${Date.now()}`,
          timestamp: 'Just now',
          action: 'Agent Provisioned',
          detail: `Created in ${workspace.name} and linked to ${primaryNumber}.`,
        },
      ],
    };

    onUpdateWorkspace((prev) => ({
      ...prev,
      agents: [created, ...prev.agents],
    }));
    setCreateOpen(false);
    setNewName('');
    onShowToast(`${created.name} created and activated.`, 'success');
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

          {/* Activity History */}
          <Card className="lg:col-span-5">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="font-display text-sm font-bold">
                Agent Activity History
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
    );
  }

  const filteredAgents = workspace.agents.filter(
    (a) => statusFilter === 'All' || a.status === statusFilter
  );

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
        title="AI Receptionist Agents"
        description={`Configure autonomous voice and omnichannel booking agents for ${workspace.name.replace(/\.+$/, '')}.`}
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={Plus}
            onClick={() => setCreateOpen(true)}
          >
            New AI Agent
          </BoardPillAction>
        }
      />

      <StatCards variant="plain" stats={agentOverviewStats} columns={4} />

      {/* Filter Tabs */}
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

      {/* Agent Cards Grid */}
      {filteredAgents.length === 0 ? (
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

                  <BoardPillAction
                    variant="secondary"
                    size="xs"
                    onClick={() => openAgentProfile(agent)}
                    className="text-brand"
                  >
                    Open Profile &amp; Settings
                  </BoardPillAction>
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
                <FieldLabel htmlFor="agent-new-role">Role Title</FieldLabel>
                <Input
                  id="agent-new-role"
                  type="text"
                  value={newRoleTitle}
                  onChange={(e) => setNewRoleTitle(e.target.value)}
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
