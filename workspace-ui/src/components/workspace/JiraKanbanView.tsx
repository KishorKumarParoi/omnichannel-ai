import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Edit3,
  Kanban,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { ToastType } from '../../types/omnibook';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { WorkspaceRole, WorkspaceTenant } from '../../types/workspace';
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
  assigneeMemberId?: string | null;
  assigneeEmail?: string;
  dueDate?: string;
  points: number;
  label: string;
  updatedAt: string;
}

interface BoardMember {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface JiraKanbanViewProps {
  workspace: WorkspaceTenant;
  activeRole?: WorkspaceRole;
  currentUserEmail?: string;
  currentUserName?: string;
  isSampleMode?: boolean;
  onUpdateWorkspace?: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast?: (msg: string, type?: ToastType) => void;
}

const COLUMNS: Array<{ id: KanbanColumnId; title: string; tone: 'neutral' | 'info' | 'warning' | 'success' }> = [
  { id: 'backlog', title: 'To-Do', tone: 'neutral' },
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

function mapColumnSlug(raw: unknown): KanbanColumnId {
  const lower = String(raw ?? '').toLowerCase();
  if (lower.includes('progress')) return 'in_progress';
  if (lower.includes('review')) return 'review';
  if (lower.includes('done') || lower.includes('complete')) return 'done';
  return 'backlog';
}

function normalizePriority(raw: unknown): KanbanPriority {
  const lower = String(raw ?? 'medium').toLowerCase();
  if (lower === 'low') return 'Low';
  if (lower === 'high') return 'High';
  if (lower === 'urgent') return 'Urgent';
  return 'Medium';
}

function buildSampleTasks(workspace: WorkspaceTenant): JiraTask[] {
  const firstMember = workspace.team[0]?.name || 'Workspace Owner';
  const secondMember = workspace.team[1]?.name || firstMember;
  return [
    {
      id: 'sample-task-1',
      key: 'OMN-101',
      title: 'Configure WhatsApp VIP re-engagement flow',
      description: 'Connect 90-day inactive VIP list to instant WhatsApp slot booking link.',
      column: 'in_progress',
      priority: 'High',
      assigneeName: firstMember,
      points: 5,
      label: 'Growth',
      updatedAt: 'Sample',
    },
    {
      id: 'sample-task-2',
      key: 'OMN-102',
      title: 'Review Q4 Instagram Reels hook scripts',
      description: 'Approve short-form video hooks before batch export.',
      column: 'review',
      priority: 'Medium',
      assigneeName: secondMember,
      points: 3,
      label: 'Creative',
      updatedAt: 'Sample',
    },
  ];
}

export function JiraKanbanView({
  workspace,
  activeRole = 'Owner',
  currentUserEmail = '',
  currentUserName = '',
  isSampleMode = false,
  onShowToast,
}: JiraKanbanViewProps) {
  const canCreateAndAssign =
    activeRole === 'FOUNDER' || activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';
  const canDelete = activeRole === 'FOUNDER' || activeRole === 'Owner' || activeRole === 'Manager';

  const [tasks, setTasks] = useState<JiraTask[]>(() =>
    isSampleMode ? buildSampleTasks(workspace) : []
  );
  const [serverMembers, setServerMembers] = useState<BoardMember[]>([]);
  const [loading, setLoading] = useState(!isSampleMode);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('All');
  const [priorityFilter, setPriorityFilter] = useState<string>('All');
  const [onlyMyTasks, setOnlyMyTasks] = useState(activeRole === 'Member');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<KanbanColumnId | null>(null);

  // Create / Edit modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<JiraTask | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formPriority, setFormPriority] = useState<KanbanPriority>('Medium');
  const [formColumn, setFormColumn] = useState<KanbanColumnId>('backlog');
  const [formAssigneeName, setFormAssigneeName] = useState<string>('Unassigned');
  const [formPoints, setFormPoints] = useState<number>(3);
  const [formLabel, setFormLabel] = useState('Operations');
  const [formDueDate, setFormDueDate] = useState('');

  const notify = useCallback(
    (msg: string, type: ToastType = 'info') => {
      onShowToast?.(msg, type);
    },
    [onShowToast]
  );

  const teamMembers = useMemo<BoardMember[]>(() => {
    const byEmail = new Map<string, BoardMember>();
    for (const m of serverMembers) {
      byEmail.set((m.email || m.name).toLowerCase(), m);
    }
    for (const m of workspace.team) {
      const key = (m.email || m.name).toLowerCase();
      if (!byEmail.has(key)) {
        byEmail.set(key, {
          id: m.id,
          name: m.name,
          email: m.email,
          role: m.role,
        });
      }
    }
    return Array.from(byEmail.values());
  }, [serverMembers, workspace.team]);

  const loadBoard = useCallback(
    async (showSpinner = false) => {
      if (isSampleMode) {
        setTasks(buildSampleTasks(workspace));
        setLoading(false);
        return;
      }
      if (showSpinner) setRefreshing(true);
      const headers = getWorkspaceAuthHeaders(workspace.id);
      try {
        const [tasksRes, membersRes] = await Promise.all([
          fetch(`/api/workspace/jira/tasks?tenant_id=${encodeURIComponent(workspace.id)}`, {
            headers,
          }),
          fetch(`/api/workspace/team/members?tenant_id=${encodeURIComponent(workspace.id)}`, {
            headers,
          }),
        ]);
        if (membersRes.ok) {
          const mj = (await membersRes.json().catch(() => ({}))) as {
            members?: Array<{ id: string; name: string; email: string; role: string }>;
          };
          if (Array.isArray(mj.members)) {
            setServerMembers(mj.members);
          }
        }
        if (tasksRes.ok) {
          const tj = (await tasksRes.json().catch(() => ({}))) as {
            tasks?: Array<Record<string, unknown>>;
          };
          const rawTasks = Array.isArray(tj.tasks) ? tj.tasks : [];
          setTasks(
            rawTasks.map((t, idx) => {
              const labels = Array.isArray(t.labels) ? (t.labels as string[]) : [];
              return {
                id: String(t.id ?? `task-${idx}`),
                key: String(t.key ?? `OMN-${101 + idx}`),
                title: String(t.title ?? 'Untitled task'),
                description: String(t.description ?? ''),
                column: mapColumnSlug(t.column ?? t.status ?? t.column_id),
                priority: normalizePriority(t.priority),
                assigneeName: String(
                  t.assignee_name ?? t.assignee ?? 'Unassigned'
                ),
                assigneeMemberId: t.assignee_member_id ? String(t.assignee_member_id) : null,
                assigneeEmail: t.assignee_email ? String(t.assignee_email) : '',
                dueDate: t.due_date ? String(t.due_date) : '',
                points: Number(t.points ?? 3),
                label: String(t.label ?? labels[0] ?? 'Operations'),
                updatedAt: String(t.updated_at ?? 'Synced').slice(0, 16),
              };
            })
          );
        }
      } catch {
        notify('Unable to sync Jira board from server.', 'warning');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isSampleMode, notify, workspace]
  );

  useEffect(() => {
    void loadBoard(false);
  }, [loadBoard]);

  const assigneeOptions = useMemo(() => {
    const names = teamMembers.map((m) => m.name);
    if (!names.includes('Unassigned')) names.push('Unassigned');
    return names;
  }, [teamMembers]);

  function findMemberByName(name: string): BoardMember | undefined {
    const clean = name.trim().toLowerCase();
    return teamMembers.find((m) => m.name.trim().toLowerCase() === clean);
  }

  function isTaskOwnedByCurrentUser(task: JiraTask): boolean {
    const cleanEmail = currentUserEmail.trim().toLowerCase();
    const cleanName = currentUserName.trim().toLowerCase();
    if (cleanEmail && task.assigneeEmail && task.assigneeEmail.toLowerCase() === cleanEmail) {
      return true;
    }
    if (cleanName && task.assigneeName.trim().toLowerCase() === cleanName) {
      return true;
    }
    return false;
  }

  function canMoveTask(task: JiraTask): boolean {
    if (canCreateAndAssign) return true;
    return isTaskOwnedByCurrentUser(task);
  }

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (onlyMyTasks && !isTaskOwnedByCurrentUser(t)) return false;
      if (assigneeFilter !== 'All' && t.assigneeName !== assigneeFilter) return false;
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.key.toLowerCase().includes(q) &&
        !t.label.toLowerCase().includes(q) &&
        !t.assigneeName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, search, assigneeFilter, priorityFilter, onlyMyTasks, currentUserEmail, currentUserName]);

  function openCreateDialog(defaultColumn: KanbanColumnId = 'backlog') {
    setEditingTask(null);
    setFormTitle('');
    setFormDescription('');
    setFormPriority('Medium');
    setFormColumn(defaultColumn);
    setFormAssigneeName(teamMembers[0]?.name || 'Unassigned');
    setFormPoints(3);
    setFormLabel('Operations');
    setFormDueDate('');
    setCreateOpen(true);
  }

  function openEditDialog(task: JiraTask) {
    if (!canCreateAndAssign) return;
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDescription(task.description);
    setFormPriority(task.priority);
    setFormColumn(task.column);
    setFormAssigneeName(task.assigneeName || 'Unassigned');
    setFormPoints(task.points);
    setFormLabel(task.label || 'Operations');
    setFormDueDate(task.dueDate || '');
    setCreateOpen(true);
  }

  async function handleSaveTask(e: FormEvent) {
    e.preventDefault();
    if (!formTitle.trim() || !canCreateAndAssign) return;
    const member = findMemberByName(formAssigneeName);
    setSavingTask(true);

    try {
      if (editingTask) {
        if (isSampleMode) {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === editingTask.id
                ? {
                    ...t,
                    title: formTitle.trim(),
                    description: formDescription.trim(),
                    priority: formPriority,
                    column: formColumn,
                    assigneeName: formAssigneeName,
                    assigneeMemberId: member?.id ?? null,
                    assigneeEmail: member?.email ?? '',
                    points: formPoints,
                    label: formLabel.trim() || 'Operations',
                    dueDate: formDueDate,
                    updatedAt: 'Just now',
                  }
                : t
            )
          );
          setCreateOpen(false);
          notify(`Updated ${editingTask.key}.`, 'success');
          return;
        }

        const res = await fetch(
          `/api/workspace/jira/tasks/${encodeURIComponent(editingTask.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
          {
            method: 'PATCH',
            headers: getWorkspaceAuthHeaders(workspace.id, true),
            body: JSON.stringify({
              tenant_id: workspace.id,
              title: formTitle.trim(),
              description: formDescription.trim(),
              column: formColumn,
              status: formColumn,
              priority: formPriority.toLowerCase(),
              assignee: formAssigneeName,
              assignee_member_id: member?.id ?? null,
              assignee_email: member?.email ?? '',
              due_date: formDueDate || null,
              points: formPoints,
              labels: [formLabel.trim() || 'Operations'],
            }),
          }
        );
        const json = (await res.json().catch(() => ({}))) as { detail?: string };
        if (!res.ok) {
          notify(json.detail || 'Could not update Jira task.', 'warning');
          return;
        }
        setCreateOpen(false);
        notify(`Updated ${editingTask.key} (assigned to ${formAssigneeName}).`, 'success');
        await loadBoard(false);
        return;
      }

      // Create new task
      const nextKey = `OMN-${101 + tasks.length}`;
      if (isSampleMode) {
        const sampleCreated: JiraTask = {
          id: `sample-${Date.now()}`,
          key: nextKey,
          title: formTitle.trim(),
          description: formDescription.trim() || 'Assigned via workspace Jira Kanban.',
          column: formColumn,
          priority: formPriority,
          assigneeName: formAssigneeName,
          assigneeMemberId: member?.id ?? null,
          assigneeEmail: member?.email ?? '',
          dueDate: formDueDate,
          points: formPoints,
          label: formLabel.trim() || 'Operations',
          updatedAt: 'Just now',
        };
        setTasks((prev) => [sampleCreated, ...prev]);
        setCreateOpen(false);
        notify(`Created ${sampleCreated.key} assigned to ${sampleCreated.assigneeName}.`, 'success');
        return;
      }

      const res = await fetch(
        `/api/workspace/jira/tasks?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            key: nextKey,
            column: formColumn,
            status: formColumn,
            title: formTitle.trim(),
            description: formDescription.trim() || 'Assigned via workspace Jira Kanban.',
            priority: formPriority.toLowerCase(),
            assignee: formAssigneeName,
            assignee_member_id: member?.id ?? null,
            assignee_email: member?.email ?? '',
            due_date: formDueDate || null,
            points: formPoints,
            label: formLabel.trim() || 'Operations',
            labels: [formLabel.trim() || 'Operations'],
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        task?: Record<string, unknown>;
        detail?: string;
      };
      if (!res.ok) {
        notify(json.detail || 'Failed to create Jira task.', 'warning');
        return;
      }
      setCreateOpen(false);
      notify(`Created ${String(json.task?.key || nextKey)} assigned to ${formAssigneeName}.`, 'success');
      await loadBoard(false);
    } finally {
      setSavingTask(false);
    }
  }

