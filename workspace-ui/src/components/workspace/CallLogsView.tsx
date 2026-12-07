import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeft,
  Bot,
  Clock,
  FileText,
  PhoneCall,
  Search,
  Sparkles,
  User,
} from 'lucide-react';
import {
  CallLogRecord,
  CallOutcome,
  CallStatus,
  WorkspaceTenant,
} from '../../types/workspace';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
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
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface CallLogsViewProps {
  workspace: WorkspaceTenant;
  selectedCallId: string | null;
  onSelectCall: (callId: string | null) => void;
  onOpenCustomer: (customerId: string) => void;
}

const STATUS_OPTIONS: Array<{ label: string; value: 'All' | CallStatus }> = [
  { label: 'All Statuses', value: 'All' },
  { label: 'Answered', value: 'Answered' },
  { label: 'Escalated', value: 'Escalated' },
  { label: 'Missed', value: 'Missed' },
];

const OUTCOME_OPTIONS: Array<{ label: string; value: 'All' | CallOutcome }> = [
  { label: 'All Outcomes', value: 'All' },
  { label: 'Appointment Booked', value: 'Appointment Booked' },
  { label: 'Rescheduled', value: 'Rescheduled' },
  { label: 'Info Provided', value: 'Info Provided' },
  { label: 'Transferred', value: 'Transferred' },
  { label: 'Voicemail', value: 'Voicemail' },
];

const DATE_OPTIONS = [
  { label: 'All Dates', value: 'all' },
  { label: 'Today', value: 'today' },
  { label: 'Last 7d', value: '7d' },
];

function getCallStatusVariant(status: CallStatus) {
  if (status === 'Answered') return 'success' as const;
  if (status === 'Escalated') return 'info' as const;
  return 'destructive' as const;
}

function getSentimentVariant(sentiment: CallLogRecord['sentiment']) {
  if (sentiment === 'Positive') return 'success' as const;
  if (sentiment === 'Neutral') return 'secondary' as const;
  return 'destructive' as const;
}

