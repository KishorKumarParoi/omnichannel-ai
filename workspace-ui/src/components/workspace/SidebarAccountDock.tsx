import { useCallback, useEffect, useRef, useState } from 'react';
import { ClerkLoaded, OrganizationSwitcher } from '@clerk/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Building2,
  Check,
  ChevronRight,
  ChevronsUpDown,
  Crown,
  ExternalLink,
  LogOut,
  Sparkles,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useSidebar } from '@/components/ui/sidebar';
import { buildWorkspacePath } from '../../lib/workspaceRouter';
import {
  ClerkUserProfile,
  WorkspaceRole,
  WorkspaceSection,
  WorkspaceTenant,
} from '../../types/workspace';
import { OrgMembersRolesPage } from './OrgMembersRolesPage';

export interface DockOrgQuotaInfo {
  current: number;
  max: number;
  canCreate: boolean;
}

export interface DockPendingOrgInvitation {
  id: string;
  orgId: string;
  orgName: string;
  role: string;
}

interface SidebarAccountDockProps {
  workspaces: WorkspaceTenant[];
  activeWorkspace: WorkspaceTenant;
  activeSection: WorkspaceSection;
  assignedRole?: WorkspaceRole;
  clerkActiveOrgId?: string;
  orgQuota?: DockOrgQuotaInfo;
  pendingOrgInvitations?: DockPendingOrgInvitation[];
  onAcceptOrgInvitation?: (invitationId: string) => void | Promise<void>;
  resolvedUserId?: string | null;
  resolvedUserName?: string | null;
  clerkUser?: ClerkUserProfile | null;
  isSignedIn?: boolean;
  isSampleMode?: boolean;
  signingOut?: boolean;
  onOpenPlansModal?: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectSection: (section: WorkspaceSection) => void;
  onExitToLanding: () => void;
  onLogout: () => void;
}

const CLERK_OVERLAY_SELECTOR =
  '.cl-organizationSwitcherPopoverCard, .cl-modalBackdrop, .cl-organizationProfile-root, [data-clerk-portal]';

function isClerkOverlayOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector(CLERK_OVERLAY_SELECTOR));
}

