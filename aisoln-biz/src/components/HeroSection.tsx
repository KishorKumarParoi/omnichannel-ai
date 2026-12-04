import { useEffect, useState } from 'react';
import { ArrowUpRight, Sparkle } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from 'cn';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import engineerOneImg from '../assets/images/engineer-1.jpg';
import engineerTwoImg from '../assets/images/engineer-2.jpg';
import { HERO_CYCLING_WORDS } from '../data/landingData';
import { BASE_EASE } from './MotionPrimitives';
import { OmniVoiceMark, WeddingFinderMark } from './TechLogos';

export function HeroSection() {
  const [phraseIndex, setPhraseIndex] = useState(0);
  const prefersReducedMotion = useReducedMotion();
  const currentPhrase = HERO_CYCLING_WORDS[phraseIndex];

  useEffect(() => {
    if (prefersReducedMotion) return;
    const interval = window.setInterval(() => {
      setPhraseIndex((prev) => (prev + 1) % HERO_CYCLING_WORDS.length);
    }, 2600);
    return () => window.clearInterval(interval);
  }, [prefersReducedMotion]);

  return (
    <section
      id="top"
      className="relative w-full bg-surface-ice border-b border-border-subtle overflow-hidden"
    >
      <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20 pt-12 md:pt-16 pb-16 md:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: Mid-Bold Editorial Statement & Single Primary CTA */}
          <div className="lg:col-span-6 flex flex-col gap-6">
            <Badge
              variant="soft"
              className="self-start max-w-full h-auto whitespace-normal px-3 py-1.5 caption-3 uppercase tracking-[0.08em] leading-snug"
            >
              <Sparkle weight="fill" />
              <span>AI Native Software Company · Partner Studio</span>
            </Badge>

            <h1 className="heading-1 max-w-[680px]">
              <span className="hero-heading-gradient block">Your engineering</span>
              <span className="hero-heading-gradient block">partner built to</span>
              <span className="block text-ink-dark mt-1 min-h-[1.15em]">
                {prefersReducedMotion ? (
                  <span className={currentPhrase.colorClass}>{currentPhrase.word}</span>
                ) : (
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={currentPhrase.word}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.4, ease: BASE_EASE }}
                      className={cn('inline-block whitespace-nowrap', currentPhrase.colorClass)}
                    >
                      {currentPhrase.word}
                    </motion.span>
                  </AnimatePresence>
                )}
              </span>
            </h1>

            <p className="title-2 font-normal text-text-muted max-w-[680px]">
              We partner with founders and growing businesses from raw idea to MVP and multi market
              scale. Alongside client engineering, our Product Lab builds OmniVoice.chat and Wedding
              Photo Finder.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Button
                size="lg"
                nativeButton={false}
                render={<a href="#contact" />}
                className="shadow-sm"
              >
                <span>Start a project</span>
                <ArrowUpRight
                  weight="bold"
                  data-icon="inline-end"
                  className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/button:translate-x-0.5 group-hover/button:-translate-y-0.5"
                />
              </Button>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-3 text-text-muted font-mono caption-4">
              <span>Idea to MVP</span>
              <span aria-hidden="true" className="text-outline-variant">
                ·
              </span>
              <span>Dedicated Teams</span>
              <span aria-hidden="true" className="text-outline-variant">
                ·
              </span>
              <span>In House AI Products</span>
            </div>
          </div>

          {/* Right Column: Lively 3x3 Bauhaus Geometric & Human Collage */}
          <div className="lg:col-span-6">
            <div className="grid grid-cols-3 gap-3 max-w-[520px] mx-auto lg:ml-auto">
              {/* Row 1, Tile 1: Deep Navy Geometric Rings */}
              <div className="aspect-square rounded-2xl bg-navy-deep p-4 flex items-center justify-center overflow-hidden">
                <svg viewBox="0 0 80 80" fill="none" className="size-full" aria-hidden="true">
                  <circle cx="40" cy="40" r="28" stroke="#0062FF" strokeWidth="8" />
                  <circle cx="40" cy="40" r="12" fill="#09DD98" className="animate-soft-float" />
                </svg>
              </div>

              {/* Row 1, Tile 2: Real Human Portrait 1 in Cobalt Arch */}
              <div className="aspect-square rounded-t-full rounded-b-2xl bg-brand overflow-hidden border-2 border-brand shadow-sm">
                <img
                  src={engineerOneImg}
                  alt="AISOLN software engineer smiling in studio portrait"
                  className="size-full object-cover object-top"
                />
              </div>

              {/* Row 1, Tile 3: Mint Sparkle Tile */}
              <div className="aspect-square rounded-2xl rounded-tr-[48px] bg-mint p-4 flex items-center justify-center">
                <Sparkle
                  weight="fill"
                  className="size-12 text-navy-deep animate-slow-spin"
                  aria-hidden="true"
                />
              </div>

              {/* Row 2, Tile 4: Warm Amber Coded Builder Illustration */}
              <div className="aspect-square rounded-2xl rounded-bl-[48px] bg-amber p-4 flex items-center justify-center">
                <svg viewBox="0 0 80 80" fill="none" className="size-full" aria-hidden="true">
                  <circle cx="40" cy="24" r="11" fill="#06283D" />
                  <path
                    d="M20 60C20 46 28 39 40 39C52 39 60 46 60 60"
                    fill="#06283D"
                  />
                  <rect x="24" y="50" width="32" height="18" rx="4" fill="#FFFFFF" />
                  <circle cx="40" cy="59" r="3" fill="#0062FF" />
                </svg>
              </div>

              {/* Row 2, Tile 5: Deep Navy Rotating Studio Emblem */}
              <div className="aspect-square rounded-full bg-navy-deep border-4 border-white shadow-sm flex flex-col items-center justify-center text-center p-3">
                <span className="font-mono caption-5 uppercase tracking-wider text-mint">
                  Partner
                </span>
                <span className="title-4 text-white leading-tight mt-0.5">
                  Idea to
                  <br />
                  Scale
                </span>
              </div>

              {/* Row 2, Tile 6: Pale Sky Blue Geometric Half Circles */}
              <div className="aspect-square rounded-2xl bg-brand-soft p-4 flex items-center justify-center">
                <svg viewBox="0 0 80 80" fill="none" className="size-full" aria-hidden="true">
                  <path d="M12 40A28 28 0 0 1 68 40H12Z" fill="#0062FF" />
                  <path d="M68 42A28 28 0 0 1 12 42H68Z" fill="#06283D" />
                </svg>
              </div>

              {/* Row 3, Tile 7: Real Human Portrait 2 in Mint Frame */}
              <div className="aspect-square rounded-2xl rounded-tl-[48px] bg-mint overflow-hidden border-2 border-mint shadow-sm">
                <img
                  src={engineerTwoImg}
                  alt="AISOLN engineering lead smiling in studio portrait"
                  className="size-full object-cover object-top"
                />
              </div>

              {/* Row 3, Tile 8: In House Product Lab Marks */}
              <a
                href="#products"
                aria-label="Explore AISOLN Product Lab"
                className="aspect-square rounded-2xl bg-brand p-3 flex flex-col items-center justify-center gap-2 text-white hover:bg-brand-hover transition-colors focus-visible:outline-2 focus-visible:outline-navy-deep"
              >
                <div className="flex items-center gap-2">
                  <OmniVoiceMark className="size-8 border border-white/30 rounded-lg" />
                  <WeddingFinderMark className="size-8 rounded-lg" />
                </div>
                <span className="font-mono caption-5 uppercase tracking-wider text-white">
                  Product Lab
                </span>
              </a>

              {/* Row 3, Tile 9: Interactive Link Tile */}
              <a
                href="#services"
                className="aspect-square rounded-2xl rounded-br-[48px] bg-surface border border-border-subtle hover:border-brand p-3 flex flex-col justify-between transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 group focus-visible:outline-2 focus-visible:outline-brand"
              >
                <span className="size-8 rounded-lg bg-brand-soft text-brand flex items-center justify-center self-end">
                  <ArrowUpRight
                    weight="bold"
                    className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </span>
                <span className="title-4 text-ink-dark leading-snug">
                  Explore
                  <br />
                  services
                </span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
