import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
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
import { Separator } from '@/components/ui/separator';
import { ChannelDetailInfo, ToastType } from '../types/omnibook';
import { BrandLockup } from './BrandLogo';

interface FooterProps {
  onShowToast: (message: string, type?: ToastType) => void;
  onSelectChannel: (key: ChannelDetailInfo['key']) => void;
  onOpenOnboarding: (title: string) => void;
  onOpenWorkspace: () => void;
}

type InfoModalKind = 'privacy' | 'terms' | 'security' | 'status' | null;

const MODAL_CONTENT: Record<
  Exclude<InfoModalKind, null>,
  { title: string; subtitle: string; body: string; badge: string }
> = {
  privacy: {
    title: 'Privacy Policy',
    subtitle: 'Tenant-isolated data protection & zero model training',
    badge: 'HIPAA & GDPR Aligned',
    body: 'OmniVoice.chat processes voice transcripts, messaging threads, and booking metadata solely on behalf of your tenant workspace. We never sell customer records or use client conversations to train shared foundation models.',
  },
  terms: {
    title: 'Terms of Service',
    subtitle: '99.99% SLA & flexible monthly subscriptions',
    badge: 'Standard BAA Available',
    body: 'Workspaces operate on transparent monthly usage plans with zero long-term lock-in. Enterprise healthcare and regulated clinics may execute a mutual Business Associate Agreement (BAA) before enabling production telephony.',
  },
  security: {
    title: 'Security & Compliance',
    subtitle: 'Encryption in transit and at rest across all 5 channels',
    badge: 'SOC 2 Type II Controls',
    body: 'All inbound SIP/WebRTC audio, WhatsApp Cloud webhooks, and calendar tokens are protected with TLS 1.3 transport encryption, AES-256 storage encryption, role-based workspace permissions, and immutable audit logs.',
  },
  status: {
    title: 'System Status',
    subtitle: 'Real-time omnichannel infrastructure telemetry',
    badge: 'All Systems Operational',
    body: 'Voice SIP Trunks, WhatsApp Cloud API, Instagram Graph Webhooks, Meta Messenger, Web Concierge Socket, and Calendar Lock Engine are operating at 99.99% uptime with P95 lock latency under 24ms.',
  },
};

export function Footer({
  onSelectChannel,
  onOpenOnboarding,
  onOpenWorkspace,
}: FooterProps) {
  const [openModal, setOpenModal] = useState<InfoModalKind>(null);
  const activeDoc = openModal ? MODAL_CONTENT[openModal] : null;

  return (
    <footer className="w-full border-t bg-surface-footer text-foreground">
      <div className="mx-auto max-w-7xl px-6 py-14 lg:px-12">
        <div className="grid grid-cols-1 gap-10 pb-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="flex max-w-sm flex-col gap-3 lg:col-span-5">
            <a href="#" className="inline-flex w-fit items-center">
              <BrandLockup size="md" />
            </a>
            <p className="body-6 text-muted-foreground">
              24/7 AI voice and messaging receptionist for appointment businesses. Part of
              our product suite built at{' '}
              <span className="font-semibold text-foreground">omnivoice.chat</span>.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenWorkspace}
                className="rounded-full bg-background"
              >
                Open Workspace
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => onOpenOnboarding('Book OmniVoice.chat Demo')}
                className="rounded-full"
              >
                Book a Demo
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 lg:col-span-2">
            <h4 className="caption-3 tracking-wider text-foreground uppercase">
              Product
            </h4>
            <a
              href="#simulator"
              className="text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Live Demo
            </a>
            <a
              href="#capabilities"
              className="text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Capabilities
            </a>
            <a
              href="#channels"
              className="text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Channels
            </a>
            <a
              href="#roi-calculator"
              className="text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              ROI Calculator
            </a>
          </div>

          <div className="flex flex-col gap-2.5 lg:col-span-3">
            <h4 className="caption-3 tracking-wider text-foreground uppercase">
              Channels
            </h4>
            <button
              type="button"
              onClick={() => onSelectChannel('voice')}
              className="cursor-pointer text-left text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Voice &amp; SIP Telephony
            </button>
            <button
              type="button"
              onClick={() => onSelectChannel('whatsapp')}
              className="cursor-pointer text-left text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              WhatsApp Booking
            </button>
            <button
              type="button"
              onClick={() => onSelectChannel('instagram')}
              className="cursor-pointer text-left text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Instagram DM Agent
            </button>
            <button
              type="button"
              onClick={() => onSelectChannel('messenger')}
              className="cursor-pointer text-left text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Meta Messenger
            </button>
            <button
              type="button"
              onClick={() => onSelectChannel('web')}
              className="cursor-pointer text-left text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Web Chat Concierge
            </button>
          </div>

          <div className="flex flex-col gap-2.5 lg:col-span-2">
            <h4 className="caption-3 tracking-wider text-foreground uppercase">
              Support
            </h4>
            <a
              href="#book-appointment"
              className="text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Book a Call
            </a>
            <a
              href="#faq"
              className="text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              FAQ
            </a>
            <button
              type="button"
              onClick={() => setOpenModal('security')}
              className="cursor-pointer text-left text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              Security
            </button>
            <button
              type="button"
              onClick={() => setOpenModal('status')}
              className="cursor-pointer text-left text-sm text-muted-foreground transition-colors hover:text-brand"
            >
              System Status
            </button>
          </div>
        </div>

        <Separator />

        <div className="flex flex-col items-center justify-between gap-3 pt-6 text-xs text-muted-foreground sm:flex-row">
          <p className="font-mono">© 2026 OmniVoice.chat. All rights reserved.</p>
          <div className="flex items-center gap-6 font-mono">
            <button
              type="button"
              onClick={() => setOpenModal('privacy')}
              className="cursor-pointer transition-colors hover:text-foreground"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setOpenModal('terms')}
              className="cursor-pointer transition-colors hover:text-foreground"
            >
              Terms of Service
            </button>
          </div>
        </div>
      </div>

      <Dialog
        open={openModal !== null}
        onOpenChange={(open) => {
          if (!open) setOpenModal(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {activeDoc && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <Badge variant="info">{activeDoc.badge}</Badge>
                </div>
                <DialogTitle>{activeDoc.title}</DialogTitle>
                <DialogDescription>{activeDoc.subtitle}</DialogDescription>
              </DialogHeader>
              <Alert variant="success">
                <ShieldCheck />
                <AlertTitle>Verified Platform Policy</AlertTitle>
                <AlertDescription>{activeDoc.body}</AlertDescription>
              </Alert>
              <DialogFooter>
                <DialogClose render={<Button size="sm" />}>Close</DialogClose>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </footer>
  );
}
