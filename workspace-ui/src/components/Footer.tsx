import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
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
import { ChannelDetailInfo, ToastType } from '../types/omnibook';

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

function FooterDoodles({ reducedMotion }: { reducedMotion: boolean }) {
  const [paused, setPaused] = useState(false);

  const doodles = [
    {
      id: 'greeting',
      label: '24/7 Greeting',
      dotColor: '#FF2E88',
      delay: 0,
      render: (
        <svg viewBox="0 0 64 68" className="h-12 w-12 sm:h-14 sm:w-14 drop-shadow-md" aria-hidden="true">
          <path d="M14 26 C8 20, 8 11, 13 10 C17 9, 19 16, 21 22" fill="#FF2E88" />
          <path d="M50 26 C56 20, 56 11, 51 10 C47 9, 45 16, 43 22" fill="#FF2E88" />
          <rect x="15" y="13" width="34" height="39" rx="17" fill="#FF2E88" />
          <ellipse cx="25" cy="54" rx="5.5" ry="4" fill="#E11D74" />
          <ellipse cx="39" cy="54" rx="5.5" ry="4" fill="#E11D74" />
          <path d="M24 27 Q26.5 23.5 29 27" fill="none" stroke="#1C0C17" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M35 27 Q37.5 23.5 40 27" fill="none" stroke="#1C0C17" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="21" cy="31" r="2.2" fill="#FF8EC0" opacity="0.7" />
          <circle cx="43" cy="31" r="2.2" fill="#FF8EC0" opacity="0.7" />
          <path d="M29.5 32 Q32 34.5 34.5 32" fill="none" stroke="#1C0C17" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'receptionist',
      label: 'AI Receptionist',
      dotColor: '#247BFF',
      delay: 0.2,
      render: (
        <svg viewBox="0 0 76 82" className="h-16 w-16 sm:h-[70px] sm:w-[70px] drop-shadow-lg" aria-hidden="true">
          <path d="M55 34 C66 26, 70 11, 63 8 C58 6, 53 16, 51 24" fill="#247BFF" />
          <path d="M19 38 C12 40, 12 50, 20 51" fill="#1D66DB" />
          <rect x="16" y="13" width="42" height="52" rx="21" fill="#247BFF" />
          <ellipse cx="29" cy="67" rx="7" ry="4.5" fill="#1859C5" />
          <ellipse cx="45" cy="67" rx="7" ry="4.5" fill="#1859C5" />
          <circle cx="31" cy="30" r="3" fill="#0B1933" />
          <circle cx="43" cy="30" r="3" fill="#0B1933" />
          <circle cx="32" cy="29" r="0.9" fill="#FFFFFF" />
          <circle cx="44" cy="29" r="0.9" fill="#FFFFFF" />
          <path d="M34 36 Q37 39 40 36" fill="none" stroke="#0B1933" strokeWidth="2" strokeLinecap="round" />
          <rect x="24" y="42" width="26" height="17" rx="4" fill="#FFFFFF" />
          <rect x="28" y="46" width="10" height="2.6" rx="1.3" fill="#247BFF" />
          <rect x="28" y="51" width="16" height="2.4" rx="1.2" fill="#93C5FD" />
          <circle cx="45" cy="47.3" r="2.2" fill="#10B981" />
        </svg>
      ),
    },
    {
      id: 'scheduler',
      label: 'Zero Missed Calls',
      dotColor: '#16D26E',
      delay: 0.4,
      render: (
        <svg viewBox="0 0 64 68" className="h-12 w-12 sm:h-14 sm:w-14 drop-shadow-md" aria-hidden="true">
          <rect x="16" y="16" width="32" height="38" rx="16" fill="#16D26E" />
          <ellipse cx="14.5" cy="38" rx="3.5" ry="6" fill="#11B45D" />
          <ellipse cx="49.5" cy="38" rx="3.5" ry="6" fill="#11B45D" />
          <ellipse cx="26" cy="56" rx="5.5" ry="3.8" fill="#0F9C50" />
          <ellipse cx="38" cy="56" rx="5.5" ry="3.8" fill="#0F9C50" />
          <rect x="20" y="25" width="11" height="8" rx="3" fill="#0D1F17" />
          <rect x="33" y="25" width="11" height="8" rx="3" fill="#0D1F17" />
          <rect x="30.5" y="28" width="3" height="2" fill="#0D1F17" />
          <circle cx="24" cy="28" r="1.1" fill="#A7F3D0" />
          <circle cx="37" cy="28" r="1.1" fill="#A7F3D0" />
          <path d="M29.5 37.5 Q32 39.5 35 37" fill="none" stroke="#0D1F17" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      ),
    },
  ];

  return (
    <div
      className="relative z-20 h-28 w-full overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <motion.div
        className="absolute bottom-1 left-0 flex items-end gap-10 sm:gap-16"
        animate={
          reducedMotion || paused
            ? undefined
            : { x: ['-420px', '105vw'] }
        }
        transition={
          reducedMotion
            ? undefined
            : { duration: 20, repeat: Infinity, ease: 'linear' }
        }
      >
        {doodles.map((doodle) => (
          <motion.div
            key={doodle.id}
            animate={
              reducedMotion
                ? undefined
                : { y: [0, -6, 0], rotate: [-2, 2, -2] }
            }
            transition={
              reducedMotion
                ? undefined
                : { duration: 0.62, repeat: Infinity, ease: 'easeInOut', delay: doodle.delay }
            }
            className="flex flex-col items-center"
          >
            <span className="relative mb-2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-900/15 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-900 shadow-md">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: doodle.dotColor }}
              />
              {doodle.label}
              <span className="absolute -bottom-2.5 left-1/2 h-2.5 w-[3px] -translate-x-1/2 rounded bg-amber-600" />
            </span>
            {doodle.render}
          </motion.div>
        ))}
      </motion.div>
    </div>
  );
}

