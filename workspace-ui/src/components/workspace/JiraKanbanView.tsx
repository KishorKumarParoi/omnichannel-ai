import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Kanban,
  Plus,
  Search,
  UserPlus,
} from 'lucide-react';
import { ToastType } from '../../types/omnibook';
import { WorkspaceTenant } from '../../types/workspace';
import { getInitials } from '../../utils/formatters';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { Textarea } from '@/components/ui/textarea';

export type KanbanColumnId = 'backlog' | 'in_progress' | 'review' | 'done';
export type KanbanPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export interface JiraTask {
  id: string;
  key: string;
  title: string;
  description: string;
  column: KanbanColumnId;
  priority: KanbanPriority;
  assigneeName: string;
  assigneeEmail?: string;
  points: number;
  label: string;
  updatedAt: string;
}

export interface JiraKanbanViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace?: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast?: (msg: string, type?: ToastType) => void;
}

const COLUMNS: Array<{ id: KanbanColumnId; title: string; tone: 'neutral' | 'info' | 'warning' | 'success' }> = [
  { id: 'backlog', title: 'Backlog', tone: 'neutral' },
  { id: 'in_progress', title: 'In Progress', tone: 'info' },
  { id: 'review', title: 'Review', tone: 'warning' },
  { id: 'done', title: 'Done', tone: 'success' },
];

const PRIORITY_BADGE: Record<KanbanPriority, 'secondary' | 'info' | 'warning' | 'destructive'> = {
  Low: 'secondary',
  Medium: 'info',
  High: 'warning',
  Urgent: 'destructive',
};

function buildInitialTasks(workspace: WorkspaceTenant): JiraTask[] {
  const members = workspace.team;
  const firstMember = members[0]?.name || 'Workspace Owner';
  const secondMember = members[1]?.name || firstMember;
  const thirdMember = members[2]?.name || firstMember;

  return [
    {
      id: 'task-1',
      key: 'OMN-101',
      title: 'Configure WhatsApp VIP re-engagement flow',
      description: 'Connect 90-day inactive VIP list to instant WhatsApp slot booking link.',
      column: 'in_progress',
      priority: 'High',
      assigneeName: firstMember,
      points: 5,
      label: 'Growth',
      updatedAt: '10m ago',
    },
    {
      id: 'task-2',
      key: 'OMN-102',
      title: 'Review Q4 Instagram Reels hook scripts',
      description: 'Approve 6 short-form video hooks and safe-zone overlays before batch export.',
      column: 'review',
      priority: 'Medium',
      assigneeName: secondMember,
      points: 3,
      label: 'Creative',
      updatedAt: '1h ago',
    },
    {
      id: 'task-3',
      key: 'OMN-103',
      title: 'Sync GoHighLevel pipeline webhook',
      description: 'Map Hot lead score >= 80 to GHL priority follow-up stage.',
      column: 'backlog',
      priority: 'Urgent',
      assigneeName: thirdMember,
      points: 8,
      label: 'Integrations',
      updatedAt: '2h ago',
    },
    {
      id: 'task-4',
      key: 'OMN-104',
      title: 'Verify Telnyx adaptive voice failover',
      description: 'Confirmed WhatsApp -> voice call fallback triggers under 500ms.',
      column: 'done',
      priority: 'High',
      assigneeName: firstMember,
      points: 3,
      label: 'Voice AI',
      updatedAt: 'Yesterday',
    },
  ];
}

