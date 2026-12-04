import { motion } from 'motion/react';
import { FLOATING_REVIEWS } from '../data/saasData';

export function FloatingReviewsSection() {
  const rowA = [...FLOATING_REVIEWS, ...FLOATING_REVIEWS];
  const rowB = [...FLOATING_REVIEWS.slice().reverse(), ...FLOATING_REVIEWS.slice().reverse()];

  return (
    <section
      aria-label="Customer reviews"
      className="py-16 md:py-20 bg-surface-subtle border-y border-border-hairline overflow-hidden"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-10 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-cobalt mb-2">Customer Proof</p>
          <h2 className="h2 text-ink-primary">Teams shipping faster on AISOLN &amp; OmniVoice.</h2>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full bg-white border border-border-hairline px-4 py-2 text-xs font-medium text-ink-secondary shadow-xs">
          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
          4.9 / 5 average across 10 specialist AI verticals
        </div>
      </div>

      <div className="space-y-4">
        <div className="relative flex overflow-hidden">
          <motion.div
            className="flex gap-4 pr-4"
            animate={{ x: ['0%', '-50%'] }}
            transition={{ duration: 42, repeat: Infinity, ease: 'linear' }}
          >
            {rowA.map((review, idx) => (
              <article
                key={`${review.id}-a-${idx}`}
                className="w-[340px] sm:w-[380px] shrink-0 rounded-2xl bg-white border border-border-hairline p-5 shadow-xs hover:border-cobalt/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="inline-flex items-center rounded-full bg-cobalt/10 text-cobalt px-2.5 py-0.5 text-[11px] font-semibold">
                    {review.vertical}
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                    {review.metric}
                  </span>
                </div>
                <p className="text-sm text-ink-primary leading-relaxed mb-4">“{review.quote}”</p>
                <div className="flex items-center justify-between text-xs text-ink-muted border-t border-border-hairline pt-3">
                  <span className="font-semibold text-ink-primary">{review.author}</span>
                  <span>
                    {review.role}, {review.company}
                  </span>
                </div>
              </article>
            ))}
          </motion.div>
        </div>

        <div className="relative flex overflow-hidden">
          <motion.div
            className="flex gap-4 pr-4"
            animate={{ x: ['-50%', '0%'] }}
            transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
          >
            {rowB.map((review, idx) => (
              <article
                key={`${review.id}-b-${idx}`}
                className="w-[340px] sm:w-[380px] shrink-0 rounded-2xl bg-white border border-border-hairline p-5 shadow-xs hover:border-cobalt/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="inline-flex items-center rounded-full bg-navy-deep/5 text-navy-deep px-2.5 py-0.5 text-[11px] font-semibold">
                    {review.vertical}
                  </span>
                  <span className="text-[11px] font-semibold text-cobalt bg-cobalt/10 px-2.5 py-0.5 rounded-full">
                    {review.metric}
                  </span>
                </div>
                <p className="text-sm text-ink-primary leading-relaxed mb-4">“{review.quote}”</p>
                <div className="flex items-center justify-between text-xs text-ink-muted border-t border-border-hairline pt-3">
                  <span className="font-semibold text-ink-primary">{review.author}</span>
                  <span>
                    {review.role}, {review.company}
                  </span>
                </div>
              </article>
            ))}
          </motion.div>
        </div>
      </div>
    </section>
  );
}
