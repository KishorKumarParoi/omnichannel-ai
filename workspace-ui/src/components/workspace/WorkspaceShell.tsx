import { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  ClerkLoaded,
  UserButton,
  useAuth,
} from '@clerk/react';
import { motion, useReducedMotion } from 'motion/react';
import { useTheme } from 'next-themes';
import {
  BarChart3,
  Bell,
  Bot,
  Brain,
  Briefcase,
  Building2,
  CalendarCheck2,
  Check,
  ChevronsUpDown,
  Coins,
  Cpu,
  CreditCard,
  Crown,
  Kanban,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  LogOut,
  Megaphone,
  MessageSquare,
  MessageSquareHeart,
  Moon,
  PenTool,
  PhoneCall,
  PhoneForwarded,
  Plus,
  Rocket,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  UserCheck,
  UserPlus,
  Users,
  UsersRound,
  Wrench,
} from 'lucide-react';
import {
  NotificationCenter,
  type NotificationCenterItem,
} from '@/components/application/notification-center/notification-center';
import {
  CommandPalette,
  CommandPaletteItem,
  CommandPaletteSection,
} from '@/components/base/command-palette/command-palette';
import { Kbd } from '@/components/base/kbd/kbd';
import { Badge } from '@/components/ui/badge';
import { BrandBadge } from '../BrandLogo';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { buildWorkspacePath } from '../../lib/workspaceRouter';
import { ROLE_PERMISSIONS } from '../../data/workspaceData';
import { SidebarAccountDock } from './SidebarAccountDock';
import {
  ClerkUserProfile,
  WorkspaceRole,
  WorkspaceSection,
  WorkspaceTenant,
} from '../../types/workspace';

