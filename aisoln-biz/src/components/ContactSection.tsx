import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowUpRight,
  CheckCircle,
  EnvelopeSimple,
  ShieldCheck,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { RevealSection } from './MotionPrimitives';

interface ContactSectionProps {
  selectedTopic: string | null;
  onSelectTopic: (topic: string) => void;
  onClearTopic: () => void;
}

interface SubmissionSuccess {
  id: string;
  submittedAt: string;
}

interface FieldErrors {
  name?: string;
  email?: string;
  message?: string;
}

const TOPIC_OPTIONS = [
  'Build an MVP',
  'Custom Software',
  'Dedicated Team',
  'AI Automation',
  'OmniVoice.chat Early Access',
  'Wedding Photo Finder Preview',
];

export function ContactSection({
  selectedTopic,
  onSelectTopic,
  onClearTopic,
}: ContactSectionProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [success, setSuccess] = useState<SubmissionSuccess | null>(null);
  const lastTopicRef = useRef<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const messageInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (selectedTopic && selectedTopic !== lastTopicRef.current) {
      setMessage((prev) =>
        !prev.trim() || prev.startsWith('We would like to discuss ')
          ? `We would like to discuss ${selectedTopic}: `
          : prev,
      );
      setFieldErrors((prev) => ({ ...prev, message: undefined }));
    }
    lastTopicRef.current = selectedTopic;
  }, [selectedTopic]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);
    setSuccess(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    const nextErrors: FieldErrors = {};
    if (trimmedName.length < 2) {
      nextErrors.name = 'Please enter your name (at least 2 characters).';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Please enter a valid work email address.';
    }
    if (trimmedMessage.length < 10) {
      nextErrors.message =
        'Please share a brief note about your idea or project (at least 10 characters).';
    }

    if (nextErrors.name || nextErrors.email || nextErrors.message) {
      setFieldErrors(nextErrors);
      if (nextErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextErrors.email) {
        emailInputRef.current?.focus();
      } else {
        messageInputRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          company: company.trim(),
          message: trimmedMessage,
          source: selectedTopic ?? undefined,
        }),
      });

      const rawText = await response.text();
      let data: {
        ok?: boolean;
        id?: string;
        submittedAt?: string;
        error?: string;
      } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          data = {};
        }
      }

      if (!response.ok || !data.ok || !data.id) {
        const fallbackError =
          response.status === 413
            ? 'Your message is too long. Please shorten it or email hello@aisoln.biz.'
            : `Unable to send your inquiry right now (HTTP ${response.status}). Please email hello@aisoln.biz directly.`;
        setErrorMsg(data.error ?? fallbackError);
        return;
      }

      setSuccess({
        id: data.id,
        submittedAt: data.submittedAt ?? new Date().toISOString(),
      });
      setName('');
      setEmail('');
      setCompany('');
      setMessage('');
      if (selectedTopic) {
        onClearTopic();
      }
    } catch {
      setErrorMsg('Network error while contacting the server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section id="contact" className="dark w-full bg-navy-deep text-white py-16 md:py-24">
      <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20">
        <RevealSection>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
            <div className="lg:col-span-5 flex flex-col justify-between gap-8">
              <div className="flex flex-col gap-4">
                <div className="caption-3 uppercase tracking-[0.12em] text-mint">
                  Start a conversation
                </div>
                <h2 className="heading-2 text-white max-w-[680px]">
                  Have a product idea or scaling challenge?
                </h2>
                <p className="title-2 font-normal text-outline-variant">
                  Talk to us like you would talk to a co builder. Share where your startup or
                  business is today and we will map a clear path from concept to launch.
                </p>
              </div>

              <div className="flex flex-col gap-4">
                <Separator className="bg-border-dark" />
                <div className="flex flex-col gap-3 body-6 text-outline-variant">
                  <div className="flex items-center gap-3">
                    <EnvelopeSimple weight="bold" className="size-5 text-mint shrink-0" />
                    <span>Direct conversation with engineers · No scripted sales pitch</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <ShieldCheck weight="bold" className="size-5 text-mint shrink-0" />
                    <span>100% IP ownership · Cancel anytime · NDA ready before kickoff</span>
                  </div>
                </div>
              </div>
            </div>

            <Card className="lg:col-span-7 bg-navy-panel ring-border-dark shadow-xl">
              <CardContent>
                <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
                  <FieldGroup className="gap-5">
                    <Field>
                      <FieldTitle id="topic-group-label" className="title-4 text-white">
                        What are we building together?
                      </FieldTitle>
                      <ToggleGroup
                        aria-labelledby="topic-group-label"
                        variant="outline"
                        spacing={2}
                        value={selectedTopic ? [selectedTopic] : []}
                        onValueChange={(values) => {
                          const next = values[0];
                          if (next) {
                            onSelectTopic(next);
                          } else {
                            onClearTopic();
                          }
                        }}
                        className="flex-wrap w-full justify-start"
                      >
                        {TOPIC_OPTIONS.map((topic) => (
                          <ToggleGroupItem key={topic} value={topic}>
                            {topic}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </Field>

                    {selectedTopic && (
                      <Alert className="bg-navy-deep border-mint/40 text-white">
                        <AlertDescription className="font-mono caption-4 text-white">
                          Selected focus: <strong className="text-mint">{selectedTopic}</strong>
                        </AlertDescription>
                        <AlertAction>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            onClick={onClearTopic}
                            aria-label="Clear focus area"
                            className="text-outline-variant hover:text-white"
                          >
                            <X weight="bold" />
                          </Button>
                        </AlertAction>
                      </Alert>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field data-invalid={Boolean(fieldErrors.name) || undefined}>
                        <FieldLabel htmlFor="contact-name" className="title-4 text-white">
                          Your Name <span className="text-mint">*</span>
                        </FieldLabel>
                        <Input
                          ref={nameInputRef}
                          id="contact-name"
                          name="name"
                          type="text"
                          required
                          maxLength={100}
                          aria-invalid={Boolean(fieldErrors.name) || undefined}
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            if (fieldErrors.name) {
                              setFieldErrors((prev) => ({ ...prev, name: undefined }));
                            }
                          }}
                          placeholder="e.g. Nadia Rahman"
                        />
                        {fieldErrors.name && <FieldError>{fieldErrors.name}</FieldError>}
                      </Field>

                      <Field data-invalid={Boolean(fieldErrors.email) || undefined}>
                        <FieldLabel htmlFor="contact-email" className="title-4 text-white">
                          Work Email <span className="text-mint">*</span>
                        </FieldLabel>
                        <Input
                          ref={emailInputRef}
                          id="contact-email"
                          name="email"
                          type="email"
                          required
                          maxLength={160}
                          aria-invalid={Boolean(fieldErrors.email) || undefined}
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (fieldErrors.email) {
                              setFieldErrors((prev) => ({ ...prev, email: undefined }));
                            }
                          }}
                          placeholder="nadia@company.com"
                        />
                        {fieldErrors.email && <FieldError>{fieldErrors.email}</FieldError>}
                      </Field>
                    </div>

                    <Field>
                      <FieldLabel htmlFor="contact-company" className="title-4 text-white">
                        Company or Startup Name{' '}
                        <span className="text-outline-variant font-normal">(Optional)</span>
                      </FieldLabel>
                      <Input
                        id="contact-company"
                        name="company"
                        type="text"
                        maxLength={120}
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        placeholder="Your company or venture"
                      />
                    </Field>

                    <Field data-invalid={Boolean(fieldErrors.message) || undefined}>
                      <FieldLabel htmlFor="contact-message" className="title-4 text-white">
                        Tell us about your idea or challenge <span className="text-mint">*</span>
                      </FieldLabel>
                      <Textarea
                        ref={messageInputRef}
                        id="contact-message"
                        name="message"
                        rows={4}
                        required
                        maxLength={2000}
                        aria-invalid={Boolean(fieldErrors.message) || undefined}
                        value={message}
                        onChange={(e) => {
                          setMessage(e.target.value);
                          if (fieldErrors.message) {
                            setFieldErrors((prev) => ({ ...prev, message: undefined }));
                          }
                        }}
                        placeholder="Share what you are building, your stage (idea, MVP, or scaling), and how we can help..."
                      />
                      {fieldErrors.message && <FieldError>{fieldErrors.message}</FieldError>}
                    </Field>
                  </FieldGroup>

                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <span className="caption-4 font-mono text-outline-variant">
                      Direct reply within 24 business hours.
                    </span>

                    <Button type="submit" size="lg" disabled={isSubmitting}>
                      {isSubmitting ? (
                        <>
                          <Spinner data-icon="inline-start" />
                          <span>Sending inquiry...</span>
                        </>
                      ) : (
                        <>
                          <span>Start a project</span>
                          <ArrowUpRight
                            weight="bold"
                            data-icon="inline-end"
                            className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/button:translate-x-0.5 group-hover/button:-translate-y-0.5"
                          />
                        </>
                      )}
                    </Button>
                  </div>

                  {errorMsg && (
                    <Alert
                      variant="destructive"
                      className="bg-destructive/15 border-destructive/40"
                    >
                      <WarningCircle weight="bold" />
                      <AlertTitle className="font-mono caption-4">Unable to send inquiry</AlertTitle>
                      <AlertDescription className="font-mono caption-4">{errorMsg}</AlertDescription>
                    </Alert>
                  )}

                  {success && (
                    <Alert className="bg-mint/15 border-mint/40 text-mint">
                      <CheckCircle weight="fill" />
                      <AlertTitle className="font-mono caption-4 font-semibold">
                        Inquiry logged (Ref: {success.id})
                      </AlertTitle>
                      <AlertDescription className="font-mono caption-4 text-white/85">
                        Your note has been routed to our engineering team at hello@aisoln.biz.
                      </AlertDescription>
                    </Alert>
                  )}
                </form>
              </CardContent>
            </Card>
          </div>
        </RevealSection>
      </div>
    </section>
  );
}
