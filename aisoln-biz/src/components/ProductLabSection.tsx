import { useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowUpRight,
  CalendarCheck,
  Camera,
  ChatCircle,
  CheckCircle,
  DeviceMobile,
  Images,
  LockSimple,
  Phone,
  PhoneOutgoing,
  Robot,
  ScanSmiley,
  ShieldCheck,
} from '@phosphor-icons/react';
import { cn } from 'cn';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageHeader,
} from '@/components/ui/message';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  OMNIVOICE_CHANNELS,
  OMNIVOICE_SPECS,
  WEDDING_SCENARIOS,
  WEDDING_SPECS,
  type OmniChannelId,
  type WeddingGuestScenario,
} from '../data/landingData';
import { RevealSection } from './MotionPrimitives';
import { OmniVoiceMark, WeddingFinderMark } from './TechLogos';

type ProductTabId = 'omnivoice' | 'wedding';
const CHANNEL_ORDER: OmniChannelId[] = ['voice', 'chat', 'sms'];
const WEDDING_ORDER: WeddingGuestScenario['id'][] = ['guest', 'family', 'photographer'];
const WAVEFORM_BARS = [16, 28, 36, 24, 14, 34, 26, 18, 32, 40, 22, 12, 8, 8, 8];

interface ProductLabSectionProps {
  onSelectProductTopic: (topic: string) => void;
}

