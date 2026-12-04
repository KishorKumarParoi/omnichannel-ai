import { Sparkle } from '@phosphor-icons/react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { FAQ_ITEMS } from '../data/landingData';
import { RevealSection } from './MotionPrimitives';

export function FaqSection() {
  return (
    <section
      id="faq"
      className="w-full bg-surface-ice border-t border-border-subtle py-16 md:py-24"
    >
      <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20">
        <RevealSection>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
            <div className="lg:col-span-5">
              <div className="caption-3 uppercase tracking-[0.1em] text-brand mb-2">
                Common questions
              </div>
              <h2 className="heading-2 text-ink-dark max-w-[680px] mb-4">
                Everything you need to know before we build.
              </h2>
              <p className="body-3 text-text-muted max-w-md">
                Clear answers about our engineering partnerships, IP ownership, MVP process, and
                in house Product Lab launches.
              </p>
            </div>

            <div className="lg:col-span-7">
              <Accordion defaultValue={['faq-0']}>
                {FAQ_ITEMS.map((item, idx) => (
                  <AccordionItem key={item.question} value={`faq-${idx}`}>
                    <AccordionTrigger className="title-3 text-ink-dark">
                      <span className="inline-flex items-center gap-3">
                        <Sparkle
                          weight="fill"
                          className="size-4 text-mint-ink shrink-0"
                          aria-hidden="true"
                        />
                        <span>{item.question}</span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="body-6 text-text-muted">
                      <p>{item.answer}</p>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          </div>
        </RevealSection>
      </div>
    </section>
  );
}
