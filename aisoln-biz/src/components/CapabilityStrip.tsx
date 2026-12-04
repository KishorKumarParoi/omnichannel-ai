import { Sparkle } from '@phosphor-icons/react';
import { cn } from 'cn';
import { TICKER_ITEMS } from '../data/landingData';

export function CapabilityStrip() {
  const repeatedItems = [...TICKER_ITEMS, ...TICKER_ITEMS];

  return (
    <section
      aria-label="Core Capabilities Marquee"
      className="w-full bg-navy-deep text-white border-y border-border-dark overflow-hidden py-5"
    >
      <div className="animate-marquee items-center">
        {repeatedItems.map((item, idx) => {
          const sparkleColor =
            idx % 3 === 0 ? 'text-mint' : idx % 3 === 1 ? 'text-amber' : 'text-brand-soft';
          return (
            <div key={`${item}-${idx}`} className="inline-flex items-center gap-6 px-5 shrink-0">
              <span className="title-4 font-mono uppercase tracking-[0.12em] text-white whitespace-nowrap">
                {item}
              </span>
              <Sparkle
                weight="fill"
                className={cn('size-4 shrink-0', sparkleColor)}
                aria-hidden="true"
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
