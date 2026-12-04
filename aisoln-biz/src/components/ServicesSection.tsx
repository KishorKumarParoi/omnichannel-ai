import { ArrowRight, ArrowUpRight } from '@phosphor-icons/react';
import { cn } from 'cn';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import engineerOneImg from '../assets/images/engineer-1.jpg';
import engineerTwoImg from '../assets/images/engineer-2.jpg';
import { SERVICES, VALUE_PILLARS } from '../data/landingData';
import { RevealSection } from './MotionPrimitives';
import { OmniVoiceMark, WeddingFinderMark } from './TechLogos';

interface ServicesSectionProps {
  onSelectCapability: (topic: string) => void;
}

function ServiceVisual({ index }: { index: number }) {
  if (index === 0) {
    return (
      <div className="h-24 rounded-xl bg-brand-soft p-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="size-8 rounded-lg bg-brand text-white flex items-center justify-center font-mono caption-3">
            01
          </span>
          <div className="flex flex-col gap-1">
            <div className="w-20 h-2 rounded-full bg-brand" />
            <div className="w-12 h-2 rounded-full bg-navy-deep/25" />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="size-6 rounded-full bg-mint" />
          <span className="size-6 rounded-tl-full bg-navy-deep" />
        </div>
      </div>
    );
  }
  if (index === 1) {
    return (
      <div className="h-24 rounded-xl bg-mint/20 p-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="size-8 rounded-lg bg-mint text-ink-dark flex items-center justify-center font-mono caption-3">
            02
          </span>
          <div className="flex items-center gap-1.5">
            <span className="w-10 h-12 rounded-md bg-navy-deep border border-white/30" />
            <span className="w-6 h-10 rounded-md bg-brand" />
          </div>
        </div>
        <Badge variant="outline" className="bg-surface text-ink-dark font-mono caption-5">
          Web · Mobile · AI
        </Badge>
      </div>
    );
  }
  if (index === 2) {
    return (
      <div className="h-24 rounded-xl bg-amber/25 p-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="size-8 rounded-lg bg-amber text-ink-dark flex items-center justify-center font-mono caption-3">
            03
          </span>
          <div className="flex -space-x-2">
            <span className="size-8 rounded-full bg-brand border-2 border-white" />
            <span className="size-8 rounded-full bg-navy-deep border-2 border-white" />
            <span className="size-8 rounded-full bg-mint border-2 border-white" />
          </div>
        </div>
        <Badge variant="outline" className="bg-surface text-ink-dark font-mono caption-5">
          Co Builders
        </Badge>
      </div>
    );
  }
  return (
    <div className="h-24 rounded-xl bg-navy-deep p-3 flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span className="size-8 rounded-lg bg-mint text-ink-dark flex items-center justify-center font-mono caption-3">
          04
        </span>
        <div className="flex items-center gap-1.5">
          <span className="size-5 rounded-full bg-brand" />
          <span className="w-6 h-0.5 bg-mint" />
          <span className="size-5 rounded-md bg-amber" />
          <span className="w-6 h-0.5 bg-mint" />
          <span className="size-5 rounded-full bg-mint" />
        </div>
      </div>
      <Badge className="bg-navy-elevated text-mint font-mono caption-5">
        Automated ROI
      </Badge>
    </div>
  );
}

