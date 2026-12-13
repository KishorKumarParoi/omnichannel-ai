import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Globe2, PhoneForwarded, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const BUBBLE_INTEGRATIONS = [
  { label: 'Google Cal', tone: 'text-badge-messenger-text bg-badge-messenger-bg' },
  { label: 'WhatsApp', tone: 'text-badge-whatsapp-text bg-badge-whatsapp-bg' },
  { label: 'Mindbody', tone: 'text-badge-voice-text bg-badge-voice-bg' },
  { label: 'Jane App', tone: 'text-badge-web-text bg-badge-web-bg' },
  { label: 'Cloud Voice', tone: 'text-badge-instagram-text bg-badge-instagram-bg' },
  { label: 'Acuity', tone: 'text-foreground bg-secondary' },
];

const LANGUAGES = [
  {
    lang: 'English',
    greeting: 'Hi! Sarah has 2:30 PM and 4:15 PM open this Thursday. Which works best?',
  },
  {
    lang: 'Español',
    greeting: '¡Hola! Sarah tiene disponibilidad este jueves a las 2:30 PM o 4:15 PM. ¿Cuál prefieres?',
  },
  {
    lang: 'Français',
    greeting: 'Bonjour ! Sarah est disponible ce jeudi à 14h30 ou 16h15. Quel créneau souhaitez-vous ?',
  },
];

export function CapabilitiesBentoSection() {
  const [langIdx, setLangIdx] = useState(0);

  return (
    <section className="w-full bg-background py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <h2 className="heading-2 text-foreground">
            Answer like your best front desk
          </h2>
          <p className="body-2 mt-3 text-muted-foreground">
            Every capability works identically across Voice, WhatsApp, Instagram, Messenger, and Web
            Chat.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Card 1 */}
          <div
            className="rc-pastel-cream-peach flex flex-col justify-between rounded-3xl border border-[#EFE2D9] p-6 sm:p-8"
          >
            <div>
              <h3 className="heading-5 text-foreground">
                Know your business inside out
              </h3>
              <p className="body-6 mt-2 text-muted-foreground">
                Train OmniVoice.chat on your exact treatments, consultation durations, practitioner
                rules, and branch policies.
              </p>
            </div>

            <Card className="mt-6 rounded-2xl p-4">
              <CardContent className="p-0">
                <div className="caption-5 flex items-center justify-between border-b pb-2 text-muted-foreground uppercase">
                  <span>Knowledge Hub • Services</span>
                  <Badge variant="success" className="caption-4">
                    SYNCED
                  </Badge>
                </div>
                <div className="mt-1 divide-y text-xs">
                  <div className="flex items-center justify-between py-2">
                    <span className="font-semibold text-foreground">
                      Consultation &amp; Deep Tissue
                    </span>
                    <span className="font-mono text-muted-foreground tabular-nums">60m • $145</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="font-semibold text-foreground">New Patient Intake Exam</span>
                    <span className="font-mono text-muted-foreground tabular-nums">30m • $85</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="font-semibold text-foreground">Turnover Buffer (Room #3)</span>
                    <span className="font-mono font-semibold text-brand-orange tabular-nums">
                      15m auto
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Card 2 */}
          <div
            className="rc-pastel-cream-peach flex flex-col justify-between rounded-3xl border border-[#EFE2D9] p-6 sm:p-8"
          >
            <div>
              <h3 className="heading-5 text-foreground">
                Route inquiries with full context
              </h3>
              <p className="body-6 mt-2 text-muted-foreground">
                Escalate clinical or VIP requests smoothly to your front desk with the full
                conversation summary attached.
              </p>
            </div>

            <Card className="mt-6 rounded-2xl p-4">
              <CardContent className="flex flex-col gap-3 p-0">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand">
                    <PhoneForwarded className="size-4" />
                    Warm Handoff to Front Desk
                  </span>
                  <Badge variant="warning" className="caption-3 gap-1.5">
                    <span className="size-1.5 animate-pulse rounded-full bg-brand-orange motion-reduce:animate-none" />
                    EXT 104
                  </Badge>
                </div>
                <p className="rounded-xl border bg-muted p-3 text-xs text-muted-foreground">
                  “Caller asking about post operation recovery protocol before scheduling Thursday
                  2:30 PM slot with Sarah.”
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Card 3 */}
          <div
            className="rc-pastel-cream-peach flex flex-col justify-between rounded-3xl border border-[#EFE2D9] p-6 sm:p-8"
          >
            <div>
              <h3 className="heading-5 text-foreground">
                Take action and resolve simple bookings
              </h3>
              <p className="body-6 mt-2 text-muted-foreground">
                Connect directly to your calendar, EHR, and messaging stack so every booking finishes
                automatically without staff intervention.
              </p>
            </div>

            <Card className="mt-6 rounded-2xl p-5">
              <CardContent className="flex flex-col gap-4 p-0">
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {BUBBLE_INTEGRATIONS.map((b, idx) => (
                    <motion.span
                      key={b.label}
                      whileHover={{ y: -3, scale: 1.04 }}
                      transition={{ duration: 0.25, ease: EASE_CURVE }}
                      className={cn(
                        'rounded-full border border-black/5 px-3.5 py-2 text-xs font-semibold shadow-2xs',
                        b.tone
                      )}
                      style={{ transitionDelay: `${idx * 15}ms` }}
                    >
                      {b.label}
                    </motion.span>
                  ))}
                </div>
                <Separator />
                <div className="caption-5 flex items-center justify-center gap-1.5 text-muted-foreground">
                  <Sparkles className="size-3.5 text-brand-orange" />
                  <span>Two way read/write webhooks • Zero shadow calendars</span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Card 4 */}
          <div
            className="rc-pastel-cream-peach flex flex-col justify-between rounded-3xl border border-[#EFE2D9] p-6 sm:p-8"
          >
            <div>
              <h3 className="heading-5 text-foreground">
                Speak the language of your clients
              </h3>
              <p className="body-6 mt-2 text-muted-foreground">
                Detect client language automatically across voice and chat, and reply fluently in 10+
                languages.
              </p>
            </div>

            <Card className="mt-6 rounded-2xl p-4">
              <CardContent className="flex flex-col gap-3 p-0">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Globe2 className="size-4 text-brand-orange" />
                    Live Language Switcher
                  </span>
                  <ToggleGroup
                    value={[LANGUAGES[langIdx].lang]}
                    onValueChange={(vals) => {
                      const next = vals[0];
                      const foundIdx = LANGUAGES.findIndex((l) => l.lang === next);
                      if (foundIdx >= 0) setLangIdx(foundIdx);
                    }}
                    spacing={1}
                  >
                    {LANGUAGES.map((l) => (
                      <ToggleGroupItem
                        key={l.lang}
                        value={l.lang}
                        size="sm"
                        className="h-7 rounded-full px-2.5 text-xs font-semibold aria-pressed:bg-brand aria-pressed:text-white"
                      >
                        {l.lang}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
                <div className="flex min-h-[52px] items-center">
                  <AnimatePresence mode="wait">
                    <motion.p
                      key={LANGUAGES[langIdx].lang}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.25, ease: EASE_CURVE }}
                      className="text-xs leading-relaxed text-foreground sm:text-sm"
                    >
                      “{LANGUAGES[langIdx].greeting}”
                    </motion.p>
                  </AnimatePresence>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </section>
  );
}
