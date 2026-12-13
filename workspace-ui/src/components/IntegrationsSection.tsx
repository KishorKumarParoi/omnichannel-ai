import { useEffect, useState } from 'react';
import { ArrowRight, Link2, Unlink } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  connectSocialProvider,
  disconnectSocialProvider,
  getSocialConnections,
  type SocialConnectionStatus,
  type SocialProvider,
} from '../data/apiClient';
import { INTEGRATIONS } from '../data/omnibookData';

interface IntegrationsSectionProps {
  onTestIntegration: (name: string, latencyMs: number) => void;
  onOpenWorkspace: () => void;
}

function OfficialIntegrationLogo({ id }: { id: string }) {
  switch (id) {
    case 'whatsapp-api':
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <circle cx="16" cy="16" r="14" fill="#25D366" />
          <path
            d="M22.2 19.1c-.3-.2-1.8-.9-2.1-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.2-1.3-.5-2.5-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6.1-.1.3-.3.5-.5.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5-.1-.2-.7-1.7-1-2.3-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.5-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1-.2-.3-.2-.6-.4z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case 'google-cal':
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <rect x="4" y="4" width="24" height="24" rx="4" fill="#FFFFFF" stroke="#E5E7EB" />
          <path d="M4 8a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v3H4V8z" fill="#4285F4" />
          <path d="M28 11v13a4 4 0 0 1-4 4h-3V11h7z" fill="#FBBC04" />
          <path d="M4 24a4 4 0 0 0 4 4h13v-5H4v1z" fill="#34A853" />
          <path d="M21 28l7-7h-7v7z" fill="#EA4335" />
          <text
            x="14.5"
            y="21"
            textAnchor="middle"
            fontSize="10"
            fontWeight="800"
            fontFamily="system-ui, sans-serif"
            fill="#1A73E8"
          >
            31
          </text>
        </svg>
      );
    case 'outlook':
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <rect x="11" y="5" width="17" height="22" rx="2.5" fill="#0364B8" />
          <path d="M11 12l8.5 5.2L28 12v12.5a2.5 2.5 0 0 1-2.5 2.5H11V12z" fill="#28A8EA" />
          <path d="M11 12l8.5 5.2L28 12V9.5A2.5 2.5 0 0 0 25.5 7H11v5z" fill="#0078D4" />
          <rect x="3" y="9" width="14" height="14" rx="2.5" fill="#0F6CBD" />
          <circle cx="10" cy="16" r="3.6" fill="none" stroke="#FFFFFF" strokeWidth="2" />
        </svg>
      );
    case 'mindbody':
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <circle cx="16" cy="16" r="14" fill="#FFF1EB" />
          <path
            d="M16 7.5c2.2 2.4 3.3 4.8 3.3 7.2 0 1.4-.5 2.6-1.3 3.5.9-2.2.3-4.3-2-6.4-2.3 2.1-2.9 4.2-2 6.4-.8-.9-1.3-2.1-1.3-3.5 0-2.4 1.1-4.8 3.3-7.2z"
            fill="#FF5A26"
          />
          <path
            d="M8.5 15.5c2.8-.6 5.2.3 7 2.6-1.5 1.1-3.3 1.4-5.2.8-1-.3-1.8-1.5-1.8-3.4zm15 0c-2.8-.6-5.2.3-7 2.6 1.5 1.1 3.3 1.4 5.2.8 1-.3 1.8-1.5 1.8-3.4z"
            fill="#FF7A00"
          />
          <circle cx="16" cy="21.5" r="2.1" fill="#E84A1F" />
        </svg>
      );
    case 'jane':
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <rect x="3" y="3" width="26" height="26" rx="8" fill="#00A99D" />
          <path
            d="M19.5 9.5v9.2c0 2.9-1.8 4.6-4.6 4.6-1.5 0-2.8-.5-3.6-1.4l1.5-1.7c.5.5 1.2.8 1.9.8 1.3 0 2.1-.8 2.1-2.3V9.5h2.7z"
            fill="#FFFFFF"
          />
          <circle cx="18.2" cy="7.3" r="1.4" fill="#FFFFFF" />
        </svg>
      );
    case 'acuity':
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <rect x="3" y="3" width="26" height="26" rx="7" fill="#1A1D21" />
          <circle cx="16" cy="16" r="7.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" />
          <path
            d="M16 11.5V16l3.2 2"
            stroke="#FF7A00"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
      );
    case 'cloud-voice':
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <circle cx="16" cy="16" r="13" fill="none" stroke="#F22F46" strokeWidth="3.2" />
          <circle cx="12.7" cy="12.7" r="2.2" fill="#F22F46" />
          <circle cx="19.3" cy="12.7" r="2.2" fill="#F22F46" />
          <circle cx="12.7" cy="19.3" r="2.2" fill="#F22F46" />
          <circle cx="19.3" cy="19.3" r="2.2" fill="#F22F46" />
        </svg>
      );
    case 'sendgrid':
    default:
      return (
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
          <rect x="6" y="14" width="6" height="6" fill="#99E1F4" />
          <rect x="6" y="20" width="6" height="6" fill="#1A82E2" />
          <rect x="12" y="14" width="6" height="6" fill="#1A82E2" />
          <rect x="12" y="20" width="6" height="6" fill="#00B3E3" />
          <rect x="12" y="8" width="6" height="6" fill="#99E1F4" />
          <rect x="18" y="8" width="6" height="6" fill="#1A82E2" />
          <rect x="18" y="14" width="6" height="6" fill="#00B3E3" />
        </svg>
      );
  }
}

