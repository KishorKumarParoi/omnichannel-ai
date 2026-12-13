import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useOrganization, useUser } from '@clerk/react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Briefcase,
  Check,
  Clock,
  Copy,
  Crown,
  Mail,
  MailPlus,
  Pin,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { getCountableMembers, ROLE_PERMISSIONS } from '../../data/workspaceData';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import {
  TeamMember,
  WorkspaceRole,
  WorkspaceTenant,
} from '../../types/workspace';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardStatusTile,
  BoardTrayCard,
} from './BoardSurface';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { DeleteButton } from '@/components/ui/delete-button';
import {
  Empty,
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

// Strict assignable roles: Owner can assign Manager, Admin, or Member — NEVER Owner
const TEAM_ROLE_OPTIONS: Array<{ label: WorkspaceRole; value: WorkspaceRole }> = [
  { label: 'Manager', value: 'Manager' },
  { label: 'Admin', value: 'Admin' },
  { label: 'Member', value: 'Member' },
];

const INVITE_ROLE_OPTIONS: Array<{ label: WorkspaceRole; value: WorkspaceRole }> = [
  { label: 'Manager', value: 'Manager' },
  { label: 'Admin', value: 'Admin' },
  { label: 'Member', value: 'Member' },
];

interface TeamViewProps {
  workspace: WorkspaceTenant;
  activeRole: WorkspaceRole;
  onSelectRole: (role: WorkspaceRole) => void;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const ROLE_DESCRIPTIONS: Record<WorkspaceRole, string> = {
  FOUNDER:
    'Platform Super Admin (Default Member, Not Counted): Full Master access across every workspace, Founder Console, and per-user AI Receptionist API key setup.',
  Owner: 'Level 1 (Unique): Full access to Founder P&L & reports, Agent Brain unlock, billing, invites, and assigning Manager/Admin/Member roles (cannot be assigned to others).',
  Manager: 'Level 2 (One level below Owner): Full operations oversight, phone numbers, AI agents, Agent Brain, team roster visibility, and full Jira create/assign/delete control.',
  Admin: 'Level 3 (Below Manager): Operations coordinator — assigns Jira tasks to Members, manages daily AI agents, CRM, analytics, and marketing.',
  Member: 'Level 4 (Frontline): Works on own assigned Jira tasks, responds to customer conversations, inspects call logs, and updates CRM.',
};

interface WorkAssignment {
  id: string;
  title: string;
  description?: string;
  assignee_member_id: string | null;
  assignee_name: string;
  entity_type: string;
  priority: string;
  status: string;
  due_date?: string | null;
  pinned?: boolean;
  email_notified?: boolean;
}

const ASSIGNMENT_PRIORITY_OPTIONS = [
  { label: 'High', value: 'high' },
  { label: 'Medium', value: 'medium' },
  { label: 'Low', value: 'low' },
];

const ASSIGNMENT_STATUS_OPTIONS = [
  { label: 'Open', value: 'Open' },
  { label: 'In Progress', value: 'In Progress' },
  { label: 'Completed', value: 'Completed' },
];

export function TeamView({
  workspace,
  activeRole,
  onSelectRole: _onSelectRole,
  onUpdateWorkspace,
  onShowToast,
}: TeamViewProps) {
  const isOwner = activeRole === 'FOUNDER' || activeRole === 'Owner';
  const [platformFounder, setPlatformFounder] = useState<TeamMember | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('Member');
  const [inviteDept, setInviteDept] = useState('Operations');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [resendingMemberId, setResendingMemberId] = useState<string | null>(null);

  const [assignments, setAssignments] = useState<WorkAssignment[]>([]);
  const [assignTitle, setAssignTitle] = useState('');
  const [assignMemberId, setAssignMemberId] = useState<string>(workspace.team[0]?.id ?? '');
  const [assignPriority, setAssignPriority] = useState('medium');
  const [assignDueDate, setAssignDueDate] = useState('');
  const { organization } = useOrganization();
  const { user: clerkUser } = useUser();
  const [assignPinned, setAssignPinned] = useState(true);
  const [assignNotifyEmail, setAssignNotifyEmail] = useState(true);

  const countableTeam = useMemo(() => getCountableMembers(workspace.team), [workspace.team]);

  const inviteRoleOptions = useMemo(
    () => (isOwner ? TEAM_ROLE_OPTIONS : INVITE_ROLE_OPTIONS),
    [isOwner]
  );

  useEffect(() => {
    let active = true;
    const headers = getWorkspaceAuthHeaders(workspace.id);
    fetch(`/api/workspace/team/members?tenant_id=${encodeURIComponent(workspace.id)}`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.platform_founder) {
          setPlatformFounder(data.platform_founder as TeamMember);
        }
        if (!Array.isArray(data?.members) || data.members.length === 0) {
          onUpdateWorkspace((prev) => ({
            ...prev,
            team: getCountableMembers(prev.team),
          }));
          return;
        }
        const serverMembers = getCountableMembers(data.members as TeamMember[]);
        onUpdateWorkspace((prev) => {
          const cleanPrev = getCountableMembers(prev.team);
          const serverByEmail = new Map(
            serverMembers.map((m) => [m.email.toLowerCase(), m])
          );
          const merged = cleanPrev.map((existing) => {
            const matched = serverByEmail.get(existing.email.toLowerCase());
            if (matched) {
              serverByEmail.delete(existing.email.toLowerCase());
              return matched;
            }
            return existing;
          });
          for (const extra of serverByEmail.values()) {
            merged.push(extra);
          }
          return { ...prev, team: merged };
        });
      })
      .catch(() => {});

    fetch(`/api/workspace/team/assignments?tenant_id=${encodeURIComponent(workspace.id)}`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.assignments)) return;
        setAssignments(data.assignments);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [workspace.id, onUpdateWorkspace]);

  const activeMembers = countableTeam.filter((m) => m.status === 'Active');
  const pendingInvites = countableTeam.filter((m) => m.status === 'Pending');

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setInviteError('Enter a valid teammate Gmail or work email address.');
      return;
    }

    setInviteError(null);
    setInviteSubmitting(true);
    const clerkOrgId = organization?.id ?? null;
    const inviterEmail =
      clerkUser?.primaryEmailAddress?.emailAddress ||
      clerkUser?.emailAddresses?.[0]?.emailAddress ||
      '';
    const inviterName = clerkUser?.fullName || clerkUser?.firstName || '';

    try {
      const res = await fetch(`/api/workspace/team/invite?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          name: inviteName.trim(),
          email: cleanEmail,
          role: inviteRole,
          department: inviteDept.trim() || 'Operations',
          clerk_org_id: clerkOrgId,
          inviter_user_id: clerkUser?.id ?? null,
          inviter_name: inviterName || null,
          inviter_email: inviterEmail || null,
          workspace_name: workspace.name,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          typeof data?.detail === 'string'
            ? data.detail
            : 'Unable to invite this teammate. Please check the email and try again.';
        setInviteError(msg);
        onShowToast(msg, 'warning');
        return;
      }

      const member: TeamMember = data.member ?? {
        id: `tm-${Date.now()}`,
        name: inviteName.trim() || cleanEmail.split('@')[0],
        email: cleanEmail,
        role: inviteRole,
        status: 'Pending',
        lastActive: 'Invited just now',
        department: inviteDept.trim() || 'Operations',
        invite_url: data.invite_url ?? null,
        email_channel: data.email_channel ?? 'link_only',
        clerk_invited: Boolean(data.clerk_invited),
      };
      const clerkInvited = Boolean(data.clerk_invited);
      const emailSent = Boolean(data.email_sent);
      const channelLabel = clerkInvited && emailSent
        ? 'Clerk Org & Email'
        : clerkInvited
          ? 'Clerk Org'
          : emailSent
            ? String(data.email_channel || 'Email')
            : 'Invite Link';

      onUpdateWorkspace((prev) => ({
        ...prev,
        team: [member, ...prev.team.filter((m) => m.email.toLowerCase() !== member.email.toLowerCase())],
        teamActivity: [
          {
            id: `ta-${Date.now()}`,
            timestamp: 'Just now',
            actor: `Operator (${activeRole})`,
            action: `Invited ${member.email} as ${member.role} (${channelLabel})`,
          },
          ...prev.teamActivity,
        ],
      }));

      setInviteOpen(false);
      setInviteName('');
      setInviteEmail('');
      setInviteError(null);
      if (clerkInvited && emailSent) {
        onShowToast(`Invitation sent via Clerk Org & email to ${member.email} (${member.role}).`, 'success');
      } else if (clerkInvited) {
        onShowToast(`Invitation sent via Clerk Org to ${member.email} (${member.role}).`, 'success');
      } else if (emailSent) {
        onShowToast(`Invitation email sent to ${member.email} (${member.role}).`, 'success');
      } else {
        onShowToast(`Invite created for ${member.email} (${member.role}) — copy the invite link to share.`, 'info');
      }
    } catch {
      const msg = 'Network error sending invitation. Please check your connection and try again.';
      setInviteError(msg);
      onShowToast(msg, 'warning');
    } finally {
      setInviteSubmitting(false);
    }
  }

  const handleCopyInviteLink = useCallback(
    async (member: TeamMember) => {
      if (!member.invite_url) return;
      try {
        await navigator.clipboard.writeText(member.invite_url);
        onShowToast(`Copied invite link for ${member.email}.`, 'success');
      } catch {
        onShowToast(`Invite link: ${member.invite_url}`, 'info');
      }
    },
    [onShowToast]
  );

  const handleResendInvite = useCallback(
    async (member: TeamMember) => {
      setResendingMemberId(member.id);
      try {
        const res = await fetch(
          `/api/workspace/team/members/${encodeURIComponent(member.id)}/resend?tenant_id=${encodeURIComponent(workspace.id)}`,
          {
            method: 'POST',
            headers: getWorkspaceAuthHeaders(workspace.id),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          onShowToast(
            typeof data?.detail === 'string' ? data.detail : `Could not resend invite to ${member.email}.`,
            'warning'
          );
          return;
        }
        if (data.member) {
          onUpdateWorkspace((prev) => ({
            ...prev,
            team: prev.team.map((m) => (m.id === member.id ? (data.member as TeamMember) : m)),
            teamActivity: [
              {
                id: `ta-${Date.now()}`,
                timestamp: 'Just now',
                actor: `Operator (${activeRole})`,
                action: `Re-sent workspace invite to ${member.email} (${member.role})`,
              },
              ...prev.teamActivity,
            ],
          }));
        }
        if (data.clerk_invited || data.email_sent) {
          onShowToast(`Re-sent invitation to ${member.email}.`, 'success');
        } else {
          onShowToast(`Refreshed invite link for ${member.email}.`, 'info');
        }
      } catch {
        onShowToast(`Failed to resend invite to ${member.email}.`, 'warning');
      } finally {
        setResendingMemberId(null);
      }
    },
    [activeRole, onShowToast, onUpdateWorkspace, workspace.id]
  );

  const handleRoleChange = useCallback(
    async (memberId: string, nextRole: WorkspaceRole) => {
      const target = workspace.team.find((m) => m.id === memberId);
      if (!target || target.role === nextRole) return;
      const previousRole = target.role;

      onUpdateWorkspace((prev) => ({
        ...prev,
        team: prev.team.map((m) =>
          m.id === memberId ? { ...m, role: nextRole } : m
        ),
        teamActivity: [
          {
            id: `ta-${Date.now()}`,
            timestamp: 'Just now',
            actor: `Operator (${activeRole})`,
            action: `Changed ${target.name} role from ${previousRole} to ${nextRole}`,
          },
          ...prev.teamActivity,
        ],
      }));

      try {
        const res = await fetch(
          `/api/workspace/team/members/${encodeURIComponent(memberId)}?tenant_id=${encodeURIComponent(workspace.id)}`,
          {
            method: 'PATCH',
            headers: getWorkspaceAuthHeaders(workspace.id, true),
            body: JSON.stringify({ role: nextRole }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          onUpdateWorkspace((prev) => ({
            ...prev,
            team: prev.team.map((m) =>
              m.id === memberId ? { ...m, role: previousRole } : m
            ),
          }));
          onShowToast(
            typeof data?.detail === 'string' ? data.detail : `Unable to update ${target.name} role.`,
            'warning'
          );
          return;
        }
      } catch {
        onUpdateWorkspace((prev) => ({
          ...prev,
          team: prev.team.map((m) =>
            m.id === memberId ? { ...m, role: previousRole } : m
          ),
        }));
        onShowToast(`Network error updating ${target.name} role.`, 'warning');
        return;
      }

      onShowToast(`Updated ${target.name} to ${nextRole}.`, 'info');
    },
    [activeRole, onShowToast, onUpdateWorkspace, workspace.id, workspace.team]
  );

  const handleRemoveMember = useCallback(
    async (memberId: string) => {
      const target = workspace.team.find((m) => m.id === memberId);
      if (!target) return;

      try {
        const res = await fetch(
          `/api/workspace/team/members/${encodeURIComponent(memberId)}?tenant_id=${encodeURIComponent(workspace.id)}`,
          {
            method: 'DELETE',
            headers: getWorkspaceAuthHeaders(workspace.id),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok && res.status !== 404) {
          onShowToast(
            typeof data?.detail === 'string' ? data.detail : `Could not remove ${target.name}.`,
            'warning'
          );
          return;
        }
      } catch {
        onShowToast(`Network error removing ${target.name}.`, 'warning');
        return;
      }

      onUpdateWorkspace((prev) => ({
        ...prev,
        team: prev.team.filter((m) => m.id !== memberId),
        teamActivity: [
          {
            id: `ta-${Date.now()}`,
            timestamp: 'Just now',
            actor: `Operator (${activeRole})`,
            action: `Removed ${target.name} (${target.role}) from workspace`,
          },
          ...prev.teamActivity,
        ],
      }));

      onShowToast(`Removed ${target.name} from workspace.`, 'info');
    },
    [activeRole, onShowToast, onUpdateWorkspace, workspace.id, workspace.team]
  );

  async function handleCreateAssignment(e: FormEvent) {
    e.preventDefault();
    if (!assignTitle.trim()) return;
    const member = workspace.team.find((m) => m.id === assignMemberId);
    const optimistic: WorkAssignment = {
      id: `wa-${Date.now()}`,
      title: assignTitle.trim(),
      assignee_member_id: member?.id ?? null,
      assignee_name: member?.name ?? 'Unassigned',
      entity_type: 'task',
      priority: assignPriority,
      status: 'Open',
      due_date: assignDueDate || null,
      pinned: assignPinned,
      email_notified: assignNotifyEmail,
    };

    setAssignTitle('');
    setAssignDueDate('');

    try {
      const res = await fetch(`/api/workspace/team/assignments?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          title: optimistic.title,
          assignee_member_id: optimistic.assignee_member_id,
          assignee_name: optimistic.assignee_name,
          assignee_email: member?.email ?? null,
          priority: optimistic.priority,
          due_date: optimistic.due_date,
          pinned: assignPinned,
          notify_email: assignNotifyEmail,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.assignment) {
          setAssignments((prev) => [
            { ...data.assignment, pinned: assignPinned, email_notified: assignNotifyEmail },
            ...prev,
          ]);
          onShowToast(
            `${assignPinned ? 'Pinned' : 'Assigned'} "${optimistic.title}" to ${optimistic.assignee_name}${assignNotifyEmail ? ' (email notification queued)' : ''}.`,
            'success'
          );
          return;
        }
      }
    } catch {
      // Offline fallback
    }

    setAssignments((prev) => [optimistic, ...prev]);
    onShowToast(
      `${assignPinned ? 'Pinned' : 'Assigned'} "${optimistic.title}" to ${optimistic.assignee_name}${assignNotifyEmail ? ' (email notification queued)' : ''}.`,
      'success'
    );
  }

  async function handleUpdateAssignmentStatus(assignmentId: string, nextStatus: string) {
    setAssignments((prev) =>
      prev.map((a) => (a.id === assignmentId ? { ...a, status: nextStatus } : a))
    );
    try {
      await fetch(
        `/api/workspace/team/assignments/${encodeURIComponent(assignmentId)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ status: nextStatus }),
        }
      );
    } catch {
      // Offline fallback
    }
    onShowToast(`Assignment marked ${nextStatus}.`, 'info');
  }

  async function handleDeleteAssignment(assignmentId: string) {
    setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
    try {
      await fetch(
        `/api/workspace/team/assignments/${encodeURIComponent(assignmentId)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'DELETE',
          headers: getWorkspaceAuthHeaders(workspace.id),
        }
      );
    } catch {
      // Offline fallback
    }
    onShowToast('Work assignment removed.', 'info');
  }

  const ownerCount = activeMembers.filter((m) => m.role === 'Owner').length;

  const teamColumns = useMemo<ColumnDef<TeamMember>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Member',
        cell: ({ row }) => (
          <div className="max-w-[260px]">
            <div dir="auto" title={row.original.name} className="font-semibold text-foreground break-words">
              {row.original.name}
            </div>
            <div
              title={row.original.email}
              className="font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]"
            >
              {row.original.email}
            </div>
          </div>
        ),
      },
      {
        id: 'department',
        accessorKey: 'department',
        header: 'Department',
        cell: ({ row }) => (
          <span title={row.original.department} className="block max-w-[180px] truncate text-foreground">
            {row.original.department}
          </span>
        ),
      },
      {
        id: 'role',
        accessorKey: 'role',
        header: 'Role',
        cell: ({ row }) =>
          row.original.role === 'Owner' ? (
            <Badge variant="default" className="font-mono text-[10px]">
              Owner (Locked)
            </Badge>
          ) : isOwner ? (
            <Select
              items={TEAM_ROLE_OPTIONS}
              value={row.original.role}
              onValueChange={(val) => {
                if (val) handleRoleChange(row.original.id, val as WorkspaceRole);
              }}
            >
              <SelectTrigger
                aria-label={`Role for ${row.original.name}`}
                size="sm"
                className="w-28 text-xs font-semibold"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {TEAM_ROLE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : (
            <Badge variant="outline" className="font-mono text-[10px]">
              {row.original.role}
            </Badge>
          ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const ch = row.original.email_channel;
          const channelHint =
            row.original.status === 'Pending'
              ? ch === 'clerk+email'
                ? 'Clerk + Email'
                : ch === 'clerk'
                  ? 'Clerk Org'
                  : ch && ch !== 'link_only'
                    ? 'Email Sent'
                    : 'Invite Link'
              : null;
          return (
            <div className="flex flex-col gap-0.5">
              <Badge
                variant={row.original.status === 'Active' ? 'success' : 'warning'}
                className="w-fit font-mono"
              >
                {row.original.status}
              </Badge>
              {channelHint && (
                <span className="font-mono text-[10px] text-muted-foreground">{channelHint}</span>
              )}
            </div>
          );
        },
      },
      {
        id: 'lastActive',
        accessorKey: 'lastActive',
        header: 'Last Active',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground">
            {row.original.lastActive}
          </span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="block text-right">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
            {row.original.status === 'Pending' && row.original.invite_url && (
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                title="Copy invite link"
                aria-label={`Copy invite link for ${row.original.email}`}
                onClick={() => void handleCopyInviteLink(row.original)}
                className="h-9 w-9 rounded-xl"
              >
                <Copy className="size-3.5" />
              </Button>
            )}
            {row.original.status === 'Pending' && (
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                title="Resend invite"
                aria-label={`Resend invite to ${row.original.email}`}
                disabled={resendingMemberId === row.original.id}
                onClick={() => void handleResendInvite(row.original)}
                className="h-9 w-9 rounded-xl"
              >
                <RefreshCw
                  className={`size-3.5 ${resendingMemberId === row.original.id ? 'animate-spin' : ''}`}
                />
              </Button>
            )}
            {row.original.role === 'Owner' && ownerCount <= 1 ? (
              <span className="font-mono text-[10px] text-muted-foreground">Protected</span>
            ) : (
              <DeleteButton
                onConfirm={() => handleRemoveMember(row.original.id)}
                aria-label={`Remove ${row.original.name}`}
                className="h-9 rounded-xl [&>button]:h-9 [&>button]:w-9 [&>button]:rounded-xl"
              />
            )}
          </div>
        ),
      },
    ],
    [handleCopyInviteLink, handleRemoveMember, handleResendInvite, handleRoleChange, isOwner, ownerCount, resendingMemberId]
  );

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Team Management & Access Roles"
        description="Only the Business Owner can invite members and assign workspace roles. Users cannot self-assign or elevate their own role."
        actions={
          isOwner ? (
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={UserPlus}
              onClick={() => setInviteOpen(true)}
            >
              Invite Member
            </BoardPillAction>
          ) : (
            <Badge variant="secondary" className="font-mono text-xs">
              Owner Only: Invites &amp; Role Assignment
            </Badge>
          )
        }
      />

      {/* Role Permission Matrix (Read-Only — Roles Assigned Exclusively by Owner) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(['Owner', 'Manager', 'Admin', 'Member'] as WorkspaceRole[]).map((role) => {
          const isCurrent = activeRole === role;
          return (
            <BoardTrayCard
              key={role}
              title={role}
              icon={Shield}
              iconTone={isCurrent ? 'info' : 'neutral'}
              action={
                <Badge variant={isCurrent ? 'info' : 'outline'} className="font-mono text-[10px]">
                  {isCurrent ? 'Your Role' : `${ROLE_PERMISSIONS[role].length} modules`}
                </Badge>
              }
              bodyVariant="tray"
              className={isCurrent ? 'ring-1 ring-brand/40' : undefined}
            >
              <BoardInnerCard className="p-3 text-[11px] leading-relaxed text-text-secondary">
                {ROLE_DESCRIPTIONS[role]}
              </BoardInnerCard>
            </BoardTrayCard>
          );
        })}
      </div>

      {/* Active Members & Pending Invites */}
      <BoardTrayCard
        title={`Workspace Members (${activeMembers.length} Active · ${pendingInvites.length} Pending)`}
        description={`Tenant Isolation: ${workspace.id}`}
        icon={UserPlus}
        iconTone="info"
        bodyVariant="flush"
      >
        {countableTeam.length === 0 ? (
          <div className="p-6">
            <Empty className="border-0 py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UserPlus aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No team members yet</EmptyTitle>
                <EmptyDescription>
                  Invite operators to collaborate and assign workspace permissions.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <BoardDataTable
            ariaLabel="Workspace team members"
            data={countableTeam}
            displayTotalCount={countableTeam.length}
            columns={teamColumns}
            getRowId={(row) => row.id}
            pageSize={8}
            itemLabel="members"
            minWidthClassName="min-w-[780px]"
          />
        )}
        {platformFounder && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 bg-amber-500/5 px-4 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <Crown className="size-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="truncate font-semibold text-foreground">{platformFounder.name}</div>
                <div className="truncate font-mono text-[11px] text-muted-foreground">
                  {platformFounder.email}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/15 font-mono text-[10px] text-amber-600 dark:text-amber-300"
              >
                FOUNDER · SUPER ADMIN
              </Badge>
              <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                Not included in member count
              </Badge>
            </div>
          </div>
        )}
      </BoardTrayCard>

      {/* Work & Task Assignment */}
      <BoardTrayCard
        title={`Work & Task Assignments (${assignments.length})`}
        description="Assign follow-ups, inbox escalations, and operational tasks to workspace members."
        icon={Briefcase}
        iconTone="info"
        bodyVariant="tray"
      >
        <form onSubmit={handleCreateAssignment} className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
          <Input
            type="text"
            value={assignTitle}
            onChange={(e) => setAssignTitle(e.target.value)}
            placeholder="Assign work item (e.g. Follow up VIP LinkedIn lead)"
            className="sm:col-span-5"
          />
          <Select
            value={assignMemberId}
            onValueChange={(val) => {
              if (val) setAssignMemberId(val);
            }}
          >
            <SelectTrigger aria-label="Assign to member" className="text-xs sm:col-span-3">
              <SelectValue placeholder="Select member" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {countableTeam.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name} ({m.role})
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            items={ASSIGNMENT_PRIORITY_OPTIONS}
            value={assignPriority}
            onValueChange={(val) => {
              if (val) setAssignPriority(val);
            }}
          >
            <SelectTrigger aria-label="Priority" className="text-xs sm:col-span-2">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {ASSIGNMENT_PRIORITY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button type="submit" size="sm" className="sm:col-span-2">
            <Plus data-icon="inline-start" aria-hidden="true" />
            Pin &amp; Assign
          </Button>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-text-secondary sm:col-span-12">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={assignPinned}
                onChange={(e) => setAssignPinned(e.target.checked)}
              />
              <Pin className="size-3 text-brand" />
              Pin to member dashboard
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={assignNotifyEmail}
                onChange={(e) => setAssignNotifyEmail(e.target.checked)}
              />
              <Mail className="size-3 text-brand" />
              Send email notification to assignee
            </label>
          </div>
        </form>

        {assignments.length === 0 ? (
          <BoardInnerCard className="py-5 text-center text-xs text-text-secondary">
            No work assignments yet. Assign a task above to track member workload.
          </BoardInnerCard>
        ) : (
          <div className="flex flex-col gap-2">
            {assignments.map((item) => (
              <BoardInnerCard
                key={item.id}
                className="flex flex-col justify-between gap-2 py-2.5 text-xs sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-text-primary">{item.title}</span>
                    <Badge
                      variant={
                        item.priority === 'high'
                          ? 'destructive'
                          : item.priority === 'medium'
                          ? 'warning'
                          : 'secondary'
                      }
                      className="font-mono text-[10px] uppercase"
                    >
                      {item.priority}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {item.assignee_name}
                    </Badge>
                    {item.pinned && (
                      <Badge variant="info" className="gap-1 text-[10px]">
                        <Pin className="size-2.5" />
                        Pinned
                      </Badge>
                    )}
                    {item.email_notified && (
                      <Badge variant="success" className="gap-1 text-[10px]">
                        <Mail className="size-2.5" />
                        Emailed
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Select
                    items={ASSIGNMENT_STATUS_OPTIONS}
                    value={item.status}
                    onValueChange={(val) => {
                      if (val) void handleUpdateAssignmentStatus(item.id, val);
                    }}
                  >
                    <SelectTrigger aria-label={`Status for ${item.title}`} size="sm" className="w-28 text-[11px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {ASSIGNMENT_STATUS_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Delete ${item.title}`}
                    onClick={() => void handleDeleteAssignment(item.id)}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </Button>
                </div>
              </BoardInnerCard>
            ))}
          </div>
        )}
      </BoardTrayCard>

      {/* Team Activity History */}
      <BoardTrayCard
        title="Team Activity History"
        description="Role changes, member invites, and operator audit logs"
        icon={Clock}
        iconTone="purple"
        bodyVariant="tray"
      >
        {workspace.teamActivity.length === 0 ? (
          <BoardInnerCard className="py-6 text-center text-xs text-text-secondary">
            No team activity logged yet.
          </BoardInnerCard>
        ) : (
          <div className="flex flex-col gap-2">
            {workspace.teamActivity.slice(0, 20).map((item) => (
              <BoardInnerCard
                key={item.id}
                className="flex flex-col justify-between gap-2 py-2.5 text-xs sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-2.5 break-words">
                  <BoardStatusTile icon={Clock} tone="neutral" size="sm" />
                  <div className="min-w-0">
                    <span className="font-semibold text-text-primary">{item.actor}</span>{' '}
                    <span className="text-text-secondary">{item.action}</span>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-text-tertiary">
                  {item.timestamp}
                </span>
              </BoardInnerCard>
            ))}
          </div>
        )}
      </BoardTrayCard>

      {/* Invite Member Modal */}
      <WorkspaceDialog
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setInviteError(null);
        }}
        title="Invite Teammate via Gmail"
        icon={<MailPlus className="size-4 text-brand" />}
      >
        <form onSubmit={handleInvite} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="team-invite-email">Teammate Gmail / Email</FieldLabel>
              <Input
                id="team-invite-email"
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => {
                  setInviteEmail(e.target.value);
                  if (inviteError) setInviteError(null);
                }}
                placeholder="teammate@gmail.com"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="team-invite-name">Full Name (Optional)</FieldLabel>
              <Input
                id="team-invite-name"
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Auto-filled from Gmail if blank"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="team-invite-role">Access Role</FieldLabel>
                <Select
                  items={inviteRoleOptions}
                  value={inviteRole}
                  onValueChange={(val) => {
                    if (val) setInviteRole(val as WorkspaceRole);
                  }}
                >
                  <SelectTrigger id="team-invite-role" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {inviteRoleOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="team-invite-dept">Department</FieldLabel>
                <Input
                  id="team-invite-dept"
                  type="text"
                  value={inviteDept}
                  onChange={(e) => setInviteDept(e.target.value)}
                />
              </Field>
            </div>
            <div className="rounded-xl border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
              <div className="mb-0.5 flex items-center justify-between font-semibold text-foreground">
                <span>Role Permissions: {inviteRole}</span>
                <span className="font-mono text-[10px] text-brand">
                  {ROLE_PERMISSIONS[inviteRole].length} workspace modules
                </span>
              </div>
              <p>{ROLE_DESCRIPTIONS[inviteRole]}</p>
            </div>
            {inviteError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {inviteError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setInviteOpen(false);
                  setInviteError(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={inviteSubmitting}>
                <Check data-icon="inline-start" aria-hidden="true" />
                {inviteSubmitting ? 'Sending Invite...' : 'Send Invite'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>
    </div>
  );
}
