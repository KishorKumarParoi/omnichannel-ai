import { FormEvent, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  MessageSquare,
  Search,
  Send,
  User,
} from 'lucide-react';
import { AgentThinking } from '@/components/application/agent-thinking/agent-thinking';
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
import { OmnichannelThread, WorkspaceTenant } from '../../types/workspace';
import { getInitials } from '../../utils/formatters';
import {
  BoardInnerButtonCard,
  BoardSectionHeader,
  BoardStatusTile,
} from './BoardSurface';

interface ConversationsViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onOpenCustomer: (customerId: string) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const CHANNEL_BADGE_VARIANT: Record<
  OmnichannelThread['channel'],
  'success' | 'destructive' | 'info' | 'secondary'
> = {
  WhatsApp: 'success',
  Instagram: 'destructive',
  Messenger: 'info',
  Web: 'secondary',
};

const CHANNEL_FILTERS = ['All', 'WhatsApp', 'Instagram', 'Messenger', 'Web'] as const;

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
}: ConversationsViewProps) {
  const [channelFilter, setChannelFilter] = useState<'All' | OmnichannelThread['channel']>('All');
  const [search, setSearch] = useState('');
  const [selectedThreadId, setSelectedThreadId] = useState<string>(
    workspace.conversations[0]?.id ?? ''
  );
  const [mobilePane, setMobilePane] = useState<'list' | 'thread'>('list');
  const [replyText, setReplyText] = useState('');

  const filteredThreads = workspace.conversations.filter((t) => {
    if (channelFilter !== 'All' && t.channel !== channelFilter) return false;
    const q = search.trim().toLowerCase();
    if (
      q &&
      !t.customerName.toLowerCase().includes(q) &&
      !t.handle.toLowerCase().includes(q)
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
    onUpdateWorkspace((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === id ? { ...c, unread: false } : c
      ),
    }));
  }

  function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    const msg = replyText.trim();
    setReplyText('');

    onUpdateWorkspace((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === activeThread.id
          ? {
              ...c,
              lastUpdated: 'Just now',
              unread: false,
              messages: [
                ...c.messages,
                {
                  id: `cm-${Date.now()}`,
                  sender: 'Team',
                  time: 'Just now',
                  text: msg,
                },
              ],
            }
          : c
      ),
    }));

    onShowToast(`Reply sent via ${activeThread.channel}.`, 'success');
  }

  function handleStatusChange(status: OmnichannelThread['status']) {
    if (!activeThread) return;
    onUpdateWorkspace((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === activeThread.id ? { ...c, status } : c
      ),
    }));
    onShowToast(`Thread marked as "${status}".`, 'info');
  }

  return (
    <div className="flex flex-col gap-5">
      <BoardSectionHeader
        title="Omnichannel Conversations"
        description="Unified WhatsApp, Instagram DM, Messenger, and Web Chat threads managed by AI and front-desk staff."
      />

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
                const next = [...keys][0] as 'All' | OmnichannelThread['channel'] | undefined;
                if (next) setChannelFilter(next);
              }}
              className="flex w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {CHANNEL_FILTERS.map((ch) => (
                <SegmentedControlItem
                  key={ch}
                  id={ch}
                  className="shrink-0 px-2.5 py-1 text-[11px] font-medium sm:min-w-0 sm:flex-1 sm:px-1.5"
                >
                  {ch}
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
                      {activeThread.handle} · Assigned: {activeThread.agentName}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Select
                    items={THREAD_STATUS_ITEMS}
                    value={activeThread.status}
                    onValueChange={(val) => {
                      if (val) handleStatusChange(val as OmnichannelThread['status']);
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
                    placeholder={`Reply as team via ${activeThread.channel} (simulated)...`}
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
