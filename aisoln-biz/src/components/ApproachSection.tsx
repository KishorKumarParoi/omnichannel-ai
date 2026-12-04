import { cn } from 'cn';
import { APPROACH_STEPS } from '../data/landingData';
import { RevealSection } from './MotionPrimitives';

export function ApproachSection() {
  return (
    <section
      id="our-approach"
      className="w-full max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20 py-16 md:py-24"
    >
      <RevealSection>
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 md:mb-16 gap-6">
          <div>
            <div className="caption-3 uppercase tracking-[0.1em] text-brand mb-2">
              How we partner
            </div>
            <h2 className="heading-2 text-ink-dark max-w-[680px]">
              From rough idea to MVP and multi market scale.
            </h2>
          </div>
          <p className="body-3 text-text-muted max-w-md">
            Friendly, direct collaboration paired with disciplined engineering. You talk straight
            to builders who care about getting your product live and growing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">
          <div
            aria-hidden="true"
            className="hidden md:block absolute top-6 left-0 right-0 h-px bg-border-subtle z-0"
          />

          {APPROACH_STEPS.map((item, idx) => {
            const badgeClass =
              idx === 0
                ? 'bg-brand text-white'
                : idx === 1
                  ? 'bg-mint text-ink-dark'
                  : 'bg-navy-deep text-white';

            return (
              <div key={item.step} className="relative z-10 flex flex-col gap-3 md:pr-4">
                <div
                  className={cn(
                    'size-12 rounded-xl flex items-center justify-center heading-6 shadow-xs mb-1',
                    badgeClass,
                  )}
                >
                  {item.step}
                </div>

                <h3 className="heading-6 text-ink-dark">{item.title}</h3>

                <p className="body-3 text-text-muted">{item.description}</p>

                <div className="pt-2 caption-4 font-mono text-brand">{item.meta}</div>
              </div>
            );
          })}
        </div>
      </RevealSection>
    </section>
  );
}
