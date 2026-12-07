import { FormEvent, useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  Clock,
  Globe2,
  Hash,
  Pause,
  Phone,
  Play,
  Plus,
  Sparkles,
} from 'lucide-react';
import { ToastType } from '../../types/omnibook';
import { PhoneNumberRecord, WorkspaceTenant } from '../../types/workspace';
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

const COUNTRY_OPTIONS = [
  { label: 'United States (+1)', value: 'United States' },
  { label: 'United Kingdom (+44)', value: 'United Kingdom' },
  { label: 'Canada (+1)', value: 'Canada' },
  { label: 'United Arab Emirates (+971)', value: 'UAE' },
  { label: 'Australia (+61)', value: 'Australia' },
];

export function PhoneNumbersView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
}: PhoneNumbersViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [country, setCountry] = useState('United States');
  const [region, setRegion] = useState('Austin, TX (+1-512)');
  const [numberType, setNumberType] = useState<'Local' | 'Toll-Free'>('Local');
  const [assignAgentId, setAssignAgentId] = useState<string>(
    workspace.agents[0]?.id ?? UNASSIGNED_AGENT
  );
  const [provisioning, setProvisioning] = useState(false);
  const [provisionedNumber, setProvisionedNumber] = useState<string | null>(null);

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
    },
    [onShowToast, onUpdateWorkspace, workspace.agents, workspace.phoneNumbers]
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

      onShowToast(
        `${targetNum.number} marked ${nextStatus}.`,
        nextStatus === 'Active' ? 'success' : 'info'
      );
    },
    [onShowToast, onUpdateWorkspace, workspace.phoneNumbers]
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

  function handleRequestNumber(e: FormEvent) {
    e.preventDefault();
    setProvisioning(true);
    setProvisionedNumber(null);

    const digits = Math.floor(1000 + Math.random() * 9000);
    const prefix =
      numberType === 'Toll-Free'
        ? '+1 (888) 492'
        : region.includes('212')
        ? '+1 (212) 555'
        : region.includes('44')
        ? '+44 20 7946'
        : region.includes('971')
        ? '+971 4 512'
        : '+1 (512) 555';
    const generated = `${prefix}-${digits}`;

    const resolvedAgentId = assignAgentId === UNASSIGNED_AGENT ? null : assignAgentId;
    const assignedAgent = workspace.agents.find((a) => a.id === resolvedAgentId);

    setTimeout(() => {
      const record: PhoneNumberRecord = {
        id: `num-${Date.now()}`,
        number: generated,
        country,
        region,
        status: 'Active',
        assignedAgentId: resolvedAgentId,
        assignedAgentName: assignedAgent ? assignedAgent.name : 'Unassigned',
        type: numberType,
        monthlyVolume: 0,
        provisionedAt: 'Nov 25, 2026',
      };

      onUpdateWorkspace((prev) => ({
        ...prev,
        phoneNumbers: [...prev.phoneNumbers, record],
        numberHistory: [
          {
            id: `nh-${Date.now()}`,
            number: generated,
            event: 'Additional Number Provisioned (Sandbox)',
            agentName: record.assignedAgentName,
            timestamp: 'Just now',
          },
          ...prev.numberHistory,
        ],
      }));

      setProvisioning(false);
      setProvisionedNumber(generated);
      onShowToast(`New virtual number ${generated} provisioned!`, 'success');
    }, 850);
  }

  function resetModal() {
    setModalOpen(false);
    setProvisionedNumber(null);
    setProvisioning(false);
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Phone Numbers & DID Routing"
        description={`Manage provisioned inbound virtual numbers, AI agent call routing, and carrier capacity for ${workspace.name}.`}
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={Plus}
            onClick={() => setModalOpen(true)}
          >
            Request Additional Number
          </BoardPillAction>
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

      {/* Request Additional Number Modal */}
      <WorkspaceDialog
        open={modalOpen}
        onClose={resetModal}
        title="Request Additional Virtual Number"
        icon={<Globe2 className="size-4 text-brand" />}
      >
        {provisionedNumber ? (
          <div className="flex flex-col gap-4 py-2 text-xs">
            <Alert variant="success">
              <CheckCircle2 aria-hidden="true" />
              <AlertTitle>Sandbox Number Provisioned</AlertTitle>
              <AlertDescription className="flex flex-col gap-1.5">
                <span>Your new virtual DID line is active and ready for inbound voice routing.</span>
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
          <form onSubmit={handleRequestNumber} className="text-xs">
            <FieldGroup className="gap-3.5">
              <Field>
                <FieldLabel htmlFor="num-country">Country</FieldLabel>
                <Select
                  items={COUNTRY_OPTIONS}
                  value={country}
                  onValueChange={(val) => {
                    if (val) setCountry(val);
                  }}
                >
                  <SelectTrigger id="num-country" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {COUNTRY_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="num-region">Preferred Area / City</FieldLabel>
                <Input
                  id="num-region"
                  type="text"
                  required
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                />
              </Field>

              <Field>
                <FieldLabel>Number Type</FieldLabel>
                <ToggleGroup
                  variant="outline"
                  size="sm"
                  value={[numberType]}
                  onValueChange={(vals) => {
                    if (vals[0]) setNumberType(vals[0] as 'Local' | 'Toll-Free');
                  }}
                >
                  <ToggleGroupItem value="Local" className="flex-1">
                    Local
                  </ToggleGroupItem>
                  <ToggleGroupItem value="Toll-Free" className="flex-1">
                    Toll-Free
                  </ToggleGroupItem>
                </ToggleGroup>
              </Field>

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
                <Button type="submit" size="sm" disabled={provisioning}>
                  {provisioning ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Sparkles data-icon="inline-start" />
                  )}
                  {provisioning ? 'Provisioning...' : 'Provision Sandbox Number'}
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}
      </WorkspaceDialog>
    </div>
  );
}
