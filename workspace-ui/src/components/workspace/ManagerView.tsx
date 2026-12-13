import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck2,
  CheckCircle2,
  ClipboardList,
  Kanban,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { getCountableMembers } from '../../data/workspaceData';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';

interface ManagerMemberRow {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string;
  status: string;
  last_active: string;
  tasks_assigned: number;
  tasks_todo: number;
  tasks_in_progress: number;
  tasks_review: number;
  tasks_done: number;
  points_total: number;
  points_completed: number;
  completion_rate_pct: number;
}

interface ManagerAgentRow {
  id: string;
  name: string;
  role_title: string;
  status: string;
  calls_handled: number;
  ai_resolution_rate: number;
  avg_handle_time: string;
  csat: number;
  voice_model: string;
  assigned_number: string;
  channels: string[];
}

interface ManagerOverviewData {
  tenant_id: string;
  actor_role: string;
  team_summary: {
    total_members: number;
    active_members: number;
    total_tasks: number;
    tasks_todo: number;
    tasks_in_progress: number;
    tasks_review: number;
    tasks_done: number;
    completion_rate_pct: number;
  };
  operations_summary: {
    total_bookings: number;
    completed_bookings: number;
    total_calls: number;
    total_call_minutes: number;
  };
  member_reports: ManagerMemberRow[];
  agent_reports: ManagerAgentRow[];
  agent_brain_policy: {
    agent_brain_unlocked?: boolean;
    agent_brain_mode?: string;
  };
  generated_at: string;
}

interface ManagerViewProps {
  workspace: WorkspaceTenant;
  onNavigate: (section: WorkspaceSection) => void;
  onShowToast: (message: string, type?: ToastType) => void;
}