export function ProductLabSection({ onSelectProductTopic }: ProductLabSectionProps) {
  const [activeProduct, setActiveProduct] = useState<ProductTabId>('omnivoice');
  const [activeChannel, setActiveChannel] = useState<OmniChannelId>('voice');
  const [handoffActive, setHandoffActive] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [weddingMode, setWeddingMode] = useState<WeddingGuestScenario['id']>('guest');

  const demo = OMNIVOICE_CHANNELS[activeChannel];
  const weddingDemo = WEDDING_SCENARIOS[weddingMode];

  useEffect(() => {
    if (!isReplaying) return;
    const timer = window.setTimeout(() => {
      setIsReplaying(false);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [isReplaying]);

  const handleChannelChange = (channel: OmniChannelId) => {
    setActiveChannel(channel);
    setHandoffActive(false);
    setIsReplaying(true);
  };

  const handleInterestClick = (topic: string) => {
    onSelectProductTopic(topic);
    const el = document.getElementById('contact');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <section
      id="products"
      className="w-full bg-surface-sky border-y border-border-subtle py-16 md:py-24"
    >
      <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20">
        <RevealSection>
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 md:mb-12 gap-6">
            <div>
              <div className="caption-3 uppercase tracking-[0.12em] text-brand mb-3">
                AISOLN Product Lab · In House Ventures
              </div>
              <h2 className="heading-2 text-ink-dark max-w-[680px]">
                Products we build and ship{' '}
                <span className="text-brand">inside our studio.</span>
              </h2>
            </div>

            <p className="body-3 text-text-muted max-w-md">
              Alongside client software partnerships, we build focused AI products that solve real
              everyday bottlenecks, starting with OmniVoice.chat and Wedding Photo Finder.
            </p>
          </div>

          <Tabs
            value={activeProduct}
            onValueChange={(value) => setActiveProduct(value as ProductTabId)}
            className="gap-8"
          >
            <TabsList
              aria-label="AISOLN Products"
              className="grid h-auto w-full grid-cols-1 sm:grid-cols-2 gap-4 bg-transparent p-0"
            >
              <TabsTrigger
                value="omnivoice"
                className={cn(
                  'h-auto w-full flex-col items-stretch justify-start text-left p-6 rounded-2xl border-2 whitespace-normal transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99]',
                  activeProduct === 'omnivoice'
                    ? 'bg-navy-deep border-brand text-white shadow-sm hover:text-white data-active:bg-navy-deep data-active:text-white'
                    : 'bg-surface border-border-subtle text-ink-dark hover:border-brand/50 hover:text-ink-dark',
                )}
              >
                <div className="flex items-center justify-between gap-3 mb-3 w-full">
                  <div className="flex items-center gap-3">
                    <OmniVoiceMark className="size-9" />
                    <span
                      className={cn(
                        'font-mono caption-4 uppercase tracking-wider',
                        activeProduct === 'omnivoice' ? 'text-mint' : 'text-brand',
                      )}
                    >
                      Product 01 · Launching Soon
                    </span>
                  </div>
                  <Badge
                    variant={activeProduct === 'omnivoice' ? 'secondary' : 'soft'}
                    className={cn(
                      'font-mono caption-5',
                      activeProduct === 'omnivoice' && 'bg-navy-elevated text-white',
                    )}
                  >
                    AI Receptionist
                  </Badge>
                </div>
                <div className="heading-5 mb-1">OmniVoice.chat</div>
                <p
                  className={cn(
                    'body-6 font-normal',
                    activeProduct === 'omnivoice' ? 'text-outline-variant' : 'text-text-muted',
                  )}
                >
                  24/7 AI voice, web chat, and SMS receptionist for salons, dental clinics, and
                  service businesses.
                </p>
              </TabsTrigger>

              <TabsTrigger
                value="wedding"
                className={cn(
                  'h-auto w-full flex-col items-stretch justify-start text-left p-6 rounded-2xl border-2 whitespace-normal transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99]',
                  activeProduct === 'wedding'
                    ? 'bg-navy-deep border-brand text-white shadow-sm hover:text-white data-active:bg-navy-deep data-active:text-white'
                    : 'bg-surface border-border-subtle text-ink-dark hover:border-brand/50 hover:text-ink-dark',
                )}
              >
                <div className="flex items-center justify-between gap-3 mb-3 w-full">
                  <div className="flex items-center gap-3">
                    <WeddingFinderMark className="size-9" />
                    <span
                      className={cn(
                        'font-mono caption-4 uppercase tracking-wider',
                        activeProduct === 'wedding' ? 'text-mint' : 'text-brand',
                      )}
                    >
                      Product 02 · Next in Pipeline
                    </span>
                  </div>
                  <Badge
                    variant={activeProduct === 'wedding' ? 'secondary' : 'soft'}
                    className={cn(
                      'font-mono caption-5',
                      activeProduct === 'wedding' && 'bg-navy-elevated text-white',
                    )}
                  >
                    Face Verification
                  </Badge>
                </div>
                <div className="heading-5 mb-1">Wedding Photo Finder</div>
                <p
                  className={cn(
                    'body-6 font-normal',
                    activeProduct === 'wedding' ? 'text-outline-variant' : 'text-text-muted',
                  )}
                >
                  Event gallery discovery where every guest verifies their face to instantly find
                  all their photos.
                </p>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="omnivoice">
              <div className="dark bg-navy-deep text-white border border-border-dark rounded-2xl p-4 sm:p-6 md:p-8 shadow-sm">
                <Tabs
                  value={activeChannel}
                  onValueChange={(value) => handleChannelChange(value as OmniChannelId)}
                  className="gap-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <TabsList
                      aria-label="OmniVoice communication channels"
                      className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto bg-navy-panel border border-border-dark p-1 gap-1"
                    >
                      {CHANNEL_ORDER.map((channelId) => {
                        const channel = OMNIVOICE_CHANNELS[channelId];
                        const Icon =
                          channelId === 'voice'
                            ? Phone
                            : channelId === 'chat'
                              ? ChatCircle
                              : DeviceMobile;

                        return (
                          <TabsTrigger key={channelId} value={channelId} className="button-sm">
                            <Icon weight="bold" data-icon="inline-start" />
                            <span className="hidden sm:inline">{channel.tabLabel}</span>
                            <span className="sm:hidden">{channel.shortLabel}</span>
                          </TabsTrigger>
                        );
                      })}
                    </TabsList>

                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="default"
                        onClick={() => setIsReplaying(true)}
                        className="font-mono caption-4"
                      >
                        <ArrowCounterClockwise weight="bold" data-icon="inline-start" />
                        <span>Replay turn</span>
                      </Button>

                      <Button
                        size="default"
                        nativeButton={false}
                        render={
                          <a
                            href="https://omnivoice.chat"
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        }
                      >
                        <span>Visit OmniVoice.chat</span>
                        <ArrowUpRight weight="bold" data-icon="inline-end" />
                      </Button>
                    </div>
                  </div>

                  <Separator className="bg-border-dark" />

                  <TabsContent value={activeChannel}>
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
                      <Card className="lg:col-span-7 bg-navy-panel ring-border-dark justify-between">
                        <CardHeader className="gap-0">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border-dark font-mono caption-4 text-outline-variant">
                            <span className="text-white">{demo.streamLabel}</span>
                            <span className="text-mint">{demo.streamBadge}</span>
                          </div>
                        </CardHeader>

                        <CardContent className="flex flex-col gap-4 flex-1">
                          {activeChannel === 'voice' ? (
                            <div className="py-2 flex items-center gap-1.5 h-12" aria-hidden="true">
                              {WAVEFORM_BARS.map((height, idx) => (
                                <span
                                  key={idx}
                                  style={{ height: `${height}px` }}
                                  className={cn(
                                    'w-1 rounded-full transition-all duration-300',
                                    idx < 12
                                      ? cn('bg-mint', idx % 3 === 0 && 'animate-pulse')
                                      : 'bg-outline-variant/30',
                                  )}
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="py-1 flex items-center justify-between font-mono caption-4 text-outline-variant">
                              <span>
                                {activeChannel === 'chat'
                                  ? 'Encrypted session · Business rules grounded'
                                  : 'Verified SMS route · Two way thread'}
                              </span>
                              <span className="text-mint tabular-nums">{demo.agentLatency}</span>
                            </div>
                          )}

                          <div className="flex flex-col gap-4 pt-1">
                            <Message align="start">
                              <MessageAvatar>
                                <Avatar size="sm">
                                  <AvatarFallback className="bg-navy-elevated text-white font-mono caption-5">
                                    {demo.customerInitials}
                                  </AvatarFallback>
                                </Avatar>
                              </MessageAvatar>
                              <MessageContent>
                                <MessageHeader className="font-mono caption-5 uppercase tracking-wider text-outline-variant px-0">
                                  {demo.customerTag}
                                </MessageHeader>
                                <Bubble variant="secondary" align="start">
                                  <BubbleContent className="body-6">
                                    {demo.customerMessage}
                                  </BubbleContent>
                                </Bubble>
                              </MessageContent>
                            </Message>

                            <Message align="end">
                              <MessageAvatar>
                                <Avatar size="sm">
                                  <AvatarFallback className="bg-mint text-ink-dark font-mono caption-3">
                                    OV
                                  </AvatarFallback>
                                </Avatar>
                              </MessageAvatar>
                              <MessageContent>
                                <MessageHeader className="font-mono caption-5 font-semibold uppercase tracking-wider text-brand-soft justify-end gap-3 px-0">
                                  <span className="inline-flex items-center gap-1">
                                    <Robot weight="bold" className="size-3.5" />
                                    {demo.agentBadge}
                                  </span>
                                  <span className="tabular-nums">{demo.agentLatency}</span>
                                </MessageHeader>
                                <Bubble variant="default" align="end">
                                  <BubbleContent className="body-5 shadow-xs">
                                    {isReplaying ? (
                                      <span className="shimmer">
                                        Checking open calendar slots and drafting reply...
                                      </span>
                                    ) : (
                                      demo.agentMessage
                                    )}
                                  </BubbleContent>
                                </Bubble>
                              </MessageContent>
                            </Message>

                            {handoffActive && (
                              <Alert className="bg-navy-deep border-mint/50 text-white">
                                <PhoneOutgoing weight="bold" className="text-mint" />
                                <AlertTitle className="font-mono caption-5 font-semibold text-mint uppercase tracking-wide">
                                  Staff Handoff Preview
                                </AlertTitle>
                                <AlertDescription className="body-6 text-outline-variant">
                                  {demo.handoffMessage}
                                </AlertDescription>
                              </Alert>
                            )}
                          </div>
                        </CardContent>

                        <CardFooter className="flex-col items-stretch gap-4">
                          <Separator className="bg-border-dark" />
                          <div className="flex flex-wrap items-center justify-between gap-3 font-mono caption-4">
                            <div className="flex flex-wrap items-center gap-3 text-outline-variant">
                              <span>
                                Intent:{' '}
                                <strong className="text-white font-medium">{demo.intent}</strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Mode: <strong className="text-mint font-medium">{demo.mode}</strong>
                              </span>
                            </div>

                            <Button
                              type="button"
                              variant={handoffActive ? 'secondary' : 'outline'}
                              size="default"
                              onClick={() => setHandoffActive((prev) => !prev)}
                              className={cn(
                                'font-mono caption-4',
                                handoffActive &&
                                  'bg-mint text-ink-dark border-mint hover:bg-mint/90 font-semibold',
                              )}
                            >
                              <PhoneOutgoing weight="bold" data-icon="inline-start" />
                              <span>
                                {handoffActive ? 'Handoff active' : 'Simulate staff handoff'}
                              </span>
                            </Button>
                          </div>
                        </CardFooter>
                      </Card>

                      <div className="lg:col-span-5 flex flex-col justify-between gap-6">
                        <Card className="bg-navy-panel ring-border-dark gap-4">
                          <CardHeader className="gap-0">
                            <div className="flex items-center justify-between pb-3 border-b border-border-dark font-mono caption-4 text-outline-variant">
                              <span className="inline-flex items-center gap-1.5">
                                <CalendarCheck weight="bold" className="size-4 text-mint" />
                                Calendar Sync
                              </span>
                              <span className="text-mint">{demo.syncProvider}</span>
                            </div>
                          </CardHeader>
                          <CardContent className="flex flex-col gap-3">
                            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-navy-elevated caption-4">
                              <span className="text-outline-variant font-mono tabular-nums">
                                {demo.releasedLabel}
                              </span>
                              <span className="text-amber font-medium">{demo.releasedDetail}</span>
                            </div>
                            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-mint text-ink-dark caption-3">
                              <span className="font-mono tabular-nums">{demo.reservedLabel}</span>
                              <span className="inline-flex items-center gap-1">
                                <LockSimple weight="bold" className="size-3.5" />
                                {demo.reservedDetail}
                              </span>
                            </div>
                          </CardContent>
                        </Card>

                        <Card className="bg-navy-panel ring-border-dark flex-1 justify-between">
                          <CardContent className="flex flex-col gap-4">
                            <div className="caption-3 text-outline-variant uppercase tracking-[0.1em]">
                              Built for SME Front Desks
                            </div>
                            <ul className="flex flex-col gap-3 body-6 text-white">
                              {OMNIVOICE_SPECS.map((spec) => (
                                <li key={spec.title} className="flex items-start gap-2.5">
                                  <CheckCircle
                                    weight="fill"
                                    className="size-4 text-mint shrink-0 mt-0.5"
                                  />
                                  <span>
                                    <strong className="font-semibold text-white">
                                      {spec.title}:
                                    </strong>{' '}
                                    <span className="text-outline-variant">{spec.detail}</span>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </CardContent>
                          <CardFooter>
                            <Button
                              type="button"
                              size="default"
                              onClick={() => handleInterestClick('OmniVoice.chat Early Access')}
                              className="w-full"
                            >
                              Join OmniVoice early access
                            </Button>
                          </CardFooter>
                        </Card>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
            </TabsContent>

            <TabsContent value="wedding">
              <div className="dark bg-navy-deep text-white border border-border-dark rounded-2xl p-4 sm:p-6 md:p-8 shadow-sm">
                <Tabs
                  value={weddingMode}
                  onValueChange={(value) => setWeddingMode(value as WeddingGuestScenario['id'])}
                  className="gap-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <TabsList
                      aria-label="Wedding photo search views"
                      className="flex-wrap h-auto bg-navy-panel border border-border-dark p-1 gap-1"
                    >
                      {WEDDING_ORDER.map((modeId) => (
                        <TabsTrigger key={modeId} value={modeId} className="button-sm">
                          <Camera weight="bold" data-icon="inline-start" />
                          <span>{WEDDING_SCENARIOS[modeId].label}</span>
                        </TabsTrigger>
                      ))}
                    </TabsList>

                    <div className="inline-flex items-center gap-2 font-mono caption-5 text-mint">
                      <span className="size-2 rounded-full bg-mint animate-pulse" />
                      <span>In Development · Concept Preview</span>
                    </div>
                  </div>

                  <Separator className="bg-border-dark" />

                  <TabsContent value={weddingMode}>
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
                      <Card className="lg:col-span-7 bg-navy-panel ring-border-dark justify-between">
                        <CardHeader className="gap-0">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border-dark font-mono caption-4 text-outline-variant">
                            <span className="text-white">{weddingDemo.eventTitle}</span>
                            <span className="text-mint">{weddingDemo.matchedCount}</span>
                          </div>
                        </CardHeader>

                        <CardContent className="flex flex-col gap-4 flex-1">
                          <div className="pb-4 flex items-center gap-4 border-b border-border-dark">
                            <div className="size-12 rounded-xl bg-mint text-ink-dark flex items-center justify-center shrink-0">
                              <ScanSmiley weight="bold" className="size-6" />
                            </div>
                            <div>
                              <div className="title-4 text-white">
                                {weddingDemo.participantName} ({weddingDemo.initials})
                              </div>
                              <div className="caption-2 text-outline-variant">
                                {weddingDemo.verificationStep}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {weddingDemo.highlights.map((item, idx) => {
                              const thumbTint =
                                idx === 0
                                  ? 'bg-brand/25 border-brand/40'
                                  : idx === 1
                                    ? 'bg-mint/20 border-mint/40'
                                    : 'bg-amber/20 border-amber/40';
                              return (
                                <div
                                  key={item.tag}
                                  className="rounded-xl bg-navy-elevated border border-border-dark p-4 flex flex-col gap-3"
                                >
                                  <div
                                    className={cn(
                                      'h-16 rounded-lg border flex items-center justify-center',
                                      thumbTint,
                                    )}
                                  >
                                    <Images weight="bold" className="size-6 text-white" />
                                  </div>
                                  <div>
                                    <span className="font-mono caption-5 text-mint uppercase block mb-1">
                                      {item.tag}
                                    </span>
                                    <p className="caption-2 text-white">{item.moment}</p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </CardContent>

                        <CardFooter className="flex-col items-stretch gap-4">
                          <Separator className="bg-border-dark" />
                          <div className="flex items-center gap-2.5 caption-4 font-mono text-outline-variant">
                            <ShieldCheck weight="bold" className="size-4 text-mint shrink-0" />
                            <span>{weddingDemo.privacyNote}</span>
                          </div>
                        </CardFooter>
                      </Card>

                      <Card className="lg:col-span-5 bg-navy-panel ring-border-dark justify-between">
                        <CardContent className="flex flex-col gap-4">
                          <div className="caption-3 text-outline-variant uppercase tracking-[0.1em]">
                            How Wedding Photo Finder Works
                          </div>
                          <ul className="flex flex-col gap-3 body-6 text-white">
                            {WEDDING_SPECS.map((spec) => (
                              <li key={spec.title} className="flex items-start gap-2.5">
                                <CheckCircle
                                  weight="fill"
                                  className="size-4 text-mint shrink-0 mt-0.5"
                                />
                                <span>
                                  <strong className="font-semibold text-white">
                                    {spec.title}:
                                  </strong>{' '}
                                  <span className="text-outline-variant">{spec.detail}</span>
                                </span>
                              </li>
                            ))}
                          </ul>
                        </CardContent>

                        <CardFooter>
                          <Button
                            type="button"
                            size="default"
                            onClick={() => handleInterestClick('Wedding Photo Finder Preview')}
                            className="w-full"
                          >
                            Request product preview
                          </Button>
                        </CardFooter>
                      </Card>
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
            </TabsContent>
          </Tabs>
        </RevealSection>
      </div>
    </section>
  );
}
