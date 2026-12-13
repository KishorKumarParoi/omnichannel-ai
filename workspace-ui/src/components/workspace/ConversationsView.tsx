import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  User,
} from 'lucide-react';
import { AgentThinking } from '@/components/application/agent-thinking/agent-thinking';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Marker, MarkerContent } from '@/components/ui/marker';
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from '@/components/ui/message';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { cn } from '@/lib/utils';
import { ToastType } from '../../types/omnibook';
import { OmnichannelThread, WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import { startComposioConnect, startLinkedInUniLogin } from '../../lib/connectionsAssistantApi';
import { getInitials } from '../../utils/formatters';
import {
  BoardInnerButtonCard,
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardStatusTile,
  BoardTrayCard,
} from './BoardSurface';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

interface ConversationsViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onOpenCustomer: (customerId: string) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
  onNavigate?: (section: WorkspaceSection) => void;
}

type FunnelChannel =
  | 'Facebook'
  | 'LinkedIn'
  | 'Instagram'
  | 'X'
  | 'SMS'
  | 'WhatsApp'
  | 'Voice'
  | 'TikTok'
  | 'YouTube'
  | 'Telegram'
  | 'Reddit'
  | 'Email'
  | 'Messenger'
  | 'Web'
  | 'Gmail'
  | 'Slack'
  | 'GoHighLevel'
  | 'Reddit';

interface ConnectedChannelPill {
  key: string;
  name: string;
  channel: string;
  connected: boolean;
  handle: string;
  composio_supported: boolean;
  unilogin_supported: boolean;
}

interface FunnelThread extends Omit<OmnichannelThread, 'channel'> {
  channel: FunnelChannel;
  assignedMemberId?: string;
  assignedMemberName?: string;
  isRemote?: boolean;
}

const CHANNEL_BADGE_VARIANT: Record<
  FunnelChannel,
  'success' | 'destructive' | 'info' | 'secondary' | 'warning'
> = {
  Facebook: 'info',
  LinkedIn: 'info',
  Instagram: 'destructive',
  X: 'secondary',
  SMS: 'warning',
  WhatsApp: 'success',
  Voice: 'warning',
  TikTok: 'secondary',
  YouTube: 'destructive',
  Telegram: 'info',
  Reddit: 'warning',
  Email: 'info',
  Messenger: 'info',
  Web: 'secondary',
  Gmail: 'destructive',
  Slack: 'info',
  GoHighLevel: 'success',
};

const CHANNEL_FILTERS: Array<'All' | FunnelChannel> = [
  'All',
  'Gmail',
  'Slack',
  'WhatsApp',
  'GoHighLevel',
  'Facebook',
  'Instagram',
  'LinkedIn',
  'Email',
  'X',
  'TikTok',
  'YouTube',
  'Telegram',
  'Reddit',
  'SMS',
  'Voice',
];

type SocialAgentChannel = 'facebook' | 'instagram' | 'whatsapp' | 'linkedin' | 'x';

interface ChannelAgentConfig {
  channel: SocialAgentChannel;
  label: string;
  autoReplyEnabled: boolean;
  agentName: string;
  personaPrompt: string;
}

const DEFAULT_CHANNEL_AGENTS: ChannelAgentConfig[] = [
  {
    channel: 'facebook',
    label: 'Facebook',
    autoReplyEnabled: true,
    agentName: 'Facebook Reply Agent',
    personaPrompt: 'Respond warmly to Facebook Messenger inquiries, share service pricing, and offer instant booking links.',
  },
  {
    channel: 'instagram',
    label: 'Instagram',
    autoReplyEnabled: true,
    agentName: 'Instagram DM Agent',
    personaPrompt: 'Reply in an upbeat boutique tone to Instagram DMs and story replies, guiding leads to book slots.',
  },
  {
    channel: 'whatsapp',
    label: 'WhatsApp',
    autoReplyEnabled: true,
    agentName: 'WhatsApp Concierge',
    personaPrompt: 'Handle WhatsApp booking requests, confirm appointment reminders, and recall customer history.',
  },
  {
    channel: 'linkedin',
    label: 'LinkedIn',
    autoReplyEnabled: false,
    agentName: 'LinkedIn B2B Agent',
    personaPrompt: 'Use a consultative B2B tone for LinkedIn messages, qualify partnership inquiries, and book discovery calls.',
  },
  {
    channel: 'x',
    label: 'X (Twitter)',
    autoReplyEnabled: false,
    agentName: 'X Support Agent',
    personaPrompt: 'Send concise, helpful replies on X and route complex booking or support questions to direct booking.',
  },
];