function getInitials(clerkUser?: ClerkUserProfile | null, fallbackName?: string): string {
  const first = (clerkUser?.firstName || '').trim();
  const last = (clerkUser?.lastName || '').trim();
  if (first && last) {
    return `${first[0]}${last[0]}`.toUpperCase();
  }
  if (first) {
    return first.slice(0, 2).toUpperCase();
  }
  const emailName = (clerkUser?.email || '').split('@')[0]?.trim();
  const source = emailName || (fallbackName || 'OV').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatTrialCountdown(seconds?: number): string | null {
  if (typeof seconds !== 'number' || seconds <= 0) return null;
  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');
  return `Trial ${mins}:${secs}`;
}

export function SidebarAccountDock({
  workspaces,
  activeWorkspace,
  activeSection,
  assignedRole = 'Owner',
  clerkActiveOrgId,
  orgQuota,
  pendingOrgInvitations = [],
  onAcceptOrgInvitation,
  resolvedUserId,
  resolvedUserName,
  clerkUser,
  isSignedIn,
  isSampleMode,
  signingOut,
  onOpenPlansModal,
  onSelectWorkspace,
  onSelectSection,
  onExitToLanding,
  onLogout,
}: SidebarAccountDockProps) {
  const { state, isMobile } = useSidebar();
  const prefersReducedMotion = useReducedMotion();
  const isCollapsedRail = state === 'collapsed' && !isMobile;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeTimeoutRef = useRef<number | null>(null);

  const [isHovered, setIsHovered] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [isFocusWithin, setIsFocusWithin] = useState(false);
  const [clerkOverlayActive, setClerkOverlayActive] = useState(false);

  const isOpen = isHovered || isPinned || isFocusWithin || clerkOverlayActive;

  const clearPendingClose = useCallback(() => {
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  }, []);

  const closeDock = useCallback(() => {
    clearPendingClose();
    setIsPinned(false);
    setIsHovered(false);
    setIsFocusWithin(false);
  }, [clearPendingClose]);

  useEffect(() => {
    return () => {
      clearPendingClose();
    };
  }, [clearPendingClose]);

  useEffect(() => {
    if (!clerkOverlayActive) return;
    const interval = window.setInterval(() => {
      if (!isClerkOverlayOpen()) {
        setClerkOverlayActive(false);
        const stillHovering = Boolean(containerRef.current?.matches(':hover'));
        if (!stillHovering) {
          setIsHovered(false);
        }
      }
    }, 250);
    return () => {
      window.clearInterval(interval);
    };
  }, [clerkOverlayActive]);

  useEffect(() => {
    if (!isPinned && !isOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (!isPinned) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (isClerkOverlayOpen()) return;
      setIsPinned(false);
      setIsHovered(false);
      setIsFocusWithin(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (isClerkOverlayOpen()) return;
      closeDock();
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeDock, isOpen, isPinned]);

  function handlePointerEnter() {
    clearPendingClose();
    setIsHovered(true);
  }

  function handlePointerLeave() {
    clearPendingClose();
    closeTimeoutRef.current = window.setTimeout(() => {
      closeTimeoutRef.current = null;
      if (isClerkOverlayOpen()) {
        setClerkOverlayActive(true);
        return;
      }
      setIsHovered(false);
    }, 180);
  }

  function handleFocus() {
    clearPendingClose();
    setIsFocusWithin(true);
  }

  function handleBlur(event: React.FocusEvent<HTMLDivElement>) {
    const nextFocus = event.relatedTarget as Node | null;
    if (nextFocus && event.currentTarget.contains(nextFocus)) {
      return;
    }
    if (isClerkOverlayOpen()) {
      setClerkOverlayActive(true);
    }
    setIsFocusWithin(false);
  }

  const initials = getInitials(clerkUser, activeWorkspace.name);
  const userFullName = clerkUser
    ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim() || clerkUser.email.split('@')[0]
    : null;
  const trialText =
    activeWorkspace.subscriptionStatus === 'Trial'
      ? formatTrialCountdown(activeWorkspace.trialRemainingSeconds)
      : null;
  const statusBadgeText = trialText ?? activeWorkspace.subscriptionStatus;
  const compactPlanLabel =
    trialText ??
    (activeWorkspace.planName.replace(/\s+Plan$/i, '').trim() ||
      activeWorkspace.subscriptionStatus);

  const statusDotClass =
    activeWorkspace.subscriptionStatus === 'Trial'
      ? 'bg-amber-500'
      : activeWorkspace.subscriptionStatus === 'Free'
        ? 'bg-zinc-400'
        : 'bg-emerald-500';

  const badgeVariant =
    activeWorkspace.subscriptionStatus === 'Trial'
      ? 'warning'
      : activeWorkspace.subscriptionStatus === 'Free'
        ? 'secondary'
        : 'success';

  const hasIdentityOrSwitcher = Boolean(clerkUser || isSignedIn);
  const hasOrgSection = Boolean(
    orgQuota || workspaces.length > 1 || pendingOrgInvitations.length > 0
  );
  const quotaPercent = orgQuota
    ? Math.min(100, Math.round((orgQuota.current / Math.max(1, orgQuota.max)) * 100))
    : 0;

  return (
    <div
      ref={containerRef}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className="relative"
    >
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="sidebar-account-dock-tray"
            role="dialog"
            aria-label="Organization, account, and plan"
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : isCollapsedRail
                  ? { opacity: 0, x: -6, scale: 0.985 }
                  : { opacity: 0, y: 8, scale: 0.985 }
            }
            animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : isCollapsedRail
                  ? { opacity: 0, x: -4, scale: 0.985 }
                  : { opacity: 0, y: 6, scale: 0.985 }
            }
            transition={{
              duration: prefersReducedMotion ? 0 : 0.18,
              ease: [0.16, 1, 0.3, 1],
            }}
            className={
              isCollapsedRail
                ? 'absolute bottom-0 left-full z-50 w-[272px] pl-2'
                : 'absolute inset-x-0 bottom-full z-50 pb-2'
            }
          >
            <div className="relative overflow-hidden rounded-xl border border-black/[0.08] bg-popover/95 shadow-[0_20px_48px_-14px_rgba(15,23,42,0.24),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-xl dark:border-white/[0.09] dark:bg-zinc-950/92 dark:shadow-[0_24px_56px_-12px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.08)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-[radial-gradient(ellipse_at_top_left,rgba(6,110,180,0.16),transparent_68%)] dark:bg-[radial-gradient(ellipse_at_top_left,rgba(56,189,248,0.14),transparent_68%)]"
              />

              <div className="relative divide-y divide-border/60">
                {hasIdentityOrSwitcher && (
                  <div className="space-y-2.5 p-3">
                    {clerkUser && (
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand via-sky-500 to-teal-500 text-[11px] font-bold tracking-tight text-white shadow-sm">
                          {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold tracking-tight text-foreground">
                              {userFullName}
                            </span>
                            <span
                              className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                                assignedRole === 'FOUNDER'
                                  ? 'border-amber-500/40 bg-amber-500/15 font-mono text-amber-600 dark:text-amber-300'
                                  : 'border-border/60 bg-muted/60 text-muted-foreground'
                              }`}
                            >
                              {assignedRole === 'FOUNDER' ? 'FOUNDER · SUPER ADMIN' : assignedRole}
                            </span>
                          </div>
                          <div className="truncate font-mono text-[11px] text-muted-foreground">
                            {clerkUser.email}
                          </div>
                        </div>
                      </div>
                    )}

                    <ClerkLoaded>
                      {isSignedIn && (
                        <OrganizationSwitcher
                          hidePersonal={false}
                          afterCreateOrganizationUrl={buildWorkspacePath('dashboard', {
                            userId: resolvedUserId,
                            userName: resolvedUserName,
                          })}
                          afterSelectOrganizationUrl={buildWorkspacePath(activeSection, {
                            userId: resolvedUserId,
                            userName: resolvedUserName,
                          })}
                          afterLeaveOrganizationUrl={buildWorkspacePath(activeSection, {
                            userId: resolvedUserId,
                            userName: resolvedUserName,
                          })}
                          organizationProfileProps={{
                            appearance: {
                              elements: {
                                navbarButton__members: { display: 'none' },
                                navbarButton__organizationMembers: { display: 'none' },
                                profilePage__members: { display: 'none' },
                              },
                            },
                          }}
                          appearance={{
                            elements: {
                              rootBox: 'w-full',
                              organizationSwitcherTrigger:
                                'w-full justify-between rounded-lg border border-border/60 bg-muted/45 px-2.5 py-1.5 text-xs font-medium hover:bg-muted/80 transition-colors',
                              organizationPreview: 'min-w-0',
                              organizationPreviewTextContainer: 'min-w-0',
                              organizationPreviewMainIdentifier: 'truncate',
                              ...(orgQuota && !orgQuota.canCreate
                                ? {
                                    organizationSwitcherPopoverActionButton__createOrganization:
                                      'hidden',
                                  }
                                : {}),
                            },
                          }}
                        >
                          <OrganizationSwitcher.OrganizationProfilePage
                            label="Members"
                            url="members-roles"
                            labelIcon={<Users className="size-4" />}
                          >
                            <OrgMembersRolesPage
                              tenantId={activeWorkspace.id}
                              workspaceName={activeWorkspace.name}
                              clerkOrgId={clerkActiveOrgId}
                              assignedRole={assignedRole}
                              planTier={activeWorkspace.planTier ?? 'free'}
                              currentOrgCount={orgQuota?.current ?? 1}
                            />
                          </OrganizationSwitcher.OrganizationProfilePage>
                        </OrganizationSwitcher>
                      )}
                    </ClerkLoaded>
                  </div>
                )}

                {hasOrgSection && (
                  <div className="space-y-2 p-3">
                    {orgQuota && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                            <span>Organizations</span>
                            <span className="font-mono text-foreground tabular-nums">
                              {orgQuota.current} / {orgQuota.max}
                            </span>
                          </span>
                          {!orgQuota.canCreate ? (
                            <button
                              type="button"
                              onClick={() => {
                                closeDock();
                                if (onOpenPlansModal) {
                                  onOpenPlansModal();
                                } else {
                                  onSelectSection('billing');
                                }
                              }}
                              className="font-semibold text-brand hover:underline"
                            >
                              Upgrade
                            </button>
                          ) : (
                            <span className="font-mono text-[10px] font-medium text-emerald-600 tabular-nums dark:text-emerald-400">
                              {Math.max(0, orgQuota.max - orgQuota.current)} left
                            </span>
                          )}
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-muted/80">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-brand to-emerald-500 transition-[width] duration-300"
                            style={{ width: `${quotaPercent}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {(workspaces.length > 1 || pendingOrgInvitations.length > 0) && (
                      <div className="max-h-32 space-y-0.5 overflow-y-auto pr-0.5">
                        {workspaces.map((ws) => {
                          const isCurrent = ws.id === activeWorkspace.id;
                          return (
                            <button
                              key={ws.id}
                              type="button"
                              onClick={() => {
                                closeDock();
                                onSelectWorkspace(ws.id);
                              }}
                              aria-current={isCurrent ? 'true' : undefined}
                              className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                                isCurrent
                                  ? 'bg-brand/10 font-semibold text-foreground ring-1 ring-brand/25'
                                  : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-1.5 truncate">
                                <Building2 className="size-3.5 shrink-0 text-brand" />
                                <span className="truncate">{ws.name}</span>
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                {ws.assignedRole && ws.assignedRole !== 'Owner' && (
                                  <span
                                    className={`rounded px-1 py-0.5 font-mono text-[9px] ${
                                      ws.assignedRole === 'FOUNDER'
                                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                        : 'bg-muted text-muted-foreground'
                                    }`}
                                  >
                                    {ws.assignedRole}
                                  </span>
                                )}
                                {isCurrent && <Check className="size-3 text-brand" />}
                              </span>
                            </button>
                          );
                        })}

                        {pendingOrgInvitations.map((inv) => (
                          <div
                            key={inv.id}
                            className="flex items-center justify-between gap-1.5 rounded-lg border border-dashed border-brand/40 bg-brand/5 px-2 py-1.5 text-[11px]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5 truncate">
                              <Building2 className="size-3.5 shrink-0 text-brand" />
                              <span className="truncate font-medium text-foreground">
                                {inv.orgName}
                              </span>
                            </span>
                            {onAcceptOrgInvitation && (
                              <button
                                type="button"
                                onClick={() => void onAcceptOrgInvitation(inv.id)}
                                className="shrink-0 rounded bg-brand px-1.5 py-0.5 font-mono text-[9px] font-semibold text-primary-foreground hover:opacity-90"
                              >
                                Accept
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    closeDock();
                    if (onOpenPlansModal) {
                      onOpenPlansModal();
                    } else {
                      onSelectSection('billing');
                    }
                  }}
                  className="group/plan flex w-full items-center justify-between gap-2.5 bg-gradient-to-r from-brand/[0.07] via-transparent to-emerald-500/[0.06] px-3 py-2.5 text-left transition-colors hover:from-brand/[0.14] hover:to-emerald-500/[0.10]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand/12 text-brand ring-1 ring-brand/20">
                      {activeWorkspace.subscriptionStatus === 'Active' ? (
                        <Crown className="size-3.5" />
                      ) : (
                        <Sparkles className="size-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-foreground">
                        {activeWorkspace.planName}
                      </div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        {activeWorkspace.subscriptionStatus === 'Active'
                          ? 'Manage plan & tiers'
                          : 'Upgrade: Standard · Advanced · Premium'}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant={badgeVariant} className="h-4 px-1.5 font-mono text-[10px]">
                      {statusBadgeText}
                    </Badge>
                    <ChevronRight className="size-3.5 text-muted-foreground transition-transform duration-150 group-hover/plan:translate-x-0.5 group-hover/plan:text-brand" />
                  </div>
                </button>

                <div className="grid grid-cols-2 gap-1 bg-muted/30 p-1.5">
                  <button
                    type="button"
                    title="Public Landing Page"
                    aria-label="Public Landing Page"
                    onClick={() => {
                      closeDock();
                      onExitToLanding();
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-background/80 hover:text-foreground"
                  >
                    <ExternalLink className="size-3.5 shrink-0" />
                    <span className="truncate">Landing Page</span>
                  </button>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => {
                      closeDock();
                      onLogout();
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium text-destructive/90 transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                  >
                    <LogOut className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {signingOut
                        ? 'Signing out...'
                        : isSampleMode && !isSignedIn
                          ? 'Exit Sample'
                          : 'Sign Out'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {isCollapsedRail ? (
        <button
          type="button"
          onClick={() => setIsPinned((prev) => !prev)}
          aria-label={activeWorkspace.name}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          title={`${activeWorkspace.name} · ${compactPlanLabel}`}
          className={`group/dock mx-auto flex size-9 items-center justify-center rounded-xl border transition-all duration-150 ${
            isOpen
              ? 'border-brand/40 bg-accent/80 shadow-sm ring-1 ring-brand/20'
              : 'border-sidebar-border/70 bg-background/70 hover:border-brand/30 hover:bg-accent/60'
          }`}
        >
          <span className="relative flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-brand via-sky-500 to-teal-500 text-[10px] font-bold tracking-tight text-white shadow-xs">
            {initials}
            <span
              aria-hidden="true"
              className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-sidebar ${statusDotClass}`}
            />
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsPinned((prev) => !prev)}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          className={`group/dock flex h-[52px] w-full items-center gap-2.5 rounded-xl border px-2.5 text-left transition-all duration-150 ${
            isOpen
              ? 'border-brand/35 bg-accent/75 shadow-sm ring-1 ring-brand/15'
              : 'border-sidebar-border/70 bg-background/60 hover:border-brand/30 hover:bg-accent/60'
          }`}
        >
          <div className="relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand via-sky-500 to-teal-500 text-[11px] font-bold tracking-tight text-white shadow-xs">
            {initials}
            <span
              aria-hidden="true"
              className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-sidebar ${statusDotClass}`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold tracking-tight text-foreground">
              {activeWorkspace.name}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="truncate">
                {userFullName || clerkUser?.email || activeWorkspace.industry}
              </span>
              <span className="shrink-0 rounded bg-brand/10 px-1.5 py-0.2 font-mono text-[9px] font-semibold text-brand">
                {compactPlanLabel}
              </span>
            </div>
          </div>

          <ChevronsUpDown
            className={`size-3.5 shrink-0 transition-all duration-150 ${
              isOpen
                ? 'text-foreground'
                : 'text-muted-foreground/70 group-hover/dock:text-foreground'
            }`}
          />
        </button>
      )}
    </div>
  );
}
