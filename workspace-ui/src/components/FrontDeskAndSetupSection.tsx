import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  CalendarCheck2,
  Check,
  MessageSquareText,
  Pause,
  Play,
  Sparkles,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarGroup } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface FrontDeskAndSetupSectionProps {
  onOpenWorkspace: () => void;
  onTriggerDemo: () => void;
}

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const FRONT_DESK_ROWS = [
  {
    title: 'Answers every call, DM, and web chat simultaneously',
    desc: 'Zero busy signals or voicemail queues during peak clinic hours.',
  },
  {
    title: 'Locks real slots with 24ms atomic calendar checks',
    desc: 'Direct two way sync prevents double bookings across all branches.',
  },
  {
    title: 'Dispatches instant WhatsApp and email reminders',
    desc: 'Reduces missed appointments automatically with single tap reschedule links.',
  },
  {
    title: 'Escalates edge cases to front desk staff with full context',
    desc: 'Includes complete transcript, phone number, and booking intent.',
  },
];

const SETUP_SLIDES = [
  {
    step: 1,
    title: 'Add your practice services and calendar',
    desc: 'Connect Google Calendar, Mindbody, Jane, or Acuity. OmniVoice.chat imports service durations, rooms, and buffer rules automatically.',
    highlights: [
      'Google Calendar & Outlook two way sync',
      'Mindbody, Jane App & Acuity native APIs',
      'Service durations and turnover buffers',
      'Provider availability per branch',
      'Intake & consultation pricing rules',
      'Zero shadow calendars or manual CSVs',
      'Automatic timezone normalization',
      'Live conflict protection across rooms',
    ],
  },
  {
    step: 2,
    title: 'Personalize for front desk scenarios',
    desc: 'Choose your AI voice persona, greeting tone, escalation triggers, and automated WhatsApp & email reminder templates.',
    highlights: [
      'Custom clinic voice & brand greeting',
      'WhatsApp & email reminder templates',
      '10+ supported spoken & chat languages',
      'Warm transfer rules to front desk staff',
      'Cancellation & reschedule window policies',
      'After hours & weekend routing logic',
      'HIPAA ready redaction controls',
      'Shared playbook presets per location',
    ],
  },
  {
    step: 3,
    title: 'Go live and capture every booking',
    desc: 'Activate Phone, WhatsApp, Instagram DM, Messenger, and Web Chat in one click and monitor every booked slot inside Workspace.',
    highlights: [
      'Twilio Voice SIP trunking under 1s P95',
      'WhatsApp Business Cloud API webhook',
      'Instagram story & DM instant booking',
      'Meta Messenger ad click automation',
      '<8kb embeddable Web Concierge widget',
      'Real time transcript & call log analytics',
      'Multi tenant role access for teams',
      'Instant CSAT & sentiment monitoring',
    ],
  },
];

