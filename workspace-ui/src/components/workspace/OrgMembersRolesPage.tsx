import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useOrganization, useUser } from '@clerk/react';
import { Copy, Crown, RefreshCw, Search, Send, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { getWorkspaceAuthHeaders, TIER_MAX_ORGANIZATIONS, type PlanTier } from '../../data/apiClient';
import { getCountableMembers } from '../../data/workspaceData';
import type { WorkspaceRole } from '../../types/workspace';

interface OrgMemberRow {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  status: string;
  department: string;
  created_at?: string;
  email_channel?: string;
  invite_url?: string | null;
  clerk_invited?: boolean;
}

interface OrgMembersRolesPageProps {
  tenantId: string;
  workspaceName: string;
  clerkOrgId?: string;
  assignedRole: WorkspaceRole;
  planTier: PlanTier;
  currentOrgCount: number;
}

// Strict hierarchy: Owner > Manager > Admin > Member.
// Owner can assign Manager, Admin, or Member to anyone — NEVER Owner.
const ASSIGNABLE_ROLES: WorkspaceRole[] = ['Manager', 'Admin', 'Member'];

export function OrgMembersRolesPage({
  tenantId,
  workspaceName,
  clerkOrgId,
  assignedRole,
  planTier,
  currentOrgCount,
}: OrgMembersRolesPageProps) {
  const { organization } = useOrganization();
  const { user: clerkUser } = useUser();
  const isOwner = assignedRole === 'FOUNDER' || assignedRole === 'Owner';
  const maxOrgs = TIER_MAX_ORGANIZATIONS[planTier] ?? 3;
  const effectiveOrgId = clerkOrgId || organization?.id || (tenantId.startsWith('org_') ? tenantId : undefined);
  const inviterUserId = clerkUser?.id ?? null;
  const inviterName = clerkUser?.fullName || clerkUser?.firstName || null;
  const inviterEmail =
    clerkUser?.primaryEmailAddress?.emailAddress ||
    clerkUser?.emailAddresses?.[0]?.emailAddress ||
    null;

  const [members, setMembers] = useState<OrgMemberRow[]>([]);
  const [platformFounder, setPlatformFounder] = useState<OrgMemberRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'all' | 'active' | 'pending'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('Manager');
  const [submitting, setSubmitting] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/workspace/team/members?tenant_id=${encodeURIComponent(tenantId)}`,
        { headers: getWorkspaceAuthHeaders(tenantId) }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as {
          members?: OrgMemberRow[];
          platform_founder?: OrgMemberRow | null;
        };
        if (json.platform_founder) {
          setPlatformFounder(json.platform_founder);
        }
        if (Array.isArray(json.members)) {
          setMembers(getCountableMembers(json.members));
        }
      }
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const activeMembers = useMemo(
    () => members.filter((m) => (m.status || '').toLowerCase() !== 'pending'),
    [members]
  );
  const pendingInvites = useMemo(
    () => members.filter((m) => (m.status || '').toLowerCase() === 'pending'),
    [members]
  );

  const filteredMembers = useMemo(() => {
    const base =
      activeTab === 'active'
        ? activeMembers
        : activeTab === 'pending'
          ? pendingInvites
          : members;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [activeMembers, activeTab, members, pendingInvites, searchQuery]);

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!isOwner) return;
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setStatusMsg({ tone: 'err', text: 'Enter a valid email address.' });
      return;
    }
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await fetch(
        `/api/workspace/team/invite?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(tenantId, true),
          body: JSON.stringify({
            name: inviteName.trim() || cleanEmail.split('@')[0],
            email: cleanEmail,
            role: inviteRole,
            department: inviteRole === 'Manager' ? 'Operations' : 'General',
            clerk_org_id: effectiveOrgId || null,
            inviter_user_id: inviterUserId,
            inviter_name: inviterName,
            inviter_email: inviterEmail,
            workspace_name: workspaceName,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        detail?: string;
        clerk_invited?: boolean;
        clerk_error?: string | null;
        email_sent?: boolean;
        email_channel?: string;
        invite_url?: string | null;
      };
      if (!res.ok) {
        setStatusMsg({ tone: 'err', text: json.detail || 'Could not invite member.' });
        return;
      }
      setInviteEmail('');
      setInviteName('');
      const clerkInvited = Boolean(json.clerk_invited);
      const emailSent = Boolean(json.email_sent);
      if (clerkInvited || emailSent) {
        const channelLabel =
          clerkInvited && emailSent
            ? 'Clerk Org & Email'
            : clerkInvited
              ? 'Clerk Org'
              : 'Email';
        setStatusMsg({
          tone: 'ok',
          text: `Invited ${cleanEmail} as ${inviteRole} via ${channelLabel}.`,
        });
      } else {
        const errHint = json.clerk_error ? ` (${json.clerk_error})` : '';
        setStatusMsg({
          tone: 'err',
          text: `Saved ${cleanEmail} as ${inviteRole}, but email delivery did not complete${errHint}. Only an invite link was generated — use Copy Link or Resend.`,
        });
      }
      await loadMembers();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend(member: OrgMemberRow) {
    if (!isOwner) return;
    setResendingId(member.id);
    setStatusMsg(null);
    try {
      const res = await fetch(
        `/api/workspace/team/members/${encodeURIComponent(member.id)}/resend?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(tenantId, true),
          body: JSON.stringify({ workspace_name: workspaceName }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        detail?: string;
        clerk_invited?: boolean;
        clerk_error?: string | null;
        email_sent?: boolean;
        email_channel?: string;
      };
      if (!res.ok) {
        setStatusMsg({ tone: 'err', text: json.detail || 'Could not resend invitation.' });
        return;
      }
      const clerkInvited = Boolean(json.clerk_invited);
      const emailSent = Boolean(json.email_sent);
      if (clerkInvited || emailSent) {
        const channelLabel =
          clerkInvited && emailSent
            ? 'Clerk Org & Email'
            : clerkInvited
              ? 'Clerk Org'
              : 'Email';
        setStatusMsg({
          tone: 'ok',
          text: `Resent invitation to ${member.email} via ${channelLabel}.`,
        });
      } else {
        const errHint = json.clerk_error ? ` (${json.clerk_error})` : '';
        setStatusMsg({
          tone: 'err',
          text: `Updated invite link for ${member.email}, but email delivery failed${errHint}. Share the copied invite link directly.`,
        });
      }
      await loadMembers();
    } finally {
      setResendingId(null);
    }
  }

  async function handleCopyInvite(url: string, email: string) {
    try {
      await navigator.clipboard.writeText(url);
      setStatusMsg({ tone: 'ok', text: `Copied invite link for ${email}.` });
    } catch {
      setStatusMsg({ tone: 'err', text: `Copy failed — invite URL: ${url}` });
    }
  }

  async function handleChangeRole(memberId: string, nextRole: WorkspaceRole) {
    if (!isOwner) return;
    setBusyMemberId(memberId);
    setStatusMsg(null);
    try {
      const res = await fetch(
        `/api/workspace/team/members/${encodeURIComponent(memberId)}?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(tenantId, true),
          body: JSON.stringify({ role: nextRole }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { detail?: string };
      if (!res.ok) {
        setStatusMsg({ tone: 'err', text: json.detail || 'Could not update role.' });
        return;
      }
      setStatusMsg({ tone: 'ok', text: `Updated role to ${nextRole}.` });
      await loadMembers();
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleRemoveMember(member: OrgMemberRow) {
    if (!isOwner) return;
    setBusyMemberId(member.id);
    setStatusMsg(null);
    try {
      const res = await fetch(
        `/api/workspace/team/members/${encodeURIComponent(member.id)}?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'DELETE',
          headers: getWorkspaceAuthHeaders(tenantId),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { detail?: string };
      if (!res.ok) {
        setStatusMsg({ tone: 'err', text: json.detail || 'Could not remove member.' });
        return;
      }
      setStatusMsg({ tone: 'ok', text: `Removed ${member.email} from organization.` });
      await loadMembers();
    } finally {
      setBusyMemberId(null);
    }
  }

  return (
    <div className="space-y-4 p-2 text-xs text-foreground">
      {/* Unified Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
            <Users className="size-4 text-brand" />
            <span>Members &amp; RBAC Roles</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Hierarchy: Owner &gt; Manager &gt; Admin &gt; Member. Only the Owner can invite or assign Manager, Admin, or Member roles (Owner cannot be assigned).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md border bg-muted px-2 py-1 font-mono text-[10px]">
            Orgs: {currentOrgCount} / {maxOrgs} ({planTier.toUpperCase()})
          </span>
          <button
            type="button"
            onClick={() => void loadMembers()}
            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] hover:bg-accent"
          >
            <RefreshCw className="size-3" />
            Refresh
          </button>
        </div>
      </div>

      {/* Unified Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
          {(
            [
              { id: 'all', label: 'All', count: members.length },
              { id: 'active', label: 'Members', count: activeMembers.length },
              { id: 'pending', label: 'Invitations', count: pendingInvites.length },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>{tab.label}</span>
              <span className="rounded-full bg-muted px-1.5 py-0.2 font-mono text-[10px]">
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="relative min-w-[180px] flex-1 sm:max-w-[240px]">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, email, role..."
            className="w-full rounded-md border bg-background py-1.5 pr-2.5 pl-8 text-xs"
          />
        </div>
      </div>

      {statusMsg && (
        <div
          className={`rounded-lg border px-3 py-2 text-[11px] ${
            statusMsg.tone === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : 'border-destructive/35 bg-destructive/10 text-destructive'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Owner-only Invite Form */}
      {isOwner ? (
        <form onSubmit={handleInvite} className="space-y-2.5 rounded-xl border bg-muted/30 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <UserPlus className="size-3.5 text-brand" />
            <span>Invite Member (Manager · Admin · Member)</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              type="text"
              placeholder="Full name"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              className="sm:col-span-3 rounded-md border bg-background px-2.5 py-1.5 text-xs"
            />
            <input
              type="email"
              required
              placeholder="teammate@gmail.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="sm:col-span-4 rounded-md border bg-background px-2.5 py-1.5 text-xs"
            />
            <select
              aria-label="Invite Role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
              className="sm:col-span-3 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium"
            >
              {ASSIGNABLE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={submitting}
              className="sm:col-span-2 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? 'Sending...' : 'Invite'}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
          <Shield className="size-3.5 text-brand" />
          <span>Your role is {assignedRole}. Only the Business Owner can invite, update roles, or remove members.</span>
        </div>
      )}

      {/* Unified Members & Invitations List */}
      <div className="divide-y rounded-xl border">
        {loading ? (
          <div className="p-4 text-center text-muted-foreground">Loading organization members...</div>
        ) : filteredMembers.length === 0 ? (
          <div className="p-4 text-center text-muted-foreground">
            {searchQuery.trim()
              ? 'No matching members found.'
              : 'No members in this view yet. Use the form above to invite an Admin, Manager, or Member.'}
          </div>
        ) : (
          filteredMembers.map((m) => {
            const isPending = (m.status || '').toLowerCase() === 'pending';
            const isRowBusy = busyMemberId === m.id || resendingId === m.id;
            return (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{m.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                        isPending
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {m.status || 'Active'}
                    </span>
                    {m.email_channel && (
                      <span className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                        {m.email_channel}
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {m.email}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {m.role === 'Owner' && (!isOwner || (inviterEmail && m.email.toLowerCase() === inviterEmail.toLowerCase())) ? (
                    <span className="rounded-md border border-brand/40 bg-brand/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-brand">
                      Owner (Locked)
                    </span>
                  ) : isOwner ? (
                    <>
                      <select
                        aria-label={`Role for ${m.email}`}
                        value={m.role === 'Owner' ? 'Manager' : m.role}
                        disabled={isRowBusy}
                        onChange={(e) => void handleChangeRole(m.id, e.target.value as WorkspaceRole)}
                        className="rounded-md border bg-background px-2 py-1 text-xs font-semibold disabled:opacity-50"
                      >
                        {m.role === 'Owner' && (
                          <option value="Owner" disabled>
                            Owner (Reassign)
                          </option>
                        )}
                        {ASSIGNABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      {isPending && (
                        <>
                          <button
                            type="button"
                            title={`Resend invitation to ${m.email}`}
                            disabled={isRowBusy}
                            onClick={() => void handleResend(m)}
                            className="inline-flex items-center justify-center rounded-md border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                          >
                            <Send className="size-3.5" />
                          </button>
                          {m.invite_url && (
                            <button
                              type="button"
                              title={`Copy invite link for ${m.email}`}
                              onClick={() => void handleCopyInvite(m.invite_url!, m.email)}
                              className="inline-flex items-center justify-center rounded-md border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                              <Copy className="size-3.5" />
                            </button>
                          )}
                        </>
                      )}
                      <button
                        type="button"
                        title="Remove member"
                        disabled={isRowBusy}
                        onClick={() => void handleRemoveMember(m)}
                        className="inline-flex items-center justify-center rounded-md border p-1.5 text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="rounded-md border bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold">
                      {m.role}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {platformFounder && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-2">
            <Crown className="size-3.5 shrink-0 text-amber-500" />
            <div className="min-w-0">
              <div className="truncate font-semibold text-foreground">{platformFounder.name}</div>
              <div className="truncate font-mono text-[10px] text-muted-foreground">
                {platformFounder.email}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[9px] font-semibold text-amber-600 dark:text-amber-300">
              FOUNDER · SUPER ADMIN
            </span>
            <span className="rounded-md border border-border/60 bg-background/70 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
              Not counted
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
