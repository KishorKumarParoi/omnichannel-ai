import type { WorkspaceSection } from '../types/workspace';

export const VALID_WORKSPACE_SECTIONS: readonly WorkspaceSection[] = [
  'dashboard',
  'owner',
  'manager',
  'admin',
  'member',
  'founder',
  'launch-builder',
  'agents',
  'numbers',
  'call-logs',
  'conversations',
  'crm',
  'feedback',
  'customer-care',
  'customer-portal',
  'analytics',
  'team',
  'marketing',
  'jira-kanban',
  'collaboration',
  'exec-assistant',
  'ai-assistant',
  'connections',
  'agent-brain',
  'enterprise-suite',
  'credits',
  'api-keys',
  'billing',
  'support',
  'settings',
];

export const SECTION_TITLES: Record<WorkspaceSection, string> = {
  dashboard: 'Overview',
  owner: 'Business Owner Operations & P&L',
  manager: 'Manager Operations & Team Command',
  admin: 'Admin Daily Ops & Member Dispatch',
  member: 'Member Frontline Desk & My Tasks',
  founder: 'Platform Founder Master Console',
  'launch-builder': 'Launch Studio',
  agents: 'AI Voice & Chat Agents',
  numbers: 'Phone Numbers & Routing',
  'call-logs': 'Call Logs & Recordings',
  conversations: 'Omnichannel Inbox',
  crm: 'Clients & Appointments',
  feedback: 'Customer Feedback',
  'customer-care': 'Customer Care & AI Ops',
  'customer-portal': 'Customer Portal',
  analytics: 'Analytics & Revenue',
  team: 'Team & Roles',
  marketing: 'Marketing & Campaigns',
  'jira-kanban': 'Project Tasks (Kanban)',
  collaboration: 'Team Collaboration',
  'exec-assistant': 'Executive Assistant',
  'ai-assistant': 'Realtime AI Assistant',
  connections: 'Connections & Models',
  'agent-brain': 'Agent Brain & MCP',
  'enterprise-suite': 'Enterprise Suite',
  credits: 'Usage & Credits',
  'api-keys': 'API Keys & Webhooks',
  billing: 'Billing & Plan',
  support: '24/7 Support',
  settings: 'Workspace Settings',
};

export const RESERVED_TOP_SEGMENTS = new Set([
  'api',
  'webhook',
  'health',
  'admin',
  'docs',
  'openapi.json',
  'site',
  'sites',
  'checkout',
  'static',
  'app-assets',
  'assets',
  'privacy',
  'privacy-policy',
  'terms',
  'terms-of-service',
  'vapi-call',
  'call',
  'vapi-test',
  'workspace',
  'workspace.html',
  'index.html',
  'src',
  'node_modules',
  '@vite',
  '@fs',
]);

export interface ParsedAppRoute {
  viewMode: 'landing' | 'workspace';
  userId: string | null;
  userName: string | null;
  section: WorkspaceSection;
  callId: string | null;
  customerId: string | null;
  isKnownRoute: boolean;
  shouldCanonicalize: boolean;
}

export function formatUserIdSlug(userId: string | null | undefined): string {
  if (!userId) return '';
  const cleaned = userId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned) return '';
  return cleaned.length > 6 ? cleaned.slice(-6) : cleaned;
}

