import { FormEvent, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeftRight,
  BellRing,
  Camera,
  CheckCircle2,
  Globe,
  Mail,
  MessageCircle,
  MessageSquareText,
  PhoneCall,
  Send,
  Sparkles,
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { BorderBeam } from '@/components/ui/border-beam';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Marquee } from '@/components/ui/marquee';
import MatrixOrb from '@/components/ui/matrix-orb';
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
import { Separator } from '@/components/ui/separator';
import { Spotlight } from '@/components/ui/spotlight';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { CHANNEL_META } from '../data/omnibookData';
import {
  BookingDetails,
  ChannelKey,
  ChatMessage,
  EventLogEntry,
} from '../types/omnibook';
import { BrandMark } from './BrandLogo';

interface HeroSimulatorProps {
  currentChannel: ChannelKey;
  messages: ChatMessage[];
  events: EventLogEntry[];
  isSlotCommitted: boolean;
  selectedSlotTime: '2:30 PM' | '4:15 PM';
  bookingDetails: BookingDetails;
  simInput: string;
  onSimInputChange: (val: string) => void;
  onSwitchChannel: (channel: ChannelKey) => void;
  onSendMessage: (e: FormEvent) => void;
  onConfirmInChatSlot: () => void;
  onSelectSlotTime: (slot: '2:30 PM' | '4:15 PM') => void;
  onResetSlot: () => void;
  onOpenBookingModal: () => void;
  onTriggerDemo: () => void;
  simInputRef: React.RefObject<HTMLInputElement | null>;
}

const TRUST_LOGOS = [
  { name: 'APEX MEDSPA', sub: 'Beverly Hills' },
  { name: 'RIVERA WELLNESS', sub: 'Multiple Clinics' },
  { name: 'HARBOR DENTAL', sub: 'Boston' },
  { name: 'NORTHSIDE ORTHO', sub: 'Chicago' },
  { name: 'LUMINA AESTHETICS', sub: 'Miami' },
  { name: 'SUMMIT PT', sub: 'Austin' },
];

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function renderChannelIcon(channel: ChannelKey, className = 'size-[18px]') {
  switch (channel) {
    case 'whatsapp':
      return <MessageSquareText className={className} />;
    case 'ig':
      return <Camera className={className} />;
    case 'messenger':
      return <MessageCircle className={className} />;
    case 'web':
      return <Globe className={className} />;
    case 'voice':
      return <PhoneCall className={className} />;
  }
}

