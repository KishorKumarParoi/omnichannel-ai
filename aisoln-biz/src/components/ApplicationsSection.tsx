import {
  ArrowsClockwise,
  CalendarCheck,
  Camera,
  Code,
  FileText,
  RocketLaunch,
} from '@phosphor-icons/react';
import { cn } from 'cn';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { APPLICATIONS } from '../data/landingData';
import { RevealSection } from './MotionPrimitives';

const ICON_MAP = {
  rocket: RocketLaunch,
  calendar: CalendarCheck,
  camera: Camera,
  workflow: ArrowsClockwise,
  document: FileText,
  code: Code,
} as const;

const CARD_STYLES = [
  {
    iconBg: 'bg-brand text-white',
    badgeVariant: 'soft' as const,
    tag: 'Idea to v1',
    border: 'hover:ring-brand',
  },
  {
    iconBg: 'bg-mint text-ink-dark',
    badgeVariant: 'mintSoft' as const,
    tag: '24/7 Bookings',
    border: 'hover:ring-mint',
  },
  {
    iconBg: 'bg-amber text-ink-dark',
    badgeVariant: 'amberSoft' as const,
    tag: 'Face Match',
    border: 'hover:ring-amber',
  },
  {
    iconBg: 'bg-navy-deep text-mint',
    badgeVariant: 'secondary' as const,
    tag: 'Zero Rekeying',
    border: 'hover:ring-navy-deep',
  },
  {
    iconBg: 'bg-brand text-white',
    badgeVariant: 'soft' as const,
    tag: 'Grounded RAG',
    border: 'hover:ring-brand',
  },
  {
    iconBg: 'bg-mint text-ink-dark',
    badgeVariant: 'mintSoft' as const,
    tag: 'CI/CD & QA',
    border: 'hover:ring-mint',
  },
] as const;

export function ApplicationsSection() {
  return (
    <section
      id="applications"
      className="w-full bg-surface-ice border-y border-border-subtle py-16 md:py-24"
    >
      <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20">
        <RevealSection>
          <div className="max-w-[680px] mb-12 md:mb-16">
            <div className="caption-3 uppercase tracking-[0.1em] text-brand mb-2">
              Industries &amp; Domains
            </div>
            <h2 className="heading-2 text-ink-dark">
              Built for startups, SMEs,{' '}
              <span className="text-brand">and growing teams.</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
            {APPLICATIONS.map((app, idx) => {
              const Icon = ICON_MAP[app.icon];
              const style = CARD_STYLES[idx % CARD_STYLES.length];
              return (
                <Card
                  key={app.title}
                  className={cn(
                    'transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 shadow-xs',
                    style.border,
                  )}
                >
                  <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                      <div
                        className={cn(
                          'size-11 rounded-xl flex items-center justify-center shadow-xs',
                          style.iconBg,
                        )}
                      >
                        <Icon weight="bold" className="size-5" />
                      </div>
                      <Badge variant={style.badgeVariant} className="font-mono caption-5">
                        {style.tag}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <h3 className="title-2 font-semibold text-ink-dark">{app.title}</h3>
                    <p className="body-6 text-text-muted">{app.description}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </RevealSection>
      </div>
    </section>
  );
}