interface NavGroup {
  label: string;
  items: {
    id: WorkspaceSection;
    label: string;
    icon: typeof LayoutDashboard;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'owner', label: 'Owner', icon: Briefcase },
      { id: 'manager', label: 'Manager', icon: Shield },
      { id: 'admin', label: 'Admin', icon: Wrench },
      { id: 'member', label: 'Member', icon: UserCheck },
      { id: 'founder', label: 'Founder', icon: Crown },
      { id: 'launch-builder', label: 'Launch Builder', icon: Rocket },
    ],
  },
  {
    label: 'Communication',
    items: [
      { id: 'agents', label: 'AI Agents', icon: Bot },
      { id: 'numbers', label: 'Phone Numbers', icon: PhoneForwarded },
      { id: 'call-logs', label: 'Call Logs', icon: PhoneCall },
      { id: 'conversations', label: 'Conversations', icon: MessageSquare },
    ],
  },
  {
    label: 'Customer Management',
    items: [
      { id: 'crm', label: 'CRM', icon: Users },
      { id: 'feedback', label: 'Feedback', icon: MessageSquareHeart },
      { id: 'customer-care', label: 'Customer Care', icon: ShieldAlert },
      { id: 'customer-portal', label: 'Customer Portal', icon: CalendarCheck2 },
    ],
  },
  {
    label: 'Insights',
    items: [{ id: 'analytics', label: 'Analytics', icon: BarChart3 }],
  },
  {
    label: 'AI & Connections',
    items: [
      { id: 'ai-assistant', label: 'AI Assistant', icon: Cpu },
      { id: 'connections', label: 'Connections & Models', icon: Link2 },
      { id: 'exec-assistant', label: 'AI Exec Assistant', icon: Sparkles },
      { id: 'agent-brain', label: 'Agent Brain', icon: Brain },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { id: 'team', label: 'Team Management', icon: UsersRound },
      { id: 'marketing', label: 'Marketing Hub', icon: Megaphone },
      { id: 'jira-kanban', label: 'Jira Kanban', icon: Kanban },
      { id: 'collaboration', label: 'Whiteboard & Notes', icon: PenTool },
      { id: 'enterprise-suite', label: 'Enterprise Suite', icon: Briefcase },
    ],
  },
  {
    label: 'Account',
    items: [
      { id: 'credits', label: 'Credits & Top-Up', icon: Coins },
      { id: 'api-keys', label: 'MCP & Tokens', icon: KeyRound },
      { id: 'billing', label: 'Subscription & Billing', icon: CreditCard },
      { id: 'support', label: 'Support', icon: LifeBuoy },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const SECTION_TITLES: Record<WorkspaceSection, string> = {
  dashboard: 'Workspace Overview',
  owner: 'Business Owner Operations & P&L',
  manager: 'Manager Operations & Team Command',
  admin: 'Admin Daily Ops & Member Dispatch',
  member: 'Member Frontline Desk & My Tasks',
  founder: 'Platform Founder Master Console',
  'launch-builder': 'Launch Your Business From Scratch',
  agents: 'AI Receptionist Agents',
  numbers: 'Phone Numbers & Routing',
  'call-logs': 'Call Logs & Transcripts',
  conversations: 'Omnichannel Conversations',
  crm: 'Customer Directory (CRM)',
  feedback: 'Customer Feedback & Sentiment',
  'customer-care': 'Customer Care & Recovery',
  'customer-portal': 'Customer Self-Serve Portal',
  analytics: 'Communication & Business Analytics',
  team: 'Team Management & Roles',
  marketing: 'Marketing Hub',
  'jira-kanban': 'Jira Kanban Board',
  collaboration: 'Excalidraw & Meeting Notes',
  'exec-assistant': 'WhatsApp AI Executive Assistant',
  'ai-assistant': 'Realtime Multi-Agent AI Assistant',
  connections: 'Connections, Social & AI Models',
  'agent-brain': 'Agent Brain & Shared Memory',
  'enterprise-suite': 'Business Owner & Enterprise Suite',
  'api-keys': 'MCP & Integration Tokens',
  billing: 'Subscription & Billing',
  credits: 'AI & Voice Credits',
  support: 'Business Owner Support',
  settings: 'Workspace Settings',
};

interface OrgQuotaInfo {
  current: number;
  max: number;
  canCreate: boolean;
}

interface PendingOrgInvitation {
  id: string;
  orgId: string;
  orgName: string;
  role: string;
}

interface WorkspaceShellProps {
  workspaces: WorkspaceTenant[];
  activeWorkspace: WorkspaceTenant;
  activeSection: WorkspaceSection;
  activeRole: WorkspaceRole;
  assignedRole?: WorkspaceRole;
  clerkActiveOrgId?: string;
  orgQuota?: OrgQuotaInfo;
  pendingOrgInvitations?: PendingOrgInvitation[];
  onAcceptOrgInvitation?: (invitationId: string) => void | Promise<void>;
  activeUserId?: string | null;
  activeUserName?: string | null;
  clerkUser?: ClerkUserProfile | null;
  isPlatformFounder?: boolean;
  isSampleMode?: boolean;
  onOpenRealtimeCall?: () => void;
  onOpenPlansModal?: () => void;
  onOpenClerkSignIn?: () => void;
  onLogout?: () => void | Promise<void>;
  onCreateWorkspace?: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectSection: (section: WorkspaceSection) => void;
  onSelectRole: (role: WorkspaceRole) => void;
  onExitToLanding: () => void;
  children: ReactNode;
}

function WorkspaceSidebar({
  workspaces,
  activeWorkspace,
  activeSection,
  activeRole,
  assignedRole = 'Owner',
  clerkActiveOrgId,
  orgQuota,
  pendingOrgInvitations = [],
  onAcceptOrgInvitation,
  activeUserId,
  activeUserName,
  clerkUser,
  isPlatformFounder = false,
  isSignedIn,
  isSampleMode,
  signingOut,
  onOpenPlansModal,
  onSelectWorkspace,
  onSelectSection,
  onExitToLanding,
  onLogout,
}: Pick<
  WorkspaceShellProps,
  | 'workspaces'
  | 'activeWorkspace'
  | 'activeSection'
  | 'activeRole'
  | 'assignedRole'
  | 'clerkActiveOrgId'
  | 'orgQuota'
  | 'pendingOrgInvitations'
  | 'onAcceptOrgInvitation'
  | 'activeUserId'
  | 'activeUserName'
  | 'clerkUser'
  | 'isPlatformFounder'
  | 'isSampleMode'
  | 'onOpenPlansModal'
  | 'onSelectWorkspace'
  | 'onSelectSection'
  | 'onExitToLanding'
> & {
  isSignedIn?: boolean;
  signingOut?: boolean;
  onLogout: () => void;
}) {
  const { setOpenMobile } = useSidebar();
  const prefersReducedMotion = useReducedMotion();
  const allowedSections = useMemo(() => {
    const base = ROLE_PERMISSIONS[activeRole];
    if (isPlatformFounder) {
      return base.includes('founder') ? base : [...base, 'founder' as WorkspaceSection];
    }
    return base.filter((s) => s !== 'founder');
  }, [activeRole, isPlatformFounder]);
  const unreadConversations = activeWorkspace.conversations.filter((c) => c.unread).length;
  const resolvedUserId = activeUserId || clerkUser?.userId || null;
  const resolvedUserName =
    activeUserName ||
    (clerkUser
      ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim() || clerkUser.email.split('@')[0]
      : null);
  const dashboardHref = buildWorkspacePath('dashboard', {
    userId: resolvedUserId,
    userName: resolvedUserName,
  });

  function handleNavClick(section: WorkspaceSection) {
    onSelectSection(section);
    setOpenMobile(false);
  }

  return (
    <Sidebar collapsible="icon" className="z-30">
      <SidebarHeader className="border-b py-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip="OmniVoice OS"
              render={<a href={dashboardHref} />}
              onClick={(e: React.MouseEvent<HTMLElement>) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                  return;
                }
                e.preventDefault();
                handleNavClick('dashboard');
              }}
            >
              <BrandBadge size="sm" shape="rounded" />
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate font-display text-sm font-bold">
                  OmniVoice <span className="text-brand">OS</span>
                </span>
                <span className="truncate font-mono text-[10px] text-muted-foreground">
                  omnivoice.chat Console
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) =>
            allowedSections.includes(item.id)
          );
          if (visibleItems.length === 0) return null;

          return (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel className="font-mono text-[10px] uppercase tracking-wider">
                {group.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    const showUnread = item.id === 'conversations' && unreadConversations > 0;
                    const sectionHref = buildWorkspacePath(item.id, {
                      userId: resolvedUserId,
                      userName: resolvedUserName,
                    });

                    return (
                      <SidebarMenuItem key={item.id} className="relative">
                        {isActive && (
                          <motion.span
                            layoutId="workspace-sidebar-active-pill"
                            aria-hidden
                            transition={
                              prefersReducedMotion
                                ? { duration: 0 }
                                : { type: 'spring', bounce: 0, duration: 0.32 }
                            }
                            className="pointer-events-none absolute inset-0 rounded-lg bg-sidebar-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] ring-1 ring-black/[0.05] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] dark:ring-white/[0.08]"
                          />
                        )}
                        <SidebarMenuButton
                          isActive={isActive}
                          tooltip={item.label}
                          render={<a href={sectionHref} />}
                          onClick={(e: React.MouseEvent<HTMLElement>) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                              return;
                            }
                            e.preventDefault();
                            handleNavClick(item.id);
                          }}
                          aria-current={isActive ? 'page' : undefined}
                          className="relative z-10 touch-manipulation transition-[color,transform] duration-100 ease-out active:scale-[0.98] motion-reduce:active:scale-100 data-[active=true]:bg-transparent"
                        >
                          <Icon />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                        {showUnread && (
                          <SidebarMenuBadge className="z-10 rounded-full bg-primary px-1.5 font-mono text-[10px] font-bold text-primary-foreground tabular-nums peer-hover/menu-button:text-primary-foreground peer-data-[active=true]/menu-button:text-primary-foreground">
                            {unreadConversations > 999 ? '999+' : unreadConversations}
                          </SidebarMenuBadge>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>

      <SidebarFooter className="relative border-t border-sidebar-border/70 p-2">
        <SidebarAccountDock
          workspaces={workspaces}
          activeWorkspace={activeWorkspace}
          activeSection={activeSection}
          assignedRole={assignedRole}
          clerkActiveOrgId={clerkActiveOrgId}
          orgQuota={orgQuota}
          pendingOrgInvitations={pendingOrgInvitations}
          onAcceptOrgInvitation={onAcceptOrgInvitation}
          resolvedUserId={resolvedUserId}
          resolvedUserName={resolvedUserName}
          clerkUser={clerkUser}
          isSignedIn={isSignedIn}
          isSampleMode={isSampleMode}
          signingOut={signingOut}
          onOpenPlansModal={onOpenPlansModal}
          onSelectWorkspace={onSelectWorkspace}
          onSelectSection={handleNavClick}
          onExitToLanding={onExitToLanding}
          onLogout={onLogout}
        />
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}

export function WorkspaceShell({
  workspaces,
  activeWorkspace,
  activeSection,
  activeRole,
  assignedRole = 'Owner',
  clerkActiveOrgId,
  orgQuota,
  pendingOrgInvitations,
  onAcceptOrgInvitation,
  activeUserId,
  activeUserName,
  clerkUser,
  isPlatformFounder = false,
  isSampleMode,
  onOpenRealtimeCall,
  onOpenPlansModal,
  onOpenClerkSignIn,
  onLogout,
  onCreateWorkspace,
  onSelectWorkspace,
  onSelectSection,
  onSelectRole: _onSelectRole,
  onExitToLanding,
  children,
}: WorkspaceShellProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<string[]>([]);
  const [themeMounted, setThemeMounted] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const prefersReducedMotion = useReducedMotion();
  const { isSignedIn, signOut } = useAuth();

  useEffect(() => {
    setThemeMounted(true);
  }, []);

  const isDark = themeMounted && resolvedTheme === 'dark';

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      window.localStorage.removeItem('omnivoice_clerk_user');
      window.localStorage.removeItem('paroi_auth_token');
    } catch {
      // Ignore storage errors
    }
    try {
      if (onLogout) {
        await onLogout();
      }
      if (isSignedIn && signOut) {
        await signOut({ redirectUrl: '/' });
        return;
      }
    } catch {
      // Fallback redirect below
    } finally {
      setSigningOut(false);
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    } else {
      onExitToLanding();
    }
  }

  const allowedSections = useMemo(() => {
    const base = ROLE_PERMISSIONS[activeRole];
    if (isPlatformFounder) {
      return base.includes('founder') ? base : [...base, 'founder' as WorkspaceSection];
    }
    return base.filter((s) => s !== 'founder');
  }, [activeRole, isPlatformFounder]);
  const isSectionAllowed = allowedSections.includes(activeSection);

  const notifications = useMemo<NotificationCenterItem[]>(() => {
    const items: NotificationCenterItem[] = [];

    for (const thread of activeWorkspace.conversations) {
      if (thread.status === 'Needs Human' || thread.unread) {
        const latestMessage = thread.messages[thread.messages.length - 1]?.text ?? thread.handle;
        items.push({
          id: `conv-${thread.id}`,
          category: 'mentions',
          group: 'Live Conversations',
          title: `${thread.customerName} · ${thread.channel}`,
          description: latestMessage,
          timestamp: thread.lastUpdated,
          unread: thread.unread && !readNotificationIds.includes(`conv-${thread.id}`),
          status: thread.status === 'Needs Human' ? 'error' : 'information',
          actions: [
            { id: 'open-conversations', label: 'Open Thread', variant: 'primary' },
            { id: 'dismiss', label: 'Dismiss', variant: 'secondary' },
          ],
        });
      }
    }

    for (const call of activeWorkspace.callLogs) {
      if (call.status === 'Missed' || call.status === 'Escalated') {
        items.push({
          id: `call-${call.id}`,
          category: 'activity',
          group: 'Call Activity',
          title: `${call.status} Call · ${call.callerName}`,
          description: call.summary,
          timestamp: call.dateTime,
          unread: !readNotificationIds.includes(`call-${call.id}`),
          status: call.status === 'Missed' ? 'error' : 'information',
          actions: [
            { id: 'open-calls', label: 'Inspect Call', variant: 'primary' },
            { id: 'mark-read', label: 'Mark Read', variant: 'secondary' },
          ],
        });
      }
    }

    for (const agent of activeWorkspace.agents) {
      items.push({
        id: `agent-${agent.id}`,
        category: 'system',
        group: 'AI Fleet Status',
        title: `${agent.name} (${agent.status})`,
        description: `${agent.aiResolutionRate}% autonomous resolution · ${agent.avgHandleTime} avg handle`,
        timestamp: 'Live',
        unread: false,
        status: agent.status === 'Active' ? 'success' : 'neutral',
        actions: [{ id: 'open-agents', label: 'Configure', variant: 'secondary' }],
      });
    }

    return items.filter((item) => !dismissedNotificationIds.includes(item.id));
  }, [activeWorkspace, dismissedNotificationIds, readNotificationIds]);

  const unreadCount = notifications.filter((n) => n.unread).length;

  function handleNotificationAction(notificationId: string, actionId: string) {
    setReadNotificationIds((prev) =>
      prev.includes(notificationId) ? prev : [...prev, notificationId],
    );
    if (actionId === 'dismiss') {
      setDismissedNotificationIds((prev) =>
        prev.includes(notificationId) ? prev : [...prev, notificationId],
      );
      return;
    }
    if (actionId === 'open-conversations') {
      onSelectSection('conversations');
      setNotificationsOpen(false);
    } else if (actionId === 'open-calls') {
      onSelectSection('call-logs');
      setNotificationsOpen(false);
    } else if (actionId === 'open-agents') {
      onSelectSection('agents');
      setNotificationsOpen(false);
    }
  }

  return (
    <SidebarProvider>
      <WorkspaceSidebar
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        activeSection={activeSection}
        activeRole={activeRole}
        assignedRole={assignedRole}
        clerkActiveOrgId={clerkActiveOrgId}
        orgQuota={orgQuota}
        pendingOrgInvitations={pendingOrgInvitations}
        onAcceptOrgInvitation={onAcceptOrgInvitation}
        isPlatformFounder={isPlatformFounder}
        activeUserId={activeUserId}
        activeUserName={activeUserName}
        clerkUser={clerkUser}
        isSignedIn={isSignedIn}
        isSampleMode={isSampleMode}
        signingOut={signingOut}
        onOpenPlansModal={onOpenPlansModal}
        onSelectWorkspace={onSelectWorkspace}
        onSelectSection={onSelectSection}
        onExitToLanding={onExitToLanding}
        onLogout={() => void handleLogout()}
      />

      <SidebarInset className="min-w-0">
        <header className="apple-glass-bar sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            <SidebarTrigger className="shrink-0" />
            <Separator orientation="vertical" className="h-4 shrink-0" />

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Switch workspace, current: ${activeWorkspace.name}`}
                    className="shrink min-w-0 max-w-full overflow-hidden gap-1.5 bg-background/80 sm:max-w-[220px] lg:max-w-[260px]"
                  />
                }
              >
                <Building2 data-icon="inline-start" className="shrink-0 text-brand" />
                <span className="min-w-0 truncate font-semibold">{activeWorkspace.name}</span>
                <ChevronsUpDown data-icon="inline-end" className="shrink-0 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72 sm:w-80">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider">
                    Isolated Tenant Workspaces
                  </DropdownMenuLabel>
                  {workspaces.map((ws) => {
                    const active = ws.id === activeWorkspace.id;
                    return (
                      <DropdownMenuItem
                        key={ws.id}
                        onClick={() => onSelectWorkspace(ws.id)}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 truncate font-semibold">
                            <span>{ws.name}</span>
                            {active && <Check className="size-3.5 text-brand" />}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {ws.industry} · {ws.planName}
                          </div>
                        </div>
                        <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                          {ws.agents.length} AI
                        </Badge>
                      </DropdownMenuItem>
                    );
                  })}
                  {onCreateWorkspace && (
                    orgQuota && !orgQuota.canCreate ? (
                      <DropdownMenuItem
                        onClick={() =>
                          onOpenPlansModal ? onOpenPlansModal() : onSelectSection('billing')
                        }
                        className="mt-1 flex items-center gap-2 border-t pt-2 font-semibold text-amber-600 dark:text-amber-400"
                      >
                        <ShieldAlert className="size-3.5" />
                        <span>
                          Org Limit Reached ({orgQuota.current}/{orgQuota.max}) — Upgrade Plan
                        </span>
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem
                        onClick={onCreateWorkspace}
                        className="mt-1 flex items-center gap-2 border-t pt-2 font-semibold text-brand"
                      >
                        <Plus className="size-3.5" />
                        <span>
                          Create New Blank Workspace
                          {orgQuota ? ` (${orgQuota.current}/${orgQuota.max})` : ''}
                        </span>
                      </DropdownMenuItem>
                    )
                  )}
                  {(assignedRole === 'FOUNDER' || assignedRole === 'Owner') && (
                    <DropdownMenuItem
                      onClick={() => onSelectSection('team')}
                      className="flex items-center gap-2 font-medium"
                    >
                      <UserPlus className="size-3.5 text-muted-foreground" />
                      <span>Invite Teammate ({assignedRole === 'FOUNDER' ? 'Founder' : 'Owner'})</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="hidden min-w-0 items-center gap-2 text-xs text-muted-foreground lg:flex">
              <span>/</span>
              <span className="truncate font-semibold text-foreground">
                {SECTION_TITLES[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick command palette"
              className="hidden gap-2 text-muted-foreground xl:inline-flex"
            >
              <Search data-icon="inline-start" />
              <span>Quick jump</span>
              <Kbd>⌘K</Kbd>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick command palette"
              className="text-muted-foreground xl:hidden"
            >
              <Search />
            </Button>

            {onOpenRealtimeCall && (
              <Button
                type="button"
                size="sm"
                onClick={onOpenRealtimeCall}
                aria-label="Call AI Receptionist"
                className="gap-1.5"
              >
                <PhoneCall data-icon="inline-start" />
                <span className="hidden lg:inline">Call AI Receptionist</span>
                <span className="hidden sm:inline lg:hidden">Call AI</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setTheme(isDark ? 'light' : 'dark')}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Light mode' : 'Dark mode'}
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setNotificationsOpen(true)}
              aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
              className="relative"
            >
              <Bell />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-brand font-mono text-[10px] font-bold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Button>

            <div
              className="flex items-center gap-1.5"
              title={
                assignedRole === 'FOUNDER'
                  ? 'Platform Founder Master Super Admin'
                  : 'Role assigned by Workspace Owner'
              }
            >
              {assignedRole === 'FOUNDER' ? (
                <Crown className="hidden size-3.5 text-amber-500 sm:block" />
              ) : (
                <Shield className="hidden size-3.5 text-brand sm:block" />
              )}
              <Badge
                variant={
                  assignedRole === 'FOUNDER'
                    ? 'outline'
                    : assignedRole === 'Owner'
                      ? 'info'
                      : 'outline'
                }
                className={
                  assignedRole === 'FOUNDER'
                    ? 'h-8 border-amber-500/40 bg-amber-500/15 px-2.5 font-mono text-xs font-semibold text-amber-600 dark:text-amber-300'
                    : 'h-8 px-2.5 text-xs font-semibold'
                }
              >
                {assignedRole === 'FOUNDER' ? 'FOUNDER · SUPER ADMIN' : assignedRole}
              </Badge>
            </div>

            {isSignedIn ? (
              <ClerkLoaded>
                <UserButton />
              </ClerkLoaded>
            ) : (
              <div className="flex items-center gap-1.5">
                {onOpenClerkSignIn && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onOpenClerkSignIn}
                    className="hidden max-w-[180px] truncate lg:inline-flex"
                  >
                    <span className="truncate">
                      {clerkUser ? `${clerkUser.firstName} · ${clerkUser.email}` : 'Clerk Sign In'}
                    </span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleLogout()}
                  disabled={signingOut}
                  aria-label={isSampleMode ? 'Exit Sample Mode' : 'Sign Out'}
                  className="gap-1.5"
                >
                  <LogOut data-icon="inline-start" />
                  <span className="hidden sm:inline">
                    {signingOut ? 'Exiting...' : isSampleMode ? 'Exit Sample' : 'Sign Out'}
                  </span>
                </Button>
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {!isSectionAllowed ? (
            <Card className="mx-auto mt-8 max-w-lg">
              <CardContent className="p-0">
                <Empty className="p-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Shield />
                    </EmptyMedia>
                    <EmptyTitle>Restricted under {assignedRole} Role</EmptyTitle>
                    <EmptyDescription>
                      Your assigned <strong className="text-foreground">{assignedRole}</strong>{' '}
                      role does not include access to{' '}
                      <strong className="text-foreground">{SECTION_TITLES[activeSection]}</strong>.
                      Only the Workspace Owner can change assigned roles.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent className="flex-row justify-center">
                    <Button type="button" size="sm" onClick={() => onSelectSection('dashboard')}>
                      Go to Dashboard
                    </Button>
                  </EmptyContent>
                </Empty>
              </CardContent>
            </Card>
          ) : (
            <motion.div
              key={`${activeWorkspace.id}:${activeSection}`}
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, transform: 'translateY(6px)' }
              }
              animate={{ opacity: 1, transform: 'translateY(0px)' }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.14, ease: [0.23, 1, 0.32, 1] }
                  : { duration: 0.18, ease: [0.23, 1, 0.32, 1] }
              }
            >
              {children}
            </motion.div>
          )}
        </main>
      </SidebarInset>

      <CommandPalette
        isOpen={paletteOpen}
        onOpenChange={setPaletteOpen}
        placeholder="Jump to workspace view, tenant, or AI agent..."
        onAction={(key) => {
          const id = String(key);
          if (id.startsWith('section:')) {
            onSelectSection(id.replace('section:', '') as WorkspaceSection);
          } else if (id.startsWith('ws:')) {
            onSelectWorkspace(id.replace('ws:', ''));
          } else if (id.startsWith('agent:')) {
            onSelectSection('agents');
          }
        }}
      >
        <CommandPaletteSection title="Navigation">
          {NAV_GROUPS.flatMap((group) =>
            group.items
              .filter((item) => allowedSections.includes(item.id))
              .map((item) => (
                <CommandPaletteItem
                  key={`section:${item.id}`}
                  id={`section:${item.id}`}
                  icon={item.icon}
                  description={group.label}
                >
                  {item.label}
                </CommandPaletteItem>
              )),
          )}
        </CommandPaletteSection>

        <CommandPaletteSection title="Switch Tenant Workspace">
          {workspaces.map((ws) => (
            <CommandPaletteItem
              key={`ws:${ws.id}`}
              id={`ws:${ws.id}`}
              icon={Building2}
              description={ws.industry}
            >
              {ws.name}
            </CommandPaletteItem>
          ))}
        </CommandPaletteSection>

        <CommandPaletteSection title="AI Receptionist Agents">
          {activeWorkspace.agents.map((agent) => (
            <CommandPaletteItem
              key={`agent:${agent.id}`}
              id={`agent:${agent.id}`}
              icon={Bot}
              description={agent.status}
            >
              {agent.name}
            </CommandPaletteItem>
          ))}
        </CommandPaletteSection>
      </CommandPalette>

      <Sheet open={notificationsOpen} onOpenChange={setNotificationsOpen}>
        <SheetContent
          side="right"
          className="apple-glass-panel w-full max-w-[440px] border-l border-white/60 p-0 dark:border-white/10 sm:inset-y-3 sm:right-3 sm:h-[calc(100dvh-1.5rem)] sm:rounded-3xl sm:border"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Workspace Notifications</SheetTitle>
            <SheetDescription>
              Live alerts for missed calls, human handoffs, and AI receptionist status.
            </SheetDescription>
          </SheetHeader>
          <div className="h-full overflow-y-auto overscroll-contain p-3 sm:p-4">
            <NotificationCenter
              notifications={notifications}
              onAction={handleNotificationAction}
              title="Workspace Inbox"
              emptyMessage="All calls, handoffs, and agent alerts are cleared."
              className="max-w-none border-0 bg-transparent shadow-none"
            />
          </div>
        </SheetContent>
      </Sheet>
    </SidebarProvider>
  );
}