export function formatUserNameSlug(name: string | null | undefined): string {
  if (!name) return '';
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export const SECTION_URL_SLUGS: Record<WorkspaceSection, string> = {
  dashboard: 'dashboard',
  owner: 'owner',
  manager: 'manager',
  admin: 'admin',
  member: 'member',
  founder: 'founder',
  'launch-builder': 'launch_builder',
  agents: 'ai_agents',
  numbers: 'phone_numbers',
  'call-logs': 'call_logs',
  conversations: 'conversations',
  crm: 'crm',
  feedback: 'feedback',
  'customer-care': 'customer_care',
  'customer-portal': 'customer_portal',
  analytics: 'analytics',
  team: 'team_management',
  marketing: 'marketing_hub',
  'jira-kanban': 'jira_kanban',
  collaboration: 'whiteboard_notes',
  'exec-assistant': 'ai_exec_assistant',
  'ai-assistant': 'ai_assistant',
  connections: 'connections',
  'agent-brain': 'agent_brain',
  'enterprise-suite': 'enterprise_suite',
  credits: 'credits',
  'api-keys': 'mcp_tokens',
  billing: 'billing',
  support: 'support',
  settings: 'settings',
};

const SECTION_SLUG_LOOKUP: Record<string, WorkspaceSection> = (() => {
  const lookup: Record<string, WorkspaceSection> = {};
  for (const section of VALID_WORKSPACE_SECTIONS) {
    lookup[section] = section;
    lookup[SECTION_URL_SLUGS[section]] = section;
  }
  const aliases: Record<string, WorkspaceSection> = {
    'ai-agents': 'agents',
    'phone-numbers': 'numbers',
    'team-management': 'team',
    'marketing-hub': 'marketing',
    'whiteboard-notes': 'collaboration',
    whiteboard: 'collaboration',
    'ai-exec-assistant': 'exec-assistant',
    exec_assistant: 'exec-assistant',
    'ai-assistant': 'ai-assistant',
    assistant: 'ai-assistant',
    'connected-apps': 'connections',
    models: 'connections',
    'mcp-tokens': 'api-keys',
    api_keys: 'api-keys',
    credits_top_up: 'credits',
    'credits-top-up': 'credits',
    subscription_billing: 'billing',
    'subscription-billing': 'billing',
    overview: 'dashboard',
    inbox: 'conversations',
    kanban: 'jira-kanban',
    launch_studio: 'launch-builder',
    'launch-studio': 'launch-builder',
    'founder-console': 'founder',
    founder_console: 'founder',
    'owner-console': 'owner',
    owner_console: 'owner',
    business_owner: 'owner',
    'business-owner': 'owner',
  };
  for (const [alias, target] of Object.entries(aliases)) {
    lookup[alias] = target;
  }
  return lookup;
})();

export function getSectionSlug(section: WorkspaceSection): string {
  return SECTION_URL_SLUGS[section] ?? section;
}

export function resolveSectionSlug(value: string | null | undefined): WorkspaceSection | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  return SECTION_SLUG_LOOKUP[normalized] ?? null;
}

const CLERK_CALLBACK_TOKENS = [
  'sso-callback',
  'verify-email-address',
  'factor-',
  '__clerk_handshake',
  '__clerk_status',
  '__clerk_ticket',
  '__clerk_created_session',
] as const;

