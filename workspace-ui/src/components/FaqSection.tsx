import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Separator } from '@/components/ui/separator';

const FAQS = [
  {
    q: 'What is OmniVoice.chat AI Receptionist?',
    a: 'OmniVoice.chat is an autonomous voice and messaging concierge that answers phone calls, WhatsApp messages, Instagram DMs, Messenger, and Web Chat 24/7 while locking real appointments directly into your calendar.',
  },
  {
    q: 'How does OmniVoice.chat prevent double bookings across channels?',
    a: 'Every channel reads and writes against your source-of-truth calendar using a 24ms atomic slot lock. When a client claims a time on WhatsApp or Phone, that slot immediately updates across every other channel.',
  },
  {
    q: 'How fast can I set up OmniVoice.chat for my practice?',
    a: 'Most single and multi-location practices connect their calendar, import consultation types and turnover buffers, and go live in under five minutes with zero custom code.',
  },
  {
    q: 'Which calendars and practice management tools are supported?',
    a: 'OmniVoice.chat integrates natively with Google Calendar, Microsoft Outlook 365, Mindbody, Jane App, Acuity Scheduling, Cloud Voice Telephony, WhatsApp Cloud API, and Email SMTP.',
  },
  {
    q: 'How do automated WhatsApp and email reminders work?',
    a: 'As soon as a slot is committed, OmniVoice.chat automatically sends a WhatsApp confirmation and an email calendar invite containing your clinic location and reschedule links.',
  },
  {
    q: 'What happens when a caller needs a human front desk agent?',
    a: 'OmniVoice.chat triggers an instant warm transfer to your staff with the full conversation transcript, caller contact details, and requested service attached.',
  },
  {
    q: 'Can OmniVoice.chat handle multiple locations and languages?',
    a: 'Yes. You can configure branch-specific providers, rooms, and buffer rules inside Workspace, and converse naturally in 10+ languages including English, Spanish, and French.',
  },
  {
    q: 'Is client data secure and HIPAA-ready?',
    a: 'Yes. Workspaces are tenant-isolated with TLS 1.3 transport encryption, AES-256 storage encryption, SOC 2 Type II controls, and HIPAA BAA support.',
  },
];

export function FaqSection() {
  return (
    <section id="faq" className="w-full scroll-mt-20 bg-background py-16 lg:py-24">
      <div className="mx-auto max-w-4xl px-6 lg:px-12">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          <h2 className="heading-2 text-foreground">
            Frequently asked questions about AI Receptionist
          </h2>
        </div>

        <Separator />
        <Accordion defaultValue={['faq-0']}>
          {FAQS.map((item, idx) => (
            <AccordionItem key={item.q} value={`faq-${idx}`}>
              <AccordionTrigger className="heading-6 py-5 text-foreground hover:text-brand hover:no-underline">
                {item.q}
              </AccordionTrigger>
              <AccordionContent className="body-6 pb-5 pr-8 text-muted-foreground sm:text-base">
                <p>{item.a}</p>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
