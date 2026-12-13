import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Headphones,
  Kanban,
  MessageSquare,
  MessageSquareHeart,
  PhoneCall,
  Play,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';

interface MemberTaskItem {
  id: string;
  key: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  column_name: string;
  due_date: string;
  labels: string[];
  points: number;
}

interface MemberOverviewData {
  tenant_id: string;
  actor_role: string;
  actor_email: string;
  my_summary: {
    total_assigned: number;
    todo: number;
    in_progress: number;
    review: number;
    done: number;
    completion_rate_pct: number;
    points_total: number;
    points_done: number;
    open_queue_count: number;
  };
  my_tasks: MemberTaskItem[];
  generated_at: string;
}

interface MemberViewProps {
  workspace: WorkspaceTenant;
  onNavigate: (section: WorkspaceSection) => void;
  onShowToast: (message: string, type?: ToastType) => void;
}

const NEXT_STATUS: Record<string, { slug: string; label: string }> = {
  backlog: { slug: 'in_progress', label: 'Start Work' },
  todo: { slug: 'in_progress', label: 'Start Work' },
  in_progress: { slug: 'review', label: 'Send to Review' },
  review: { slug: 'done', label: 'Mark Done' },
};

export function MemberView({ workspace, onNavigate, onShowToast }: MemberViewProps) {
  const [overview, setOverview] = useState<MemberOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getWorkspaceAuthHeaders(workspace.id);
      const res = await fetch('/api/workspace/member/overview', { headers });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `Failed to load Member Desk (HTTP ${res.status})`);
      }
      setOverview(data.member);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load member desk.');
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleAdvanceTask(task: MemberTaskItem) {
    const next = NEXT_STATUS[task.status];
    if (!next) return;
    setUpdatingTaskId(task.id);
    try {
      const headers = await getWorkspaceAuthHeaders(workspace.id);
      const res = await fetch(`/api/workspace/jira/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: next.slug }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || 'Could not update task status');
      }
      onShowToast(`Moved "${task.title}" to ${next.slug.replace('_', ' ')}`, 'success');
      await loadOverview();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Task update failed', 'warning');
    } finally {
      setUpdatingTaskId(null);
    }
  }

  const summary = overview?.my_summary;
  const myTasks = overview?.my_tasks ?? [];
  const activeTasks = myTasks.filter((t) => t.status !== 'done');
  const unreadConversations = workspace.conversations.filter((c) => c.unread);
  const recentCalls = workspace.callLogs.slice(0, 5);

  return (
    <div className="space-y-6 pb-8">
      <BoardTrayCard>
        <BoardSectionHeader
          title={
            <span className="inline-flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-400" />
              Member Frontline Desk & My Tasks
            </span>
          }
          description={`Focused frontline execution for ${workspace.name} — Advance your assigned tasks, answer omnichannel customer conversations, log CRM updates, and review call transcripts.`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono text-xs">
                RBAC: Member Desk
              </Badge>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadOverview();
                  onShowToast('Refreshed Member Frontline Desk', 'info');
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

        {/* Member Frontline KPI Row */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">My Task Completion</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">
              {summary ? `${summary.completion_rate_pct}%` : '—'}
            </div>
            <Progress value={summary?.completion_rate_pct ?? 0} className="mt-2 h-1.5" />
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {summary
                ? `${summary.done}/${summary.total_assigned} completed · ${summary.points_done}/${summary.points_total} pts`
                : 'Loading your tasks...'}
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Active On My Plate</span>
              <ClipboardList className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">{activeTasks.length}</div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {summary
                ? `${summary.todo} to do · ${summary.in_progress} in progress · ${summary.review} review`
                : 'Assigned frontline tasks'}
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Customer Conversations</span>
              <MessageSquare className="h-4 w-4 text-violet-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">{unreadConversations.length}</div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Unread WhatsApp, Instagram, Messenger & Web chats
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Recent Calls & Clients</span>
              <Headphones className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">{workspace.callLogs.length}</div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {workspace.customers.length} CRM clients ready for follow-up
            </p>
          </BoardInnerCard>
        </div>

        {/* Frontline Shortcuts */}
        <div className="mt-4 flex flex-wrap gap-2">
          <BoardPillAction onClick={() => onNavigate('jira-kanban')}>
            <Kanban className="mr-1.5 h-3.5 w-3.5" />
            My Kanban Board
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('conversations')}>
            <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
            Answer Inbox ({unreadConversations.length})
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('call-logs')}>
            <PhoneCall className="mr-1.5 h-3.5 w-3.5" />
            Call Logs
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('crm')}>
            <Users className="mr-1.5 h-3.5 w-3.5" />
            CRM Clients
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('feedback')}>
            <MessageSquareHeart className="mr-1.5 h-3.5 w-3.5" />
            Customer Feedback
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('ai-assistant')}>
            <Cpu className="mr-1.5 h-3.5 w-3.5" />
            AI Copilot
          </BoardPillAction>
        </div>
      </BoardTrayCard>

      {/* My Assigned Tasks + Frontline Feed */}
      <div className="grid gap-6 lg:grid-cols-5">
        <BoardTrayCard className="lg:col-span-3">
          <BoardSectionHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Kanban className="h-4 w-4 text-sky-400" />
                My Assigned Tasks
              </span>
            }
            description="Advance tasks assigned to you by your Admin, Manager, or Owner."
            actions={
              <Button size="sm" variant="outline" onClick={() => onNavigate('jira-kanban')}>
                Full Board
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            }
          />
          {myTasks.length === 0 ? (
            <BoardInnerCard className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <span>
                No tasks are currently assigned to your email ({overview?.actor_email || 'signed-in user'}).
                {summary && summary.open_queue_count > 0
                  ? ` There are ${summary.open_queue_count} unassigned tasks in the workspace queue.`
                  : ''}
              </span>
            </BoardInnerCard>
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {myTasks.map((task) => {
                const next = NEXT_STATUS[task.status];
                return (
                  <BoardInnerCard key={task.id} className="p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {task.key}
                          </span>
                          <span className="truncate text-sm font-medium">{task.title}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <Badge variant="secondary" className="text-[10px]">
                            {task.column_name}
                          </Badge>
                          <Badge
                            variant={
                              task.priority === 'urgent' || task.priority === 'high'
                                ? 'destructive'
                                : 'outline'
                            }
                            className="text-[10px] uppercase"
                          >
                            {task.priority}
                          </Badge>
                          {task.due_date && <span>Due: {task.due_date}</span>}
                        </div>
                      </div>
                      {next ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updatingTaskId === task.id}
                          onClick={() => void handleAdvanceTask(task)}
                          className="shrink-0"
                        >
                          <Play className="mr-1 h-3 w-3" />
                          {updatingTaskId === task.id ? 'Saving...' : next.label}
                        </Button>
                      ) : (
                        <Badge className="shrink-0 bg-emerald-500/20 text-emerald-300">Done</Badge>
                      )}
                    </div>
                  </BoardInnerCard>
                );
              })}
            </div>
          )}
        </BoardTrayCard>

        <BoardTrayCard className="lg:col-span-2">
          <BoardSectionHeader
            title={
              <span className="inline-flex items-center gap-2">
                <PhoneCall className="h-4 w-4 text-violet-400" />
                Recent Customer Calls
              </span>
            }
            description="Latest inbound AI receptionist calls needing follow-up or CRM notes."
            actions={
              <Button size="sm" variant="outline" onClick={() => onNavigate('call-logs')}>
                View All
              </Button>
            }
          />
          {recentCalls.length === 0 ? (
            <BoardInnerCard className="p-5 text-sm text-muted-foreground">
              No recent calls recorded yet.
            </BoardInnerCard>
          ) : (
            <div className="space-y-2.5">
              {recentCalls.map((call) => (
                <BoardInnerCard key={call.id} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{call.callerName}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {call.phoneNumber} · {call.dateTime}
                      </div>
                    </div>
                    <Badge
                      variant={call.status === 'Answered' ? 'secondary' : 'destructive'}
                      className="shrink-0 text-[10px]"
                    >
                      {call.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                    {call.summary || call.outcome}
                  </p>
                </BoardInnerCard>
              ))}
            </div>
          )}
        </BoardTrayCard>
      </div>
    </div>
  );
}