export function ManagerView({ workspace, onNavigate, onShowToast }: ManagerViewProps) {
  const [overview, setOverview] = useState<ManagerOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getWorkspaceAuthHeaders(workspace.id);
      const res = await fetch('/api/workspace/manager/overview', { headers });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `Failed to load Manager Operations Hub (HTTP ${res.status})`);
      }
      setOverview(data.manager);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load manager overview.');
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const escalatedCalls = workspace.callLogs.filter(
    (c) => c.status === 'Escalated' || c.status === 'Missed',
  );
  const unreadConversations = workspace.conversations.filter((c) => c.unread);
  const team = overview?.team_summary;
  const ops = overview?.operations_summary;
  const members = overview?.member_reports ?? [];
  const agents = overview?.agent_reports ?? [];

  const avgAiResolution = agents.length
    ? (agents.reduce((acc, a) => acc + (a.ai_resolution_rate || 0), 0) / agents.length).toFixed(1)
    : workspace.agents.length
      ? (
          workspace.agents.reduce((acc, a) => acc + a.aiResolutionRate, 0) /
          workspace.agents.length
        ).toFixed(1)
      : '0.0';

  return (
    <div className="space-y-6 pb-8">
      <BoardTrayCard>
        <BoardSectionHeader
          title={
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sky-400" />
              Manager Operations & Team Command
            </span>
          }
          description={`Operational oversight for ${workspace.name} — Sprint velocity, team workload, AI receptionist SLA & escalations (financial P&L and role assignment remain Owner-only).`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono text-xs">
                RBAC: Manager Hub
              </Badge>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadOverview();
                  onShowToast('Refreshed Manager Operations metrics', 'info');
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

        {/* Operational KPI Row */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Sprint Completion</span>
              <Kanban className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">
              {team ? `${team.completion_rate_pct}%` : '—'}
            </div>
            <Progress value={team?.completion_rate_pct ?? 0} className="mt-2 h-1.5" />
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {team
                ? `${team.tasks_done}/${team.total_tasks} tasks done · ${team.tasks_review} in review`
                : 'Loading sprint board...'}
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Active Team Capacity</span>
              <Users className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">
              {team ? `${team.active_members} / ${team.total_members}` : getCountableMembers(workspace.team).length}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {team
                ? `${team.tasks_in_progress} active tasks in progress right now`
                : 'Synced workspace staff'}
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">AI Resolution & Calls</span>
              <Bot className="h-4 w-4 text-violet-400" />
            </div>
            <div className="mt-2 text-2xl font-bold">{avgAiResolution}%</div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {ops
                ? `${ops.total_calls} calls · ${ops.total_call_minutes.toFixed(0)} mins handled`
                : `${workspace.callLogs.length} recent calls`}
            </p>
          </BoardInnerCard>

          <BoardInnerCard className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">SLA & Escalation Watch</span>
              <AlertTriangle
                className={`h-4 w-4 ${escalatedCalls.length + unreadConversations.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}
              />
            </div>
            <div className="mt-2 text-2xl font-bold">
              {escalatedCalls.length + unreadConversations.length}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {escalatedCalls.length} missed/escalated calls · {unreadConversations.length} unread inbox
            </p>
          </BoardInnerCard>
        </div>

        {/* Quick Operations Shortcuts */}
        <div className="mt-4 flex flex-wrap gap-2">
          <BoardPillAction onClick={() => onNavigate('jira-kanban')}>
            <Kanban className="mr-1.5 h-3.5 w-3.5" />
            Manage Sprint Board
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('agents')}>
            <Bot className="mr-1.5 h-3.5 w-3.5" />
            Tune AI Receptionists
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('conversations')}>
            <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
            Omnichannel Inbox ({unreadConversations.length})
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('customer-care')}>
            <Activity className="mr-1.5 h-3.5 w-3.5" />
            Customer Care & SLA
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('launch-builder')}>
            <Rocket className="mr-1.5 h-3.5 w-3.5" />
            Launch Studio
          </BoardPillAction>
          <BoardPillAction onClick={() => onNavigate('analytics')}>
            <CalendarCheck2 className="mr-1.5 h-3.5 w-3.5" />
            Bookings ({ops?.total_bookings ?? workspace.customers.length})
          </BoardPillAction>
        </div>
      </BoardTrayCard>

      {/* Team Workload & Delivery Matrix */}
      <BoardTrayCard>
        <BoardSectionHeader
          title={
            <span className="inline-flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-emerald-400" />
              Team Workload & Delivery Matrix
            </span>
          }
          description="Monitor Admins and Members across Jira tasks, review bottlenecks, and completion rates."
          actions={
            <Button size="sm" variant="outline" onClick={() => onNavigate('team')}>
              Open Team Roster
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Button>
          }
        />

        {members.length === 0 ? (
          <BoardInnerCard className="p-6 text-center text-sm text-muted-foreground">
            No team members synced yet. Ask the Workspace Owner to invite Admins or Members.
          </BoardInnerCard>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border/60 text-muted-foreground">
                  <th className="pb-2 pr-3 font-medium">Team Member</th>
                  <th className="pb-2 pr-3 font-medium">Role & Dept</th>
                  <th className="pb-2 pr-3 font-medium">To Do</th>
                  <th className="pb-2 pr-3 font-medium">In Progress</th>
                  <th className="pb-2 pr-3 font-medium">Review</th>
                  <th className="pb-2 pr-3 font-medium">Done</th>
                  <th className="pb-2 font-medium">Completion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-muted/20">
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-foreground">{m.name}</div>
                      <div className="text-[11px] text-muted-foreground">{m.email}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant="secondary" className="mr-1.5 text-[10px]">
                        {m.role}
                      </Badge>
                      <span className="text-muted-foreground">{m.department}</span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{m.tasks_todo}</td>
                    <td className="py-2.5 pr-3 font-mono text-sky-400">{m.tasks_in_progress}</td>
                    <td className="py-2.5 pr-3 font-mono text-amber-400">{m.tasks_review}</td>
                    <td className="py-2.5 pr-3 font-mono text-emerald-400">{m.tasks_done}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-2">
                        <Progress value={m.completion_rate_pct} className="h-1.5 w-20" />
                        <span className="font-mono text-[11px]">{m.completion_rate_pct}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </BoardTrayCard>

      {/* AI Receptionist Fleet & Escalated Call Queue */}
      <div className="grid gap-6 lg:grid-cols-2">
        <BoardTrayCard>
          <BoardSectionHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Bot className="h-4 w-4 text-sky-400" />
                AI Receptionist Quality & Coverage
              </span>
            }
            description="Live resolution rates and CSAT across your active voice & chat agents."
            actions={
              <Button size="sm" variant="outline" onClick={() => onNavigate('agents')}>
                Configure
              </Button>
            }
          />
          <div className="space-y-2.5">
            {(agents.length > 0 ? agents : workspace.agents.map((a) => ({
              id: a.id,
              name: a.name,
              role_title: a.roleTitle,
              status: a.status,
              calls_handled: a.callsHandled,
              ai_resolution_rate: a.aiResolutionRate,
              avg_handle_time: a.avgHandleTime,
              csat: a.csat,
              voice_model: a.voiceModel,
              assigned_number: a.assignedNumber,
              channels: a.channels,
            }))).map((agent) => (
              <BoardInnerCard key={agent.id} className="p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-sm">{agent.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {agent.role_title} · {agent.assigned_number || 'Web/Omnichannel'}
                    </div>
                  </div>
                  <Badge variant={agent.status === 'Active' ? 'default' : 'secondary'}>
                    {agent.status}
                  </Badge>
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-muted-foreground">Calls: </span>
                    <span className="font-semibold">{agent.calls_handled}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Resolution: </span>
                    <span className="font-semibold text-emerald-400">
                      {agent.ai_resolution_rate}%
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">CSAT: </span>
                    <span className="font-semibold">{agent.csat}/5</span>
                  </div>
                </div>
              </BoardInnerCard>
            ))}
          </div>
        </BoardTrayCard>

        <BoardTrayCard>
          <BoardSectionHeader
            title={
              <span className="inline-flex items-center gap-2">
                <PhoneCall className="h-4 w-4 text-amber-400" />
                Escalated & Missed Call Queue
              </span>
            }
            description="Calls requiring manager follow-up, QA review, or routing adjustment."
            actions={
              <Button size="sm" variant="outline" onClick={() => onNavigate('call-logs')}>
                All Call Logs
              </Button>
            }
          />
          {escalatedCalls.length === 0 ? (
            <BoardInnerCard className="flex items-center gap-3 p-5 text-sm text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <span>All recent calls are resolved with zero missed or escalated SLA breaches.</span>
            </BoardInnerCard>
          ) : (
            <div className="space-y-2.5">
              {escalatedCalls.slice(0, 6).map((call) => (
                <BoardInnerCard key={call.id} className="p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium">{call.callerName}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {call.phoneNumber} · {call.dateTime}
                      </div>
                    </div>
                    <Badge variant="destructive" className="text-[10px]">
                      {call.status}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground line-clamp-2">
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
