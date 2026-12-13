import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardList,
  Kanban,
  MessageSquare,
  PhoneCall,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';

interface ServerJiraTask {
  id: string;
  key: string;
  title: string;
  description: string;
  column: 'backlog' | 'in_progress' | 'review' | 'done';
  priority: string;
  assignee: string;
  assignee_member_id?: string | null;
  assignee_email?: string;
  points: number;
  label: string;
  updated_at?: string;
}

interface ServerMember {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string;
  status: string;
}

interface RoleDashboardProps {
  workspace: WorkspaceTenant;
  currentUserEmail?: string;
  currentUserName?: string;
  onNavigate: (section: WorkspaceSection) => void;
  onInspectCall: (callId: string) => void;
  onShowToast?: (msg: string, type?: ToastType) => void;
}

function useLiveBoardAndTeam(workspaceId: string) {
  const [tasks, setTasks] = useState<ServerJiraTask[]>([]);
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    const headers = getWorkspaceAuthHeaders(workspaceId);
    try {
      const [tasksRes, membersRes] = await Promise.all([
        fetch(`/api/workspace/jira/tasks?tenant_id=${encodeURIComponent(workspaceId)}`, { headers }),
        fetch(`/api/workspace/team/members?tenant_id=${encodeURIComponent(workspaceId)}`, { headers }),
      ]);
      if (tasksRes.ok) {
        const tj = (await tasksRes.json().catch(() => ({}))) as { tasks?: ServerJiraTask[] };
        if (Array.isArray(tj.tasks)) setTasks(tj.tasks);
      }
      if (membersRes.ok) {
        const mj = (await membersRes.json().catch(() => ({}))) as { members?: ServerMember[] };
        if (Array.isArray(mj.members)) setMembers(mj.members);
      }
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { tasks, setTasks, members, loading, reload };
}

export function AdminDashboardView({
  workspace,
  onNavigate,
  onShowToast,
}: RoleDashboardProps) {
  const { tasks, members, loading, reload } = useLiveBoardAndTeam(workspace.id);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAssigneeId, setQuickAssigneeId] = useState('');
  const [quickPriority, setQuickPriority] = useState<'Low' | 'Medium' | 'High' | 'Urgent'>('Medium');
  const [creating, setCreating] = useState(false);

  const assignableMembers = useMemo(() => {
    if (members.length > 0) return members;
    return workspace.team.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      role: m.role,
      department: m.department,
      status: m.status,
    }));
  }, [members, workspace.team]);

  useEffect(() => {
    if (!quickAssigneeId && assignableMembers.length > 0) {
      setQuickAssigneeId(assignableMembers[0].id);
    }
  }, [assignableMembers, quickAssigneeId]);

  const counts = useMemo(
    () => ({
      todo: tasks.filter((t) => t.column === 'backlog').length,
      inProgress: tasks.filter((t) => t.column === 'in_progress').length,
      review: tasks.filter((t) => t.column === 'review').length,
      done: tasks.filter((t) => t.column === 'done').length,
    }),
    [tasks]
  );

  async function handleQuickAssignTask(e: FormEvent) {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    const member = assignableMembers.find((m) => m.id === quickAssigneeId);
    setCreating(true);
    try {
      const res = await fetch(
        `/api/workspace/jira/tasks?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            title: quickTitle.trim(),
            description: 'Assigned from Admin Operations Dashboard.',
            column: 'backlog',
            priority: quickPriority.toLowerCase(),
            assignee: member?.name || 'Unassigned',
            assignee_member_id: member?.id || null,
            assignee_email: member?.email || '',
            points: 3,
            label: 'Admin Ops',
          }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { detail?: string };
        onShowToast?.(err.detail || 'Failed to assign task.', 'warning');
        return;
      }
      setQuickTitle('');
      onShowToast?.(
        `Assigned Jira task to ${member?.name || 'team member'}.`,
        'success'
      );
      await reload();
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col gap-6" data-testid="admin-dashboard">
      <BoardSectionHeader
        title="Admin Operations & Task Assignment Dashboard"
        description={`Coordinate sprint tasks across members, monitor AI agents & phone routing, and track delivery velocity for ${workspace.name}.`}
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="info" className="font-mono text-xs">
              Admin Dashboard
            </Badge>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Kanban}
              onClick={() => onNavigate('jira-kanban')}
            >
              Open Full Jira Board
            </BoardPillAction>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">To-Do Queue</div>
          <div className="mt-1 font-mono text-2xl font-bold text-foreground tabular-nums">{counts.todo}</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">In Progress</div>
          <div className="mt-1 font-mono text-2xl font-bold text-blue-600 tabular-nums">{counts.inProgress}</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">In Review</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-600 tabular-nums">{counts.review}</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">Completed</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 tabular-nums">{counts.done}</div>
        </BoardInnerCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title="Quick Assign Jira Task to Member"
          description="Admins can create and delegate tasks directly onto the live workspace Jira Kanban board"
          icon={ClipboardList}
          iconTone="info"
          bodyVariant="tray"
          className="lg:col-span-5"
        >
          <form onSubmit={handleQuickAssignTask} className="space-y-3 text-xs">
            <Input
              required
              placeholder="Task title (e.g. Follow up missed VIP calls)"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={quickAssigneeId}
                onValueChange={(val) => {
                  if (val) setQuickAssigneeId(val);
                }}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Assign to member" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {assignableMembers.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} ({m.role})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Select
                value={quickPriority}
                onValueChange={(val) => {
                  if (val === 'Low' || val === 'Medium' || val === 'High' || val === 'Urgent') {
                    setQuickPriority(val);
                  }
                }}
              >
                <SelectTrigger className="h-9 text-xs">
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
            </div>
            <Button type="submit" size="sm" disabled={creating} className="w-full">
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              {creating ? 'Assigning...' : 'Assign Task on Jira Board'}
            </Button>
          </form>
        </BoardTrayCard>

        <BoardTrayCard
          title="Member Workload & Active Tasks"
          description="Live workload across invited workspace members (role assignments managed exclusively by Owner)"
          icon={Users}
          iconTone="purple"
          action={
            <Button type="button" size="xs" variant="ghost" onClick={() => void reload()}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          }
          bodyVariant="tray"
          className="lg:col-span-7"
        >
          {loading ? (
            <p className="py-6 text-center text-xs text-muted-foreground">Loading team workload...</p>
          ) : assignableMembers.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No members yet. Ask the Workspace Owner to invite team members.
            </p>
          ) : (
            <div className="space-y-2.5">
              {assignableMembers.map((m) => {
                const mTasks = tasks.filter(
                  (t) =>
                    t.assignee_member_id === m.id ||
                    t.assignee.toLowerCase() === m.name.toLowerCase() ||
                    (m.email && (t.assignee_email || '').toLowerCase() === m.email.toLowerCase())
                );
                const mDone = mTasks.filter((t) => t.column === 'done').length;
                const pct = mTasks.length > 0 ? Math.round((mDone / mTasks.length) * 100) : 0;
                return (
                  <BoardInnerCard key={m.id} className="flex items-center justify-between gap-3 p-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-foreground">{m.name}</span>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {m.role}
                        </Badge>
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {mTasks.length} assigned · {mDone} done
                      </div>
                    </div>
                    <div className="flex w-32 items-center gap-2">
                      <Progress value={pct} className="h-2 flex-1" />
                      <span className="font-mono text-[10px] tabular-nums">{pct}%</span>
                    </div>
                  </BoardInnerCard>
                );
              })}
            </div>
          )}
        </BoardTrayCard>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <BoardInnerCard className="flex items-center justify-between p-4">
          <div>
            <div className="text-xs font-semibold text-foreground">AI Receptionist Agents</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {workspace.agents.length} configured
            </div>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('agents')}>
            Manage <ArrowRight className="ml-1 h-3 w-3" />
          </Button>
        </BoardInnerCard>
        <BoardInnerCard className="flex items-center justify-between p-4">
          <div>
            <div className="text-xs font-semibold text-foreground">Phone Numbers &amp; Routing</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {workspace.phoneNumbers.length} active lines
            </div>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('numbers')}>
            Configure <ArrowRight className="ml-1 h-3 w-3" />
          </Button>
        </BoardInnerCard>
        <BoardInnerCard className="flex items-center justify-between p-4">
          <div>
            <div className="text-xs font-semibold text-foreground">Marketing &amp; CRM Ops</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {workspace.customers.length} CRM contacts
            </div>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('marketing')}>
            Open <ArrowRight className="ml-1 h-3 w-3" />
          </Button>
        </BoardInnerCard>
      </div>
    </div>
  );
}

export function ManagerDashboardView({
  workspace,
  onNavigate,
  onInspectCall,
}: RoleDashboardProps) {
  const { tasks } = useLiveBoardAndTeam(workspace.id);
  const unreadThreads = workspace.conversations.filter((c) => c.unread).length;
  const escalatedCalls = workspace.callLogs.filter((c) => c.status === 'Escalated');
  const positiveFeedback = workspace.feedback.filter((f) => f.sentiment === 'Positive').length;
  const csatPct =
    workspace.feedback.length > 0
      ? Math.round((positiveFeedback / workspace.feedback.length) * 100)
      : 100;

  return (
    <div className="flex flex-col gap-6" data-testid="manager-dashboard">
      <BoardSectionHeader
        title="Manager Service Quality & Customer Operations Dashboard"
        description={`Monitor live call escalations, customer sentiment, omnichannel queues, and team sprint health for ${workspace.name}.`}
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="warning" className="font-mono text-xs">
              Manager Dashboard
            </Badge>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={ShieldAlert}
              onClick={() => onNavigate('customer-care')}
            >
              Open Customer Care
            </BoardPillAction>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">Total Calls Logged</div>
          <div className="mt-1 font-mono text-2xl font-bold text-foreground tabular-nums">
            {workspace.callLogs.length}
          </div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">Escalated Calls</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-600 tabular-nums">
            {escalatedCalls.length}
          </div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">Unread Inbox</div>
          <div className="mt-1 font-mono text-2xl font-bold text-brand tabular-nums">
            {unreadThreads}
          </div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">Positive Sentiment</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 tabular-nums">
            {csatPct}%
          </div>
        </BoardInnerCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title="Live Call Queue & Escalations"
          description="Inspect escalated and recent customer calls requiring manager review"
          icon={PhoneCall}
          iconTone="warning"
          action={
            <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('call-logs')}>
              All Call Logs
            </Button>
          }
          bodyVariant="tray"
          className="lg:col-span-7"
        >
          {workspace.callLogs.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No calls logged yet. Active customer calls and escalations will appear here.
            </p>
          ) : (
            <div className="space-y-2">
              {workspace.callLogs.slice(0, 6).map((call) => (
                <button
                  key={call.id}
                  type="button"
                  onClick={() => onInspectCall(call.id)}
                  className="flex w-full items-center justify-between rounded-lg border bg-card px-3 py-2.5 text-left text-xs hover:bg-accent/40"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground">{call.callerName}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {call.outcome} · {call.summary}
                    </div>
                  </div>
                  <Badge
                    variant={
                      call.status === 'Escalated'
                        ? 'warning'
                        : call.status === 'Missed'
                          ? 'destructive'
                          : 'success'
                    }
                    className="shrink-0 font-mono text-[10px]"
                  >
                    {call.status}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </BoardTrayCard>

        <BoardTrayCard
          title="Operations Pulse & Sprint Visibility"
          description="Track AI agents, feedback queue, and sprint completion"
          icon={Bot}
          iconTone="info"
          bodyVariant="tray"
          className="lg:col-span-5"
        >
          <div className="space-y-3 text-xs">
            <BoardInnerCard className="flex items-center justify-between p-3">
              <div>
                <div className="font-semibold text-foreground">Sprint Jira Tasks</div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  {tasks.filter((t) => t.column === 'done').length} / {tasks.length} completed
                </div>
              </div>
              <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('jira-kanban')}>
                View Board
              </Button>
            </BoardInnerCard>
            <BoardInnerCard className="flex items-center justify-between p-3">
              <div>
                <div className="font-semibold text-foreground">Omnichannel Conversations</div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  {workspace.conversations.length} active threads ({unreadThreads} unread)
                </div>
              </div>
              <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('conversations')}>
                Open Inbox
              </Button>
            </BoardInnerCard>
            <BoardInnerCard className="flex items-center justify-between p-3">
              <div>
                <div className="font-semibold text-foreground">Customer Analytics &amp; Feedback</div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  {workspace.feedback.length} feedback items logged
                </div>
              </div>
              <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('analytics')}>
                Analytics
              </Button>
            </BoardInnerCard>
          </div>
        </BoardTrayCard>
      </div>
    </div>
  );
}

export function MemberDashboardView({
  workspace,
  currentUserEmail,
  currentUserName,
  onNavigate,
  onShowToast,
}: RoleDashboardProps) {
  const { tasks, setTasks, loading, reload } = useLiveBoardAndTeam(workspace.id);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const myTasks = useMemo(() => {
    const cleanEmail = (currentUserEmail || '').trim().toLowerCase();
    const cleanName = (currentUserName || '').trim().toLowerCase();
    if (!cleanEmail && !cleanName) return tasks;
    const matched = tasks.filter((t) => {
      const te = (t.assignee_email || '').trim().toLowerCase();
      const tn = (t.assignee || '').trim().toLowerCase();
      return (cleanEmail && te === cleanEmail) || (cleanName && tn === cleanName);
    });
    return matched;
  }, [tasks, currentUserEmail, currentUserName]);

  async function handleAdvanceTask(task: ServerJiraTask, nextCol: ServerJiraTask['column']) {
    setUpdatingId(task.id);
    try {
      const res = await fetch(
        `/api/workspace/jira/tasks/${encodeURIComponent(task.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ tenant_id: workspace.id, column: nextCol, status: nextCol }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { detail?: string };
        onShowToast?.(err.detail || 'Could not update task status.', 'warning');
        return;
      }
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, column: nextCol } : t)));
      onShowToast?.(`Updated ${task.key} to ${nextCol.replace('_', ' ')}.`, 'success');
    } finally {
      setUpdatingId(null);
    }
  }

  const myDone = myTasks.filter((t) => t.column === 'done').length;
  const myInProgress = myTasks.filter((t) => t.column === 'in_progress').length;
  const myTodo = myTasks.filter((t) => t.column === 'backlog').length;

  return (
    <div className="flex flex-col gap-6" data-testid="member-dashboard">
      <BoardSectionHeader
        title="My Member Workspace & Assigned Tasks"
        description={`Track tasks assigned to you by Admin/Owner, respond to customer conversations, and update CRM records for ${workspace.name}.`}
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="font-mono text-xs">
              Member Dashboard
            </Badge>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Kanban}
              onClick={() => onNavigate('jira-kanban')}
            >
              Open Jira Board
            </BoardPillAction>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">My To-Do Tasks</div>
          <div className="mt-1 font-mono text-2xl font-bold text-foreground tabular-nums">{myTodo}</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">In Progress</div>
          <div className="mt-1 font-mono text-2xl font-bold text-blue-600 tabular-nums">{myInProgress}</div>
        </BoardInnerCard>
        <BoardInnerCard className="p-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase">Completed</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 tabular-nums">{myDone}</div>
        </BoardInnerCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title={`My Assigned Jira Tasks (${myTasks.length})`}
          description="Update the progress of tasks assigned to you"
          icon={CheckCircle2}
          iconTone="success"
          action={
            <Button type="button" size="xs" variant="ghost" onClick={() => void reload()}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          }
          bodyVariant="tray"
          className="lg:col-span-8"
        >
          {loading ? (
            <p className="py-6 text-center text-xs text-muted-foreground">Loading your assigned tasks...</p>
          ) : myTasks.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No Jira tasks assigned to you yet. When an Admin or Owner assigns you a task, it will appear here immediately.
            </p>
          ) : (
            <div className="space-y-2.5">
              {myTasks.map((t) => (
                <BoardInnerCard key={t.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-semibold text-brand">{t.key}</span>
                      <span className="truncate font-semibold text-foreground">{t.title}</span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {t.priority}
                      </Badge>
                    </div>
                    {t.description && (
                      <p className="mt-1 truncate text-[11px] text-muted-foreground">{t.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {t.column === 'backlog' && (
                      <Button
                        type="button"
                        size="xs"
                        disabled={updatingId === t.id}
                        onClick={() => void handleAdvanceTask(t, 'in_progress')}
                      >
                        Start Work
                      </Button>
                    )}
                    {t.column === 'in_progress' && (
                      <Button
                        type="button"
                        size="xs"
                        disabled={updatingId === t.id}
                        onClick={() => void handleAdvanceTask(t, 'review')}
                      >
                        Send to Review
                      </Button>
                    )}
                    {t.column === 'review' && (
                      <Button
                        type="button"
                        size="xs"
                        disabled={updatingId === t.id}
                        onClick={() => void handleAdvanceTask(t, 'done')}
                      >
                        Mark Done
                      </Button>
                    )}
                    {t.column === 'done' && (
                      <Badge variant="success" className="font-mono text-[10px]">
                        Done
                      </Badge>
                    )}
                  </div>
                </BoardInnerCard>
              ))}
            </div>
          )}
        </BoardTrayCard>

        <BoardTrayCard
          title="Quick Member Actions"
          description="Jump directly to customer inbox, CRM, or support"
          icon={Sparkles}
          iconTone="info"
          bodyVariant="tray"
          className="lg:col-span-4"
        >
          <div className="space-y-2.5 text-xs">
            <BoardInnerCard className="flex items-center justify-between p-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-brand" />
                <span className="font-semibold text-foreground">Conversations</span>
              </div>
              <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('conversations')}>
                Open
              </Button>
            </BoardInnerCard>
            <BoardInnerCard className="flex items-center justify-between p-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-brand" />
                <span className="font-semibold text-foreground">Customer CRM</span>
              </div>
              <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('crm')}>
                Open
              </Button>
            </BoardInnerCard>
            <BoardInnerCard className="flex items-center justify-between p-3">
              <div className="flex items-center gap-2">
                <PhoneCall className="h-4 w-4 text-brand" />
                <span className="font-semibold text-foreground">Call Logs</span>
              </div>
              <Button type="button" size="xs" variant="outline" onClick={() => onNavigate('call-logs')}>
                Open
              </Button>
            </BoardInnerCard>
          </div>
        </BoardTrayCard>
      </div>
    </div>
  );
}
