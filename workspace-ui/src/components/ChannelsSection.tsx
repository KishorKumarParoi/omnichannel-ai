import { motion } from 'motion/react';
import {
  ArrowRight,
  Camera,
  Check,
  Globe,
  MessageCircle,
  MessageSquareText,
  PhoneCall,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { CHANNEL_DETAILS } from '../data/omnibookData';
import { ChannelDetailInfo } from '../types/omnibook';

interface ChannelsSectionProps {
  onSelectChannel: (key: ChannelDetailInfo['key']) => void;
}

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const CHANNEL_STYLE_MAP: Record<
  ChannelDetailInfo['key'],
  { spanClass: string; Icon: typeof PhoneCall }
> = {
  whatsapp: {
    spanClass: 'lg:col-span-3',
    Icon: MessageSquareText,
  },
  instagram: {
    spanClass: 'lg:col-span-3',
    Icon: Camera,
  },
  messenger: {
    spanClass: 'lg:col-span-2',
    Icon: MessageCircle,
  },
  web: {
    spanClass: 'lg:col-span-2',
    Icon: Globe,
  },
  voice: {
    spanClass: 'lg:col-span-2',
    Icon: PhoneCall,
  },
};

export function ChannelsSection({
  onSelectChannel,
}: ChannelsSectionProps) {
  return (
    <section id="channels" className="w-full scroll-mt-20 bg-background py-12 lg:py-16">
      <div className="mx-auto flex max-w-7xl flex-col gap-10 px-6 lg:px-12">
        <Card className="rounded-3xl p-6 sm:p-10 lg:p-12">
          <CardContent className="grid grid-cols-1 items-center gap-8 p-0 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <Badge className="caption-3 mb-4 rounded-full bg-brand-orange px-3 py-1 text-white">
                New
              </Badge>
              <h2 className="heading-3 text-foreground">
                Your AI receptionist now answers WhatsApp, Instagram, and Messenger
              </h2>

              <ul className="mt-6 flex flex-col gap-3.5">
                {[
                  'Respond instantly to WhatsApp booking inquiries, Instagram story replies, and Meta ad clicks',
                  'Sync every chat thread with the exact same 24ms calendar lock used on voice calls',
                  'Dispatch automated WhatsApp and email reminders the moment an appointment confirms',
                ].map((bullet) => (
                  <li
                    key={bullet}
                    className="body-6 flex items-start gap-3 text-muted-foreground sm:text-base"
                  >
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-badge-voice-bg text-brand-orange">
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-7 flex items-center gap-3">
                <Button
                  nativeButton={false}
                  render={<a href="#book-appointment" />}
                  size="lg"
                  className="button-md rounded-full px-6"
                >
                  Contact sales
                </Button>
                <Button
                  type="button"
                  size="icon-lg"
                  onClick={() => onSelectChannel('whatsapp')}
                  aria-label="Inspect WhatsApp booking channel"
                  className="size-11 rounded-full"
                >
                  <ArrowRight />
                </Button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rc-pastel-peach-lavender flex flex-col gap-3 rounded-2xl border border-[#EFE1E9] p-6">
                <div className="rounded-xl border border-background bg-background p-3.5 shadow-xs">
                  <div className="caption-5 mb-1 flex items-center justify-between text-muted-foreground">
                    <span>INSTAGRAM DM • @omnicare_la</span>
                    <span className="font-semibold text-channel-instagram">280ms</span>
                  </div>
                  <p className="text-xs text-foreground">
                    “Do you have openings for a 60m consultation this Thursday?”
                  </p>
                </div>
                <div className="ml-4 rounded-xl border border-background bg-background p-3.5 shadow-xs">
                  <div className="caption-5 mb-1 flex items-center justify-between text-muted-foreground">
                    <span>OMNIVOICE AI REPLY</span>
                    <span className="font-semibold text-status-success">LOCKED</span>
                  </div>
                  <p className="text-xs text-foreground">
                    “Sarah has <strong className="text-brand">2:30 PM</strong> and{' '}
                    <strong className="text-brand">4:15 PM</strong> open. Sent your WhatsApp &amp;
                    email reminder!”
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6">
          {CHANNEL_DETAILS.map((channel, idx) => {
            const style = CHANNEL_STYLE_MAP[channel.key];
            const IconComponent = style.Icon;
            return (
              <motion.button
                key={channel.key}
                type="button"
                onClick={() => onSelectChannel(channel.key)}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                whileHover={{ y: -3 }}
                transition={{ duration: 0.4, delay: idx * 0.05, ease: EASE_CURVE }}
                className={cn(
                  'group rc-pastel-cream-peach flex cursor-pointer flex-col justify-between rounded-3xl border border-[#EFE2D9] p-6 text-left transition-shadow hover:shadow-md sm:p-7',
                  style.spanClass
                )}
              >
                <div>
                  <div className="mb-5 flex items-center justify-between gap-3">
                    <div className="rc-squircle-orange flex size-11 shrink-0 items-center justify-center rounded-2xl text-white">
                      <IconComponent className="size-5" />
                    </div>
                    <Badge
                      variant="warning"
                      className="caption-3 border border-[#EFE2D9] bg-background/90 px-3 py-1"
                    >
                      {channel.tag}
                    </Badge>
                  </div>

                  <h3 className="heading-5 text-foreground transition-colors group-hover:text-brand">
                    {channel.title}
                  </h3>
                  <p className="body-6 mt-2 text-muted-foreground">
                    {channel.desc}
                  </p>
                </div>

                <div className="mt-6 flex w-full flex-col gap-4">
                  <Separator className="bg-black/8" />
                  <div className="flex w-full items-center justify-between gap-3">
                    <div>
                      <div className="caption-3 text-muted-foreground">
                        {channel.footerLeft}
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-brand">
                        {channel.footerAction.replace(' →', '')}
                      </div>
                    </div>
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-background text-brand shadow-sm transition-colors group-hover:bg-brand group-hover:text-white">
                      <ArrowRight className="size-4" />
                    </span>
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