const THREAD_STATUS_ITEMS: {
  label: OmnichannelThread['status'];
  value: OmnichannelThread['status'];
}[] = [
  { label: 'AI Handling', value: 'AI Handling' },
  { label: 'Booked', value: 'Booked' },
  { label: 'Needs Human', value: 'Needs Human' },
];

export function ConversationsView({
  workspace,
  onUpdateWorkspace,
  onOpenCustomer,
  onShowToast,
  onNavigate,
}: ConversationsViewProps) {
  const [channelFilter, setChannelFilter] = useState<'All' | FunnelChannel>('All');
  const [search, setSearch] = useState('');
  const [remoteThreads, setRemoteThreads] = useState<FunnelThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string>(
    workspace.conversations[0]?.id ?? ''
  );
  const [mobilePane, setMobilePane] = useState<'list' | 'thread'>('list');
  const [replyText, setReplyText] = useState('');
  const [showChannelAgents, setShowChannelAgents] = useState(false);
  const [channelAgents, setChannelAgents] = useState<ChannelAgentConfig[]>(DEFAULT_CHANNEL_AGENTS);
  const [savingChannel, setSavingChannel] = useState<string | null>(null);
  const [syncingApps, setSyncingApps] = useState(false);

  async function handleSyncConnectedApps() {
    setSyncingApps(true);
    try {
      const headers = getWorkspaceAuthHeaders(workspace.id, true);
      const syncRes = await fetch(
        `/api/messaging/funnel/sync-composio?tenant_id=${encodeURIComponent(workspace.id)}`,
        { method: 'POST', headers }
      );
      const syncData = await syncRes.json().catch(() => ({}));
      const funnelRes = await fetch(
        `/api/messaging/funnel?tenant_id=${encodeURIComponent(workspace.id)}`,
        { headers: getWorkspaceAuthHeaders(workspace.id) }
      );
      if (funnelRes.ok) {
        const fData = await funnelRes.json();
        if (Array.isArray(fData.threads)) {
          setRemoteThreads((fData.threads as FunnelThread[]).map((t) => ({ ...t, isRemote: true })));
        }
      }
      onShowToast(
        `Synced ${Number(syncData.synced_count ?? 0)} message(s) from connected platforms.`,
        'success'
      );
    } catch {
      onShowToast('Could not sync connected apps right now.', 'warning');
    } finally {
      setSyncingApps(false);
    }
  }

  const [connectedChannels, setConnectedChannels] = useState<ConnectedChannelPill[]>([]);
  const [syncingChannels, setSyncingChannels] = useState(false);
  const [liveSyncEnabled, setLiveSyncEnabled] = useState(true);
  const [connectingKey, setConnectingKey] = useState<string | null>(null);

  const handleSyncConnectedChannels = useCallback(async (silent = false) => {
    setSyncingChannels(true);
    try {
      const res = await fetch(
        `/api/messaging/funnel/sync-connected?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
        }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        if (Array.isArray(data.connected_channels)) {
          setConnectedChannels(data.connected_channels);
        }
        if (Array.isArray(data.threads)) {
          setRemoteThreads((data.threads as FunnelThread[]).map((t) => ({ ...t, isRemote: true })));
        }
        if (!silent) {
          const syncedCount = Number(data.synced_messages || 0);
          const connectedCount = Array.isArray(data.connected_channels)
            ? data.connected_channels.filter((c: ConnectedChannelPill) => c.connected).length
            : 0;
          onShowToast(
            syncedCount > 0
              ? `Synced ${syncedCount} customer message${syncedCount === 1 ? '' : 's'} across ${connectedCount} connected social channels!`
              : `Inbox up to date (${connectedCount} social channel${connectedCount === 1 ? '' : 's'} connected).`,
            'success'
          );
        }
      }
    } catch {
      if (!silent) {
        onShowToast('Could not sync connected channels right now.', 'warning');
      }
    } finally {
      setSyncingChannels(false);
    }
  }, [workspace.id, onShowToast]);

  const handleQuickConnectChannel = async (ch: ConnectedChannelPill) => {
    setConnectingKey(ch.key);
    try {
      if (ch.key === 'linkedin' && ch.unilogin_supported) {
        const uni = await startLinkedInUniLogin(workspace.id);
        if (uni.unipile_configured && uni.oauth_url) {
          window.open(uni.oauth_url, 'omnivoice_linkedin_unilogin', 'width=580,height=740');
          onShowToast('Complete LinkedIn UniLogin in the popup to funnel LinkedIn DMs here.', 'info');
          return;
        }
      }
      if (ch.composio_supported) {
        const res = await startComposioConnect(workspace.id, ch.key);
        if (res.oauth_url) {
          window.open(res.oauth_url, `omnivoice_composio_${ch.key}`, 'width=580,height=720');
          onShowToast(`Complete 1-click ${ch.name} connect via Composio to funnel messages into this inbox.`, 'info');
          return;
        }
      }
      onNavigate?.('connections');
    } catch {
      onNavigate?.('connections');
    } finally {
      setConnectingKey(null);
    }
  };

  useEffect(() => {
    handleSyncConnectedChannels(true);
  }, [handleSyncConnectedChannels]);

  useEffect(() => {
    if (!liveSyncEnabled) return;
    const timer = window.setInterval(() => {
      handleSyncConnectedChannels(true);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [liveSyncEnabled, handleSyncConnectedChannels]);

  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (event.data && event.data.type === 'omnivoice_social_oauth' && event.data.ok) {
        handleSyncConnectedChannels(false);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [handleSyncConnectedChannels]);

  useEffect(() => {
    let active = true;
    const headers = getWorkspaceAuthHeaders(workspace.id);
    fetch(`/api/messaging/funnel?tenant_id=${encodeURIComponent(workspace.id)}`, {
      headers,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.threads)) return;
        setRemoteThreads(
          (data.threads as FunnelThread[]).map((t) => ({ ...t, isRemote: true }))
        );
      })
      .catch(() => {});

    fetch(`/api/messaging/channel-agents?tenant_id=${encodeURIComponent(workspace.id)}`, {
      headers,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const rawList = Array.isArray(data.agents)
          ? data.agents
          : Array.isArray(data.channel_agents)
            ? data.channel_agents
            : [];
        if (rawList.length === 0) return;
        setChannelAgents((prev) =>
          prev.map((cfg) => {
            const match = rawList.find(
              (r: Record<string, unknown>) =>
                String(r.channel ?? '').toLowerCase() === cfg.channel
            );
            if (!match) return cfg;
            return {
              ...cfg,
              autoReplyEnabled: Boolean(
                match.auto_reply_enabled ?? match.enabled ?? cfg.autoReplyEnabled
              ),
              agentName: String(match.agent_name ?? match.name ?? cfg.agentName),
              personaPrompt: String(
                match.persona_prompt ?? match.instructions ?? match.persona ?? cfg.personaPrompt
              ),
            };
          })
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [workspace.id]);

  async function handleSaveChannelAgent(cfg: ChannelAgentConfig) {
    setSavingChannel(cfg.channel);
    let savedOk = false;
    try {
      const res = await fetch(
        `/api/messaging/channel-agents?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            channel: cfg.channel,
            auto_reply_enabled: cfg.autoReplyEnabled,
            enabled: cfg.autoReplyEnabled,
            agent_name: cfg.agentName,
            persona_prompt: cfg.personaPrompt,
            instructions: cfg.personaPrompt,
          }),
        }
      );
      savedOk = res.ok;
    } catch {
      savedOk = false;
    } finally {
      setSavingChannel(null);
    }
    onShowToast(
      `${cfg.label} AI auto-reply ${cfg.autoReplyEnabled ? 'enabled' : 'paused'} (${cfg.agentName})${savedOk ? '' : ' (local mode)'}.`,
      savedOk ? 'success' : 'info'
    );
  }

  const allFunnelThreads = useMemo<FunnelThread[]>(() => {
    const byId = new Map<string, FunnelThread>();
    for (const t of remoteThreads) {
      byId.set(t.id, t);
    }
    for (const t of workspace.conversations) {
      if (!byId.has(t.id)) {
        byId.set(t.id, t as FunnelThread);
      }
    }
    return Array.from(byId.values());
  }, [remoteThreads, workspace.conversations]);

  const channelCounts = useMemo(() => {
    const counts: Record<string, number> = { All: allFunnelThreads.length };
    for (const ch of CHANNEL_FILTERS) {
      if (ch !== 'All') counts[ch] = 0;
    }
    for (const t of allFunnelThreads) {
      counts[t.channel] = (counts[t.channel] ?? 0) + 1;
    }
    return counts;
  }, [allFunnelThreads]);

  const filteredThreads = allFunnelThreads.filter((t) => {
    if (channelFilter !== 'All' && t.channel !== channelFilter) return false;
    const q = search.trim().toLowerCase();
    if (
      q &&
      !t.customerName.toLowerCase().includes(q) &&
      !t.handle.toLowerCase().includes(q) &&
      !t.messages.some((m) => m.text.toLowerCase().includes(q))
    ) {
      return false;
    }
    return true;
  });

  const activeThread =
    filteredThreads.find((t) => t.id === selectedThreadId) ??
    filteredThreads[0] ??
    null;

  function selectThread(id: string) {
    setSelectedThreadId(id);
    setMobilePane('thread');
    const targetRemote = remoteThreads.find((c) => c.id === id);
    if (targetRemote?.unread) {
      void fetch(
        `/api/messaging/funnel/${encodeURIComponent(id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ tenant_id: workspace.id, unread: false }),
        }
      ).catch(() => {});
    }
    setRemoteThreads((prev) =>
      prev.map((c) => (c.id === id ? { ...c, unread: false } : c))
    );
    onUpdateWorkspace((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === id ? { ...c, unread: false } : c
      ),
    }));
  }

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    const msg = replyText.trim();
    setReplyText('');

    const optimisticMsg = {
      id: `cm-${Date.now()}`,
      sender: 'Team' as const,
      time: 'Just now',
      text: msg,
    };

    if (activeThread.isRemote) {
      setRemoteThreads((prev) =>
        prev.map((c) =>
          c.id === activeThread.id
            ? { ...c, lastUpdated: 'Just now', unread: false, messages: [...c.messages, optimisticMsg] }
            : c
        )
      );
      try {
        const res = await fetch(`/api/messaging/funnel/${encodeURIComponent(activeThread.id)}/reply?tenant_id=${encodeURIComponent(workspace.id)}`, {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({ tenant_id: workspace.id, text: msg, sender: 'Team' }),
        });
        if (!res.ok) {
          onShowToast(`Failed to dispatch reply (HTTP ${res.status}).`, 'warning');
          return;
        }
      } catch {
        onShowToast('Network error sending reply — please retry.', 'warning');
        return;
      }
    } else {
      onUpdateWorkspace((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === activeThread.id
            ? {
                ...c,
                lastUpdated: 'Just now',
                unread: false,
                messages: [...c.messages, optimisticMsg],
              }
            : c
        ),
      }));
    }

    onShowToast(`Reply sent via ${activeThread.channel}.`, 'success');
  }

  async function handleStatusChange(status: OmnichannelThread['status']) {
    if (!activeThread) return;
    if (activeThread.isRemote) {
      setRemoteThreads((prev) =>
        prev.map((c) => (c.id === activeThread.id ? { ...c, status } : c))
      );
      try {
        await fetch(`/api/messaging/funnel/${encodeURIComponent(activeThread.id)}?tenant_id=${encodeURIComponent(workspace.id)}`, {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            status,
            ai_paused: status === 'Needs Human',
          }),
        });
      } catch {
        // Offline fallback
      }
    } else {
      onUpdateWorkspace((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === activeThread.id ? { ...c, status } : c
        ),
      }));
    }
    onShowToast(`Thread marked as "${status}".`, 'info');
  }

  async function handleAssignThread(memberId: string) {
    if (!activeThread) return;
    const member = workspace.team.find((m) => m.id === memberId);
    const memberName = member?.name ?? '';
    setRemoteThreads((prev) =>
      prev.map((c) =>
        c.id === activeThread.id
          ? { ...c, assignedMemberId: memberId, assignedMemberName: memberName }
          : c
      )
    );
    if (activeThread.isRemote) {
      try {
        await fetch(`/api/messaging/funnel/${encodeURIComponent(activeThread.id)}?tenant_id=${encodeURIComponent(workspace.id)}`, {
          method: 'PATCH',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tenant_id: workspace.id,
            assigned_member_id: memberId,
            assigned_member_name: memberName,
          }),
        });
      } catch {
        // Offline fallback
      }
    }
    onShowToast(`Assigned ${activeThread.channel} thread to ${memberName || 'team'}.`, 'success');
  }

  return (
    <div className="flex flex-col gap-5">
      <BoardSectionHeader
        title="Unified Social Inbox Funnel"
        description="All Customer Messages Under One Funnel — WhatsApp, Instagram, Facebook, LinkedIn, X, TikTok, YouTube, Telegram, Reddit, SMS, and Voice."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={RefreshCw}
              disabled={syncingApps}
              onClick={() => void handleSyncConnectedApps()}
            >
              {syncingApps ? 'Syncing Apps...' : 'Sync Connected Apps'}
            </BoardPillAction>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={RefreshCw}
              disabled={syncingChannels}
              onClick={() => handleSyncConnectedChannels(false)}
            >
              {syncingChannels ? 'Syncing...' : 'Sync All Channels'}
            </BoardPillAction>
            <button
              type="button"
              onClick={() => setLiveSyncEnabled((v) => !v)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                liveSyncEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-border bg-background text-muted-foreground'
              )}
              title="Toggle automatic 20-second realtime polling from all connected platforms"
            >
              <span
                className={cn(
                  'size-2 rounded-full',
                  liveSyncEnabled ? 'animate-pulse bg-emerald-500' : 'bg-muted-foreground/40'
                )}
              />
              {liveSyncEnabled ? 'Live Sync ON' : 'Live Sync OFF'}
            </button>
            {onNavigate && (
              <BoardPillAction
                variant="secondary"
                size="sm"
                leadingIcon={Link2}
                onClick={() => onNavigate('connections')}
              >
                Connect Platforms
              </BoardPillAction>
            )}
            <BoardPillAction
              variant={showChannelAgents ? 'primary' : 'secondary'}
              size="sm"
              leadingIcon={SlidersHorizontal}
              onClick={() => setShowChannelAgents((v) => !v)}
            >
              Channel AI Reply Agents ({channelAgents.filter((c) => c.autoReplyEnabled).length}/5)
            </BoardPillAction>
            <Badge variant="info" className="gap-1.5 font-mono text-[11px]">
              <Layers className="size-3" aria-hidden="true" />
              {allFunnelThreads.length} Unified Threads
            </Badge>
          </div>
        }
      />

      {/* Connected Social Platforms Funnel Strip */}
      {connectedChannels.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/60 px-3.5 py-2.5">
          <span className="mr-1 text-xs font-semibold text-muted-foreground">
            Social Funnel ({connectedChannels.filter((c) => c.connected).length}/{connectedChannels.length} Connected):
          </span>
          {connectedChannels.map((ch) => (
            <button
              key={ch.key}
              type="button"
              disabled={connectingKey === ch.key}
              onClick={() => (ch.connected ? setChannelFilter(ch.channel as FunnelChannel) : handleQuickConnectChannel(ch))}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                ch.connected
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                  : 'border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground'
              )}
              title={ch.connected ? `Filter ${ch.name} messages` : `1-click connect ${ch.name} into Conversations Inbox`}
            >
              {connectingKey === ch.key ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    ch.connected ? 'bg-emerald-500' : 'bg-muted-foreground/40'
                  )}
                />
              )}
              <span>{ch.channel}</span>
              {!ch.connected && <span className="text-[10px] opacity-75">+ Connect</span>}
            </button>
          ))}
        </div>
      )}

      {showChannelAgents && (
        <BoardTrayCard
          title="Per-Channel AI Auto-Reply Agents"
          description="Assign and customize dedicated AI reply agents for Facebook, Instagram, WhatsApp, LinkedIn, and X."
          icon={Sparkles}
          iconTone="purple"
          bodyVariant="tray"
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {channelAgents.map((cfg) => (
              <BoardInnerCard key={cfg.channel} className="flex flex-col gap-2.5 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">{cfg.label}</span>
                    <Badge
                      variant={cfg.autoReplyEnabled ? 'success' : 'secondary'}
                      className="font-mono text-[10px]"
                    >
                      {cfg.autoReplyEnabled ? 'AI Active' : 'Manual Only'}
                    </Badge>
                  </div>
                  <Switch
                    checked={cfg.autoReplyEnabled}
                    aria-label={`Toggle ${cfg.label} AI auto-reply`}
                    onCheckedChange={(checked) => {
                      const next = { ...cfg, autoReplyEnabled: Boolean(checked) };
                      setChannelAgents((prev) =>
                        prev.map((c) => (c.channel === cfg.channel ? next : c))
                      );
                      void handleSaveChannelAgent(next);
                    }}
                  />
                </div>
                <Input
                  value={cfg.agentName}
                  onChange={(e) =>
                    setChannelAgents((prev) =>
                      prev.map((c) =>
                        c.channel === cfg.channel ? { ...c, agentName: e.target.value } : c
                      )
                    )
                  }
                  placeholder="Channel agent name"
                  className="h-8 text-xs"
                />
                <Textarea
                  rows={2}
                  value={cfg.personaPrompt}
                  onChange={(e) =>
                    setChannelAgents((prev) =>
                      prev.map((c) =>
                        c.channel === cfg.channel ? { ...c, personaPrompt: e.target.value } : c
                      )
                    )
                  }
                  placeholder="Channel tone & reply instructions..."
                  className="text-xs"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={savingChannel === cfg.channel}
                    onClick={() => void handleSaveChannelAgent(cfg)}
                  >
                    <Save className="mr-1 size-3" />
                    {savingChannel === cfg.channel ? 'Saving...' : 'Save Persona'}
                  </Button>
                </div>
              </BoardInnerCard>
            ))}
          </div>
        </BoardTrayCard>
      )}

      <Card className="grid h-[calc(100dvh-13rem)] max-h-[760px] min-h-[540px] grid-cols-1 gap-0 overflow-hidden rounded-3xl border border-border-button-default bg-notification-center-background p-0 shadow-card ring-0 lg:grid-cols-12">
        {/* Left Thread List */}
        <div
          className={cn(
            'min-h-0 flex-col border-b lg:col-span-4 lg:border-r lg:border-b-0',
            mobilePane === 'thread' ? 'hidden lg:flex' : 'flex'
          )}
        >
          <div className="flex flex-col gap-2.5 border-b p-3.5">
            <InputGroup>
              <InputGroupAddon align="inline-start">
                <Search />
              </InputGroupAddon>
              <InputGroupInput
                type="text"
                aria-label="Search conversations"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer or handle..."
              />
            </InputGroup>

            <SegmentedControl
              aria-label="Filter threads by channel"
              selectedKeys={[channelFilter]}
              onSelectionChange={(keys) => {
                const next = [...keys][0] as 'All' | FunnelChannel | undefined;
                if (next) setChannelFilter(next);
              }}
              className="flex w-full flex-wrap items-center gap-1"
            >
              {CHANNEL_FILTERS.map((ch) => (
                <SegmentedControlItem
                  key={ch}
                  id={ch}
                  className="shrink-0 px-2.5 py-1 text-[11px] font-medium"
                >
                  {ch} ({channelCounts[ch] ?? 0})
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>

          <ScrollArea className="min-h-0 flex-1 bg-background-secondary-default p-2">
            {filteredThreads.length === 0 ? (
              <Empty className="p-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <MessageSquare />
                  </EmptyMedia>
                  <EmptyTitle>No matching threads</EmptyTitle>
                  <EmptyDescription>
                    Try clearing your search or switching the channel filter.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="flex flex-col gap-2">
                {filteredThreads.map((thread) => {
                  const isSelected = activeThread?.id === thread.id;
                  const lastMsg = thread.messages[thread.messages.length - 1];
                  return (
                    <BoardInnerButtonCard
                      key={thread.id}
                      selected={isSelected}
                      onClick={() => selectThread(thread.id)}
                      className="flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <BoardStatusTile
                            initials={getInitials(thread.customerName)}
                            tone={
                              thread.channel === 'WhatsApp'
                                ? 'success'
                                : thread.channel === 'Instagram'
                                  ? 'purple'
                                  : thread.channel === 'Messenger'
                                    ? 'info'
                                    : 'neutral'
                            }
                            size="sm"
                          />
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              dir="auto"
                              title={thread.customerName}
                              className="truncate text-xs font-semibold text-text-primary"
                            >
                              {thread.customerName}
                            </span>
                            {thread.unread && (
                              <span className="size-2 shrink-0 rounded-full bg-primary" />
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-text-tertiary">
                          {thread.lastUpdated}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant={CHANNEL_BADGE_VARIANT[thread.channel]}
                          className="h-4 px-1.5 font-mono text-[10px]"
                        >
                          {thread.channel}
                        </Badge>
                        <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-text-secondary">
                          {thread.status}
                        </span>
                      </div>

                      {lastMsg && (
                        <p className="line-clamp-1 text-[11px] text-text-secondary">
                          {lastMsg.text}
                        </p>
                      )}
                    </BoardInnerButtonCard>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>

        {/* Right Active Thread */}
        <div
          className={cn(
            'min-h-0 flex-col lg:col-span-8',
            mobilePane === 'list' ? 'hidden lg:flex' : 'flex'
          )}
        >
          {!activeThread ? (
            <Empty className="flex-1 p-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageSquare />
                </EmptyMedia>
                <EmptyTitle>Select a conversation thread</EmptyTitle>
                <EmptyDescription>
                  Choose a thread from the left panel to inspect messages or reply.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 px-5 py-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => setMobilePane('list')}
                    aria-label="Back to thread list"
                    className="shrink-0 lg:hidden"
                  >
                    <ArrowLeft />
                  </Button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate font-display text-sm font-bold text-foreground">
                        {activeThread.customerName}
                      </h2>
                      <Badge
                        variant={CHANNEL_BADGE_VARIANT[activeThread.channel]}
                        className="h-4 px-1.5 font-mono text-[10px]"
                      >
                        {activeThread.channel}
                      </Badge>
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                      {activeThread.handle} · Assigned: {activeThread.assignedMemberName || activeThread.agentName}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={activeThread.assignedMemberId || ''}
                    onValueChange={(val) => {
                      if (val) void handleAssignThread(val);
                    }}
                  >
                    <SelectTrigger size="sm" aria-label="Assign thread to team member" className="w-36 text-xs">
                      <SelectValue placeholder="Assign member" />
                    </SelectTrigger>
                    <SelectContent align="end">
                      <SelectGroup>
                        {workspace.team.map((member) => (
                          <SelectItem key={member.id} value={member.id}>
                            {member.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>

                  <Select
                    items={THREAD_STATUS_ITEMS}
                    value={activeThread.status}
                    onValueChange={(val) => {
                      if (val) void handleStatusChange(val as OmnichannelThread['status']);
                    }}
                  >
                    <SelectTrigger size="sm" aria-label="Conversation status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      <SelectGroup>
                        {THREAD_STATUS_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenCustomer(activeThread.customerId)}
                  >
                    <User data-icon="inline-start" />
                    <span>CRM</span>
                  </Button>
                </div>
              </div>

              <div className="relative min-h-0 flex-1 bg-muted/20 p-4">
                <MessageScrollerProvider autoScroll>
                  <MessageScroller className="h-full">
                    <MessageScrollerViewport className="pr-1">
                      <MessageScrollerContent className="gap-3">
                        <Marker variant="separator" className="font-mono text-[11px]">
                          <MarkerContent>
                            {activeThread.channel} Thread • {activeThread.agentName}
                          </MarkerContent>
                        </Marker>

                        {activeThread.messages.map((msg) => {
                          const isCustomer = msg.sender === 'Customer';
                          return (
                            <MessageScrollerItem
                              key={msg.id}
                              messageId={msg.id}
                              scrollAnchor={isCustomer}
                            >
                              <Message align={isCustomer ? 'start' : 'end'}>
                                <MessageAvatar>
                                  <Avatar size="sm">
                                    <AvatarFallback className="font-mono text-[10px] font-bold">
                                      {isCustomer ? (
                                        getInitials(activeThread.customerName)
                                      ) : msg.sender === 'Team' ? (
                                        'TM'
                                      ) : (
                                        <Bot className="size-3.5" />
                                      )}
                                    </AvatarFallback>
                                  </Avatar>
                                </MessageAvatar>
                                <MessageContent>
                                  <Bubble
                                    variant={
                                      isCustomer
                                        ? 'outline'
                                        : msg.sender === 'Team'
                                          ? 'secondary'
                                          : 'default'
                                    }
                                    align={isCustomer ? 'start' : 'end'}
                                  >
                                    <BubbleContent className="text-xs leading-relaxed">
                                      <p dir="auto" className="[overflow-wrap:anywhere]">
                                        {msg.text}
                                      </p>
                                    </BubbleContent>
                                  </Bubble>
                                  <MessageFooter className="font-mono text-[10px]">
                                    {msg.sender} · {msg.time}
                                  </MessageFooter>
                                </MessageContent>
                              </Message>
                            </MessageScrollerItem>
                          );
                        })}
                      </MessageScrollerContent>
                    </MessageScrollerViewport>
                    <MessageScrollerButton />
                  </MessageScroller>
                </MessageScrollerProvider>
              </div>

              <form onSubmit={handleSendReply} className="border-t bg-card p-3.5">
                {activeThread.status === 'AI Handling' && (
                  <div className="mb-2.5 flex min-w-0 items-center justify-between gap-2 px-1">
                    <AgentThinking
                      variant="wave"
                      label="OmniVoice AI monitoring & drafting"
                      tone="accent"
                      showTimer
                      className="min-w-0"
                    />
                    <span className="hidden truncate font-mono text-[10px] text-muted-foreground sm:inline">
                      {activeThread.agentName}
                    </span>
                  </div>
                )}
                <InputGroup className="h-9">
                  <InputGroupInput
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply as team via ${activeThread.channel}...`}
                    className="text-xs"
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton type="submit" variant="default" size="xs" className="px-3">
                      <Send data-icon="inline-start" />
                      <span>Send</span>
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </form>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
