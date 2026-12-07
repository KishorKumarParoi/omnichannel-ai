import { useState } from 'react';
import { Eye, Lock, Scale, ShieldCheck } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ToastType } from '../types/omnibook';

interface TrustAndPressSectionProps {
  onShowToast: (message: string, type?: ToastType) => void;
}

const TRUST_PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Lower hallucination risk',
    desc: 'Slot times, prices, and practitioner rules are fetched straight from your live calendar API and never guessed.',
    link: 'Verify live calendar sync',
    href: '#simulator',
  },
  {
    icon: Lock,
    title: 'Tenant isolated data',
    desc: 'Each practice workspace runs with strict tenant isolation, encrypted credentials, and zero cross account model training.',
    link: 'Explore Workspace isolation',
    href: '#integrations',
  },
  {
    icon: Scale,
    title: 'Compliance ready AI',
    desc: 'Built for regulated healthcare, dental, and legal practices with HIPAA BAA readiness and SOC 2 Type II controls.',
    link: 'Book security review',
    href: '#book-appointment',
  },
  {
    icon: Eye,
    title: 'Transparent audit logs',
    desc: 'Every call transcript, WhatsApp message, and atomic slot lock is logged in real time inside your Workspace console.',
    link: 'Inspect live event stream',
    href: '#simulator',
  },
];

const COMPLIANCE_SEALS = [
  'HIPAA READY',
  'SOC 2 TYPE II',
  'PCI DSS',
  'TLS 1.3',
  'AES 256',
  'GDPR',
  '99.99% SLA',
  'BAA SUPPORT',
];

export function TrustAndPressSection({ onShowToast: _onShowToast }: TrustAndPressSectionProps) {
  const [trustCenterOpen, setTrustCenterOpen] = useState(false);

  return (
    <section id="security" className="w-full bg-background py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="rc-pastel-trust rounded-3xl border border-[#F0DFE5] p-8 sm:p-10 lg:p-12">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="heading-2 text-foreground">
              Built on a secure and reliable platform
            </h2>
            <p className="body-6 mt-3 text-muted-foreground sm:text-base">
              Trustworthy AI means protecting client privacy and calendar integrity while
              maintaining clear transparency at every touchpoint.
            </p>
            <div className="mt-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setTrustCenterOpen(true)}
                className="button-sm rounded-full border-foreground bg-transparent px-6"
              >
                Visit our Trust Center
              </Button>
            </div>
          </div>

          <div className="mx-auto mt-14 grid max-w-4xl grid-cols-1 gap-10 md:grid-cols-2">
            {TRUST_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <div key={pillar.title} className="flex flex-col items-start">
                  <div className="rc-squircle-orange mb-4 flex size-12 items-center justify-center rounded-2xl text-white">
                    <Icon className="size-6" />
                  </div>
                  <h3 className="heading-5 text-foreground">{pillar.title}</h3>
                  <p className="body-6 mt-2 text-muted-foreground">
                    {pillar.desc}
                  </p>
                  <a
                    href={pillar.href}
                    className="body-4 mt-3 text-brand underline underline-offset-4 hover:text-brand-hover"
                  >
                    {pillar.link}
                  </a>
                </div>
              );
            })}
          </div>

          <div className="mt-14 flex flex-wrap items-center justify-center gap-4 border-t border-black/10 pt-8 sm:gap-8">
            {COMPLIANCE_SEALS.map((seal) => (
              <Badge
                key={seal}
                variant="outline"
                className="caption-3 rounded-lg border-black/15 bg-background/60 px-3 py-1.5 tracking-widest"
              >
                {seal}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={trustCenterOpen} onOpenChange={setTrustCenterOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge variant="info">Trust &amp; Security</Badge>
            </div>
            <DialogTitle>OmniVoice.chat Trust Center</DialogTitle>
            <DialogDescription>
              Architecture, encryption, and healthcare compliance controls across every tenant workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Alert variant="success">
              <ShieldCheck />
              <AlertTitle>Tenant Isolation &amp; Encryption</AlertTitle>
              <AlertDescription className="text-xs">
                Transport encrypted via TLS 1.3 and resting records secured with AES 256. Zero
                cross tenant model training on voice transcripts or booking logs.
              </AlertDescription>
            </Alert>
            <Alert variant="info">
              <Scale />
              <AlertTitle>HIPAA BAA &amp; SOC 2 Type II Controls</AlertTitle>
              <AlertDescription className="text-xs">
                Role based workspace access, PII redaction toggles, and immutable audit logs are
                available for regulated clinics upon onboarding.
              </AlertDescription>
            </Alert>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>Close</DialogClose>
            <Button
              nativeButton={false}
              render={
                <a
                  href="#book-appointment"
                  onClick={() => setTrustCenterOpen(false)}
                />
              }
              size="sm"
            >
              Book security review
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
