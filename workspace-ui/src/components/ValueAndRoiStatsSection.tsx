import { useRef } from 'react';
import { useInView } from 'motion/react';
import { CalendarCheck2, Globe2, PhoneForwarded, Zap } from 'lucide-react';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { Separator } from '@/components/ui/separator';

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const VALUE_PILLARS = [
  {
    icon: CalendarCheck2,
    title: 'Capture more revenue',
    desc: 'Answer every call, WhatsApp message, and Instagram DM around the clock so no high value booking ever hits voicemail.',
  },
  {
    icon: PhoneForwarded,
    title: 'Route inquiries with context',
    desc: 'Qualify service needs and transfer complex requests to front desk staff with the full transcript attached.',
  },
  {
    icon: Globe2,
    title: 'Talk naturally in 10+ languages',
    desc: 'Hold natural two way voice and chat conversations in English, Spanish, French, and more without scripted menus.',
  },
  {
    icon: Zap,
    title: 'Set up in minutes',
    desc: 'Connect Google Calendar, Mindbody, Jane, or Acuity and go live across all five channels without custom code.',
  },
];

const ROI_STATS = [
  {
    numericValue: 97,
    prefix: '',
    suffix: '%',
    decimals: 0,
    fallback: '97%',
    label: 'of inbound calls and messages resolved or booked without front desk hold times',
    cta: 'See live simulator',
    href: '#simulator',
  },
  {
    numericValue: 24,
    prefix: '',
    suffix: 'ms',
    decimals: 0,
    fallback: '24ms',
    label: 'atomic calendar locking speed across Phone, WhatsApp, Instagram, and Web',
    cta: 'Explore integrations',
    href: '#integrations',
  },
  {
    numericValue: 18.6,
    prefix: '+$',
    suffix: 'k',
    decimals: 1,
    fallback: '+$18.6k',
    label: 'modeled monthly recaptured booking revenue for active multi channel clinics',
    cta: 'Calculate your ROI',
    href: '#roi-calculator',
  },
];

export function ValueAndRoiStatsSection() {
  const statsRef = useRef<HTMLDivElement | null>(null);
  const statsInView = useInView(statsRef, { once: true, amount: 0.35 });
  return (
    <section id="capabilities" className="w-full scroll-mt-20 bg-background py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <h2 className="heading-2 text-foreground">
            Answer calls and messages 24/7 with AI
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-8 pb-20 sm:grid-cols-2 lg:grid-cols-4">
          {VALUE_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex flex-col items-start rounded-2xl border border-border/60 bg-card/60 p-5 shadow-2xs"
              >
                <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-badge-voice-bg text-brand-orange">
                  <Icon className="size-5" />
                </div>
                <h3 className="heading-6 mb-2 text-foreground">
                  {item.title}
                </h3>
                <p className="body-6 text-muted-foreground">{item.desc}</p>
              </div>
            );
          })}
        </div>

        <Separator />

        <div className="pt-20">
          <div className="mx-auto mb-14 max-w-2xl text-center">
            <h2 className="heading-2 text-foreground">
              The ROI of OmniVoice.chat AI Receptionist
            </h2>
          </div>

          <div ref={statsRef} className="grid grid-cols-1 gap-10 text-center md:grid-cols-3">
            {ROI_STATS.map((stat) => (
              <div
                key={stat.fallback}
                className="flex flex-col items-center px-4"
              >
                <div className="font-display text-5xl font-bold leading-none tracking-tight text-brand-orange tabular-nums sm:text-6xl lg:text-7xl">
                  <AnimatedNumber
                    value={statsInView ? stat.numericValue : 0}
                    prefix={stat.prefix}
                    suffix={stat.suffix}
                    format={{
                      minimumFractionDigits: stat.decimals,
                      maximumFractionDigits: stat.decimals,
                    }}
                  />
                </div>
                <p className="body-6 mt-4 max-w-xs text-muted-foreground sm:text-base">
                  {stat.label}
                </p>
                <a
                  href={stat.href}
                  className="body-4 mt-4 text-brand underline underline-offset-4 transition-colors hover:text-brand-hover"
                >
                  {stat.cta}
                </a>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
