import { FormEvent, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  BellRing,
  Calendar,
  CheckCircle2,
  Clock,
  Mail,
  MessageSquareText,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { bookAppointmentApi } from '../data/apiClient';
import { ToastType } from '../types/omnibook';

interface BookAppointmentSectionProps {
  onShowToast: (message: string, type?: ToastType) => void;
  onAppointmentBooked: (summary: {
    name: string;
    dateLabel: string;
    timeSlot: string;
    whatsapp: string;
    email: string;
  }) => void;
  onOpenCustomerPortal?: () => void;
}

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const MEETING_TYPES = [
  { id: 'quote', label: '15m Discovery & Custom Quote', duration: '15 min' },
  { id: 'demo', label: '30m Live Practice Demo', duration: '30 min' },
  { id: 'arch', label: '45m Multi Channel Setup', duration: '45 min' },
] as const;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d()\s.-]{7,20}$/;

type BookingFieldErrors = Partial<Record<'fullName' | 'businessName' | 'whatsapp' | 'email', string>>;

const TIME_SLOTS = ['10:00 AM', '11:30 AM', '2:00 PM', '3:30 PM', '4:45 PM', '6:00 PM'];

const CHANNEL_OPTIONS = ['WhatsApp', 'Instagram DM', 'Messenger', 'Web Chat', 'Voice Call'];

function getUpcomingDays(): { id: string; dayName: string; dateLabel: string }[] {
  const days: { id: string; dayName: string; dateLabel: string }[] = [];
  const cursor = new Date();
  while (days.length < 5) {
    cursor.setDate(cursor.getDate() + 1);
    const dayOfWeek = cursor.getDay();
    if (dayOfWeek !== 0) {
      const dayName = cursor.toLocaleDateString('en-US', { weekday: 'short' });
      const dateLabel = cursor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      days.push({
        id: cursor.toISOString().split('T')[0],
        dayName,
        dateLabel,
      });
    }
  }
  return days;
}

