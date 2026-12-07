import { Button } from '@/components/ui/button';

interface CtaSectionProps {
  onTriggerDemo: () => void;
}

export function CtaSection({ onTriggerDemo }: CtaSectionProps) {
  return (
    <section className="rc-cta-amber w-full py-16 text-on-surface lg:py-20">
      <div className="mx-auto max-w-5xl px-6 text-center lg:px-12">
        <h2 className="heading-2 mx-auto max-w-3xl text-on-surface">
          Capture every booking across voice and chat with OmniVoice.chat
        </h2>
        <p className="body-2 mx-auto mt-3 max-w-xl text-on-surface/80">
          Answer every phone call, WhatsApp message, and Instagram DM around the clock with instant
          calendar locking and automated reminders.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
          <Button
            nativeButton={false}
            render={<a href="#book-appointment" />}
            variant="secondary"
            size="lg"
            className="button-md h-12 rounded-full bg-white px-7 text-brand shadow-sm hover:bg-white/95"
          >
            Contact sales
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={onTriggerDemo}
            className="button-md h-12 rounded-full border-on-surface bg-transparent px-7 text-on-surface hover:bg-black/5"
          >
            Try live demo
          </Button>
        </div>
      </div>
    </section>
  );
}