export function JiraKanbanView({
  workspace,
  onShowToast,
}: JiraKanbanViewProps) {
  const [tasks, setTasks] = useState<JiraTask[]>(() => buildInitialTasks(workspace));
  const [search, setSearch] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('All');
  const [createOpen, setCreateOpen] = useState(false);

  // Create task form state
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPriority, setNewPriority] = useState<KanbanPriority>('Medium');
  const [newColumn, setNewColumn] = useState<KanbanColumnId>('backlog');
  const [newAssignee, setNewAssignee] = useState<string>(
    workspace.team[0]?.name || 'Unassigned'
  );
  const [newPoints, setNewPoints] = useState<number>(3);
  const [newLabel, setNewLabel] = useState('Operations');

  const notify = (msg: string, type: ToastType = 'info') => {
    onShowToast?.(msg, type);
  };

  useEffect(() => {
    let active = true;
    fetch(`/api/workspace/jira/tasks?tenant_id=${encodeURIComponent(workspace.id)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.tasks) || data.tasks.length === 0) return;
        setTasks(
          data.tasks.map((t: Record<string, unknown>, idx: number) => ({
            id: String(t.id ?? `remote-${idx}`),
            key: String(t.key ?? `OMN-${200 + idx}`),
            title: String(t.title ?? 'Untitled task'),
            description: String(t.description ?? ''),
            column: (['backlog', 'in_progress', 'review', 'done'].includes(String(t.status ?? t.column))
              ? String(t.status ?? t.column)
              : 'backlog') as KanbanColumnId,
            priority: (['Low', 'Medium', 'High', 'Urgent'].includes(String(t.priority))
              ? String(t.priority)
              : 'Medium') as KanbanPriority,
            assigneeName: String(t.assignee ?? t.assigneeName ?? 'Unassigned'),
            points: Number(t.points ?? 3),
            label: String(t.label ?? 'Workspace'),
            updatedAt: String(t.updated_at ?? 'Synced'),
          }))
        );
      })
      .catch(() => {
        // Stay with local seeded state when offline
      });
    return () => {
      active = false;
    };
  }, [workspace.id]);

  const teamOptions = useMemo(() => {
    const names = workspace.team.map((m) => m.name);
    if (!names.includes('Unassigned')) names.push('Unassigned');
    return names;
  }, [workspace.team]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (assigneeFilter !== 'All' && t.assigneeName !== assigneeFilter) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.key.toLowerCase().includes(q) &&
        !t.label.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, search, assigneeFilter]);

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const nextKey = `OMN-${105 + tasks.length}`;
    const created: JiraTask = {
      id: `task-${Date.now()}`,
      key: nextKey,
      title: newTitle.trim(),
      description: newDescription.trim() || 'Assigned via workspace Jira Kanban.',
      column: newColumn,
      priority: newPriority,
      assigneeName: newAssignee || 'Unassigned',
      points: newPoints,
      label: newLabel.trim() || 'Operations',
      updatedAt: 'Just now',
    };

    setTasks((prev) => [created, ...prev]);
    setCreateOpen(false);
    setNewTitle('');
    setNewDescription('');

    try {
      await fetch('/api/workspace/jira/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: workspace.id,
          key: created.key,
          title: created.title,
          description: created.description,
          column: created.column,
          priority: created.priority,
          assignee: created.assigneeName,
          points: created.points,
          label: created.label,
        }),
      });
    } catch {
      // Offline fallback
    }

    notify(`Created ${created.key} assigned to ${created.assigneeName}.`, 'success');
  }

  async function handleMoveTask(taskId: string, nextColumn: KanbanColumnId) {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, column: nextColumn, updatedAt: 'Just now' } : t))
    );
    try {
      await fetch(`/api/workspace/jira/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant_id: workspace.id, column: nextColumn }),
      });
    } catch {
      // Offline fallback
    }
    const colLabel = COLUMNS.find((c) => c.id === nextColumn)?.title ?? nextColumn;
    notify(`Moved task to ${colLabel}.`, 'info');
  }

  async function handleAssignTask(taskId: string, assigneeName: string) {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, assigneeName, updatedAt: 'Just now' } : t
      )
    );
    try {
      await fetch(`/api/workspace/jira/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant_id: workspace.id, assignee: assigneeName }),
      });
    } catch {
      // Offline fallback
    }
    notify(`Assigned task to ${assigneeName}.`, 'success');
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Jira Kanban Board"
        description="Sprint planning, task creation, and assignment across invited team members."
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={Plus}
            onClick={() => setCreateOpen(true)}
          >
            Create Task
          </BoardPillAction>
        }
      />

      {/* Filter Toolbar */}
      <BoardTrayCard
        title="Sprint Filters & Team Capacity"
        description={`${filteredTasks.length} of ${tasks.length} tasks visible · ${workspace.team.length} invited team members`}
        icon={Kanban}
        iconTone="info"
        bodyVariant="tray"
      >
        <BoardInnerCard className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:max-w-xs">
            <InputGroup>
              <InputGroupAddon>
                <Search className="size-3.5 text-muted-foreground" />
              </InputGroupAddon>
              <InputGroupInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search key, title, or label..."
              />
            </InputGroup>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <UserPlus className="size-3.5" aria-hidden="true" />
              Assignee:
            </span>
            <Select
              value={assigneeFilter}
              onValueChange={(val) => {
                if (val) setAssigneeFilter(val);
              }}
            >
              <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="All">All Team Members</SelectItem>
                  {teamOptions.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </BoardInnerCard>
      </BoardTrayCard>

      {/* 4-Column Kanban Board */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col, colIndex) => {
          const colTasks = filteredTasks.filter((t) => t.column === col.id);
          return (
            <BoardTrayCard
              key={col.id}
              title={`${col.title} (${colTasks.length})`}
              description={
                col.id === 'done'
                  ? 'Completed & verified'
                  : col.id === 'review'
                    ? 'Awaiting owner sign-off'
                    : col.id === 'in_progress'
                      ? 'Active sprint work'
                      : 'Queued next'
              }
              icon={col.id === 'done' ? CheckCircle2 : Kanban}
              iconTone={col.tone}
              bodyVariant="tray"
              bodyClassName="flex flex-col gap-2.5"
            >
              {colTasks.length === 0 ? (
                <BoardInnerCard className="p-4 text-center font-mono text-[11px] text-muted-foreground">
                  No tasks in {col.title}
                </BoardInnerCard>
              ) : (
                colTasks.map((task) => (
                  <BoardInnerCard key={task.id} className="flex flex-col gap-2.5 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold text-brand">
                        {task.key} · {task.label}
                      </span>
                      <Badge variant={PRIORITY_BADGE[task.priority]} className="font-mono text-[10px]">
                        {task.priority}
                      </Badge>
                    </div>

                    <div className="font-semibold leading-snug text-foreground">
                      {task.title}
                    </div>

                    {task.description && (
                      <p className="line-clamp-2 text-[11px] text-muted-foreground">
                        {task.description}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Avatar size="sm" className="size-5">
                          <AvatarFallback className="bg-brand/15 text-[9px] font-bold text-brand">
                            {getInitials(task.assigneeName)}
                          </AvatarFallback>
                        </Avatar>
                        <Select
                          value={task.assigneeName}
                          onValueChange={(val) => {
                            if (val) handleAssignTask(task.id, val);
                          }}
                        >
                          <SelectTrigger className="h-6 border-0 bg-transparent px-1 text-[11px] font-medium shadow-none">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {teamOptions.map((name) => (
                                <SelectItem key={name} value={name}>
                                  {name}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </div>
                      <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                        {task.points} pts
                      </Badge>
                    </div>

                    <div className="flex items-center justify-between border-t border-border/60 pt-2">
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {task.updatedAt}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={colIndex === 0}
                          aria-label={`Move ${task.key} left`}
                          onClick={() => handleMoveTask(task.id, COLUMNS[colIndex - 1].id)}
                        >
                          <ArrowLeft className="size-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={colIndex === COLUMNS.length - 1}
                          aria-label={`Move ${task.key} right`}
                          onClick={() => handleMoveTask(task.id, COLUMNS[colIndex + 1].id)}
                        >
                          <ArrowRight className="size-3" />
                        </Button>
                      </div>
                    </div>
                  </BoardInnerCard>
                ))
              )}
            </BoardTrayCard>
          );
        })}
      </div>

      {/* Create Task Modal */}
      <WorkspaceDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Jira Sprint Task"
      >
        <form onSubmit={handleCreateTask} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="jira-task-title">Task Summary</FieldLabel>
              <Input
                id="jira-task-title"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Launch SMS reactivation workflow for unbooked leads"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="jira-task-desc">Description</FieldLabel>
              <Textarea
                id="jira-task-desc"
                rows={3}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Acceptance criteria, links, or owner notes..."
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="jira-task-assignee">Assign To Team Member</FieldLabel>
                <Select
                  value={newAssignee}
                  onValueChange={(val) => {
                    if (val) setNewAssignee(val);
                  }}
                >
                  <SelectTrigger id="jira-task-assignee" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {teamOptions.map((name) => (
                        <SelectItem key={name} value={name}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="jira-task-priority">Priority</FieldLabel>
                <Select
                  value={newPriority}
                  onValueChange={(val) => {
                    if (val) setNewPriority(val as KanbanPriority);
                  }}
                >
                  <SelectTrigger id="jira-task-priority" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="Low">Low</SelectItem>
                      <SelectItem value="Medium">Medium</SelectItem>
                      <SelectItem value="High">High</SelectItem>
                      <SelectItem value="Urgent">Urgent</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="jira-task-column">Column</FieldLabel>
                <Select
                  value={newColumn}
                  onValueChange={(val) => {
                    if (val) setNewColumn(val as KanbanColumnId);
                  }}
                >
                  <SelectTrigger id="jira-task-column" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {COLUMNS.map((col) => (
                        <SelectItem key={col.id} value={col.id}>
                          {col.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="jira-task-points">Story Points</FieldLabel>
                <Select
                  value={String(newPoints)}
                  onValueChange={(val) => {
                    if (val) setNewPoints(Number(val));
                  }}
                >
                  <SelectTrigger id="jira-task-points" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="1">1 pt</SelectItem>
                      <SelectItem value="2">2 pts</SelectItem>
                      <SelectItem value="3">3 pts</SelectItem>
                      <SelectItem value="5">5 pts</SelectItem>
                      <SelectItem value="8">8 pts</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="jira-task-label">Label</FieldLabel>
                <Input
                  id="jira-task-label"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Create Task
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>
    </div>
  );
}