  async function handleMoveTask(task: JiraTask, nextColumn: KanbanColumnId) {
    if (task.column === nextColumn) return;
    if (!canMoveTask(task)) {
      notify('You can only move tasks assigned to you.', 'warning');
      return;
    }
    const prevCol = task.column;
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, column: nextColumn, updatedAt: 'Just now' } : t))
    );
    if (isSampleMode) {
      notify(`Moved ${task.key} to ${COLUMNS.find((c) => c.id === nextColumn)?.title}.`, 'info');
      return;
    }
    try {
      const res = await fetch(
        `/api/workspace/jira/tasks/${encodeURIComponent(task.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            column: nextColumn,
            status: nextColumn,
          }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { detail?: string };
        setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, column: prevCol } : t)));
        notify(err.detail || 'Could not move task.', 'warning');
        return;
      }
      const colLabel = COLUMNS.find((c) => c.id === nextColumn)?.title ?? nextColumn;
      notify(`Moved ${task.key} to ${colLabel}.`, 'success');
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, column: prevCol } : t)));
      notify('Network error moving task.', 'warning');
    }
  }

  async function handleAssignTask(task: JiraTask, assigneeName: string) {
    if (!canCreateAndAssign) {
      notify('Only Owner, Admin, or Manager can reassign Jira tasks.', 'warning');
      return;
    }
    const member = findMemberByName(assigneeName);
    const prevAssignee = task.assigneeName;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              assigneeName,
              assigneeMemberId: member?.id ?? null,
              assigneeEmail: member?.email ?? '',
              updatedAt: 'Just now',
            }
          : t
      )
    );
    if (isSampleMode) {
      notify(`Assigned ${task.key} to ${assigneeName}.`, 'success');
      return;
    }
    try {
      const res = await fetch(
        `/api/workspace/jira/tasks/${encodeURIComponent(task.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            assignee: assigneeName,
            assignee_member_id: member?.id ?? null,
            assignee_email: member?.email ?? '',
          }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { detail?: string };
        setTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, assigneeName: prevAssignee } : t))
        );
        notify(err.detail || 'Failed to reassign task.', 'warning');
        return;
      }
      notify(`Assigned ${task.key} to ${assigneeName}.`, 'success');
    } catch {
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, assigneeName: prevAssignee } : t))
      );
      notify('Network error reassigning task.', 'warning');
    }
  }

  async function handleDeleteTask(task: JiraTask) {
    if (!canDelete) {
      notify('Only Owner or Admin can delete Jira tasks.', 'warning');
      return;
    }
    const snapshot = tasks;
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    if (isSampleMode) {
      notify(`Deleted ${task.key}.`, 'info');
      return;
    }
    try {
      const res = await fetch(
        `/api/workspace/jira/tasks/${encodeURIComponent(task.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'DELETE',
          headers: getWorkspaceAuthHeaders(workspace.id),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { detail?: string };
        setTasks(snapshot);
        notify(err.detail || 'Failed to delete task.', 'warning');
        return;
      }
      notify(`Deleted ${task.key} from Kanban board.`, 'info');
    } catch {
      setTasks(snapshot);
      notify('Network error deleting task.', 'warning');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Jira Kanban Board"
        description={
          canCreateAndAssign
            ? 'Create sprint tasks, assign them to workspace members, and drag cards across To-Do, In Progress, Review, and Done.'
            : 'View sprint tasks and drag or update the status of tasks assigned to you.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={RefreshCw}
              disabled={refreshing}
              onClick={() => void loadBoard(true)}
            >
              {refreshing ? 'Syncing...' : 'Sync Board'}
            </BoardPillAction>
            {canCreateAndAssign && (
              <BoardPillAction
                variant="primary"
                size="sm"
                leadingIcon={Plus}
                onClick={() => openCreateDialog('backlog')}
              >
                New Task
              </BoardPillAction>
            )}
          </div>
        }
      />

      {/* Filter & Sprint Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="w-64">
            <InputGroupAddon>
              <Search className="size-3.5 text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search key, title, assignee..."
            />
          </InputGroup>

          <Select
            value={assigneeFilter}
            onValueChange={(v) => {
              if (v) setAssigneeFilter(v);
            }}
          >
            <SelectTrigger className="h-9 w-44 text-xs">
              <SelectValue placeholder="All Members" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="All">All Assignees</SelectItem>
                {assigneeOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={priorityFilter}
            onValueChange={(v) => {
              if (v) setPriorityFilter(v);
            }}
          >
            <SelectTrigger className="h-9 w-36 text-xs">
              <SelectValue placeholder="All Priorities" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="All">All Priorities</SelectItem>
                <SelectItem value="Urgent">Urgent</SelectItem>
                <SelectItem value="High">High</SelectItem>
                <SelectItem value="Medium">Medium</SelectItem>
                <SelectItem value="Low">Low</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Button
            type="button"
            size="sm"
            variant={onlyMyTasks ? 'default' : 'outline'}
            onClick={() => setOnlyMyTasks((prev) => !prev)}
          >
            My Assigned Tasks
          </Button>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <Badge variant="outline" className="font-mono text-[10px]">
            {filteredTasks.length} / {tasks.length} tasks
          </Badge>
          <Badge variant="success" className="font-mono text-[10px]">
            <CheckCircle2 className="mr-1 size-3" />
            {tasks.filter((t) => t.column === 'done').reduce((acc, t) => acc + t.points, 0)} pts done
          </Badge>
        </div>
      </div>

      {loading ? (
        <BoardInnerCard className="p-10 text-center text-xs text-muted-foreground">
          Loading live Jira Kanban board...
        </BoardInnerCard>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col, colIdx) => {
            const colTasks = filteredTasks.filter((t) => t.column === col.id);
            const isDropTarget = dragOverColumn === col.id;
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverColumn !== col.id) setDragOverColumn(col.id);
                }}
                onDragLeave={() => {
                  if (dragOverColumn === col.id) setDragOverColumn(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverColumn(null);
                  const droppedId = e.dataTransfer.getData('text/plain') || draggedTaskId;
                  setDraggedTaskId(null);
                  if (!droppedId) return;
                  const targetTask = tasks.find((t) => t.id === droppedId);
                  if (targetTask) {
                    void handleMoveTask(targetTask, col.id);
                  }
                }}
                className={`rounded-2xl transition-all ${
                  isDropTarget ? 'ring-2 ring-brand/60 bg-brand/5' : ''
                }`}
              >
                <BoardTrayCard
                  title={col.title}
                  icon={Kanban}
                  iconTone={col.tone}
                  action={
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {colTasks.length}
                      </Badge>
                      {canCreateAndAssign && (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Add task to ${col.title}`}
                          onClick={() => openCreateDialog(col.id)}
                        >
                          <Plus className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  }
                  bodyVariant="tray"
                  bodyClassName="flex min-h-[260px] flex-col gap-2.5"
                >
                  {colTasks.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center text-[11px] text-muted-foreground">
                      <span>No tasks in {col.title}</span>
                      {canCreateAndAssign && col.id === 'backlog' && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="mt-2"
                          onClick={() => openCreateDialog('backlog')}
                        >
                          <Plus className="mr-1 size-3" />
                          Create &amp; Assign Task
                        </Button>
                      )}
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const movable = canMoveTask(task);
                      return (
                        <BoardInnerCard
                          key={task.id}
                          draggable={movable}
                          onDragStart={(e) => {
                            if (!movable) return;
                            setDraggedTaskId(task.id);
                            e.dataTransfer.setData('text/plain', task.id);
                          }}
                          onDragEnd={() => {
                            setDraggedTaskId(null);
                            setDragOverColumn(null);
                          }}
                          className={`flex flex-col gap-2.5 p-3 text-xs ${
                            movable ? 'cursor-grab active:cursor-grabbing' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[10px] font-bold text-brand">
                                {task.key}
                              </span>
                              <Badge variant={PRIORITY_BADGE[task.priority]} className="font-mono text-[9px]">
                                {task.priority}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1">
                              {canCreateAndAssign && (
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={`Edit ${task.key}`}
                                  onClick={() => openEditDialog(task)}
                                >
                                  <Edit3 className="size-3" />
                                </Button>
                              )}
                              {canDelete && (
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={`Delete ${task.key}`}
                                  onClick={() => void handleDeleteTask(task)}
                                  className="text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 className="size-3" />
                                </Button>
                              )}
                            </div>
                          </div>

                          <div>
                            <div className="font-semibold text-foreground leading-snug">
                              {task.title}
                            </div>
                            {task.description && (
                              <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                                {task.description}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[10px]">
                              {task.label}
                            </Badge>
                            <Badge variant="secondary" className="font-mono text-[10px]">
                              {task.points} pts
                            </Badge>
                            {task.dueDate && (
                              <Badge variant="outline" className="font-mono text-[10px]">
                                <Calendar className="mr-1 size-2.5" />
                                {task.dueDate}
                              </Badge>
                            )}
                          </div>

                          {/* Assignee Picker (Owner/Admin/Manager) or Badge (Member) */}
                          <div className="flex items-center justify-between gap-2 border-t pt-2">
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              <Avatar className="size-5 shrink-0">
                                <AvatarFallback className="text-[9px]">
                                  {getInitials(task.assigneeName)}
                                </AvatarFallback>
                              </Avatar>
                              {canCreateAndAssign ? (
                                <Select
                                  value={task.assigneeName}
                                  onValueChange={(val) => {
                                    if (val) void handleAssignTask(task, val);
                                  }}
                                >
                                  <SelectTrigger
                                    aria-label={`Assignee for ${task.key}`}
                                    className="h-6 min-w-0 flex-1 border-none bg-transparent px-1 text-[11px] shadow-none"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectGroup>
                                      {assigneeOptions.map((name) => (
                                        <SelectItem key={name} value={name}>
                                          {name}
                                        </SelectItem>
                                      ))}
                                    </SelectGroup>
                                  </SelectContent>
                                </Select>
                              ) : (
                                <span className="truncate text-[11px] font-medium text-foreground">
                                  {task.assigneeName}
                                </span>
                              )}
                            </div>

                            {movable && (
                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="outline"
                                  disabled={colIdx === 0}
                                  aria-label={`Move ${task.key} left`}
                                  onClick={() =>
                                    void handleMoveTask(task, COLUMNS[colIdx - 1].id)
                                  }
                                >
                                  <ArrowLeft className="size-3" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="outline"
                                  disabled={colIdx === COLUMNS.length - 1}
                                  aria-label={`Move ${task.key} right`}
                                  onClick={() =>
                                    void handleMoveTask(task, COLUMNS[colIdx + 1].id)
                                  }
                                >
                                  <ArrowRight className="size-3" />
                                </Button>
                              </div>
                            )}
                          </div>
                        </BoardInnerCard>
                      );
                    })
                  )}
                </BoardTrayCard>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Jira Task Modal */}
      <WorkspaceDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={editingTask ? `Edit ${editingTask.key}` : 'Create & Assign Jira Task'}
      >
        <form onSubmit={handleSaveTask} className="space-y-4">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="jira-title">Task Title</FieldLabel>
              <Input
                id="jira-title"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g. Call back VIP patients from Tuesday waitlist"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="jira-desc">Description</FieldLabel>
              <Textarea
                id="jira-desc"
                rows={3}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Clear acceptance criteria and notes for the assigned member..."
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="jira-assignee">
                  <span className="inline-flex items-center gap-1">
                    <UserPlus className="size-3" />
                    Assign To Member
                  </span>
                </FieldLabel>
                <Select
                  value={formAssigneeName}
                  onValueChange={(v) => {
                    if (v) setFormAssigneeName(v);
                  }}
                >
                  <SelectTrigger id="jira-assignee" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {assigneeOptions.map((name) => {
                        const m = findMemberByName(name);
                        return (
                          <SelectItem key={name} value={name}>
                            {m ? `${m.name} (${m.role})` : name}
                          </SelectItem>
                        );
                      })}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="jira-column">Column</FieldLabel>
                <Select
                  value={formColumn}
                  onValueChange={(v) => {
                    if (v) setFormColumn(v as KanbanColumnId);
                  }}
                >
                  <SelectTrigger id="jira-column" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {COLUMNS.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="jira-priority">Priority</FieldLabel>
                <Select
                  value={formPriority}
                  onValueChange={(v) => {
                    if (v) setFormPriority(v as KanbanPriority);
                  }}
                >
                  <SelectTrigger id="jira-priority" className="w-full text-xs">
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
              <Field>
                <FieldLabel htmlFor="jira-points">Story Points</FieldLabel>
                <Input
                  id="jira-points"
                  type="number"
                  min={1}
                  max={21}
                  value={formPoints}
                  onChange={(e) => setFormPoints(Number(e.target.value) || 1)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="jira-due">Due Date</FieldLabel>
                <Input
                  id="jira-due"
                  type="date"
                  value={formDueDate}
                  onChange={(e) => setFormDueDate(e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="jira-label">Label / Sprint Tag</FieldLabel>
              <Input
                id="jira-label"
                value={formLabel}
                onChange={(e) => setFormLabel(e.target.value)}
                placeholder="Operations, Voice AI, Growth, Support"
              />
            </Field>
          </FieldGroup>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingTask}>
              {savingTask
                ? 'Saving...'
                : editingTask
                  ? 'Save Task Changes'
                  : 'Create & Assign Task'}
            </Button>
          </div>
        </form>
      </WorkspaceDialog>
    </div>
  );
}
