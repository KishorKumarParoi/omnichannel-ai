import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { cn } from 'cn';

const TAGLINE_LINES = [
  'You do not just hire a provider.',
  'You gain a partner built for the whole journey.',
];

const ALL_WORDS = TAGLINE_LINES.map((line) => line.split(' '));
const TOTAL_WORDS = ALL_WORDS.reduce((acc, line) => acc + line.length, 0);

export function TaglineRevealSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const [activeWordCount, setActiveWordCount] = useState<number>(
    prefersReducedMotion ? TOTAL_WORDS : 0,
  );

  useEffect(() => {
    if (prefersReducedMotion) {
      setActiveWordCount(TOTAL_WORDS);
      return;
    }

    let rafId = 0;

    const updateProgress = () => {
      rafId = 0;
      const el = sectionRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const start = viewportHeight * 0.85;
      const end = viewportHeight * 0.3;
      const rawProgress = (start - rect.top) / (start - end);
      const clamped = Math.max(0, Math.min(1, rawProgress));
      const nextCount = Math.round(clamped * TOTAL_WORDS);

      setActiveWordCount((prev) => (prev === nextCount ? prev : nextCount));
    };

    const onScroll = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [prefersReducedMotion]);

  let wordCursor = 0;

  return (
    <section
      ref={sectionRef}
      aria-label="Partnership statement"
      className="w-full max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20 py-20 md:py-24"
    >
      <div className="max-w-[680px]">
        <div className="caption-3 uppercase tracking-[0.12em] text-brand mb-4">
          Why founders stay with AISOLN
        </div>
        <h2 className="heading-2 text-ink-dark">
          {ALL_WORDS.map((lineWords, lineIdx) => (
            <span key={lineIdx} className="block">
              {lineWords.map((word, idx) => {
                const currentIndex = wordCursor;
                wordCursor += 1;
                const isActive = prefersReducedMotion || currentIndex < activeWordCount;

                return (
                  <span
                    key={`${lineIdx}-${idx}`}
                    style={{
                      transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className={cn(
                      'inline-block mr-[0.26em] transition-colors duration-500',
                      isActive ? 'text-ink-dark' : 'text-ink-dark/25',
                    )}
                  >
                    {word}
                  </span>
                );
              })}
            </span>
          ))}
        </h2>
      </div>
    </section>
  );
}
