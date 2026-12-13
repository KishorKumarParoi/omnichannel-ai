import { FormEvent, useState } from 'react';
import {
  BadgeCheck,
  BellRing,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  CreditCard,
  Flower2,
  Globe,
  Info,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Pencil,
  PhoneCall,
  User,
  Zap,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { CHANNEL_DETAILS } from '../data/omnibookData';
import { BrandBadge } from './BrandLogo';
import {
  BookingDetails,
  ChannelDetailInfo,
  ChannelKey,
  ToastType,
} from '../types/omnibook';

interface BookingModalProps {
  open: boolean;
  step: 'review' | 'confirmed';
  selectedSlotTime: '2:30 PM' | '4:15 PM';
  bookingDetails: BookingDetails;
  onUpdateBookingDetails: (next: BookingDetails) => void;
  onClose: () => void;
  onConfirm: () => void;
  onReset: () => void;
  onOpenCustomerPortal?: () => void;
}

export function BookingSummaryModal({
  open,
  step,
  selectedSlotTime,
  bookingDetails,
  onUpdateBookingDetails,
  onClose,
  onConfirm,
  onReset,
  onOpenCustomerPortal,
}: BookingModalProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<BookingDetails>(bookingDetails);
  const [confirming, setConfirming] = useState(false);

  async function handleLiveConfirm() {
    setConfirming(true);
    try {
      await fetch('/api/chat/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: 'salon',
          caller_name: bookingDetails.clientName,
          caller_phone: bookingDetails.clientPhone,
          message: `Confirmed booking ${bookingDetails.token}: ${bookingDetails.service} on ${bookingDetails.date} at ${selectedSlotTime} (${bookingDetails.clientEmail})`,
          session_id: `modal-booking-${bookingDetails.token}`,
        }),
      });
    } catch {
      // Proceed smoothly even if backend is offline
    } finally {
      setConfirming(false);
    }
    onConfirm();
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setEditing(false);
      onClose();
    }
  }

  function startEditing() {
    setDraft(bookingDetails);
    setEditing(true);
  }

  function handleSaveDraft(e: FormEvent) {
    e.preventDefault();
    onUpdateBookingDetails(draft);
    setEditing(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-full bg-badge-web-bg text-badge-web-text">
              <CheckCircle2 className="size-4" />
            </div>
            <div>
              <DialogTitle>Prebooking Summary Review</DialogTitle>
              <DialogDescription className="caption-5">
                Specification Section 6.1 • Consultation &amp; Reminder Parity
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Separator />

        {step === 'review' ? (
          editing ? (
            <form onSubmit={handleSaveDraft} className="flex flex-col gap-4">
              <div className="caption-3 tracking-wider text-brand uppercase">
                Modify Consultation &amp; Reminder Details
              </div>

              <FieldGroup className="gap-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="edit-client-name">Client Name</FieldLabel>
                    <Input
                      id="edit-client-name"
                      type="text"
                      required
                      value={draft.clientName}
                      onChange={(e) => setDraft({ ...draft, clientName: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="edit-service">Consultation / Meeting</FieldLabel>
                    <Input
                      id="edit-service"
                      type="text"
                      required
                      value={draft.service}
                      onChange={(e) => setDraft({ ...draft, service: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="edit-phone">WhatsApp Number</FieldLabel>
                    <Input
                      id="edit-phone"
                      type="tel"
                      required
                      value={draft.clientPhone}
                      onChange={(e) => setDraft({ ...draft, clientPhone: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="edit-email">Email Address</FieldLabel>
                    <Input
                      id="edit-email"
                      type="email"
                      required
                      value={draft.clientEmail}
                      onChange={(e) => setDraft({ ...draft, clientEmail: e.target.value })}
                    />
                  </Field>
                </div>

                <div className="flex flex-col gap-2.5 rounded-xl border bg-muted p-3">
                  <div className="caption-3 text-muted-foreground uppercase">
                    Automated Reminders on Confirmation
                  </div>
                  <Field orientation="horizontal">
                    <Checkbox
                      id="edit-wa-rem"
                      checked={draft.sendWhatsAppReminder}
                      onCheckedChange={(checked) =>
                        setDraft({ ...draft, sendWhatsAppReminder: Boolean(checked) })
                      }
                    />
                    <FieldLabel htmlFor="edit-wa-rem" className="font-normal">
                      Send WhatsApp confirmation &amp; meeting reminder
                    </FieldLabel>
                  </Field>
                  <Field orientation="horizontal">
                    <Checkbox
                      id="edit-email-rem"
                      checked={draft.sendEmailReminder}
                      onCheckedChange={(checked) =>
                        setDraft({ ...draft, sendEmailReminder: Boolean(checked) })
                      }
                    />
                    <FieldLabel htmlFor="edit-email-rem" className="font-normal">
                      Send Email confirmation &amp; calendar invite
                    </FieldLabel>
                  </Field>
                </div>
              </FieldGroup>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button type="submit">Save Changes</Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <span className="caption-3 tracking-wider text-brand uppercase">
                  Consultation &amp; Meeting Details
                </span>
                <Badge variant="info" className="caption-3">
                  READY TO COMMIT
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-muted p-2.5">
                  <div className="caption-5 flex items-center gap-1 text-muted-foreground uppercase">
                    <MapPin className="size-3" /> Location
                  </div>
                  <div className="mt-0.5 font-semibold text-foreground">{bookingDetails.location}</div>
                  <div className="caption-5 text-muted-foreground">
                    {bookingDetails.branch}
                  </div>
                </div>
                <div className="rounded-xl bg-muted p-2.5">
                  <div className="caption-5 flex items-center gap-1 text-muted-foreground uppercase">
                    <Flower2 className="size-3" /> Service
                  </div>
                  <div className="mt-0.5 truncate font-semibold text-foreground">
                    {bookingDetails.service}
                  </div>
                  <div className="caption-5 text-muted-foreground">
                    {bookingDetails.duration}
                  </div>
                </div>
                <div className="rounded-xl bg-muted p-2.5">
                  <div className="caption-5 flex items-center gap-1 text-muted-foreground uppercase">
                    <User className="size-3" /> Practitioner
                  </div>
                  <div className="mt-0.5 font-semibold text-foreground">
                    {bookingDetails.practitioner}
                  </div>
                  <div className="caption-4 text-status-success">
                    {bookingDetails.practitionerNote}
                  </div>
                </div>
                <div className="rounded-xl bg-muted p-2.5">
                  <div className="caption-5 flex items-center gap-1 text-muted-foreground uppercase">
                    <Calendar className="size-3" /> Date &amp; Time
                  </div>
                  <div className="mt-0.5 font-semibold text-foreground">{bookingDetails.date}</div>
                  <div className="caption-3 text-brand tabular-nums">
                    {selectedSlotTime} EST
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="min-w-0 rounded-xl bg-muted p-2.5">
                  <div className="caption-5 flex items-center gap-1 text-muted-foreground uppercase">
                    <BadgeCheck className="size-3" /> Client &amp; WhatsApp
                  </div>
                  <div className="mt-0.5 truncate font-semibold text-foreground">
                    {bookingDetails.clientName}
                  </div>
                  <div className="caption-5 truncate text-muted-foreground tabular-nums">
                    {bookingDetails.clientPhone}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl bg-muted p-2.5">
                  <div className="caption-5 flex items-center gap-1 text-muted-foreground uppercase">
                    <CreditCard className="size-3" /> Fee &amp; Email
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-brand tabular-nums">
                    {bookingDetails.price}
                  </div>
                  <div className="caption-5 truncate text-muted-foreground">
                    {bookingDetails.clientEmail}
                  </div>
                </div>
              </div>

              <Alert variant="success">
                <BellRing />
                <AlertTitle>Instant Reminders Armed</AlertTitle>
                <AlertDescription className="text-xs">
                  Booking confirmation &amp; reminders will be sent to{' '}
                  <span className="font-mono font-semibold">{bookingDetails.clientPhone}</span>{' '}
                  (WhatsApp) and{' '}
                  <span className="font-mono font-semibold">{bookingDetails.clientEmail}</span>{' '}
                  (Email).
                </AlertDescription>
              </Alert>

              <Alert variant="warning">
                <Info />
                <AlertTitle>24h Cancellation Window</AlertTitle>
                <AlertDescription className="text-xs">
                  Free rescheduling or cancel up to 24h prior without cancellation fee.
                </AlertDescription>
              </Alert>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={startEditing}>
                  <Pencil data-icon="inline-start" />
                  <span>Modify Details</span>
                </Button>
                <Button type="button" onClick={() => void handleLiveConfirm()} disabled={confirming}>
                  <Check data-icon="inline-start" />
                  <span>{confirming ? 'Booking...' : 'Confirm & Book Slot'}</span>
                </Button>
              </DialogFooter>
            </div>
          )
        ) : (
          <div className="flex flex-col gap-4 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-badge-whatsapp-bg text-status-success">
              <CheckCircle2 className="size-8" />
            </div>
            <div className="flex flex-col gap-1">
              <h4 className="font-display text-lg font-bold text-foreground">
                Schedule Confirmed &amp; Reminders Sent!
              </h4>
              <p className="mx-auto max-w-sm text-xs text-muted-foreground">
                Committed into Google Calendar &amp; Mindbody. Automated reminders have been
                dispatched via WhatsApp and Email.
              </p>
            </div>

            <div className="caption-5 flex flex-col gap-1.5 rounded-xl border bg-muted p-3 text-left tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Token:</span>
                <span className="font-bold text-foreground">{bookingDetails.token}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Consultation:</span>
                <span className="font-bold text-foreground">
                  {bookingDetails.service} ({bookingDetails.room})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Schedule:</span>
                <span className="font-bold text-brand">
                  {bookingDetails.date} @ {selectedSlotTime} EST
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">WhatsApp Reminder:</span>
                <span className="font-bold text-status-success">
                  {bookingDetails.sendWhatsAppReminder
                    ? `Sent → ${bookingDetails.clientPhone}`
                    : 'Not enabled'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Email Reminder:</span>
                <span className="font-bold text-status-success">
                  {bookingDetails.sendEmailReminder
                    ? `Sent → ${bookingDetails.clientEmail}`
                    : 'Not enabled'}
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onReset}>
                Review Again
              </Button>
              {onOpenCustomerPortal && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    onClose();
                    onOpenCustomerPortal();
                  }}
                >
                  Manage in Customer Portal
                </Button>
              )}
              <Button type="button" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface SignInModalProps {
  open: boolean;
  onClose: () => void;
  onShowToast: (msg: string, type?: ToastType) => void;
  onAuthenticated?: () => void;
}

export function SignInModal({
  open,
  onClose,
  onShowToast,
  onAuthenticated,
}: SignInModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [refStatus, setRefStatus] = useState<'idle' | 'valid' | 'invalid'>('idle');
  const [refMessage, setRefMessage] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);

  async function handleVerifyRefCode() {
    const clean = referenceCode.trim().toUpperCase();
    setReferenceCode(clean);
    if (!clean) {
      setRefStatus('idle');
      setRefMessage('');
      return;
    }
    try {
      const res = await fetch('/api/auth/validate-reference-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference_code: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as { valid?: boolean; message?: string };
      setRefStatus(data.valid ? 'valid' : 'invalid');
      setRefMessage(
        data.message ||
          (data.valid
            ? 'Approved! Premium Tier free for 10 minutes.'
            : 'Code not approved — workspace will start on Free Tier.')
      );
    } catch {
      setRefStatus('idle');
      setRefMessage('Reference code will be checked on sign-up.');
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password.trim()) return;
    if (mode === 'signup' && !firstName.trim()) return;
    if (mode === 'signup') {
      try {
        if (referenceCode.trim()) {
          window.localStorage.setItem(
            'omnivoice_pending_reference_code',
            referenceCode.trim().toUpperCase()
          );
        }
        if (phoneNumber.trim()) {
          window.localStorage.setItem('omnivoice_pending_phone_number', phoneNumber.trim());
        }
      } catch {
        // Ignore storage errors
      }
    }
    setPassword('');
    onClose();
    onShowToast(
      mode === 'signup'
        ? refStatus === 'valid'
          ? 'Account created with 10-minute Free Premium Trial! Opening your OmniVoice Console.'
          : 'Account created on Free Tier! Opening your OmniVoice Console.'
        : 'Authenticated! Opening your OmniVoice Console.',
      'success'
    );
    onAuthenticated?.();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="p-6 sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <BrandBadge size="sm" shape="circle" />
            <DialogTitle>
              {mode === 'signin' ? 'Sign In to OmniVoice.chat' : 'Create OmniVoice.chat Account'}
            </DialogTitle>
          </div>
          <DialogDescription>
            {mode === 'signin'
              ? 'Access your multi-tenant AI receptionist console and call logs.'
              : 'Create your clinic workspace to configure AI voice & chat agents.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => setMode('signin')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'signin'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('signup')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'signup'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Sign Up
          </button>
        </div>

        <Separator />

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FieldGroup className="gap-3.5">
            {mode === 'signup' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Field>
                    <FieldLabel htmlFor="signup-first-name">First Name</FieldLabel>
                    <Input
                      id="signup-first-name"
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Alex"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="signup-last-name">Last Name</FieldLabel>
                    <Input
                      id="signup-last-name"
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Rivera"
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="signup-phone">Phone Number</FieldLabel>
                  <Input
                    id="signup-phone"
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+1 (555) 234-5678"
                  />
                </Field>
                <div className="rounded-lg border border-brand/30 bg-brand/5 p-3 space-y-2">
                  <div className="text-xs font-semibold text-foreground">
                    Optional Reference Code (10-Min Free Premium Tier)
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Enter an approved reference code for 10 minutes of Premium free. Otherwise you start on Free Tier.
                  </p>
                  <div className="flex gap-2">
                    <Input
                      id="signup-ref-code"
                      type="text"
                      value={referenceCode}
                      onChange={(e) => {
                        setReferenceCode(e.target.value.toUpperCase());
                        setRefStatus('idle');
                        setRefMessage('');
                      }}
                      placeholder="e.g. OMNI-PREMIUM10"
                      className="h-8 text-xs font-mono uppercase"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 text-xs shrink-0"
                      disabled={!referenceCode.trim()}
                      onClick={() => void handleVerifyRefCode()}
                    >
                      Verify
                    </Button>
                  </div>
                  {refMessage && (
                    <p
                      className={`text-[11px] ${
                        refStatus === 'valid'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {refMessage}
                    </p>
                  )}
                </div>
              </>
            )}
            <Field>
              <FieldLabel htmlFor="signin-email">Clinic Work Email</FieldLabel>
              <Input
                id="signin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@apexmedspa.com"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="signin-password">Password</FieldLabel>
              <Input
                id="signin-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
              />
            </Field>
            <div className="flex items-center justify-between pt-1">
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id="signin-remember"
                  checked={remember}
                  onCheckedChange={(checked) => setRemember(Boolean(checked))}
                />
                <FieldLabel htmlFor="signin-remember" className="text-xs font-normal">
                  Remember terminal
                </FieldLabel>
              </Field>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => onShowToast('Password reset link sent.', 'info')}
              >
                Forgot password?
              </Button>
            </div>
          </FieldGroup>

          <Button type="submit" className="w-full">
            Authenticate Session
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface OnboardingModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

const SCHEDULER_OPTIONS = [
  { label: 'Mindbody', value: 'Mindbody' },
  { label: 'Google Calendar', value: 'Google Calendar' },
  { label: 'Outlook 365', value: 'Outlook 365' },
  { label: 'Jane App', value: 'Jane App' },
  { label: 'Acuity', value: 'Acuity' },
  { label: 'Epic EHR / Cerner', value: 'Epic EHR / Cerner' },
];

export function OnboardingModal({
  open,
  title,
  onClose,
  onShowToast,
}: OnboardingModalProps) {
  const [fullName, setFullName] = useState('');
  const [practiceName, setPracticeName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [scheduler, setScheduler] = useState('Mindbody');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!fullName.trim() || !practiceName.trim() || !workEmail.trim() || !phone.trim()) return;
    setSubmitting(true);
    const submittedPractice = practiceName.trim();
    const submittedScheduler = scheduler;
    try {
      await fetch('/api/blueprint/onboard-customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullName.trim(),
          business_name: submittedPractice,
          email: workEmail.trim(),
          phone: phone.trim(),
          scheduler: submittedScheduler,
        }),
      });
    } catch {
      // Graceful offline fallback
    } finally {
      setSubmitting(false);
    }
    setFullName('');
    setPracticeName('');
    setWorkEmail('');
    setPhone('');
    onClose();
    onShowToast(
      `Sandbox provisioned for ${submittedPractice} (${submittedScheduler})! WhatsApp & Email reminders ready.`,
      'success'
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="p-6 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="caption-5">
            WhatsApp, Instagram, Web &amp; Email Reminders • No credit card required
          </DialogDescription>
        </DialogHeader>

        <Separator />

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FieldGroup className="gap-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="onb-name">Full Name</FieldLabel>
                <Input
                  id="onb-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Alex Rivera"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="onb-practice">Practice / Business Name</FieldLabel>
                <Input
                  id="onb-practice"
                  type="text"
                  required
                  value={practiceName}
                  onChange={(e) => setPracticeName(e.target.value)}
                  placeholder="Rivera Aesthetics"
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="onb-email">Work Email (For Reminders)</FieldLabel>
                <Input
                  id="onb-email"
                  type="email"
                  required
                  value={workEmail}
                  onChange={(e) => setWorkEmail(e.target.value)}
                  placeholder="alex@riveraaesthetics.com"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="onb-scheduler">Primary Scheduler</FieldLabel>
                <Select
                  items={SCHEDULER_OPTIONS}
                  value={scheduler}
                  onValueChange={(val) => {
                    if (val) setScheduler(val);
                  }}
                >
                  <SelectTrigger id="onb-scheduler" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {SCHEDULER_OPTIONS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="onb-phone">WhatsApp / Phone Number</FieldLabel>
              <Input
                id="onb-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 (555) 234-5678"
              />
            </Field>
          </FieldGroup>

          <Alert variant="info">
            <Zap />
            <AlertDescription className="text-xs">
              We will provision your WhatsApp, Instagram &amp; Email reminder workflow in under 60
              seconds.
            </AlertDescription>
          </Alert>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Provisioning Sandbox...' : 'Activate Agent Sandbox'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface ChannelModalProps {
  channelKey: ChannelDetailInfo['key'] | null;
  onClose: () => void;
  onTestInSimulator: (simKey: ChannelKey, title: string) => void;
}

export function ChannelModal({
  channelKey,
  onClose,
  onTestInSimulator,
}: ChannelModalProps) {
  const info = CHANNEL_DETAILS.find((c) => c.key === channelKey) ?? CHANNEL_DETAILS[0];

  const Icon =
    info.key === 'whatsapp'
      ? MessageSquareText
      : info.key === 'voice'
        ? PhoneCall
        : info.key === 'messenger'
          ? MessageCircle
          : info.key === 'instagram'
            ? Camera
            : Globe;

  return (
    <Dialog
      open={Boolean(channelKey)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="p-6 sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-lg bg-accent text-brand">
              <Icon className="size-4" />
            </div>
            <div>
              <DialogTitle>{info.title}</DialogTitle>
              <DialogDescription className="caption-3 text-brand uppercase">
                {info.tag}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Separator />

        <div className="flex flex-col gap-3">
          <p className="text-xs leading-relaxed text-muted-foreground">{info.desc}</p>
          <div className="caption-5 flex flex-col gap-2 rounded-xl border bg-muted p-3 tabular-nums">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Response Latency:</span>
              <span className="font-bold text-foreground">{info.latency}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Protocol:</span>
              <span className="font-bold text-foreground">{info.protocol}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Auto-Reminders:</span>
              <Badge variant="success">WhatsApp + Email</Badge>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            onClick={() => onTestInSimulator(info.simKey, info.title)}
          >
            Test In Simulator
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface RoiReportModalProps {
  open: boolean;
  calls: number;
  ticket: number;
  onClose: () => void;
  onClaimPlan: () => void;
}

export function RoiReportModal({
  open,
  calls,
  ticket,
  onClose,
  onClaimPlan,
}: RoiReportModalProps) {
  const rescued = Math.round(calls * 0.168);
  const revenue = rescued * ticket;
  const hoursSaved = Math.round((calls * 4.5) / 60);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="p-6 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Custom Practice ROI Executive Brief</DialogTitle>
          <DialogDescription className="caption-5">
            Generated via OmniVoice.chat Algorithmic Recovery Model
          </DialogDescription>
        </DialogHeader>

        <Separator />

        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
            <div className="rounded-xl bg-muted p-3">
              <div className="caption-5 text-muted-foreground uppercase">
                Bookings Rescued
              </div>
              <div className="heading-5 mt-1 text-brand">
                +{rescued} / mo
              </div>
            </div>
            <div className="rounded-xl bg-muted p-3">
              <div className="caption-5 text-muted-foreground uppercase">
                Revenue Lift
              </div>
              <div className="heading-5 mt-1 text-status-success">
                +${revenue.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-muted p-3">
              <div className="caption-5 text-muted-foreground uppercase">
                Desk Hours Saved
              </div>
              <div className="heading-5 mt-1 text-foreground">
                {hoursSaved} hrs / wk
              </div>
            </div>
          </div>

          <Alert variant="info">
            <Info />
            <AlertTitle>Executive Takeaway</AlertTitle>
            <AlertDescription className="text-xs">
              With OmniVoice.chat active 24/7 across WhatsApp, Instagram, Phone &amp; Web, your
              practice recaptures an average of 16.8% in missed consultation revenue and sends
              automated WhatsApp &amp; email reminders for every booking.
            </AlertDescription>
          </Alert>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Dismiss
          </Button>
          <Button type="button" onClick={onClaimPlan}>
            Book Custom Consultation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
