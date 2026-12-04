import { Quotes } from '@phosphor-icons/react';
import { cn } from 'cn';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { PHILOSOPHY_PILLARS } from '../data/landingData';
import { RevealSection } from './MotionPrimitives';

export function PhilosophySection() {
  return (
    <section
      id="about"
      className="w-full max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20 py-16 md:py-24"
    >
      <RevealSection>
        <div className="max-w-[680px] mb-12 md:mb-16">
          <div className="caption-3 uppercase tracking-[0.1em] text-brand mb-2">
            Our Partnership Culture
          </div>
          <h2 className="heading-2 text-ink-dark">
            Serious engineering with the warmth{' '}
            <span className="text-brand">of a founding teammate.</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 mb-8">
          {PHILOSOPHY_PILLARS.map((pillar, idx) => {
            const cardTone =
              idx === 0
                ? 'bg-surface-sky ring-brand/30'
                : idx === 1
                  ? 'bg-mint/20 ring-mint/60'
                  : 'bg-amber/20 ring-amber/60';

            return (
              <Card key={pillar.index} className={cn('justify-between', cardTone)}>
                <CardHeader>
                  <div className="size-10 rounded-full bg-surface flex items-center justify-center text-ink-dark font-mono caption-3 shadow-xs">
                    {pillar.index}
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 flex-1">
                  <h3 className="heading-6 text-ink-dark">{pillar.title}</h3>
                  <p className="body-3 text-text-muted">{pillar.description}</p>
                </CardContent>
                <CardFooter className="caption-4 font-mono uppercase tracking-wider text-ink-dark/70">
                  {pillar.tag}
                </CardFooter>
              </Card>
            );
          })}
        </div>

        <Card className="dark bg-navy-deep text-white ring-border-dark">
          <CardContent className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex flex-col gap-3 max-w-2xl">
              <div className="inline-flex items-center gap-2 font-mono caption-4 uppercase tracking-wider text-mint">
                <Quotes weight="fill" className="size-4" />
                <span>Our Founder Partnership Promise</span>
              </div>
              <p className="title-1 text-white">
                &ldquo;Talk to us as openly as friends while knowing our engineers stay focused on
                shipping. From refining your first rough idea to launching your MVP and scaling into
                new markets, you gain a partner who stays through every milestone.&rdquo;
              </p>
            </div>
            <div className="font-mono caption-4 text-outline-variant shrink-0">
              AISOLN Engineering Studio
            </div>
          </CardContent>
        </Card>
      </RevealSection>
    </section>
  );
}
