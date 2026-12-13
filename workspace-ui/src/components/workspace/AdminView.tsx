import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck2,
  CheckCircle2,
  ClipboardCheck,
  Inbox,
  Kanban,
  Megaphone,
  PhoneCall,
  Plus,
  RefreshCw,
  Send,
  Users,
  Wrench,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

interface AdminAssignableMember {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string;
  status: string;
  tasks_assigned: number;
  tasks_done: number;
}

interface AdminOpenTask {
  id: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  column_name: string;
  assignee_member_id: string | null;
  due_date: string;
  labels: string[];
}

interface AdminOverviewData {
  tenant_id: string;
  actor_role: string;
  task_summary: {
    total_tasks: number;
    open_tasks: number;
    todo: number;
    in_progress: number;
    review: number;
    done: number;
    unassigned: number;
  };
  operations_summary: {
    total_bookings: number;
    completed_bookings: number;
    total_calls: number;
  };
  assignable_members: AdminAssignableMember[];
  open_tasks: AdminOpenTask[];
  generated_at: string;
}

interface AdminViewProps {
  workspace: WorkspaceTenant;
  onNavigate: (section: WorkspaceSection) => void;
  onShowToast: (message: string, type?: ToastType) => void;
}

export function AdminView({ workspace, onNavigate, onShowToast }: AdminViewProps) {
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Quick Task Dispatch state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState('high');
  const [taskCategory, setTaskCategory] = useState('Customer Care');
  const [assigneeId, setAssigneeId] = useState('unassigned');
  const [dispatching, setDispatching] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getWorkspaceAuthHeaders(workspace.id);
      const res = await fetch('/api/workspace/admin/overview', { headers });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `Failed to load Admin Dispatch Hub (HTTP ${res.status})`);
      }
      setOverview(data.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleQuickDispatch(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = taskTitle.trim();
    if (!cleanTitle) {
      onShowToast('Enter a task title before dispatching.', 'warning');
      return;
    }
    setDispatching(true);
    try {
      const headers = await getWorkspaceAuthHeaders(workspace.id);
      const selectedMember = (overview?.assignable_members ?? []).find((m) => m.id === assigneeId);
      const res = await fetch('/api/workspace/jira/tasks', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: cleanTitle,
          description: `Dispatched from Admin Daily Ops Hub (${taskCategory}).`,
          priority: taskPriority,
          column: 'todo',
          label: taskCategory,
          assignee_member_id: selectedMember ? selectedMember.id : undefined,
          assignee: selectedMember ? selectedMember.name : 'Unassigned',
          assignee_email: selectedMember ? selectedMember.email : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || 'Could not dispatch task');
      }
      setTaskTitle('');
      onShowToast(
        selectedMember
          ? `Task assigned to ${selectedMember.name}`
          : 'Task added to Member Dispatch Queue',
        'success',
      );
      await loadOverview();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Task dispatch failed', 'warning');
    } finally {
      setDispatching(false);
    }
  }

  const tasks = overview?.task_summary;
  const ops = overview?.operations_summary;
  const members = overview?.assignable_members ?? [];
  const openTasks = overview?.open_tasks ?? [];
  const unreadConversations = workspace.conversations.filter((c) => c.unread);

  const memberNameById = new Map(members.map((m) => [m.id, m.name]));

  return (
    <div className="space-y-6 pb-8">
      <BoardTrayCard>
        <BoardSectionHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Wrench className="h-4 w-4 text-sky-400" />
              Admin Daily Ops & Member Dispatch
            </span>
          }
          description={`Frontline coordination for ${workspace.name} — Assign tasks to Members, triage omnichannel inbox, monitor CRM bookings, and run daily AI receptionists & campaigns.`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono text-xs">
                RBAC: Admin Hub
              </Badge>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadOverview();
                  onShowToast('Refreshed Admin Ops Hub', 'info');
                }}
                disabled={loading}
              >
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          }
        />

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Daily Ops KPI Row */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Open Member Tasks</span>
              <ClipboardCheck className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">{tasks ? tasks.open_tasks : '—'}</div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {tasks
                ? `${tasks.todo} to do · ${tasks.in_progress} active · ${tasks.review} review`
                : 'Loading task queue...'}
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Unassigned Queue</span>
              <AlertTriangle
                className={`h-4 w-4 ${(tasks?.unassigned ?? 0) > 0 ? 'text-amber-400' : 'text-emerald-400'}`}
              />
            </div>
            <div className="mt-2 text-2xl font-bold">{tasks ? tasks.unassigned : '—'}</div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Tasks awaiting Member assignment
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Unread Inbox Threads</span>
              <Inbox className="h-4 w-4 text-violet-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">{unreadConversations.length}</div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              WhatsApp, Instagram, Messenger & Web chat
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Bookings & Calls</span>
              <CalendarCheck2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">
              {ops ? ops.total_bookings : workspace.customers.length}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {ops ? `${ops.completed_bookings} completed · ${ops.total_calls} calls` : 'Live CRM'}
            </p>
          </BoardInnerCard>
        </div>

        {/* Daily Ops Navigation Shortcuts */}
        <div className="mt-4 flex flex-wrap gap-2">
          <BoardPillAction onClick={() => onNavigate('jira-kanban')}>
            <Kanban className="mr-1.5 h-3.5 w-3.5" />
            Full Kanban Board
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('conversations')}>
            <Inbox className="mr-1.5 h-3.5 w-3.5" />
            Omnichannel Inbox
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('crm')}>
            <Users className="mr-1.5 h-3.5 w-3.5" />
            CRM & Appointments
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('agents')}>
            <Bot className="mr-1.5 h-3.5 w-3.5" />
            AI Receptionists
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('marketing')}>
            <Megaphone className="mr-1.5 h-3.5 w-3.5" />
            Marketing Campaigns
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('call-logs')}>
            <PhoneCall className="mr-1.5 h-3.5 w-3.5" />
            Call Logs
          </BoardPillAction>
        </div>
      </BoardTrayCard>

      {/* Quick Task Dispatch to Members */}
      <div className="grid gap-6 lg:grid-cols-5">
        <BoardTrayCard className="lg:col-span-2">
          <BoardSectionHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Plus className="h-4 w-4 text-emerald-400" />
                Quick Task Dispatch
              </span>
            }
            description="Create and assign a daily operational task directly to a team Member."
          />
          <form onSubmit={handleQuickDispatch} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="admin-task-title" className="text-xs">
                Task Title
              </Label>
              <Input
                id="admin-task-title"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="e.g. Follow up with 3 missed WhatsApp leads"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Priority</Label>
                <Select value={taskPriority} onValueChange={(v) => v && setTaskPriority(v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="urgent">Urgent</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="low">Low</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Queue / Label</Label>
                <Select value={taskCategory} onValueChange={(v) => v && setTaskCategory(v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="Customer Care">Customer Care</SelectItem>
                      <SelectItem value="Booking Follow-Up">Booking Follow-Up</SelectItem>
                      <SelectItem value="Voice QA">Voice QA</SelectItem>
                      <SelectItem value="Marketing">Marketing</SelectItem>
                      <SelectItem value="Operations">Operations</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Assign to Member</Label>
              <Select value={assigneeId} onValueChange={(v) => v && setAssigneeId(v)}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose team member" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="unassigned">Unassigned (Open Queue)</SelectItem>
                    {members.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} ({m.role})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <Button type="submit" className="w-full" disabled={dispatching}>
              <Send className="mr-1.5 h-3.5 w-3.5" />
              {dispatching ? 'Dispatching...' : 'Assign Task to Board'}
            </Button>
          </form>
        </BoardTrayCard>

        {/* Active Dispatch Queue */}
        <BoardTrayCard className="lg:col-span-3">
          <BoardSectionHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Kanban className="h-4 w-4 text-sky-400" />
                Active Member Task Queue
              </span>
            }
            description="Open tasks currently in To Do, In Progress, or Review across the workspace."
            actions={
              <Button size="sm" variant="outline" onClick={() => onNavigate('jira-kanban')}>
                Open Jira Board
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            }
          />
          {openTasks.length === 0 ? (
            <BoardInnerCard className="flex items-center gap-3 p-5 text-sm text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <span>All dispatched tasks are completed. Use Quick Task Dispatch to assign new work.</span>
            </BoardInnerCard>
          ) : (
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {openTasks.map((t) => (
                <BoardInnerCard key={t.id} className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{t.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span>
                          Assignee:{' '}
                          <strong className="text-foreground">
                            {t.assignee_member_id
                              ? memberNameById.get(t.assignee_member_id) || 'Assigned'
                              : 'Unassigned'}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>{t.column_name}</span>
                        {t.labels[0] && (
                          <>
                            <span>·</span>
                            <span>{t.labels[0]}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <Badge
                      variant={
                        t.priority === 'urgent' || t.priority === 'high' ? 'destructive' : 'secondary'
                      }
                      className="shrink-0 text-[10px] uppercase"
                    >
                      {t.priority}
                    </Badge>
                  </div>
                </BoardInnerCard>
              ))}
            </div>
          )}
        </BoardTrayCard>
      </div>
    </div>
  );
}