export function isClerkAuthCallbackLocation(search: string, hash: string): boolean {
  const combined = `${search || ''}${hash || ''}`;
  if (!combined) return false;
  return CLERK_CALLBACK_TOKENS.some((token) => combined.includes(token));
}

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseAppRoute(pathname: string, search: string): ParsedAppRoute {
  const cleanPath = pathname || '/';
  const params = new URLSearchParams(search || '');
  const legacyTab = (params.get('tab') || params.get('section') || '').trim();
  const hasLegacyTabParam = params.has('tab') || params.has('section');
  const dataParam = params.get('data');
  const isDevEnv = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  const isDevDataShortcut = isDevEnv && Boolean(dataParam && dataParam !== 'demo');

  const trimmed = cleanPath.replace(/^\/+|\/+$/g, '');
  const pathParts = trimmed ? trimmed.split('/').filter(Boolean) : [];

  const isNamedUserWorkspace =
    pathParts.length >= 3 &&
    pathParts[1] !== 'workspace' &&
    pathParts[2] === 'workspace' &&
    !RESERVED_TOP_SEGMENTS.has(pathParts[0]);
  const isLegacyUserWorkspace =
    !isNamedUserWorkspace &&
    pathParts.length >= 2 &&
    pathParts[1] === 'workspace' &&
    !RESERVED_TOP_SEGMENTS.has(pathParts[0]);
  const isUserScopedWorkspace = isNamedUserWorkspace || isLegacyUserWorkspace;
  const isLegacyWorkspaceHtml = cleanPath.endsWith('/workspace.html');
  const isUnscopedWorkspace =
    isLegacyWorkspaceHtml || cleanPath === '/workspace' || cleanPath.startsWith('/workspace/');

  if (isUserScopedWorkspace || isUnscopedWorkspace || isDevDataShortcut) {
    const userId = isUserScopedWorkspace ? safeDecodeSegment(pathParts[0]) : null;
    const userName = isNamedUserWorkspace ? safeDecodeSegment(pathParts[1]) : null;
    const tailSegments = isNamedUserWorkspace
      ? pathParts.slice(3)
      : isLegacyUserWorkspace
        ? pathParts.slice(2)
        : cleanPath.startsWith('/workspace/')
          ? pathParts.slice(1)
          : [];

    const hasNonCanonicalUser =
      isLegacyUserWorkspace ||
      (isNamedUserWorkspace &&
        ((userId !== null && userId !== formatUserIdSlug(userId)) ||
          (userName !== null && userName !== formatUserNameSlug(userName))));

    let section: WorkspaceSection = resolveSectionSlug(legacyTab) ?? 'dashboard';
    let callId: string | null = null;
    let customerId: string | null = null;
    let shouldCanonicalize =
      hasNonCanonicalUser ||
      isLegacyWorkspaceHtml ||
      tailSegments.length === 0 ||
      cleanPath.endsWith('/') ||
      hasLegacyTabParam ||
      (!isUserScopedWorkspace && !isUnscopedWorkspace);

    if (tailSegments.length > 0) {
      const first = safeDecodeSegment(tailSegments[0]);
      const resolvedSection = resolveSectionSlug(first);
      if (resolvedSection) {
        section = resolvedSection;
        const isCanonicalSlug = first === getSectionSlug(resolvedSection);
        if (resolvedSection === 'call-logs' && tailSegments[1]) {
          callId = safeDecodeSegment(tailSegments[1]);
          shouldCanonicalize =
            hasNonCanonicalUser ||
            !isCanonicalSlug ||
            tailSegments.length > 2 ||
            cleanPath.endsWith('/') ||
            hasLegacyTabParam;
        } else if (resolvedSection === 'crm' && tailSegments[1]) {
          customerId = safeDecodeSegment(tailSegments[1]);
          shouldCanonicalize =
            hasNonCanonicalUser ||
            !isCanonicalSlug ||
            tailSegments.length > 2 ||
            cleanPath.endsWith('/') ||
            hasLegacyTabParam;
        } else {
          shouldCanonicalize =
            hasNonCanonicalUser ||
            !isCanonicalSlug ||
            tailSegments.length > 1 ||
            cleanPath.endsWith('/') ||
            hasLegacyTabParam;
        }
      } else {
        shouldCanonicalize = true;
      }
    }

    return {
      viewMode: 'workspace',
      userId,
      userName,
      section,
      callId,
      customerId,
      isKnownRoute: true,
      shouldCanonicalize,
    };
  }

  const isLanding = cleanPath === '/' || cleanPath === '/index.html' || cleanPath === '';
  return {
    viewMode: 'landing',
    userId: null,
    userName: null,
    section: 'dashboard',
    callId: null,
    customerId: null,
    isKnownRoute: isLanding,
    shouldCanonicalize: false,
  };
}

export function isWorkspacePath(pathname: string): boolean {
  return parseAppRoute(pathname, '').viewMode === 'workspace';
}

export function buildWorkspacePath(
  section: WorkspaceSection,
  options?: {
    userId?: string | null;
    userName?: string | null;
    callId?: string | null;
    customerId?: string | null;
    search?: string;
    hash?: string;
  }
): string {
  const shortUserId = formatUserIdSlug(options?.userId);
  const cleanUserName = formatUserNameSlug(options?.userName);
  const prefix = shortUserId
    ? cleanUserName
      ? `/${encodeURIComponent(shortUserId)}/${encodeURIComponent(cleanUserName)}/workspace`
      : `/${encodeURIComponent(shortUserId)}/workspace`
    : '/workspace';
  const slug = getSectionSlug(section);

  let basePath = `${prefix}/${slug}`;
  if (section === 'call-logs' && options?.callId) {
    basePath = `${prefix}/${slug}/${encodeURIComponent(options.callId)}`;
  } else if (section === 'crm' && options?.customerId) {
    basePath = `${prefix}/${slug}/${encodeURIComponent(options.customerId)}`;
  }

  const params = new URLSearchParams(options?.search || '');
  params.delete('tab');
  params.delete('section');
  const queryString = params.toString();
  const hash = options?.hash || '';

  return `${basePath}${queryString ? `?${queryString}` : ''}${hash}`;
}

export function syncBrowserUrl(nextUrl: string, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined') return;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === current) return;
  if (mode === 'replace') {
    window.history.replaceState({}, '', nextUrl);
  } else {
    window.history.pushState({}, '', nextUrl);
  }
}