export function Footer({
  onSelectChannel,
  onOpenOnboarding,
  onOpenWorkspace,
}: FooterProps) {
  const [openModal, setOpenModal] = useState<InfoModalKind>(null);
  const activeDoc = openModal ? MODAL_CONTENT[openModal] : null;
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <footer className="relative w-full overflow-hidden bg-[#142a1e] text-[#c7ddd0]">
      {/* Top night-sky backdrop + sweeping curved evergreen hill */}
      <div className="relative w-full bg-gradient-to-b from-[#151f3b] via-[#172342] to-[#1a294d] pt-16 sm:pt-20">
        {/* 3 playful doodles perched on the hill crest */}
        <div className="relative z-20 -mb-6 sm:-mb-8">
          <FooterDoodles reducedMotion={reducedMotion} />
        </div>

        {/* Double-layer sweeping SVG hill */}
        <div className="relative z-10 w-full leading-none">
          <svg
            viewBox="0 0 1440 130"
            preserveAspectRatio="none"
            className="block h-16 w-full sm:h-24 md:h-28"
            aria-hidden="true"
          >
            {/* Subtle lighter ridge behind the main hill */}
            <path
              d="M0,78 C360,18 680,10 1040,56 C1220,78 1345,76 1440,62 L1440,130 L0,130 Z"
              fill="#1d3d2b"
            />
            {/* Main deep evergreen hill foreground */}
            <path
              d="M0,96 C380,34 720,26 1080,72 C1250,94 1365,92 1440,80 L1440,130 L0,130 Z"
              fill="#142a1e"
            />
          </svg>
        </div>
      </div>

      {/* Main evergreen footer links bar */}
      <div className="relative z-10 mx-auto max-w-6xl px-6 pt-12 pb-10 sm:pt-16 sm:pb-12">
        <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
          {/* Left: Mini mascot icon + copyright */}
          <div className="flex items-center gap-2.5 text-xs text-[#9cb9a8]">
            <button
              type="button"
              onClick={onOpenWorkspace}
              aria-label="Open OmniVoice Workspace"
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-[#247BFF] text-white shadow-sm transition-transform hover:scale-105"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                <circle cx="9" cy="11" r="1.7" fill="#0B1933" />
                <circle cx="15" cy="11" r="1.7" fill="#0B1933" />
                <path
                  d="M9.5 15 Q12 17 14.5 15"
                  fill="none"
                  stroke="#0B1933"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <span className="font-medium tracking-tight text-[#b6cfc0]">
              OmniVoice Inc. 2026. All Rights Reserved
            </span>
          </div>

          {/* Right: Compact editorial links + LinkedIn badge */}
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5 text-xs text-[#9cb9a8]"
          >
            <a
              href="#simulator"
              className="transition-colors hover:text-white"
            >
              How it works
            </a>
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Workspace
            </button>
            <a
              href="#capabilities"
              className="transition-colors hover:text-white"
            >
              Capabilities
            </a>
            <button
              type="button"
              onClick={() => onSelectChannel('voice')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Channels
            </button>
            <a
              href="#faq"
              className="transition-colors hover:text-white"
            >
              FAQ
            </a>
            <a
              href="#roi-calculator"
              className="transition-colors hover:text-white"
            >
              ROI
            </a>
            <button
              type="button"
              onClick={() => setOpenModal('security')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Security
            </button>
            <button
              type="button"
              onClick={() => setOpenModal('status')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Status
            </button>
            <button
              type="button"
              onClick={() => setOpenModal('privacy')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setOpenModal('terms')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => onOpenOnboarding('Book OmniVoice.chat Demo')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Support
            </button>
            <a
              href="https://omnivoice.chat/workspace"
              onClick={(e) => {
                e.preventDefault();
                onOpenWorkspace();
              }}
              aria-label="OmniVoice LinkedIn & Workspace"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/8 text-[11px] font-bold text-[#c7ddd0] transition-colors hover:bg-white/15 hover:text-white"
            >
              in
            </a>
          </nav>
        </div>
      </div>

      {/* Giant edge-to-edge halftone dot-matrix "OmniVoice" wordmark */}
      <div className="relative mx-auto w-full max-w-[1440px] select-none overflow-hidden px-3 pt-2">
        <svg
          viewBox="0 0 1200 215"
          className="block w-full translate-y-[10%]"
          role="img"
          aria-label="OmniVoice"
        >
          <defs>
            <pattern
              id="omnivoice-dot-matrix"
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
            >
              <rect
                x="0.8"
                y="0.8"
                width="4.4"
                height="4.4"
                rx="0.9"
                fill="#8fb8a0"
                fillOpacity="0.48"
              />
            </pattern>
            <linearGradient id="omnivoice-wordmark-fade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="72%" stopColor="#ffffff" stopOpacity="0.82" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.32" />
            </linearGradient>
            <mask id="omnivoice-fade-mask">
              <rect width="1200" height="215" fill="url(#omnivoice-wordmark-fade)" />
            </mask>
          </defs>
          <text
            x="600"
            y="192"
            textAnchor="middle"
            fill="url(#omnivoice-dot-matrix)"
            mask="url(#omnivoice-fade-mask)"
            fontFamily="ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Inter', sans-serif"
            fontSize="228"
            fontWeight="700"
            letterSpacing="-8"
          >
            OmniVoice
          </text>
        </svg>
      </div>

      {/* Legal & Status Document Modal */}
      <Dialog open={Boolean(activeDoc)} onOpenChange={(open) => !open && setOpenModal(null)}>
        <DialogContent className="sm:max-w-lg">
          {activeDoc && (
            <>
              <DialogHeader>
                <div className="mb-1 flex items-center gap-2">
                  <Badge variant="default">{activeDoc.badge}</Badge>
                </div>
                <DialogTitle>{activeDoc.title}</DialogTitle>
                <DialogDescription>{activeDoc.subtitle}</DialogDescription>
              </DialogHeader>
              <p className="body-6 leading-relaxed text-foreground">
                {activeDoc.body}
              </p>
              <Alert>
                <ShieldCheck />
                <AlertTitle>Enterprise Verification</AlertTitle>
                <AlertDescription>
                  Need a custom DPA, HIPAA BAA, or penetration test summary? Contact{' '}
                  <span className="font-semibold text-foreground">
                    security@omnivoice.chat
                  </span>
                  .
                </AlertDescription>
              </Alert>
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" />}>
                  Close
                </DialogClose>
                <Button
                  type="button"
                  onClick={() => {
                    setOpenModal(null);
                    onOpenOnboarding(`Request ${activeDoc.title} Packet`);
                  }}
                >
                  Request Documentation
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </footer>
  );
}
