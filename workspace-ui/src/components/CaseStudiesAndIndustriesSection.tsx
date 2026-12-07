import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface CaseStudiesAndIndustriesSectionProps {
  onOpenOnboarding: (title: string) => void;
  onTriggerDemo: () => void;
}

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const CASE_STUDIES = [
  {
    id: 'apex',
    logo: 'APEX MEDSPA',
    quoteLead:
      '“Before OmniVoice.chat, after-hours Instagram DMs and missed phone calls sat unanswered until 9 AM.',
    quoteHighlight:
      'Now 97% of inquiries turn into confirmed bookings with automatic WhatsApp reminders.”',
    author: 'Elena Vance • Clinic Director, Apex MedSpa',
    metric: '+42% after-hours bookings',
    products: ['OmniVoice AI', 'WhatsApp Reminders', 'Mindbody Sync'],
  },
  {
    id: 'rivera',
    logo: 'RIVERA WELLNESS',
    quoteLead:
      '“Our front desk used to juggle three phones and two chat tabs during peak lunch rushes.',
    quoteHighlight:
      'OmniVoice.chat handles every channel simultaneously and escalates only true clinical questions.”',
    author: 'Dr. Marcus Rivera • Founder, Rivera Wellness',
    metric: '19 hrs/wk front desk reclaimed',
    products: ['Voice Receptionist', 'Jane App Sync', 'Warm Escalation'],
  },
  {
    id: 'harbor',
    logo: 'HARBOR DENTAL',
    quoteLead:
      '“Double bookings disappeared the day we enabled the 24ms atomic calendar lock.',
    quoteHighlight:
      'Patients love getting an immediate WhatsApp and email invite before hanging up.”',
    author: 'Claire Bennett • Operations Lead, Harbor Dental',
    metric: '0% double-booking rate',
    products: ['Telephony SIP', 'Google Cal Sync', 'Email Invites'],
  },
  {
    id: 'summit',
    logo: 'SUMMIT PT',
    quoteLead:
      '“Every cancellation used to leave an empty slot on our therapists’ afternoon calendar.',
    quoteHighlight:
      'OmniVoice.chat fills rescheduled openings automatically across SMS, Messenger, and Web Chat.”',
    author: 'Jordan Park • Managing Partner, Summit PT',
    metric: '+$18,600 monthly lift',
    products: ['Web Concierge', 'Messenger Agent', 'Auto Reminders'],
  },
];

const INDUSTRY_SHOWCASE = [
  {
    key: 'MedSpa & Aesthetics',
    headline: 'Turn late night Instagram DMs and calls into paid consultations',
    pills: [
      'Lock treatment rooms in 24ms',
      'Enforce 15 minute turnover buffers',
      'Send WhatsApp prep reminders',
    ],
  },
  {
    key: 'Healthcare & Clinics',
    headline: 'Answer patient intake calls around the clock with HIPAA guardrails',
    pills: [
      'Sync with Jane & Mindbody',
      'Route urgent symptoms to staff',
      'Bilingual patient intake',
    ],
  },
  {
    key: 'Dental Practices',
    headline: 'Keep hygiene chairs full without overloading the front desk',
    pills: [
      'Book cleanings & consultations',
      'Confirm via WhatsApp & Email',
      'Zero voicemail tag',
    ],
  },
  {
    key: 'Legal & Consulting',
    headline: 'Qualify new client inquiries and schedule paid discovery calls',
    pills: [
      'Capture case details upfront',
      'Book 15m or 45m intakes',
      'Instant Outlook 365 invites',
    ],
  },
  {
    key: 'Real Estate',
    headline: 'Schedule property tours from ad clicks and phone inquiries instantly',
    pills: [
      'Respond to Meta ads in under 1s',
      'Route by branch or agent',
      'Calendar sync for viewings',
    ],
  },
  {
    key: 'Fitness & Wellness',
    headline: 'Convert trial inquiries on WhatsApp and Web into booked sessions',
    pills: [
      'Book intro assessments anytime',
      'Reduce missed visits automatically',
      'Multiple studio branch routing',
    ],
  },
];