export function ServicesSection({ onSelectCapability }: ServicesSectionProps) {
  const handleExploreClick = (topic: string) => {
    onSelectCapability(topic);
    const el = document.getElementById('contact');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <section
      id="services"
      className="w-full max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20 py-16 md:py-24"
    >
      <RevealSection>
        {/* 3 Color Outlined Value Pillars with Lively Human & Geometric Frames */}
        <div className="mb-16">
          <div className="max-w-[680px] mb-10">
            <div className="caption-3 uppercase tracking-[0.1em] text-brand mb-2">
              Three Pillars · One Studio
            </div>
            <h2 className="heading-2 text-ink-dark">
              Time is money.{' '}
              <span className="text-brand">We build systems that protect both.</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {VALUE_PILLARS.map((pillar) => {
              const borderClass =
                pillar.accent === 'brand'
                  ? 'ring-brand/40 hover:ring-brand'
                  : pillar.accent === 'amber'
                    ? 'ring-amber/70 hover:ring-amber'
                    : 'ring-mint/70 hover:ring-mint';
              const badgeVariant =
                pillar.accent === 'brand'
                  ? 'default'
                  : pillar.accent === 'amber'
                    ? 'amber'
                    : 'mint';

              return (
                <Card
                  key={pillar.badge}
                  className={cn(
                    'justify-between ring-2 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 shadow-xs',
                    borderClass,
                  )}
                >
                  <CardHeader className="gap-4">
                    <Badge
                      variant={badgeVariant}
                      className="font-mono caption-3 uppercase tracking-wider px-3 py-1"
                    >
                      {pillar.badge}
                    </Badge>

                    {pillar.accent === 'brand' && (
                      <div className="h-44 rounded-xl bg-brand-soft p-3 flex items-center justify-between gap-3 overflow-hidden">
                        <img
                          src={engineerOneImg}
                          alt="Product builder on the AISOLN team"
                          className="w-32 h-full rounded-xl object-cover object-top shrink-0"
                        />
                        <div className="flex flex-col items-end justify-between h-full py-1">
                          <div className="flex items-center gap-1.5">
                            <OmniVoiceMark className="size-8" />
                            <WeddingFinderMark className="size-8" />
                          </div>
                          <span className="font-mono caption-5 text-brand-ink text-right">
                            In House
                            <br />
                            Ventures
                          </span>
                        </div>
                      </div>
                    )}

                    {pillar.accent === 'amber' && (
                      <div className="h-44 rounded-xl bg-amber/25 p-4 flex items-center justify-center overflow-hidden">
                        <svg
                          viewBox="0 0 220 120"
                          fill="none"
                          className="size-full"
                          aria-hidden="true"
                        >
                          <rect x="8" y="20" width="56" height="80" rx="12" fill="#06283D" />
                          <circle cx="36" cy="48" r="10" fill="#FFBD59" />
                          <rect x="20" y="66" width="32" height="6" rx="3" fill="#FFFFFF" />
                          <rect x="20" y="78" width="22" height="6" rx="3" fill="#09DD98" />

                          <path
                            d="M68 60H96"
                            stroke="#06283D"
                            strokeWidth="2.5"
                            strokeDasharray="4 4"
                          />

                          <rect x="98" y="34" width="44" height="52" rx="12" fill="#0062FF" />
                          <path
                            d="M112 60L118 66L130 53"
                            stroke="#FFFFFF"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />

                          <path
                            d="M146 60H174"
                            stroke="#06283D"
                            strokeWidth="2.5"
                            strokeDasharray="4 4"
                          />

                          <circle cx="192" cy="60" r="22" fill="#09DD98" />
                          <circle cx="192" cy="60" r="9" fill="#06283D" />
                        </svg>
                      </div>
                    )}

                    {pillar.accent === 'mint' && (
                      <div className="h-44 rounded-xl bg-mint/20 p-3 flex items-center justify-between gap-3 overflow-hidden">
                        <img
                          src={engineerTwoImg}
                          alt="Engineering partner collaborating with founders"
                          className="w-32 h-full rounded-xl object-cover object-top shrink-0"
                        />
                        <div className="flex flex-col items-end justify-between h-full py-1">
                          <span className="size-8 rounded-full bg-mint flex items-center justify-center font-mono caption-3 text-ink-dark">
                            01
                          </span>
                          <span className="font-mono caption-5 text-mint-ink text-right">
                            Co Builders
                            <br />
                            Not Vendors
                          </span>
                        </div>
                      </div>
                    )}
                  </CardHeader>

                  <CardContent className="flex flex-col gap-3 flex-1">
                    <h3 className="heading-5 text-ink-dark">{pillar.title}</h3>
                    <p className="body-6 text-text-muted">{pillar.description}</p>
                  </CardContent>

                  <CardFooter>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleExploreClick(pillar.inquiryTopic)}
                      className="px-0 hover:bg-transparent text-ink-dark hover:text-brand"
                    >
                      <span>{pillar.ctaLabel}</span>
                      <ArrowRight weight="bold" data-icon="inline-end" />
                    </Button>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        </div>

        {/* Core Engineering Capabilities Grid */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-6">
          <div>
            <div className="caption-3 uppercase tracking-[0.1em] text-brand mb-2">
              Engineering Services
            </div>
            <h2 className="heading-3 text-ink-dark max-w-[680px]">
              Software built with you,{' '}
              <span className="text-brand">from first sketch to scale.</span>
            </h2>
          </div>
          <p className="body-3 text-text-muted max-w-md">
            Whether you are a founder launching version one or a growing business automating daily
            operations, we plug in as a reliable technical partner.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
          {SERVICES.map((service, idx) => (
            <Card
              key={service.number}
              className="group justify-between transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:ring-brand hover:-translate-y-1 shadow-xs"
            >
              <CardHeader className="gap-4">
                <ServiceVisual index={idx} />

                <div className="flex items-center justify-between">
                  <span className="font-mono caption-4 text-brand">
                    {service.number}. {service.category}
                  </span>
                  <ArrowUpRight
                    weight="bold"
                    className="size-5 text-outline group-hover:text-brand group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  />
                </div>
              </CardHeader>

              <CardContent className="flex flex-col gap-3 flex-1">
                <h3 className="heading-5 text-ink-dark">{service.title}</h3>
                <p className="body-3 text-text-muted">{service.description}</p>
              </CardContent>

              <div className="px-(--card-spacing) flex flex-col gap-4">
                <Separator />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="caption-2 text-text-muted">{service.footerNote}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleExploreClick(service.inquiryTopic)}
                    className="text-ink-dark hover:bg-brand-soft hover:text-brand-ink"
                  >
                    <span>Discuss project</span>
                    <ArrowRight
                      weight="bold"
                      data-icon="inline-end"
                      className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/button:translate-x-0.5"
                    />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </RevealSection>
    </section>
  );
}