function renderHighlightedText(text: string, highlights?: string[]) {
  if (!highlights || highlights.length === 0) return text;
  const escaped = highlights.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'g');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    highlights.includes(part) ? (
      <strong key={idx} className="font-bold text-brand">
        {part}
      </strong>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export function HeroSimulator({
  currentChannel,
  messages,
  events,
  isSlotCommitted,
  selectedSlotTime,
  bookingDetails,
  simInput,
  onSimInputChange,
  onSwitchChannel,
  onSendMessage,
  onConfirmInChatSlot,
  onSelectSlotTime,
  onResetSlot,
  onOpenBookingModal,
  onTriggerDemo,
  simInputRef,
}: HeroSimulatorProps) {
  const channelMeta = CHANNEL_META[currentChannel];
  const channelTabs: ChannelKey[] = ['whatsapp', 'ig', 'messenger', 'web', 'voice'];
  const [liveReplyNote, setLiveReplyNote] = useState<string | null>(null);
  const [callbackPhone, setCallbackPhone] = useState('');
  const [callbackStatus, setCallbackStatus] = useState<string | null>(null);
  const [callingBack, setCallingBack] = useState(false);

  async function handleSimulatorSend(e: FormEvent) {
    const outgoing = simInput.trim();
    onSendMessage(e);
    if (!outgoing) return;
    try {
      const res = await fetch('/api/chat/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: outgoing,
          tenant_id: 'salon',
          channel: currentChannel,
          caller_name: bookingDetails.clientName,
          caller_phone: bookingDetails.clientPhone,
          session_id: `hero-sim-${currentChannel}`,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.reply) {
          setLiveReplyNote(String(json.reply));
        }
      }
    } catch {
      // Simulator remains responsive offline
    }
  }

  async function handleConfirmSlotWithSync() {
    onConfirmInChatSlot();
    try {
      await fetch('/api/chat/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `Confirm booking for ${bookingDetails.service} on ${bookingDetails.date} at ${selectedSlotTime} for ${bookingDetails.clientName}`,
          tenant_id: 'salon',
          channel: currentChannel,
          caller_name: bookingDetails.clientName,
          caller_phone: bookingDetails.clientPhone,
          session_id: 'hero-sim-booking',
        }),
      });
    } catch {
      // Offline safe fallback
    }
  }

  async function handleLiveCallbackTest() {
    const phone = callbackPhone.trim();
    if (phone.replace(/\D/g, '').length < 7) {
      setCallbackStatus('Enter a valid phone number (e.g. +14155550199)');
      return;
    }
    setCallingBack(true);
    setCallbackStatus(`Initiating AI voice callback to ${phone}...`);
    try {
      const res = await fetch('/api/voice/call-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number: phone,
          caller_name: bookingDetails.clientName || 'Demo Visitor',
          tenant_id: 'salon',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.status === 'success') {
        setCallbackStatus(`Calling ${phone} now!`);
      } else {
        setCallbackStatus(String(json.detail || `Callback queued for ${phone}`));
      }
    } catch {
      setCallbackStatus(`Callback request logged for ${phone}`);
    } finally {
      setCallingBack(false);
    }
  }

  return (
    <section className="rc-hero-backdrop relative w-full overflow-hidden pt-28 pb-12 lg:pt-32 lg:pb-16">
      <Spotlight
        className="-top-40 left-0 md:-top-20 md:left-40"
        fill="rgba(6, 110, 180, 0.22)"
      />
      <div className="relative z-10 mx-auto flex max-w-7xl flex-col items-center px-6 lg:px-12">
        <div className="apple-glass-pill mb-5 inline-flex items-center gap-2 rounded-full border border-black/[0.08] px-3.5 py-1.5 text-xs font-medium text-foreground">
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
          </span>
          <span>Live 24/7 Voice &amp; Omnichannel AI</span>
          <span className="text-border">|</span>
          <span className="font-mono text-[11px] font-semibold text-brand">24ms Lock</span>
        </div>

        <h1 className="heading-1 font-display max-w-[720px] text-center leading-[1.06] tracking-[-0.032em] text-[#111318]">
          The AI receptionist that
          <br className="hidden sm:inline" />{' '}
          <span className="bg-linear-to-r from-[#066eb4] via-[#0e7490] to-[#ff7a00] bg-clip-text text-transparent">
            answers calls and DMs
          </span>
        </h1>

        <p className="body-2 mt-5 max-w-[660px] text-center text-muted-foreground sm:text-lg">
          OmniVoice.chat books consultations around the clock across Phone, WhatsApp, Instagram,
          Messenger, and Web Chat with 24ms calendar locking and instant reminders.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
          <Button
            nativeButton={false}
            render={<a href="#book-appointment" />}
            size="lg"
            className="button-md h-12 rounded-full px-7 shadow-[0_10px_24px_-8px_rgba(6,110,180,0.45)]"
          >
            Contact sales
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={onTriggerDemo}
            className="button-md h-12 rounded-full border-border bg-white/90 px-7 shadow-2xs hover:border-foreground/40"
          >
            Try live demo
          </Button>
        </div>

        <div
          id="simulator"
          className="mt-12 w-full scroll-mt-20"
        >
          <Card className="apple-card-sheen relative overflow-hidden rounded-3xl border border-black/[0.08] bg-white/92 p-4 shadow-[0_28px_70px_-20px_rgba(26,29,33,0.14)] backdrop-blur-xl ring-0 sm:p-6 lg:p-8">
            <BorderBeam size={260} duration={9} borderWidth={2} colorFrom="#ff7a00" colorTo="#066eb4" />
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b p-0 pb-5">
              <div className="flex items-center gap-3">
                <div className="rc-squircle-orange flex size-10 items-center justify-center rounded-xl text-white">
                  <BrandMark className="size-6" tone="on-orange" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold text-foreground">
                    OmniVoice.chat Live Omnichannel Simulator
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Switch channels or send a message to watch live 24ms calendar locking
                  </CardDescription>
                </div>
              </div>

              <Tabs
                value={currentChannel}
                onValueChange={(val) => onSwitchChannel(val as ChannelKey)}
              >
                <TabsList
                  aria-label="Simulator channels"
                  className="flex w-full max-w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-full border border-border/70 bg-muted/80 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden group-data-horizontal/tabs:h-auto sm:w-auto sm:flex-wrap sm:justify-center"
                >
                  {channelTabs.map((key) => {
                    const meta = CHANNEL_META[key];
                    return (
                      <TabsTrigger
                        key={key}
                        value={key}
                        className="relative shrink-0 rounded-full px-3.5 py-1.5 font-mono text-xs touch-manipulation transition-[color,transform,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:active:scale-100 data-active:bg-white data-active:text-foreground data-active:shadow-sm"
                      >
                        <span className={cn('size-2 rounded-full', meta.dotColorClass)} />
                        <span>{meta.tabLabel}</span>
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              </Tabs>
            </CardHeader>

            <CardContent className="p-0 pt-6">
              <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
                {/* LEFT VIEWPORT: Live Conversation Thread */}
                <Card className="flex min-w-0 flex-col gap-0 overflow-hidden bg-muted p-4 sm:p-5 lg:col-span-7">
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b p-0 pb-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {currentChannel === 'voice' ? (
                        <div className="shrink-0">
                          <MatrixOrb
                            state="listening"
                            size={34}
                            dots={7}
                            color="#ff7a00"
                            className="gap-0 [&>span]:sr-only"
                          />
                        </div>
                      ) : (
                        <div
                          className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-full',
                            channelMeta.avatarClass
                          )}
                        >
                          {renderChannelIcon(currentChannel)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <CardTitle className="truncate font-display text-sm font-bold">
                          {channelMeta.headerTitle}
                        </CardTitle>
                        <CardDescription className="caption-5 flex items-center gap-1 text-status-success">
                          <span className="size-1.5 animate-pulse rounded-full bg-status-success motion-reduce:animate-none" />
                          <span className="truncate">Active AI Receptionist • Instant Sync</span>
                        </CardDescription>
                      </div>
                    </div>
                    <Badge variant="outline" className="caption-5 bg-background tabular-nums">
                      {channelMeta.latencyLabel}
                    </Badge>
                  </CardHeader>

                  <CardContent className="flex min-h-0 flex-1 flex-col p-0 pt-3">
                    <div className="relative h-[360px] shrink-0 overflow-hidden sm:h-[400px]">
                      <MessageScrollerProvider autoScroll>
                        <MessageScroller className="h-full">
                          <MessageScrollerViewport className="pr-1">
                            <MessageScrollerContent className="gap-3 py-2">
                              {messages.map((msg) => {
                                if (msg.sender === 'customer') {
                                  return (
                                    <MessageScrollerItem
                                      key={msg.id}
                                      messageId={msg.id}
                                      scrollAnchor
                                    >
                                      <Message align="end">
                                        <MessageAvatar>
                                          <Avatar size="sm">
                                            <AvatarFallback className="caption-3">
                                              JD
                                            </AvatarFallback>
                                          </Avatar>
                                        </MessageAvatar>
                                        <MessageContent>
                                          <Bubble variant="default" align="end">
                                            <BubbleContent className="text-xs leading-relaxed sm:text-sm">
                                              {msg.text}
                                            </BubbleContent>
                                          </Bubble>
                                          {msg.meta && (
                                            <MessageFooter className="caption-5">
                                              {msg.meta}
                                            </MessageFooter>
                                          )}
                                        </MessageContent>
                                      </Message>
                                    </MessageScrollerItem>
                                  );
                                }

                                if (msg.sender === 'ai') {
                                  return (
                                    <MessageScrollerItem key={msg.id} messageId={msg.id}>
                                      <Message align="start">
                                        <MessageAvatar>
                                          <Avatar size="sm">
                                            <AvatarFallback className="bg-brand-orange text-white">
                                              <BrandMark className="size-4" tone="on-orange" />
                                            </AvatarFallback>
                                          </Avatar>
                                        </MessageAvatar>
                                        <MessageContent>
                                          <Bubble variant="outline" align="start">
                                            <BubbleContent className="text-xs leading-relaxed sm:text-sm">
                                              {renderHighlightedText(
                                                msg.text ?? '',
                                                msg.highlights
                                              )}
                                            </BubbleContent>
                                          </Bubble>
                                          {msg.meta && (
                                            <MessageFooter className="caption-5">
                                              {msg.meta}
                                            </MessageFooter>
                                          )}
                                        </MessageContent>
                                      </Message>
                                    </MessageScrollerItem>
                                  );
                                }

                                if (msg.sender === 'card' && msg.card) {
                                  return (
                                    <MessageScrollerItem key={msg.id} messageId={msg.id}>
                                      <Message align="start">
                                        <MessageAvatar>
                                          <Avatar size="sm">
                                            <AvatarFallback className="bg-status-success text-white">
                                              <CheckCircle2 className="size-3.5" />
                                            </AvatarFallback>
                                          </Avatar>
                                        </MessageAvatar>
                                        <MessageContent>
                                          <Card size="sm" className="w-full max-w-full p-3.5 sm:max-w-[95%]">
                                            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b p-0 pb-2">
                                              <span className="flex min-w-0 items-center gap-1 font-display text-xs font-semibold text-foreground">
                                                <CheckCircle2 className="size-4 shrink-0 text-status-success" />
                                                <span className="truncate">{msg.meta}</span>
                                              </span>
                                              <Badge
                                                variant={isSlotCommitted ? 'success' : 'warning'}
                                                className="caption-3 shrink-0 whitespace-nowrap uppercase"
                                              >
                                                {isSlotCommitted
                                                  ? 'Booked + Reminded'
                                                  : 'Ready to Commit'}
                                              </Badge>
                                            </CardHeader>
                                            <CardContent className="grid grid-cols-1 gap-2 p-0 py-2.5 text-xs sm:grid-cols-2">
                                              <div className="rounded-xl bg-muted p-2">
                                                <div className="caption-5 text-muted-foreground uppercase">
                                                  Consultation
                                                </div>
                                                <div className="truncate font-semibold text-foreground">
                                                  {bookingDetails.service}
                                                </div>
                                              </div>
                                              <div className="rounded-xl bg-muted p-2">
                                                <div className="caption-5 text-muted-foreground uppercase">
                                                  Specialist
                                                </div>
                                                <div className="font-semibold text-foreground">
                                                  {bookingDetails.practitioner}
                                                </div>
                                              </div>
                                              <div className="rounded-xl bg-muted p-2">
                                                <div className="caption-5 text-muted-foreground uppercase">
                                                  Meeting Slot
                                                </div>
                                                <div className="font-semibold text-foreground tabular-nums">
                                                  Thu • {selectedSlotTime}
                                                </div>
                                              </div>
                                              <div className="rounded-xl bg-muted p-2">
                                                <div className="caption-5 text-muted-foreground uppercase">
                                                  Auto Reminders
                                                </div>
                                                <div className="truncate font-semibold text-status-success">
                                                  WhatsApp + Email
                                                </div>
                                              </div>
                                            </CardContent>
                                            <CardFooter className="gap-2 p-0">
                                              <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={onOpenBookingModal}
                                                className="flex-1 rounded-full"
                                              >
                                                Review details
                                              </Button>
                                              <Button
                                                type="button"
                                                size="sm"
                                                onClick={() => void handleConfirmSlotWithSync()}
                                                disabled={isSlotCommitted}
                                                className={cn(
                                                  'flex-1 rounded-full',
                                                  isSlotCommitted &&
                                                    'bg-status-success text-white opacity-100'
                                                )}
                                              >
                                                {isSlotCommitted
                                                  ? 'Booked & Reminded ✓'
                                                  : 'Confirm & book slot'}
                                              </Button>
                                            </CardFooter>
                                          </Card>
                                        </MessageContent>
                                      </Message>
                                    </MessageScrollerItem>
                                  );
                                }

                                return null;
                              })}
                            </MessageScrollerContent>
                          </MessageScrollerViewport>
                          <MessageScrollerButton />
                        </MessageScroller>
                      </MessageScrollerProvider>
                    </div>

                    <Separator className="my-3" />

                    {liveReplyNote && (
                      <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-brand/25 bg-brand/5 px-3 py-2 text-[11px] text-foreground">
                        <span className="line-clamp-2">
                          <strong className="text-brand">Live Engine:</strong> {liveReplyNote}
                        </span>
                        <button
                          type="button"
                          onClick={() => setLiveReplyNote(null)}
                          className="shrink-0 text-[10px] text-muted-foreground hover:text-foreground"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    <form onSubmit={(e) => void handleSimulatorSend(e)}>
                      <InputGroup className="h-10 rounded-full bg-background pr-1">
                        <InputGroupInput
                          ref={simInputRef}
                          type="text"
                          value={simInput}
                          onChange={(e) => onSimInputChange(e.target.value)}
                          placeholder="Try typing: 'Book Friday consultation' or 'Can I reschedule?'"
                          className="pl-4 text-xs sm:text-sm"
                        />
                        <InputGroupAddon align="inline-end">
                          <InputGroupButton
                            type="submit"
                            variant="default"
                            size="icon-sm"
                            aria-label="Send message to AI receptionist"
                            className="rounded-full"
                          >
                            <Send />
                          </InputGroupButton>
                        </InputGroupAddon>
                      </InputGroup>
                    </form>

                    {currentChannel === 'voice' && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background/80 px-3 py-2 text-xs">
                        <PhoneCall className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                        <input
                          type="tel"
                          value={callbackPhone}
                          onChange={(e) => setCallbackPhone(e.target.value)}
                          placeholder="Enter phone for live AI callback (+1...)"
                          className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          disabled={callingBack}
                          onClick={() => void handleLiveCallbackTest()}
                        >
                          {callingBack ? 'Calling...' : 'Call Me Live'}
                        </Button>
                        {callbackStatus && (
                          <span className="w-full font-mono text-[10px] text-brand">
                            {callbackStatus}
                          </span>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* RIGHT VIEWPORT: Live Calendar Lock & Reminder Dispatch */}
                <Card className="flex min-h-[500px] flex-col gap-0 bg-muted p-4 sm:p-5 lg:col-span-5">
                  <CardHeader className="flex flex-row items-center justify-between border-b p-0 pb-3">
                    <div className="flex items-center gap-2">
                      <ArrowLeftRight className="size-4 text-brand-orange" />
                      <CardTitle className="font-display text-sm font-bold">
                        Live Calendar &amp; Reminder Sync
                      </CardTitle>
                    </div>
                    <Badge variant="outline" className="caption-5 bg-background tabular-nums">
                      <span className="size-1.5 rounded-full bg-status-success" />
                      <span>24ms</span>
                    </Badge>
                  </CardHeader>

                  <CardContent className="flex flex-1 flex-col gap-3 p-0 pt-3">
                    <div className="flex items-center justify-between gap-2 rounded-xl border bg-background p-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-badge-voice-bg text-xs font-semibold text-brand-orange">
                          MB
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-foreground">
                            Mindbody / Google Cal API
                          </div>
                          <div className="caption-5 truncate text-muted-foreground">
                            Two way zero shadow calendar lock
                          </div>
                        </div>
                      </div>
                      <Badge variant="success" className="caption-3">
                        {isSlotCommitted ? 'LOCKED (24ms)' : 'SYNC READY'}
                      </Badge>
                    </div>

                    <div className="caption-5 flex items-center justify-between text-muted-foreground uppercase">
                      <span>Thursday, Oct 24</span>
                      <div className="flex items-center gap-2">
                        <span>Room #3</span>
                        {isSlotCommitted && (
                          <Button
                            type="button"
                            variant="link"
                            size="xs"
                            onClick={onResetSlot}
                            className="caption-5 h-auto p-0 lowercase"
                          >
                            reset
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="caption-5 w-14 shrink-0 text-muted-foreground tabular-nums">
                          1:00 PM
                        </span>
                        <div className="flex flex-1 items-center justify-between rounded-xl border bg-background p-2 text-muted-foreground">
                          <span>Sarah J. • Consultation</span>
                          <span className="caption-5">Completed</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pl-16">
                        <div className="caption-5 flex w-full items-center gap-1.5 rounded-lg border border-dashed border-status-warning/40 bg-badge-voice-bg/60 px-2.5 py-1 text-badge-voice-text">
                          <Sparkles className="size-3.5 shrink-0 text-status-warning" />
                          <span>Auto Buffer: 15 minute Turnover</span>
                        </div>
                      </div>

                      {(['2:30 PM', '4:15 PM'] as const).map((slotTime) => {
                        const isSelected = selectedSlotTime === slotTime;
                        return (
                          <div key={slotTime} className="flex items-center gap-2">
                            <span
                              className={cn(
                                'caption-5 w-14 shrink-0 tabular-nums',
                                isSelected ? 'font-semibold text-brand' : 'text-muted-foreground'
                              )}
                            >
                              {slotTime}
                            </span>
                            {isSelected ? (
                              <div className="min-w-0 flex-1 rounded-xl border-2 border-brand bg-background p-2.5 shadow-xs transition-[color,background-color,border-color] duration-150 ease-out">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="min-w-0 truncate text-xs font-semibold text-foreground">
                                    {bookingDetails.service}
                                  </span>
                                  <Badge
                                    variant={isSlotCommitted ? 'success' : 'default'}
                                    className="caption-3 shrink-0 whitespace-nowrap"
                                  >
                                    {isSlotCommitted ? 'COMMITTED' : 'AI LOCKED'}
                                  </Badge>
                                </div>
                                <div className="caption-5 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground">
                                  <span className="truncate">Client: {bookingDetails.clientName}</span>
                                  <span aria-hidden="true">•</span>
                                  <span className="truncate">{channelMeta.sourceLabel}</span>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onSelectSlotTime(slotTime)}
                                disabled={isSlotCommitted}
                                className={cn(
                                  'flex flex-1 items-center justify-between rounded-xl border border-dashed bg-background p-2 text-left text-muted-foreground transition-colors',
                                  isSlotCommitted
                                    ? 'cursor-default opacity-60'
                                    : 'cursor-pointer hover:border-brand'
                                )}
                              >
                                <span>Available Open Slot</span>
                                <span className="caption-4 text-brand">
                                  {slotTime === '2:30 PM'
                                    ? 'Switch to 2:30 PM'
                                    : 'Suggested by AI'}
                                </span>
                              </button>
                            )}
                          </div>
                        );
                      })}

                      <div
                        className={cn(
                          'mt-1 rounded-xl border p-2.5 transition-colors',
                          isSlotCommitted
                            ? 'border-channel-whatsapp/30 bg-badge-whatsapp-bg/80'
                            : 'bg-background'
                        )}
                      >
                        <div className="caption-3 mb-1.5 flex items-center justify-between uppercase">
                          <span className="flex items-center gap-1 text-foreground">
                            <BellRing className="size-3.5 text-brand-orange" />
                            <span>Reminder Dispatch</span>
                          </span>
                          <span
                            className={
                              isSlotCommitted ? 'text-status-success' : 'text-muted-foreground'
                            }
                          >
                            {isSlotCommitted ? 'DELIVERED ✓' : 'ARMED'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                          <div className="flex min-w-0 items-center gap-1.5 rounded-lg border bg-muted px-2 py-1.5">
                            <MessageSquareText className="size-3.5 shrink-0 text-channel-whatsapp" />
                            <div className="min-w-0">
                              <div className="font-semibold leading-none text-foreground">
                                WhatsApp
                              </div>
                              <div className="caption-5 mt-0.5 truncate text-muted-foreground">
                                {bookingDetails.sendWhatsAppReminder
                                  ? isSlotCommitted
                                    ? `Sent to ${bookingDetails.clientPhone}`
                                    : bookingDetails.clientPhone
                                  : 'Disabled'}
                              </div>
                            </div>
                          </div>
                          <div className="flex min-w-0 items-center gap-1.5 rounded-lg border bg-muted px-2 py-1.5">
                            <Mail className="size-3.5 shrink-0 text-brand" />
                            <div className="min-w-0">
                              <div className="font-semibold leading-none text-foreground">Email</div>
                              <div className="caption-5 mt-0.5 truncate text-muted-foreground">
                                {bookingDetails.sendEmailReminder
                                  ? isSlotCommitted
                                    ? `Sent to ${bookingDetails.clientEmail}`
                                    : bookingDetails.clientEmail
                                  : 'Disabled'}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <Separator />

                    <div>
                      <div className="caption-5 mb-1.5 flex items-center justify-between tracking-wider text-muted-foreground uppercase">
                        <span>Realtime Event Stream</span>
                        <span className="flex items-center gap-1 font-semibold text-status-success">
                          <span className="size-1.5 animate-ping rounded-full bg-status-success motion-reduce:animate-none" />
                          Live
                        </span>
                      </div>
                      <div className="caption-5 max-h-[96px] overflow-y-auto overscroll-contain rounded-xl border bg-background p-2.5 tabular-nums">
                        <div className="flex flex-col gap-1.5">
                          {events.map((ev) => (
                            <div
                              key={ev.id}
                              className={cn(
                                'flex min-w-0 items-start justify-between gap-2',
                                ev.tone === 'success'
                                  ? 'font-medium text-status-success'
                                  : ev.tone === 'secondary'
                                    ? 'font-medium text-brand'
                                    : 'text-muted-foreground'
                              )}
                            >
                              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                                [{ev.timestamp}] {ev.code}
                              </span>
                              <span className="shrink-0 whitespace-nowrap">{ev.status}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="rc-marquee-wrap w-full overflow-hidden pt-12 pb-2">
          <Marquee pauseOnHover className="p-0 [--duration:28s] [--gap:2.5rem]">
            {TRUST_LOGOS.map((logo) => (
              <div
                key={logo.name}
                className="flex shrink-0 flex-col items-center px-4 opacity-75 transition-opacity hover:opacity-100 sm:px-6"
              >
                <span className="whitespace-nowrap font-display text-xs font-semibold tracking-[0.16em] text-muted-foreground sm:text-sm">
                  {logo.name}
                </span>
                <span className="caption-5 whitespace-nowrap tracking-widest text-muted-foreground/80 uppercase">
                  {logo.sub}
                </span>
              </div>
            ))}
          </Marquee>
        </div>
      </div>
    </section>
  );
}
