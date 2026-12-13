import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  Clock,
  Coins,
  Globe2,
  Hash,
  Link2,
  Pause,
  Phone,
  Play,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  connectProvisioningNumber,
  getPlatformBillingSummary,
  getWorkspaceAuthHeaders,
  listProvisioningNumbers,
  purchaseProvisioningNumber,
  searchProvisioningNumbers,
  updateProvisioningNumber,
} from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { AvailablePhoneNumber, PhoneNumberRecord, WorkspaceTenant } from '../../types/workspace';
import { formatNumber } from '../../utils/formatters';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardStatusTile,
  BoardTrayCard,
} from './BoardSurface';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

interface PhoneNumbersViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const UNASSIGNED_AGENT = '__unassigned__';

const REGION_OPTIONS = [
  { label: 'United States (US)', value: 'US' },
  { label: 'United Kingdom (UK)', value: 'UK' },
  { label: 'Australia (AU)', value: 'AU' },
  { label: 'Europe (EU)', value: 'EU' },
  { label: 'Canada (CA)', value: 'CA' },
  { label: 'Other International', value: 'Other' },
];

export function PhoneNumbersView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
}: PhoneNumbersViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [setupMode, setSetupMode] = useState<'buy' | 'connect'>('buy');
  const [regionCode, setRegionCode] = useState('US');
  const [areaCode, setAreaCode] = useState('415');
  const [availableNumbers, setAvailableNumbers] = useState<AvailablePhoneNumber[]>([]);
  const [searchingNumbers, setSearchingNumbers] = useState(false);
  const [selectedAvailable, setSelectedAvailable] = useState<AvailablePhoneNumber | null>(null);
  const [existingPhone, setExistingPhone] = useState('');
  const [existingLabel, setExistingLabel] = useState('Main Business Line');
  const [assignAgentId, setAssignAgentId] = useState<string>(
    workspace.agents[0]?.id ?? UNASSIGNED_AGENT
  );
  const [provisioning, setProvisioning] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [provisionedNumber, setProvisionedNumber] = useState<string | null>(null);
  const [balanceCents, setBalanceCents] = useState<number>(0);
  const [planTier, setPlanTier] = useState<string>(workspace.planTier || 'free');

  useEffect(() => {
    let active = true;
    getPlatformBillingSummary(workspace.id).then(({ data }) => {
      if (!active) return;
      setBalanceCents(data.voiceBalanceCents ?? 0);
      setPlanTier(data.tier ?? workspace.planTier ?? 'free');
    });
    listProvisioningNumbers(workspace.id).then(({ data, source }) => {
      if (!active || source !== 'live' || data.length === 0) return;
      onUpdateWorkspace((prev) => {
        const mapped: PhoneNumberRecord[] = data.map((n, idx) => {
          const existing = prev.phoneNumbers.find(
            (p) => p.id === n.id || p.number === n.phone_number
          );
          const backendAssigned = String(
            (n as unknown as Record<string, unknown>).assigned_agent ?? ''
          ).trim();
          const matchedAgent = backendAssigned
            ? prev.agents.find(
                (a) => a.id === backendAssigned || a.name === backendAssigned
              )
            : undefined;
          return {
            id: n.id,
            number: n.phone_number,
            country: n.country || 'US',
            region: n.country || 'US',
            status: String(n.status || '').toLowerCase() === 'paused' ? 'Paused' : 'Active',
            assignedAgentId:
              matchedAgent?.id ?? (backendAssigned || existing?.assignedAgentId || null),
            assignedAgentName:
              matchedAgent?.name ?? (backendAssigned || existing?.assignedAgentName || 'Unassigned'),
            type: n.area_code === '800' ? 'Toll-Free' : 'Local',
            monthlyVolume: existing?.monthlyVolume ?? 0,
            provisionedAt: n.created_at ? n.created_at.slice(0, 10) : 'Today',
            isPrimary: idx === 0,
          };
        });
        return { ...prev, phoneNumbers: mapped };
      });
    });
    return () => {
      active = false;
    };
  }, [workspace.id, onUpdateWorkspace]);

  const handleSearchAvailable = useCallback(
    async (targetRegion = regionCode, targetArea = areaCode) => {
      setSearchingNumbers(true);
      const { data } = await searchProvisioningNumbers(targetRegion, targetArea, workspace.id);
      const list = Array.isArray(data.numbers) ? data.numbers.slice(0, 4) : [];
      setAvailableNumbers(list);
      setSelectedAvailable(list[0] ?? null);
      setSearchingNumbers(false);
    },
    [areaCode, regionCode, workspace.id]
  );

  useEffect(() => {
    if (modalOpen && setupMode === 'buy' && availableNumbers.length === 0) {
      void handleSearchAvailable();
    }
  }, [modalOpen, setupMode, availableNumbers.length, handleSearchAvailable]);

  const primaryNumber =
    workspace.phoneNumbers.find((n) => n.isPrimary) ?? workspace.phoneNumbers[0];

  const agentSelectItems = useMemo(
    () => [
      { label: 'Unassigned', value: UNASSIGNED_AGENT },
      ...workspace.agents.map((ag) => ({
        label: ag.name.split('—')[0].trim(),
        value: ag.id,
      })),
    ],
    [workspace.agents]
  );

  const handleReassign = useCallback(
    (numberId: string, nextAgentValue: string) => {
      const targetNum = workspace.phoneNumbers.find((n) => n.id === numberId);
      if (!targetNum) return;

      const resolvedAgentId = nextAgentValue === UNASSIGNED_AGENT ? null : nextAgentValue;
      const nextAgent = workspace.agents.find((a) => a.id === resolvedAgentId);
      const nextAgentName = nextAgent ? nextAgent.name : 'Unassigned';

      onUpdateWorkspace((prev) => ({
        ...prev,
        phoneNumbers: prev.phoneNumbers.map((n) =>
          n.id === numberId
            ? {
                ...n,
                assignedAgentId: resolvedAgentId,
                assignedAgentName: nextAgentName,
              }
            : n
        ),
        agents: prev.agents.map((a) =>
          a.id === resolvedAgentId ? { ...a, assignedNumber: targetNum.number } : a
        ),
        numberHistory: [
          {
            id: `nh-${Date.now()}`,
            number: targetNum.number,
            event: resolvedAgentId ? 'Agent Reassigned' : 'Agent Detached',
            agentName: nextAgentName,
            timestamp: 'Just now',
          },
          ...prev.numberHistory,
        ],
      }));

      onShowToast(
        resolvedAgentId
          ? `${targetNum.number} routed to ${nextAgentName.split('—')[0].trim()}.`
          : `${targetNum.number} set to unassigned.`,
        'info'
      );
      void updateProvisioningNumber(workspace.id, numberId, {
        assigned_agent: nextAgentName,
        agent_id: resolvedAgentId ?? '',
      });
    },
    [onShowToast, onUpdateWorkspace, workspace.agents, workspace.id, workspace.phoneNumbers]
  );

  const handleToggleNumberStatus = useCallback(
    (numberId: string) => {
      const targetNum = workspace.phoneNumbers.find((n) => n.id === numberId);
      if (!targetNum) return;
      const nextStatus: PhoneNumberRecord['status'] =
        targetNum.status === 'Active' ? 'Paused' : 'Active';

      onUpdateWorkspace((prev) => ({
        ...prev,
        phoneNumbers: prev.phoneNumbers.map((n) =>
          n.id === numberId ? { ...n, status: nextStatus } : n
        ),
        numberHistory: [
          {
            id: `nh-${Date.now()}`,
            number: targetNum.number,
            event: `Line ${nextStatus}`,
            agentName: targetNum.assignedAgentName,
            timestamp: 'Just now',
          },
          ...prev.numberHistory,
        ],
      }));

      void updateProvisioningNumber(workspace.id, numberId, {
        status: nextStatus.toLowerCase(),
      });
      onShowToast(
        `${targetNum.number} marked ${nextStatus}.`,
        nextStatus === 'Active' ? 'success' : 'info'
      );
    },
    [onShowToast, onUpdateWorkspace, workspace.id, workspace.phoneNumbers]
  );

  const numberColumns = useMemo<ColumnDef<PhoneNumberRecord>[]>(
    () => [
      {
        id: 'number',
        accessorKey: 'number',
        header: 'Phone Number',
        cell: ({ row }) => (
          <div className="flex items-center gap-2 font-mono font-bold whitespace-nowrap text-foreground tabular-nums">
            <span>{row.original.number}</span>
            {row.original.isPrimary && (
              <Badge variant="info" className="font-mono text-[10px]">
                Primary
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: 'country',
        accessorKey: 'country',
        header: 'Country / Region',
        cell: ({ row }) => (
          <div className="whitespace-nowrap text-foreground">
            <span>{row.original.country}</span>
            <span className="ml-1.5 text-[11px] text-muted-foreground">({row.original.region})</span>
          </div>
        ),
      },
      {
        id: 'type',
        accessorKey: 'type',
        header: 'Type',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground">
            {row.original.type}
          </span>
        ),
      },
      {
        id: 'assignedAgentName',
        accessorKey: 'assignedAgentName',
        header: 'Assigned AI Agent',
        cell: ({ row }) => (
          <Select
            items={agentSelectItems}
            value={row.original.assignedAgentId ?? UNASSIGNED_AGENT}
            onValueChange={(val) => {
              if (val) handleReassign(row.original.id, val);
            }}
          >
            <SelectTrigger
              aria-label={`Assign agent for ${row.original.number}`}
              size="sm"
              className="w-44 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {agentSelectItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        ),
      },
      {
        id: 'monthlyVolume',
        accessorKey: 'monthlyVolume',
        header: '30d Volume',
        cell: ({ row }) => (
          <span className="font-mono whitespace-nowrap text-foreground tabular-nums">
            {row.original.monthlyVolume.toLocaleString()} calls
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === 'Active' ? 'success' : 'warning'}
            className="font-mono"
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="block text-right">Action</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end whitespace-nowrap">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => handleToggleNumberStatus(row.original.id)}
            >
              {row.original.status === 'Active' ? (
                <Pause data-icon="inline-start" aria-hidden="true" />
              ) : (
                <Play data-icon="inline-start" aria-hidden="true" />
              )}
              {row.original.status === 'Active' ? 'Pause' : 'Resume'}
            </Button>
          </div>
        ),
      },
    ],
    [agentSelectItems, handleReassign, handleToggleNumberStatus]
  );

  async function handleBuySelectedNumber(e: FormEvent) {
    e.preventDefault();
    if (!selectedAvailable) {
      onShowToast('Search and select an available number first.', 'warning');
      return;
    }
    const costCents = Math.round((selectedAvailable.monthly_cost_usd ?? 1.5) * 100);
    if (balanceCents < costCents && workspace.subscriptionStatus !== 'Active') {
      onShowToast('Active plan or positive credit balance required before buying a number.', 'warning');
      return;
    }

    setProvisioning(true);
    setProvisionedNumber(null);

    const purchaseRes = await purchaseProvisioningNumber({
      tenant_id: workspace.id,
      phone_number: selectedAvailable.phone_number,
      country: selectedAvailable.country || regionCode,
      area_code: selectedAvailable.area_code || areaCode,
      monthly_cost_usd: selectedAvailable.monthly_cost_usd ?? 1.5,
    });
    if (purchaseRes.requiresTopup) {
      setProvisioning(false);
      onShowToast(
        purchaseRes.errorDetail ||
          'Top up credits or select a plan in Credits & Top-Up before buying a number.',
        'warning'
      );
      return;
    }
    const { data, source } = purchaseRes;
    if (source !== 'live') {
      setProvisioning(false);
      onShowToast(
        purchaseRes.errorDetail || 'Unable to provision phone number on backend. Please try again.',
        'warning'
      );
      return;
    }

    const resolvedAgentId = assignAgentId === UNASSIGNED_AGENT ? null : assignAgentId;
    const assignedAgent = workspace.agents.find((a) => a.id === resolvedAgentId);
    const numStr = data.phone_number || selectedAvailable.phone_number;

    const record: PhoneNumberRecord = {
      id: data.id || `num-${Date.now()}`,
      number: numStr,
      country: data.country || regionCode,
      region: selectedAvailable.region || `${regionCode} Local`,
      status: 'Active',
      assignedAgentId: resolvedAgentId,
      assignedAgentName: assignedAgent ? assignedAgent.name : 'Unassigned',
      type: selectedAvailable.area_code === '800' ? 'Toll-Free' : 'Local',
      monthlyVolume: 0,
      provisionedAt: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    };

    onUpdateWorkspace((prev) => ({
      ...prev,
      phoneNumbers: [...prev.phoneNumbers, record],
      numberHistory: [
        {
          id: `nh-${Date.now()}`,
          number: numStr,
          event: `Number Provisioned (${source})`,
          agentName: record.assignedAgentName,
          timestamp: 'Just now',
        },
        ...prev.numberHistory,
      ],
    }));

    setBalanceCents((prev) => Math.max(0, prev - costCents));
    setProvisioning(false);
    setProvisionedNumber(numStr);
    onShowToast(`New phone number ${numStr} provisioned (${source})!`, 'success');
  }

  async function handleConnectExisting(e: FormEvent) {
    e.preventDefault();
    if (!existingPhone.trim()) {
      onShowToast('Enter your existing business phone number.', 'warning');
      return;
    }
    setProvisioning(true);
    setProvisionedNumber(null);

    const { data, source } = await connectProvisioningNumber({
      tenant_id: workspace.id,
      phone_number: existingPhone.trim(),
      country: regionCode,
      label: existingLabel.trim() || 'Connected Business Line',
    });

    const resolvedAgentId = assignAgentId === UNASSIGNED_AGENT ? null : assignAgentId;
    const assignedAgent = workspace.agents.find((a) => a.id === resolvedAgentId);
    const numStr = data.phone_number || existingPhone.trim();

    const record: PhoneNumberRecord = {
      id: data.id || `num-ext-${Date.now()}`,
      number: numStr,
      country: regionCode,
      region: existingLabel.trim() || 'Connected Existing Line',
      status: 'Active',
      assignedAgentId: resolvedAgentId,
      assignedAgentName: assignedAgent ? assignedAgent.name : 'Unassigned',
      type: 'Local',
      monthlyVolume: 0,
      provisionedAt: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    };

    onUpdateWorkspace((prev) => ({
      ...prev,
      phoneNumbers: [...prev.phoneNumbers, record],
      numberHistory: [
        {
          id: `nh-${Date.now()}`,
          number: numStr,
          event: `Existing Number Connected (${source})`,
          agentName: record.assignedAgentName,
          timestamp: 'Just now',
        },
        ...prev.numberHistory,
      ],
    }));

    setProvisioning(false);
    setProvisionedNumber(numStr);
    setExistingPhone('');
    onShowToast(`Connected existing number ${numStr} (${source})!`, 'success');
  }

  async function handleAutoAssignInstant() {
    setAutoAssigning(true);
    try {
      const res = await fetch('/api/provisioning/numbers/auto-assign', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          business_name: workspace.name,
          country: regionCode || 'US',
          area_code: areaCode || '',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        assigned?: boolean;
        already_assigned?: boolean;
        phone_number?: string;
        number_id?: string;
        country?: string;
        assigned_agent_id?: string;
        assigned_agent?: string;
        reason?: string;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(json.detail || `Auto-assign failed (HTTP ${res.status}).`, 'warning');
        return;
      }
      if (!json.assigned || !json.phone_number) {
        onShowToast(
          json.reason ||
            'No pre-assigned numbers available right now. Connect your existing number or buy a regional line.',
          'info'
        );
        return;
      }
      const numStr = json.phone_number;
      const agentName = json.assigned_agent || workspace.agents[0]?.name || 'AI Receptionist';
      onUpdateWorkspace((prev) => {
        const exists = prev.phoneNumbers.some((p) => p.number === numStr);
        if (exists) return prev;
        const newRec: PhoneNumberRecord = {
          id: json.number_id || `num-${Date.now()}`,
          number: numStr,
          country: json.country || 'US',
          region: 'Auto-Assigned Primary Line',
          status: 'Active',
          assignedAgentId: json.assigned_agent_id || prev.agents[0]?.id || null,
          assignedAgentName: agentName,
          type: 'Local',
          monthlyVolume: 0,
          provisionedAt: new Date().toISOString().slice(0, 10),
          isPrimary: prev.phoneNumbers.length === 0,
        };
        return {
          ...prev,
          contactPhone: prev.contactPhone || numStr,
          phoneNumbers: [newRec, ...prev.phoneNumbers],
          numberHistory: [
            {
              id: `nh-${Date.now()}`,
              number: numStr,
              event: 'Zero-Touch Auto-Assigned',
              agentName,
              timestamp: 'Just now',
            },
            ...prev.numberHistory,
          ],
        };
      });
      onShowToast(
        json.already_assigned
          ? `Workspace already has active line ${numStr}.`
          : `Auto-assigned ${numStr} and wired it to ${agentName}!`,
        'success'
      );
    } catch {
      onShowToast('Network error auto-assigning phone number.', 'warning');
    } finally {
      setAutoAssigning(false);
    }
  }

  function resetModal() {
    setModalOpen(false);
    setProvisionedNumber(null);
    setProvisioning(false);
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Phone Numbers & Routing"
        description={`Connect your existing business line or purchase new regional numbers for ${workspace.name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5 font-mono text-xs tabular-nums">
              <Coins className="size-3.5 text-brand" />
              Balance: ${(balanceCents / 100).toFixed(2)} · {planTier.toUpperCase()}
            </Badge>
            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={Phone}
              disabled={autoAssigning}
              onClick={() => void handleAutoAssignInstant()}
            >
              {autoAssigning ? 'Assigning...' : 'Auto-Assign Number'}
            </BoardPillAction>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Plus}
              onClick={() => setModalOpen(true)}
            >
              Connect or Buy Number
            </BoardPillAction>
          </div>
        }
      />

      {/* Primary Auto-Assigned Number Banner */}
      {primaryNumber && (
        <BoardTrayCard
          title={primaryNumber.number}
          description={`${primaryNumber.region} · ${primaryNumber.country} · Routed to ${primaryNumber.assignedAgentName}`}
          icon={Phone}
          gradientTone="blue"
          action={
            <div className="flex items-center gap-1.5">
              <Badge variant="info" className="font-mono text-[10px] uppercase tracking-wider">
                Primary Line
              </Badge>
              <Badge variant="success" className="font-mono">
                {primaryNumber.status}
              </Badge>
            </div>
          }
          bodyVariant="tray"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <BoardInnerCard className="flex items-center justify-between font-mono text-xs tabular-nums">
              <span className="text-[11px] uppercase text-text-secondary">Monthly Volume</span>
              <span className="font-bold text-text-primary">
                <AnimatedNumber value={primaryNumber.monthlyVolume} /> calls
              </span>
            </BoardInnerCard>
            <BoardInnerCard className="flex items-center justify-between font-mono text-xs">
              <span className="text-[11px] uppercase text-text-secondary">Provisioned</span>
              <span className="font-bold text-text-primary">{primaryNumber.provisionedAt}</span>
            </BoardInnerCard>
          </div>
        </BoardTrayCard>
      )}

      {/* Numbers Table */}
      <BoardTrayCard
        title={`Active Workspace Numbers (${workspace.phoneNumbers.length})`}
        description="Low-latency SIP + WebRTC trunk"
        icon={Hash}
        iconTone="info"
        bodyVariant="flush"
      >
        {workspace.phoneNumbers.length === 0 ? (
          <div className="p-6">
            <Empty className="border-0 py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Phone aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No phone numbers provisioned</EmptyTitle>
                <EmptyDescription>
                  Request an inbound virtual number to connect callers to your AI receptionists.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <BoardPillAction
                  variant="primary"
                  size="sm"
                  leadingIcon={Plus}
                  onClick={() => setModalOpen(true)}
                >
                  Request Number
                </BoardPillAction>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <BoardDataTable
            ariaLabel="Active workspace phone numbers"
            data={workspace.phoneNumbers}
            columns={numberColumns}
            getRowId={(row) => row.id}
            pageSize={8}
            initialSorting={[{ id: 'monthlyVolume', desc: true }]}
            itemLabel="numbers"
            minWidthClassName="min-w-[820px]"
          />
        )}
      </BoardTrayCard>

      {/* Number Assignment History Log */}
      <BoardTrayCard
        title="Number Routing & Assignment History"
        description="Carrier provisioning and agent routing audit trail"
        icon={Clock}
        iconTone="purple"
        bodyVariant="tray"
      >
        {workspace.numberHistory.length === 0 ? (
          <BoardInnerCard className="py-4 text-center text-xs text-text-secondary">
            No routing history events recorded yet.
          </BoardInnerCard>
        ) : (
          <div className="flex flex-col gap-2">
            {workspace.numberHistory.map((item) => (
              <BoardInnerCard
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <BoardStatusTile icon={Phone} tone="info" size="sm" />
                  <span className="font-mono font-semibold text-text-primary">{item.number}</span>
                  <span className="text-text-tertiary">·</span>
                  <span className="font-medium text-text-primary">{item.event}</span>
                  <span className="text-text-secondary">→ {item.agentName}</span>
                </div>
                <span className="font-mono text-[11px] text-text-tertiary">{item.timestamp}</span>
              </BoardInnerCard>
            ))}
          </div>
        )}
      </BoardTrayCard>

      {/* Connect or Buy Number Modal */}
      <WorkspaceDialog
        open={modalOpen}
        onClose={resetModal}
        maxWidthClass="sm:max-w-lg"
        title="Connect or Buy a Phone Number"
        icon={<Globe2 className="size-4 text-brand" />}
      >
        {provisionedNumber ? (
          <div className="flex flex-col gap-4 py-2 text-xs">
            <Alert variant="success">
              <CheckCircle2 aria-hidden="true" />
              <AlertTitle>Phone Number Active</AlertTitle>
              <AlertDescription className="flex flex-col gap-1.5">
                <span>Your line is live and routed to your AI Receptionist squad.</span>
                <span className="font-mono text-base font-bold text-foreground tabular-nums">
                  {provisionedNumber}
                </span>
              </AlertDescription>
            </Alert>
            <div className="flex justify-end">
              <Button type="button" size="sm" onClick={resetModal}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 text-xs">
            <ToggleGroup
              variant="outline"
              size="sm"
              value={[setupMode]}
              onValueChange={(vals) => {
                if (vals[0] === 'buy' || vals[0] === 'connect') setSetupMode(vals[0]);
              }}
              className="w-full"
            >
              <ToggleGroupItem value="buy" className="flex-1 gap-1.5">
                <Search className="size-3.5" />
                Browse &amp; Buy New Number
              </ToggleGroupItem>
              <ToggleGroupItem value="connect" className="flex-1 gap-1.5">
                <Link2 className="size-3.5" />
                Connect Existing Number
              </ToggleGroupItem>
            </ToggleGroup>

            {setupMode === 'buy' ? (
              <form onSubmit={handleBuySelectedNumber} className="flex flex-col gap-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor="num-region-select">Region</FieldLabel>
                    <Select
                      items={REGION_OPTIONS}
                      value={regionCode}
                      onValueChange={(val) => {
                        if (val) {
                          setRegionCode(val);
                          void handleSearchAvailable(val, areaCode);
                        }
                      }}
                    >
                      <SelectTrigger id="num-region-select" className="w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {REGION_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="num-area-code">Area Code</FieldLabel>
                    <div className="flex gap-1.5">
                      <Input
                        id="num-area-code"
                        value={areaCode}
                        onChange={(e) => setAreaCode(e.target.value)}
                        placeholder="415"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={searchingNumbers}
                        onClick={() => void handleSearchAvailable()}
                      >
                        <Search className="size-3.5" />
                      </Button>
                    </div>
                  </Field>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Available Numbers ({regionCode})</span>
                    <span className="font-mono">Balance: ${(balanceCents / 100).toFixed(2)}</span>
                  </div>
                  {searchingNumbers ? (
                    <div className="flex items-center justify-center gap-2 rounded-xl border py-6 text-muted-foreground">
                      <Spinner />
                      <span>Searching regional numbers...</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {availableNumbers.map((item) => {
                        const isPicked = selectedAvailable?.phone_number === item.phone_number;
                        return (
                          <button
                            key={item.phone_number}
                            type="button"
                            onClick={() => setSelectedAvailable(item)}
                            className={`flex flex-col gap-0.5 rounded-xl border p-2.5 text-left transition-colors ${
                              isPicked
                                ? 'border-brand bg-accent/40'
                                : 'border-border hover:bg-muted/50'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-foreground">
                                {item.phone_number}
                              </span>
                              <Badge variant="outline" className="font-mono text-[10px]">
                                ${item.monthly_cost_usd.toFixed(2)}/mo
                              </Badge>
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                              {item.region || item.country}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <Field>
                  <FieldLabel htmlFor="num-assign-agent">Route Immediately To AI Agent</FieldLabel>
                  <Select
                    items={agentSelectItems}
                    value={assignAgentId}
                    onValueChange={(val) => {
                      if (val) setAssignAgentId(val);
                    }}
                  >
                    <SelectTrigger id="num-assign-agent" className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {agentSelectItems.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" size="sm" onClick={resetModal}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={provisioning || !selectedAvailable}>
                    {provisioning ? <Spinner data-icon="inline-start" /> : <Sparkles data-icon="inline-start" />}
                    {provisioning ? 'Provisioning...' : 'Buy & Provision Number'}
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleConnectExisting} className="flex flex-col gap-3.5">
                <Field>
                  <FieldLabel htmlFor="num-existing-phone">Your Existing Business Phone</FieldLabel>
                  <Input
                    id="num-existing-phone"
                    type="tel"
                    required
                    value={existingPhone}
                    onChange={(e) => setExistingPhone(e.target.value)}
                    placeholder="+1 (415) 555-0192"
                  />
                </Field>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="num-existing-region">Region</FieldLabel>
                    <Select
                      items={REGION_OPTIONS}
                      value={regionCode}
                      onValueChange={(val) => {
                        if (val) setRegionCode(val);
                      }}
                    >
                      <SelectTrigger id="num-existing-region" className="w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {REGION_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="num-existing-label">Line Label</FieldLabel>
                    <Input
                      id="num-existing-label"
                      value={existingLabel}
                      onChange={(e) => setExistingLabel(e.target.value)}
                      placeholder="Front Desk Line"
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="num-connect-agent">Route To AI Agent</FieldLabel>
                  <Select
                    items={agentSelectItems}
                    value={assignAgentId}
                    onValueChange={(val) => {
                      if (val) setAssignAgentId(val);
                    }}
                  >
                    <SelectTrigger id="num-connect-agent" className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {agentSelectItems.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" size="sm" onClick={resetModal}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={provisioning}>
                    {provisioning ? <Spinner data-icon="inline-start" /> : <Link2 data-icon="inline-start" />}
                    {provisioning ? 'Connecting...' : 'Connect Existing Number'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </WorkspaceDialog>
    </div>
  );
}