export function CallLogsView({
  workspace,
  selectedCallId,
  onSelectCall,
  onOpenCustomer,
}: CallLogsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | CallStatus>('All');
  const [outcomeFilter, setOutcomeFilter] = useState<'All' | CallOutcome>('All');
  const [agentFilter, setAgentFilter] = useState<string>('All');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d'>('all');

  const selectedCall: CallLogRecord | null =
    workspace.callLogs.find((c) => c.id === selectedCallId) ?? null;

  const agentOptions = useMemo(
    () => [
      { label: 'All Agents', value: 'All' },
      ...workspace.agents.map((ag) => ({
        label: ag.name.split('—')[0].trim(),
        value: ag.id,
      })),
    ],
    [workspace.agents]
  );

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.callLogs.filter((call) => {
      if (statusFilter !== 'All' && call.status !== statusFilter) return false;
      if (outcomeFilter !== 'All' && call.outcome !== outcomeFilter) return false;
      if (agentFilter !== 'All' && call.agentId !== agentFilter) return false;
      if (dateFilter === 'today' && !call.dateTime.includes('2026-11-25')) {
        return false;
      }
      if (
        q &&
        !call.callerName.toLowerCase().includes(q) &&
        !call.phoneNumber.toLowerCase().includes(q) &&
        !call.summary.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [agentFilter, dateFilter, outcomeFilter, search, statusFilter, workspace.callLogs]);

  const columns = useMemo<ColumnDef<CallLogRecord>[]>(
    () => [
      {
        id: 'caller',
        accessorFn: (row) => row.callerName,
        header: 'Caller',
        cell: ({ row }) => (
          <div>
            <div
              dir="auto"
              title={row.original.callerName}
              className="truncate font-semibold text-foreground"
            >
              {row.original.callerName}
            </div>
            <div className="font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
              {row.original.phoneNumber}
            </div>
          </div>
        ),
      },
      {
        id: 'date',
        accessorKey: 'timestampMs',
        header: 'Date & Time',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-foreground tabular-nums">
            {row.original.dateTime}
          </span>
        ),
      },
      {
        id: 'duration',
        accessorKey: 'durationSec',
        header: 'Duration',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-foreground tabular-nums">
            {row.original.durationLabel}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge variant={getCallStatusVariant(row.original.status)} className="font-mono">
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'agent',
        accessorFn: (row) => row.agentName,
        header: 'AI Agent',
        cell: ({ row }) => (
          <span title={row.original.agentName} className="block max-w-[120px] truncate text-foreground">
            {row.original.agentName.split('—')[0].trim()}
          </span>
        ),
      },
      {
        id: 'outcome',
        accessorKey: 'outcome',
        header: 'Outcome',
        cell: ({ row }) => (
          <span className="font-medium whitespace-nowrap text-foreground">
            {row.original.outcome}
          </span>
        ),
      },
      {
        id: 'summary',
        accessorKey: 'summary',
        enableSorting: false,
        header: 'Summary',
        cell: ({ row }) => (
          <span title={row.original.summary} className="block max-w-[155px] truncate text-muted-foreground">
            {row.original.summary}
          </span>
        ),
      },
      {
        id: 'details',
        enableSorting: false,
        header: () => <span className="block text-right">Details</span>,
        cell: () => <span className="block text-right font-semibold text-brand">Inspect</span>,
      },
    ],
    [],
  );

  function resetFilters() {
    setSearch('');
    setStatusFilter('All');
    setOutcomeFilter('All');
    setAgentFilter('All');
    setDateFilter('all');
  }

  // Call Details View
  if (selectedCall) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSelectCall(null)}
          >
            <ArrowLeft data-icon="inline-start" />
            Back to Call Logs
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenCustomer(selectedCall.customerId)}
          >
            <User data-icon="inline-start" />
            View CRM Profile
          </Button>
        </div>

        {/* Header Card */}
        <Card>
          <CardContent className="flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 dir="auto" className="font-display text-xl font-bold text-foreground break-words">
                  {selectedCall.callerName}
                </h1>
                <Badge variant={getCallStatusVariant(selectedCall.status)} className="font-mono">
                  {selectedCall.status}
                </Badge>
                <Badge variant={getSentimentVariant(selectedCall.sentiment)} className="font-mono">
                  {selectedCall.sentiment} Sentiment
                </Badge>
              </div>
              <div className="font-mono text-xs text-muted-foreground tabular-nums break-words">
                {selectedCall.phoneNumber} · {selectedCall.dateTime} · Outcome:{' '}
                <span className="font-semibold text-foreground">{selectedCall.outcome}</span>
              </div>
            </div>

            <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2.5 font-mono text-xs tabular-nums">
              <div className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-foreground">
                <Clock className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                <span>{selectedCall.durationLabel}</span>
              </div>
              <div className="flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-foreground">
                <Bot className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                <span title={selectedCall.agentName} className="max-w-[240px] truncate">
                  {selectedCall.agentName}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* AI Summary & Transcript */}
          <div className="flex flex-col gap-5 lg:col-span-8">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 font-mono text-xs font-bold uppercase text-brand">
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>AI Call Summary</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p dir="auto" className="text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                  {selectedCall.summary}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 font-display text-sm font-bold">
                  <FileText className="size-4 text-brand" aria-hidden="true" />
                  <span>Call Transcript</span>
                </CardTitle>
              </CardHeader>

              <CardContent className="pt-4">
                {selectedCall.transcript.length === 0 ? (
                  <Empty className="border-0 py-8">
                    <EmptyHeader>
                      <EmptyTitle>No transcript lines recorded</EmptyTitle>
                      <EmptyDescription>
                        No speech-to-text turns were captured for this call.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <ScrollArea className="max-h-[560px] pr-3">
                    <div className="flex flex-col gap-3">
                      {selectedCall.transcript.map((line) => (
                        <div
                          key={line.id}
                          className={`flex flex-col gap-1 rounded-xl border p-3 text-xs ${
                            line.speaker === 'AI Agent'
                              ? 'border-border bg-muted/40'
                              : 'border-brand/20 bg-accent/60'
                          }`}
                        >
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <span
                              className={`font-bold ${
                                line.speaker === 'AI Agent'
                                  ? 'text-brand'
                                  : 'text-foreground'
                              }`}
                            >
                              {line.speaker}
                            </span>
                            <span className="text-muted-foreground tabular-nums">{line.time}</span>
                          </div>
                          <p dir="auto" className="leading-relaxed text-foreground [overflow-wrap:anywhere]">
                            {line.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Interaction Timeline */}
          <Card className="h-fit lg:col-span-4">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="font-display text-sm font-bold">
                Interaction Timeline
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="flex flex-col gap-3">
                {selectedCall.timeline.map((step, i) => (
                  <div key={i} className="flex items-start gap-2.5 text-xs">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" />
                    <div>
                      <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {step.time}
                      </div>
                      <div className="font-medium text-foreground">{step.label}</div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Call Logs & Transcripts"
        description={`Inspect inbound AI receptionist calls, outcomes, recordings, and full transcripts for ${workspace.name.replace(/\.+$/, '')}.`}
      />

      {/* Filters Toolbar */}
      <BoardTrayCard bodyVariant="tray">
        <BoardInnerCard className="grid grid-cols-1 gap-3 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <InputGroup>
              <InputGroupAddon align="inline-start">
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                aria-label="Search call logs"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                }}
                placeholder="Search caller name, phone, or summary..."
              />
            </InputGroup>
          </div>

          <Select
            items={STATUS_OPTIONS}
            value={statusFilter}
            onValueChange={(val) => {
              if (val) {
                setStatusFilter(val as 'All' | CallStatus);
              }
            }}
          >
            <SelectTrigger aria-label="Filter by call status" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            items={OUTCOME_OPTIONS}
            value={outcomeFilter}
            onValueChange={(val) => {
              if (val) {
                setOutcomeFilter(val as 'All' | CallOutcome);
              }
            }}
          >
            <SelectTrigger aria-label="Filter by call outcome" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {OUTCOME_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <Select
              items={agentOptions}
              value={agentFilter}
              onValueChange={(val) => {
                if (val) {
                  setAgentFilter(val);
                }
              }}
            >
              <SelectTrigger aria-label="Filter by AI agent" className="min-w-[135px] flex-1 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {agentOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select
              items={DATE_OPTIONS}
              value={dateFilter}
              onValueChange={(val) => {
                if (val) {
                  setDateFilter(val as 'all' | 'today' | '7d');
                }
              }}
            >
              <SelectTrigger aria-label="Filter by date range" className="w-28 shrink-0 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {DATE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </BoardInnerCard>
      </BoardTrayCard>

      {/* Table */}
      <BoardTrayCard
        title={`Inbound Call Activity (${filteredCalls.length})`}
        description="Click any call row to inspect full AI transcript and timeline"
        icon={PhoneCall}
        iconTone="info"
        bodyVariant="flush"
      >
        {filteredCalls.length === 0 ? (
          <div className="p-6">
            <Empty className="border-0 py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PhoneCall aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No call logs match your filters</EmptyTitle>
                <EmptyDescription>
                  Try clearing your search or switching status/outcome filters.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <BoardPillAction variant="secondary" size="sm" onClick={resetFilters}>
                  Reset Filters
                </BoardPillAction>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <BoardDataTable
            ariaLabel="Call logs"
            data={filteredCalls}
            columns={columns}
            getRowId={(row) => row.id}
            onRowAction={(row) => onSelectCall(row.id)}
            pageSize={6}
            initialSorting={[{ id: 'date', desc: true }]}
            itemLabel="calls"
            minWidthClassName="min-w-[780px]"
          />
        )}
      </BoardTrayCard>
    </div>
  );
}