const SUITE_MODULES = [
  {
    title: 'Voice & SIP Receptionist',
    desc: 'Low latency telephony with barge in handling, pronunciation awareness, and warm staff escalation.',
    tag: 'VOICE',
  },
  {
    title: 'Omnichannel Inbox & CRM',
    desc: 'Unify WhatsApp, Instagram DM, Messenger, and Web Chat threads in one multi tenant workspace.',
    tag: 'INBOX',
  },
  {
    title: 'Campaigns & Follow Ups',
    desc: 'Recover missed leads and send automated appointment reminders with custom reschedule links.',
    tag: 'REMINDERS',
  },
  {
    title: 'Analytics & Call Logs',
    desc: 'Inspect full transcripts, resolution rates, channel conversion metrics, and latency per branch.',
    tag: 'INSIGHTS',
  },
];

export function IntegrationsSection({
  onTestIntegration,
  onOpenWorkspace,
}: IntegrationsSectionProps) {
  const marqueeIntegrations = [...INTEGRATIONS, ...INTEGRATIONS];
  const [socialConnections, setSocialConnections] = useState<SocialConnectionStatus[]>([]);
  const [busyProvider, setBusyProvider] = useState<SocialProvider | null>(null);

  useEffect(() => {
    let active = true;
    getSocialConnections('lumina-demo').then(({ data }) => {
      if (active) setSocialConnections(data);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleToggleProvider(conn: SocialConnectionStatus) {
    setBusyProvider(conn.provider);
    if (conn.connected) {
      await disconnectSocialProvider('lumina-demo', conn.provider);
      setSocialConnections((prev) =>
        prev.map((item) =>
          item.provider === conn.provider
            ? { ...item, connected: false, accountName: undefined, handle: undefined }
            : item
        )
      );
    } else {
      const { data } = await connectSocialProvider('lumina-demo', conn.provider);
      setSocialConnections((prev) =>
        prev.map((item) => (item.provider === conn.provider ? data.connection : item))
      );
    }
    setBusyProvider(null);
  }

  return (
    <section
      id="integrations"
      className="w-full scroll-mt-20 overflow-hidden bg-background py-16 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <h2 className="heading-2 text-foreground">
            Connects natively to your calendar &amp; practice stack
          </h2>
          <p className="body-6 mt-2 text-muted-foreground sm:text-base">
            Click any integration below to ping its live webhook latency.
          </p>
        </div>

        <div className="rc-marquee-wrap mb-20 overflow-hidden py-3">
          <div className="rc-marquee-track items-stretch gap-4 pr-4">
            {marqueeIntegrations.map((item, idx) => (
              <button
                key={`${item.id}-${idx}`}
                type="button"
                onClick={() => onTestIntegration(item.name, item.latencyMs)}
                className="group hover-lift flex w-[172px] shrink-0 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-2xl border bg-card p-4 text-center shadow-2xs transition-[transform,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-brand hover:shadow-md active:scale-[0.97] motion-reduce:transition-colors motion-reduce:active:scale-100"
              >
                <div className="mb-2.5 transition-transform duration-200 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100">
                  <OfficialIntegrationLogo id={item.id} />
                </div>
                <span className="whitespace-nowrap text-sm font-semibold text-foreground">
                  {item.shortName}
                </span>
                <span className="caption-3 mt-0.5 whitespace-nowrap text-status-success">
                  {item.subLabel}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="mb-16 rounded-3xl border bg-card p-6 shadow-xs sm:p-8">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="caption-3 tracking-wider text-brand uppercase">
                API-Native Social OAuth
              </span>
              <h3 className="heading-5 mt-1 text-foreground">
                One-click tenant OAuth for social &amp; messaging channels
              </h3>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onOpenWorkspace}>
              Manage in Workspace
              <ArrowRight className="ml-1.5 size-3.5" />
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {socialConnections.map((conn) => (
              <div
                key={conn.provider}
                className="flex flex-col justify-between gap-3 rounded-2xl border bg-muted/30 p-4"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {conn.label}
                    </span>
                    <Badge
                      variant={conn.connected ? 'success' : 'secondary'}
                      className="font-mono text-[10px]"
                    >
                      {conn.connected ? 'Connected' : 'Offline'}
                    </Badge>
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {conn.connected
                      ? conn.handle ?? conn.accountName ?? 'Token active'
                      : 'OAuth 2.0 ready'}
                  </p>
                </div>

                <Button
                  type="button"
                  size="xs"
                  variant={conn.connected ? 'outline' : 'default'}
                  disabled={busyProvider === conn.provider}
                  onClick={() => handleToggleProvider(conn)}
                  className="w-full"
                >
                  {conn.connected ? (
                    <>
                      <Unlink className="mr-1 size-3" />
                      Disconnect
                    </>
                  ) : (
                    <>
                      <Link2 className="mr-1 size-3" />
                      Connect
                    </>
                  )}
                </Button>
              </div>
            ))}
          </div>
        </div>

        <div className="mx-auto mb-12 max-w-2xl text-center">
          <h2 className="heading-2 text-foreground">
            Explore our AI Workspace modules
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {SUITE_MODULES.map((mod) => (
            <button
              key={mod.title}
              type="button"
              onClick={onOpenWorkspace}
              className="group rc-pastel-cream-peach relative flex min-h-[210px] cursor-pointer touch-manipulation flex-col justify-between rounded-3xl border border-[#F3DDD0] p-7 text-left transition-[transform,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:shadow-md active:scale-[0.99] motion-reduce:active:scale-100 sm:p-8"
            >
              <div className="pr-12">
                <span className="caption-3 tracking-wider text-brand-orange uppercase">
                  {mod.tag}
                </span>
                <h3 className="heading-5 mt-1 text-foreground">
                  {mod.title}
                </h3>
                <p className="body-6 mt-2 text-muted-foreground">{mod.desc}</p>
              </div>

              <div className="mt-6 flex items-center justify-between">
                <span className="text-xs font-semibold text-brand group-hover:underline">
                  Open in Workspace
                </span>
                <span className="flex size-10 items-center justify-center rounded-full bg-background text-brand shadow-sm transition-colors group-hover:bg-brand group-hover:text-white">
                  <ArrowRight className="size-4" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
