import { FormEvent, useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Check,
  Clock,
  MailPlus,
  Shield,
  UserPlus,
} from 'lucide-react';
import { ROLE_PERMISSIONS } from '../../data/workspaceData';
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

const TEAM_ROLE_OPTIONS: Array<{ label: WorkspaceRole; value: WorkspaceRole }> = [
  { label: 'Owner', value: 'Owner' },
  { label: 'Admin', value: 'Admin' },
  { label: 'Manager', value: 'Manager' },
  { label: 'Member', value: 'Member' },
];

const INVITE_ROLE_OPTIONS: Array<{ label: WorkspaceRole; value: WorkspaceRole }> = [
  { label: 'Admin', value: 'Admin' },
  { label: 'Manager', value: 'Manager' },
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
  Owner: 'Full access across billing, API keys, telephony provisioning, team roles, and marketing.',
  Admin: 'Manage AI agents, numbers, team members, CRM, analytics, and marketing campaigns.',
  Manager: 'Oversee AI agents, call logs, omnichannel inbox, CRM, feedback, and analytics.',
  Member: 'Handle customer conversations, inspect call logs, update CRM notes, and review feedback.',
};

export function TeamView({
  workspace,
  activeRole,
  onSelectRole,
  onUpdateWorkspace,
  onShowToast,
}: TeamViewProps) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('Member');
  const [inviteDept, setInviteDept] = useState('Operations');

  const activeMembers = workspace.team.filter((m) => m.status === 'Active');
  const pendingInvites = workspace.team.filter((m) => m.status === 'Pending');

  function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim()) return;
    const member: TeamMember = {
      id: `tm-${Date.now()}`,
      name: inviteName.trim(),
      email: inviteEmail.trim(),
      role: inviteRole,
      status: 'Pending',
      lastActive: 'Invited just now',
      department: inviteDept.trim() || 'Operations',
    };

    onUpdateWorkspace((prev) => ({
      ...prev,
      team: [...prev.team, member],
      teamActivity: [
        {
          id: `ta-${Date.now()}`,
          timestamp: 'Just now',
          actor: `Operator (${activeRole})`,
          action: `Invited ${member.email} as ${member.role}`,
        },
        ...prev.teamActivity,
      ],
    }));

    setInviteOpen(false);
    setInviteName('');
    setInviteEmail('');
    onShowToast(`Invitation queued for ${member.email} (${member.role}).`, 'success');
  }

  const handleRoleChange = useCallback(
    (memberId: string, nextRole: WorkspaceRole) => {
      const target = workspace.team.find((m) => m.id === memberId);
      if (!target) return;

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
            action: `Changed ${target.name} role from ${target.role} to ${nextRole}`,
          },
          ...prev.teamActivity,
        ],
      }));

      onShowToast(`Updated ${target.name} to ${nextRole}.`, 'info');
    },
    [activeRole, onShowToast, onUpdateWorkspace, workspace.team]
  );

  const handleRemoveMember = useCallback(
    (memberId: string) => {
      const target = workspace.team.find((m) => m.id === memberId);
      if (!target) return;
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
    [activeRole, onShowToast, onUpdateWorkspace, workspace.team]
  );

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
        cell: ({ row }) => (
          <Select
            items={TEAM_ROLE_OPTIONS}
            value={row.original.role}
            disabled={row.original.role === 'Owner' && ownerCount <= 1}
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
          <div className="flex justify-end whitespace-nowrap">
            {row.original.role === 'Owner' ? (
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
    [handleRemoveMember, handleRoleChange, ownerCount]
  );

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Team Management & Access Roles"
        description="Invite team operators, assign role-based permissions, and preview workspace access levels."
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={UserPlus}
            onClick={() => setInviteOpen(true)}
          >
            Invite Member
          </BoardPillAction>
        }
      />

      {/* Interactive Role Permission Matrix / Simulator */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(['Owner', 'Admin', 'Manager', 'Member'] as WorkspaceRole[]).map((role) => {
          const isCurrent = activeRole === role;
          return (
            <BoardTrayCard
              key={role}
              title={role}
              icon={Shield}
              iconTone={isCurrent ? 'info' : 'neutral'}
              action={
                <Badge variant="outline" className="font-mono text-[10px]">
                  {ROLE_PERMISSIONS[role].length} modules
                </Badge>
              }
              bodyVariant="tray"
              footer={
                <BoardPillAction
                  variant={isCurrent ? 'primary' : 'secondary'}
                  size="xs"
                  className="w-full"
                  onClick={() => {
                    onSelectRole(role);
                    onShowToast(`Switched simulated view to ${role} role.`, 'info');
                  }}
                >
                  {isCurrent ? '✓ Currently Previewing' : `Preview as ${role}`}
                </BoardPillAction>
              }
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
        {workspace.team.length === 0 ? (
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
            data={workspace.team}
            columns={teamColumns}
            getRowId={(row) => row.id}
            pageSize={8}
            itemLabel="members"
            minWidthClassName="min-w-[780px]"
          />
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
        onClose={() => setInviteOpen(false)}
        title="Invite Team Member"
        icon={<MailPlus className="size-4 text-brand" />}
      >
        <form onSubmit={handleInvite} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="team-invite-name">Full Name</FieldLabel>
              <Input
                id="team-invite-name"
                type="text"
                required
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Alex Morgan"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="team-invite-email">Work Email</FieldLabel>
              <Input
                id="team-invite-email"
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="alex@clinic.demo"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="team-invite-role">Access Role</FieldLabel>
                <Select
                  items={INVITE_ROLE_OPTIONS}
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
                      {INVITE_ROLE_OPTIONS.map((opt) => (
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
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                <Check data-icon="inline-start" aria-hidden="true" />
                Send Invite
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>
    </div>
  );
}