export function BookAppointmentSection({
  onShowToast,
  onAppointmentBooked,
  onOpenCustomerPortal,
}: BookAppointmentSectionProps) {
  const upcomingDays = useMemo(() => getUpcomingDays(), []);

  const [meetingType, setMeetingType] = useState<string>(MEETING_TYPES[0].id);
  const [selectedDayId, setSelectedDayId] = useState<string>(upcomingDays[0]?.id ?? 'day-1');
  const [selectedTime, setSelectedTime] = useState<string>('2:00 PM');
  const [selectedChannels, setSelectedChannels] = useState<string[]>([
    'WhatsApp',
    'Instagram DM',
  ]);

  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<BookingFieldErrors>({});

  const [confirmedBooking, setConfirmedBooking] = useState<{
    token: string;
    meetingLabel: string;
    dateLabel: string;
    time: string;
    name: string;
    business: string;
    email: string;
    whatsapp: string;
  } | null>(null);

  const activeDay = upcomingDays.find((d) => d.id === selectedDayId) ?? upcomingDays[0];
  const activeMeeting = MEETING_TYPES.find((m) => m.id === meetingType) ?? MEETING_TYPES[0];

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: BookingFieldErrors = {};

    if (fullName.trim().length < 2) {
      nextErrors.fullName = 'Please enter your full name.';
    }
    if (businessName.trim().length < 2) {
      nextErrors.businessName = 'Please enter your company or practice name.';
    }
    if (!PHONE_REGEX.test(whatsapp.trim())) {
      nextErrors.whatsapp = 'Enter a valid WhatsApp phone number.';
    }
    if (!EMAIL_REGEX.test(email.trim())) {
      nextErrors.email = 'Enter a valid email address for the calendar invite.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    const dateText = `${activeDay.dayName}, ${activeDay.dateLabel}`;
    const { data: booked } = await bookAppointmentApi({
      customerName: fullName.trim(),
      businessName: businessName.trim(),
      email: email.trim(),
      phone: whatsapp.trim(),
      service: activeMeeting.label,
      dateLabel: dateText,
      timeSlot: selectedTime,
      channels: selectedChannels,
      notes: notes.trim() || undefined,
    });

    setConfirmedBooking({
      token: booked.token,
      meetingLabel: activeMeeting.label,
      dateLabel: dateText,
      time: selectedTime,
      name: fullName.trim(),
      business: businessName.trim(),
      email: email.trim(),
      whatsapp: whatsapp.trim(),
    });

    onAppointmentBooked({
      name: fullName.trim(),
      dateLabel: dateText,
      timeSlot: selectedTime,
      whatsapp: whatsapp.trim(),
      email: email.trim(),
    });

    onShowToast(
      `Appointment booked for ${dateText} at ${selectedTime}. WhatsApp and Email reminders sent.`,
      'success'
    );
  }

  function handleBookAnother() {
    setConfirmedBooking(null);
    setFieldErrors({});
    setFullName('');
    setBusinessName('');
    setEmail('');
    setWhatsapp('');
    setNotes('');
  }

  return (
    <section id="book-appointment" className="w-full scroll-mt-20 bg-background py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          <Badge variant="warning" className="caption-3 mb-3 px-3 py-1 uppercase">
            Tailored Onboarding &amp; Setup
          </Badge>
          <h2 className="heading-2 text-foreground">
            Book an appointment with our team
          </h2>
          <p className="body-6 mt-3 text-muted-foreground sm:text-base">
            Schedule a live OmniVoice.chat walkthrough below. Your calendar invite and reminders
            will be dispatched automatically via WhatsApp and email.
          </p>
          {onOpenCustomerPortal && (
            <div className="mt-4">
              <Button type="button" variant="outline" size="sm" onClick={onOpenCustomerPortal}>
                Already booked? Look up, reschedule, or request a callback →
              </Button>
            </div>
          )}
        </div>

        <motion.div
          initial={false}
          whileInView={{ opacity: 1, transform: 'translateY(0px)' }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
          className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12"
        >
          {/* LEFT: Slot Selector */}
          <div className="rc-pastel-peach-lavender flex flex-col justify-between gap-5 rounded-3xl border p-6 sm:p-7 lg:col-span-5">
            <div className="flex flex-col gap-5">
              <div>
                <div className="caption-3 mb-2.5 flex items-center gap-1.5 tracking-wider text-badge-voice-text uppercase">
                  <UserCheck className="size-4 text-brand-orange" />
                  <span>1. Select Consultation Type</span>
                </div>
                <div className="flex flex-col gap-2">
                  {MEETING_TYPES.map((type) => {
                    const active = meetingType === type.id;
                    return (
                      <button
                        key={type.id}
                        type="button"
                        onClick={() => setMeetingType(type.id)}
                        className={cn(
                          'flex w-full cursor-pointer touch-manipulation items-center justify-between rounded-2xl border px-4 py-3 text-left transition-[transform,color,background-color,border-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.985] motion-reduce:active:scale-100',
                          active
                            ? 'border-brand bg-background text-foreground shadow-sm'
                            : 'border-background bg-background/75 text-muted-foreground hover:bg-background hover:text-foreground'
                        )}
                      >
                        <span className="text-xs font-semibold sm:text-sm">{type.label}</span>
                        <Badge variant="info" className="caption-3 tabular-nums">
                          {type.duration}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="caption-3 mb-2.5 flex items-center gap-1.5 tracking-wider text-badge-voice-text uppercase">
                  <Calendar className="size-4 text-brand-orange" />
                  <span>2. Choose Date</span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {upcomingDays.map((day) => {
                    const active = selectedDayId === day.id;
                    return (
                      <button
                        key={day.id}
                        type="button"
                        onClick={() => setSelectedDayId(day.id)}
                        className={cn(
                          'cursor-pointer touch-manipulation rounded-2xl border px-1.5 py-2.5 text-center transition-[transform,color,background-color,border-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100',
                          active
                            ? 'border-brand bg-brand text-white shadow-sm'
                            : 'border-background bg-background/85 text-foreground hover:bg-background'
                        )}
                      >
                        <div
                          className={cn(
                            'caption-5 uppercase',
                            active ? 'text-white/80' : 'text-muted-foreground'
                          )}
                        >
                          {day.dayName}
                        </div>
                        <div className="mt-0.5 text-xs font-semibold tabular-nums">
                          {day.dateLabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="caption-3 mb-2.5 flex items-center gap-1.5 tracking-wider text-badge-voice-text uppercase">
                  <Clock className="size-4 text-brand-orange" />
                  <span>3. Pick Available Time (EST)</span>
                </div>
                <ToggleGroup
                  value={[selectedTime]}
                  onValueChange={(vals) => {
                    const next = vals[0];
                    if (next) setSelectedTime(next);
                  }}
                  className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3"
                >
                  {TIME_SLOTS.map((slot) => (
                    <ToggleGroupItem
                      key={slot}
                      value={slot}
                      variant="outline"
                      className="caption-3 rounded-full bg-background/85 tabular-nums aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
                    >
                      {slot}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            </div>

            <Alert className="bg-background/90">
              <BellRing className="text-brand-orange" />
              <AlertTitle>Instant Reminder Guarantee</AlertTitle>
              <AlertDescription className="text-xs">
                Once booked, you immediately receive a WhatsApp confirmation and email calendar
                invite.
              </AlertDescription>
            </Alert>
          </div>

          {/* RIGHT: Booking Form */}
          <Card className="flex flex-col justify-center rounded-3xl p-6 shadow-[0_20px_50px_-16px_rgba(26,29,33,0.08)] sm:p-8 lg:col-span-7">
            <CardContent className="p-0">
              {confirmedBooking ? (
                <div className="flex flex-col items-center gap-5 py-6 text-center">
                  <div className="flex size-14 items-center justify-center rounded-full bg-badge-whatsapp-bg text-status-success">
                    <CheckCircle2 className="size-8" />
                  </div>
                  <div>
                    <Badge variant="success" className="caption-3 uppercase">
                      Appointment Confirmed • {confirmedBooking.token}
                    </Badge>
                    <h3 className="heading-5 mt-2 text-foreground">
                      See you on {confirmedBooking.dateLabel} at {confirmedBooking.time}
                    </h3>
                    <p className="body-6 mx-auto mt-1.5 max-w-md text-muted-foreground">
                      We reserved{' '}
                      <strong className="text-foreground">{confirmedBooking.meetingLabel}</strong>{' '}
                      for <strong className="text-foreground">{confirmedBooking.business}</strong>{' '}
                      to prepare your OmniVoice.chat setup plan.
                    </p>
                  </div>

                  <div className="grid w-full max-w-lg grid-cols-1 gap-3 text-left sm:grid-cols-2">
                    <Alert variant="success">
                      <MessageSquareText />
                      <AlertTitle className="text-xs font-semibold">WhatsApp Reminder Sent</AlertTitle>
                      <AlertDescription className="caption-5 min-w-0 tabular-nums [overflow-wrap:anywhere]">
                        {confirmedBooking.whatsapp}
                      </AlertDescription>
                    </Alert>
                    <Alert variant="info">
                      <Mail />
                      <AlertTitle className="text-xs font-semibold">Email Reminder Sent</AlertTitle>
                      <AlertDescription className="caption-5 min-w-0 [overflow-wrap:anywhere]">
                        {confirmedBooking.email}
                      </AlertDescription>
                    </Alert>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleBookAnother}
                    className="button-sm rounded-full"
                  >
                    Schedule another appointment
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
                  <CardHeader className="p-0 pb-2">
                    <CardTitle className="heading-5">
                      Your details &amp; deployment preferences
                    </CardTitle>
                    <p className="caption-5 text-muted-foreground tabular-nums">
                      Selected: <span className="font-semibold text-brand">{activeMeeting.label}</span>{' '}
                      •{' '}
                      <span className="font-semibold text-foreground">
                        {activeDay.dayName}, {activeDay.dateLabel} @ {selectedTime}
                      </span>
                    </p>
                  </CardHeader>

                  <Separator />

                  <FieldGroup className="gap-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field data-invalid={Boolean(fieldErrors.fullName) || undefined}>
                        <FieldLabel htmlFor="appt-name">Your Full Name</FieldLabel>
                        <Input
                          id="appt-name"
                          type="text"
                          required
                          aria-invalid={Boolean(fieldErrors.fullName) || undefined}
                          value={fullName}
                          onChange={(e) => {
                            setFullName(e.target.value);
                            if (fieldErrors.fullName) {
                              setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                            }
                          }}
                          placeholder="Alex Rivera"
                        />
                        {fieldErrors.fullName && <FieldError>{fieldErrors.fullName}</FieldError>}
                      </Field>
                      <Field data-invalid={Boolean(fieldErrors.businessName) || undefined}>
                        <FieldLabel htmlFor="appt-business">Company / Practice Name</FieldLabel>
                        <Input
                          id="appt-business"
                          type="text"
                          required
                          aria-invalid={Boolean(fieldErrors.businessName) || undefined}
                          value={businessName}
                          onChange={(e) => {
                            setBusinessName(e.target.value);
                            if (fieldErrors.businessName) {
                              setFieldErrors((prev) => ({ ...prev, businessName: undefined }));
                            }
                          }}
                          placeholder="Rivera Wellness Clinic"
                        />
                        {fieldErrors.businessName && (
                          <FieldError>{fieldErrors.businessName}</FieldError>
                        )}
                      </Field>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field data-invalid={Boolean(fieldErrors.whatsapp) || undefined}>
                        <FieldLabel htmlFor="appt-whatsapp">
                          WhatsApp Number (For Reminder)
                        </FieldLabel>
                        <Input
                          id="appt-whatsapp"
                          type="tel"
                          required
                          aria-invalid={Boolean(fieldErrors.whatsapp) || undefined}
                          value={whatsapp}
                          onChange={(e) => {
                            setWhatsapp(e.target.value);
                            if (fieldErrors.whatsapp) {
                              setFieldErrors((prev) => ({ ...prev, whatsapp: undefined }));
                            }
                          }}
                          placeholder="+1 (555) 234 5678"
                        />
                        {fieldErrors.whatsapp && <FieldError>{fieldErrors.whatsapp}</FieldError>}
                      </Field>
                      <Field data-invalid={Boolean(fieldErrors.email) || undefined}>
                        <FieldLabel htmlFor="appt-email">Email Address (For Invite)</FieldLabel>
                        <Input
                          id="appt-email"
                          type="email"
                          required
                          aria-invalid={Boolean(fieldErrors.email) || undefined}
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (fieldErrors.email) {
                              setFieldErrors((prev) => ({ ...prev, email: undefined }));
                            }
                          }}
                          placeholder="alex@company.com"
                        />
                        {fieldErrors.email && <FieldError>{fieldErrors.email}</FieldError>}
                      </Field>
                    </div>

                    <Field>
                      <FieldTitle id="appt-channels-label">
                        Channels You Want to Automate
                      </FieldTitle>
                      <ToggleGroup
                        multiple
                        aria-labelledby="appt-channels-label"
                        value={selectedChannels}
                        onValueChange={(vals) => {
                          if (vals.length > 0) setSelectedChannels(vals);
                        }}
                        className="flex-wrap justify-start"
                      >
                        {CHANNEL_OPTIONS.map((ch) => (
                          <ToggleGroupItem
                            key={ch}
                            value={ch}
                            variant="outline"
                            size="sm"
                            className="rounded-full text-xs font-semibold aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white"
                          >
                            {ch}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="appt-notes">
                        Workflow &amp; Setup Notes (Optional)
                      </FieldLabel>
                      <Textarea
                        id="appt-notes"
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Share your monthly booking volume, number of locations, or calendar tool..."
                      />
                    </Field>
                  </FieldGroup>

                  <Button type="submit" size="lg" className="button-md h-11 w-full rounded-full">
                    <Sparkles data-icon="inline-start" />
                    <span>Book appointment &amp; get setup plan</span>
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </section>
  );
}