export function CaseStudiesAndIndustriesSection({
  onOpenOnboarding: _onOpenOnboarding,
  onTriggerDemo,
}: CaseStudiesAndIndustriesSectionProps) {
  // const [activeCaseIdx, setActiveCaseIdx] = useState(0);
  const [activeIndustryIdx, setActiveIndustryIdx] = useState(0);
  const prefersReducedMotion = useReducedMotion();

  // useEffect(() => {
  //   const timer = window.setInterval(() => {
  //     setActiveCaseIdx((prev) => (prev + 1) % CASE_STUDIES.length);
  //   }, 6500);
  //   return () => window.clearInterval(timer);
  // }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndustryIdx((prev) => (prev + 1) % INDUSTRY_SHOWCASE.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, []);

  // const activeCase = CASE_STUDIES[activeCaseIdx];
  const activeIndustry = INDUSTRY_SHOWCASE[activeIndustryIdx];

  return (
    <>
      {/* <section className="w-full bg-background py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-6 lg:px-12">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <h2 className="font-display text-3xl font-extrabold tracking-[-0.025em] leading-[1.12] text-foreground sm:text-4xl lg:text-[46px]">
              Real results from practices using OmniVoice.chat
            </h2>
          </div>

          <div className="mb-10 grid grid-cols-2 border-b lg:grid-cols-4">
            {CASE_STUDIES.map((cs, idx) => {
              const active = idx === activeCaseIdx;
              return (
                <button
                  key={cs.id}
                  type="button"
                  onClick={() => setActiveCaseIdx(idx)}
                  className={cn(
                    'relative cursor-pointer px-3 py-4 text-center font-display text-xs font-extrabold tracking-widest transition-colors sm:text-sm',
                    active
                      ? 'text-foreground'
                      : 'text-muted-foreground/60 hover:text-muted-foreground'
                  )}
                >
                  {cs.logo}
                  {active && (
                    <motion.span
                      key={`cs-bar-${activeCaseIdx}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 6.5, ease: 'linear' }}
                      className="absolute right-0 bottom-0 left-0 h-[2px] origin-left bg-foreground"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeCase.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.35, ease: EASE_CURVE }}
              className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12"
            >
              <div className="lg:col-span-5">
                <div className="rc-pastel-peach-lavender flex min-h-[260px] flex-col justify-between rounded-[24px] border border-[#EFE1E9] p-8">
                  <div className="font-mono text-xs font-bold tracking-wider text-badge-voice-text uppercase">
                    Verified Practice Outcome
                  </div>
                  <div className="my-4">
                    <div className="font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                      {activeCase.metric}
                    </div>
                    <div className="mt-2 text-sm text-muted-foreground">{activeCase.author}</div>
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    Multi-channel 24/7 booking deployment
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7">
                <blockquote className="font-display text-2xl font-bold leading-snug tracking-tight sm:text-3xl">
                  <span className="text-muted-foreground">{activeCase.quoteLead} </span>
                  <span className="text-foreground">{activeCase.quoteHighlight}</span>
                </blockquote>

                <div className="mt-6 flex items-center gap-3">
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => onOpenOnboarding(`${activeCase.logo} Case Study & Demo`)}
                    className="h-auto gap-2.5 px-0 text-sm font-bold text-brand"
                  >
                    <span>Try this practice workflow</span>
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-brand text-white">
                      <ArrowRight className="size-4" />
                    </span>
                  </Button>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-2 border-t pt-5">
                  <span className="mr-1 text-xs font-semibold text-muted-foreground">
                    Products used:
                  </span>
                  {activeCase.products.map((prod) => (
                    <Badge key={prod} variant="secondary" className="px-3 py-1 font-semibold">
                      {prod}
                    </Badge>
                  ))}
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </section> */}

      <section className="w-full bg-background py-12 lg:py-16">
        <div className="mx-auto max-w-7xl px-6 lg:px-12">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <h2 className="heading-2 text-foreground">
              See how practices like yours use OmniVoice.chat to scale
            </h2>
          </div>

          <div
            className="dark relative flex min-h-[390px] flex-col justify-between overflow-hidden rounded-3xl bg-[#16181D] p-8 text-white shadow-xl sm:p-12"
            style={{
              backgroundImage:
                'radial-gradient(circle at 88% 18%, rgba(255, 122, 0, 0.22), transparent 48%), radial-gradient(circle at 12% 85%, rgba(6, 110, 180, 0.2), transparent 52%)',
            }}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeIndustry.key}
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: 'translateY(8px)' }
                }
                animate={{ opacity: 1, transform: 'translateY(0px)' }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: 'translateY(-6px)' }
                }
                transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                className="max-w-2xl"
              >
                <span className="caption-3 tracking-widest text-brand-orange uppercase">
                  {activeIndustry.key}
                </span>
                <h3 className="heading-3 mt-2">
                  {activeIndustry.headline}
                </h3>

                <div className="mt-6 flex flex-wrap gap-2.5">
                  {activeIndustry.pills.map((pill) => (
                    <Badge
                      key={pill}
                      variant="outline"
                      className="h-auto gap-2 rounded-full border-white/20 bg-white/12 px-4 py-2 text-xs font-medium text-white backdrop-blur-md sm:text-sm"
                    >
                      <CheckCircle2 className="text-brand-orange" />
                      <span>{pill}</span>
                    </Badge>
                  ))}
                </div>

                <div className="mt-6">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={onTriggerDemo}
                    className="rounded-full bg-white px-5 font-bold text-on-surface hover:bg-white/90"
                  >
                    <span>Test in live simulator</span>
                    <ArrowRight data-icon="inline-end" className="text-brand" />
                  </Button>
                </div>
              </motion.div>
            </AnimatePresence>

            <div className="mt-10 flex items-center justify-between gap-4 border-t border-white/15 pt-5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() =>
                  setActiveIndustryIdx(
                    (prev) => (prev - 1 + INDUSTRY_SHOWCASE.length) % INDUSTRY_SHOWCASE.length
                  )
                }
                aria-label="Previous industry"
                className="rounded-full bg-white/15 text-white hover:bg-white/25 hover:text-white"
              >
                <ArrowLeft />
              </Button>

              <div className="flex items-center gap-5 overflow-x-auto py-1">
                {INDUSTRY_SHOWCASE.map((ind, idx) => {
                  const active = idx === activeIndustryIdx;
                  return (
                    <button
                      key={ind.key}
                      type="button"
                      onClick={() => setActiveIndustryIdx(idx)}
                      className={cn(
                        'relative cursor-pointer pb-2 text-xs whitespace-nowrap transition-colors sm:text-sm',
                        active ? 'font-bold text-white' : 'text-white/60 hover:text-white'
                      )}
                    >
                      {ind.key}
                      {active && (
                        <motion.span
                          key={`ind-bar-${activeIndustryIdx}`}
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 6, ease: 'linear' }}
                          className="absolute right-0 bottom-0 left-0 h-[2px] origin-left bg-white"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() =>
                  setActiveIndustryIdx((prev) => (prev + 1) % INDUSTRY_SHOWCASE.length)
                }
                aria-label="Next industry"
                className="rounded-full bg-white/15 text-white hover:bg-white/25 hover:text-white"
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