export function FrontDeskAndSetupSection({
  onOpenWorkspace,
  onTriggerDemo,
}: FrontDeskAndSetupSectionProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [playFrontDeskAnim, setPlayFrontDeskAnim] = useState(true);
  const [frontDeskStep, setFrontDeskStep] = useState(0);
  const [playSetupAnim, setPlaySetupAnim] = useState(true);

  useEffect(() => {
    if (!playFrontDeskAnim) return;
    const timer = window.setInterval(() => {
      setFrontDeskStep((prev) => (prev + 1) % 3);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [playFrontDeskAnim]);

  useEffect(() => {
    if (!playSetupAnim) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % SETUP_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [playSetupAnim]);

  const currentSlide = SETUP_SLIDES[slideIdx];

  return (
    <>
      <section className="w-full bg-background py-16 lg:py-24">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-6 lg:grid-cols-12 lg:px-12">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.65, ease: EASE_CURVE }}
            className="lg:col-span-6"
          >
            <div className="rc-pastel-cream-peach relative overflow-hidden rounded-3xl border border-[#EFE2D9] p-6 sm:p-8">
              <div className="relative z-10 flex flex-col gap-4">
                <motion.div
                  animate={{
                    scale: frontDeskStep === 0 ? 1.02 : 1,
                    borderColor: frontDeskStep === 0 ? '#16A34A' : '#EFE2D9',
                  }}
                  transition={{ duration: 0.45, ease: EASE_CURVE }}
                  className="rounded-2xl border bg-background/95 p-4 shadow-md backdrop-blur-md"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <MessageSquareText className="size-4 text-channel-whatsapp" />
                      WhatsApp Inbound • Jane Doe
                    </span>
                    <span className="caption-3 text-status-success">
                      {frontDeskStep === 0 ? 'READING INTENT...' : 'VERIFIED'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    “Can I book a 60m consultation with Sarah this Thursday at 2:30 PM?”
                  </p>
                </motion.div>

                <motion.div
                  animate={{
                    scale: frontDeskStep === 1 ? 1.02 : 1,
                    borderColor: frontDeskStep === 1 ? '#066EB4' : '#FFD6BA',
                  }}
                  transition={{ duration: 0.45, ease: EASE_CURVE }}
                  className="ml-4 rounded-2xl border bg-background/95 p-4 shadow-lg backdrop-blur-md sm:ml-10"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <CalendarCheck2 className="size-4 text-brand" />
                      Atomic Slot Committed • #8841B
                    </span>
                    <Badge variant="success" className="caption-3">
                      24ms LOCK
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Thu, Oct 24 • 2:30 PM EST • Room #3 • 15 minute turnover buffer reserved
                  </div>
                </motion.div>

                <motion.div
                  animate={{
                    scale: frontDeskStep === 2 ? 1.02 : 1,
                    borderColor: frontDeskStep === 2 ? '#FF7A00' : '#EFE2D9',
                  }}
                  transition={{ duration: 0.45, ease: EASE_CURVE }}
                  className="mr-4 rounded-2xl border bg-background/95 p-4 shadow-md backdrop-blur-md sm:mr-8"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <BellRing className="size-4 text-brand-orange" />
                    <span>WhatsApp &amp; Email Reminders Dispatched</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Calendar invite and single tap reschedule link delivered automatically.
                  </p>
                </motion.div>
              </div>

              <div className="mt-5 flex justify-end">
                <Button
                  type="button"
                  size="xs"
                  onClick={() => setPlayFrontDeskAnim((prev) => !prev)}
                  className="button-xsm rounded-full bg-on-surface/85 px-3 text-white hover:bg-on-surface"
                >
                  {playFrontDeskAnim ? (
                    <Pause data-icon="inline-start" />
                  ) : (
                    <Play data-icon="inline-start" />
                  )}
                  <span>{playFrontDeskAnim ? 'Pause animations' : 'Play animations'}</span>
                </Button>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.65, delay: 0.08, ease: EASE_CURVE }}
            className="lg:col-span-6"
          >
            <h2 className="heading-2 mb-8 text-foreground">
              Your always on, reliable front desk
            </h2>

            <div className="divide-y border-y">
              {FRONT_DESK_ROWS.map((row) => (
                <div key={row.title} className="flex items-start gap-3.5 py-4">
                  <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-badge-voice-bg text-brand-orange">
                    <Check className="size-3.5" strokeWidth={3} />
                  </div>
                  <div>
                    <h3 className="body-1 text-foreground">{row.title}</h3>
                    <p className="body-6 mt-0.5 text-muted-foreground">{row.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={onOpenWorkspace}
                className="button-md rounded-full border-foreground px-6"
              >
                Explore Workspace OS
              </Button>
              <Button
                type="button"
                size="lg"
                onClick={onTriggerDemo}
                className="button-md rounded-full px-6"
              >
                Watch live simulator
              </Button>
            </div>
          </motion.div>
        </div>
      </section>

      <section className="w-full bg-background py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-6 lg:px-12">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <h2 className="heading-2 text-foreground">
              Set up in minutes and start answering calls
            </h2>
          </div>

          <div className="rc-pastel-peach-lavender relative rounded-3xl border border-[#EFE1E9] p-6 sm:p-10">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentSlide.step}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.35, ease: EASE_CURVE }}
              >
                <Card className="mx-auto max-w-4xl rounded-2xl border-2 border-brand-orange/70 p-6 shadow-lg sm:p-8">
                  <CardContent className="p-0">
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b pb-5">
                      <div className="flex items-center gap-3">
                        <AvatarGroup>
                          <Avatar>
                            <AvatarFallback className="bg-badge-voice-bg text-xs font-semibold text-badge-voice-text">
                              MY
                            </AvatarFallback>
                          </Avatar>
                          <Avatar>
                            <AvatarFallback className="bg-badge-messenger-bg text-xs font-semibold text-badge-messenger-text">
                              NT
                            </AvatarFallback>
                          </Avatar>
                          <Avatar>
                            <AvatarFallback className="bg-badge-instagram-bg text-xs font-semibold text-badge-instagram-text">
                              SR
                            </AvatarFallback>
                          </Avatar>
                        </AvatarGroup>
                        <div>
                          <div className="body-4 text-foreground">
                            Step {currentSlide.step} of 3: {currentSlide.title}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            OmniVoice.chat Multi Tenant Onboarding Flow
                          </div>
                        </div>
                      </div>
                      <Badge variant="warning" className="caption-3 px-3 py-1">
                        <Sparkles />
                        <span>5 MIN DEPLOY</span>
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {currentSlide.highlights.map((item, idx) => (
                        <motion.div
                          key={item}
                          initial={{ opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ duration: 0.28, delay: idx * 0.04, ease: EASE_CURVE }}
                          className="flex items-center gap-2.5 rounded-xl border bg-muted p-2.5"
                        >
                          <div className="flex size-5 shrink-0 items-center justify-center rounded-full bg-badge-voice-bg text-brand-orange">
                            <Check className="size-3" strokeWidth={3} />
                          </div>
                          <span className="text-xs font-medium text-foreground sm:text-sm">
                            {item}
                          </span>
                        </motion.div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            </AnimatePresence>

            <div className="mx-auto mt-4 flex max-w-4xl justify-end">
              <Button
                type="button"
                size="xs"
                onClick={() => setPlaySetupAnim((prev) => !prev)}
                className="button-xsm rounded-full bg-on-surface/85 px-3 text-white hover:bg-on-surface"
              >
                {playSetupAnim ? (
                  <Pause data-icon="inline-start" />
                ) : (
                  <Play data-icon="inline-start" />
                )}
                <span>{playSetupAnim ? 'Pause animations' : 'Play animations'}</span>
              </Button>
            </div>
          </div>

          <div className="mt-8 flex flex-col items-stretch justify-between gap-6 lg:flex-row lg:items-center">
            <div className="grid flex-1 grid-cols-1 gap-4 md:grid-cols-3">
              {SETUP_SLIDES.map((s, idx) => {
                const active = idx === slideIdx;
                return (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => setSlideIdx(idx)}
                    className={cn(
                      'relative cursor-pointer touch-manipulation overflow-hidden rounded-2xl border p-4 text-left transition-[transform,background-color,border-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.99] motion-reduce:active:scale-100',
                      active
                        ? 'border-foreground bg-muted shadow-xs'
                        : 'border-border/80 bg-card/80 hover:border-border hover:bg-muted/60'
                    )}
                  >
                    <div className="caption-3 mb-1 text-brand-orange uppercase">
                      Step 0{s.step}
                    </div>
                    <div className="body-4 text-foreground">{s.title}</div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.desc}</p>
                    {active && playSetupAnim && (
                      <motion.div
                        key={`prog-${slideIdx}`}
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 5.5, ease: 'linear' }}
                        className="absolute right-0 bottom-0 left-0 h-0.5 origin-left bg-brand-orange"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-2 self-end lg:self-center">
              <Button
                type="button"
                variant="outline"
                size="icon-lg"
                onClick={() =>
                  setSlideIdx((prev) => (prev - 1 + SETUP_SLIDES.length) % SETUP_SLIDES.length)
                }
                aria-label="Previous setup step"
                className="rounded-full"
              >
                <ArrowLeft />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-lg"
                onClick={() => setSlideIdx((prev) => (prev + 1) % SETUP_SLIDES.length)}
                aria-label="Next setup step"
                className="rounded-full"
              >
                <ArrowRight />
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
