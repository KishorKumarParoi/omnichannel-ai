import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

const TAGLINE_LINES = [
  'Every inbound call and message',
  'answered in real time and booked',
  'into your live calendar automatically.',
];

export function TaglineRevealSection() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const linesWithWords = useMemo(() => {
    let runningIndex = 0;
    return TAGLINE_LINES.map((line) => {
      const words = line.split(' ').map((word) => ({
        word,
        index: runningIndex++,
      }));
      return words;
    });
  }, []);

  const totalWords = useMemo(
    () => linesWithWords.reduce((acc, line) => acc + line.length, 0),
    [linesWithWords]
  );

  const [activeCount, setActiveCount] = useState(() =>
    prefersReducedMotion ? totalWords : 0
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => {
      setPrefersReducedMotion(mq.matches);
      if (mq.matches) {
        setActiveCount(totalWords);
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [totalWords]);

  useEffect(() => {
    if (prefersReducedMotion) {
      setActiveCount(totalWords);
      return;
    }

    let rafId: number | null = null;

    const updateProgress = () => {
      rafId = null;
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 800;
      const startY = viewportHeight * 0.85;
      const endY = viewportHeight * 0.32;
      const rawProgress = (startY - rect.top) / Math.max(1, startY - endY + rect.height * 0.35);
      const clamped = Math.min(1, Math.max(0, rawProgress));
      const nextCount = Math.round(clamped * totalWords);
      setActiveCount((prev) => (prev === nextCount ? prev : nextCount));
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [prefersReducedMotion, totalWords]);

  return (
    <section
      aria-label="Core value statement"
      className="w-full bg-background py-20 lg:py-28"
    >
      <div ref={containerRef} className="mx-auto max-w-5xl px-6 lg:px-12">
        <p className="caption-3 mb-4 tracking-wider text-brand-orange uppercase">
          Built For Zero Missed Revenue
        </p>
        <h2 className="heading-2 max-w-[680px] text-foreground">
          {linesWithWords.map((words, lineIdx) => (
            <span key={lineIdx} className="block">
              {words.map(({ word, index }) => {
                const isActive = prefersReducedMotion || index < activeCount;
                return (
                  <span
                    key={`${lineIdx}-${index}`}
                    className={cn(
                      'inline-block transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                      isActive ? 'opacity-100' : 'opacity-28'
                    )}
                  >
                    {word}
                    {'\u00A0'}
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
