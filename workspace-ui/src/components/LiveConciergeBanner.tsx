import { useState } from 'react';
import { motion } from 'motion/react';
import { MessageSquareText, PhoneCall, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ChannelKey } from '../types/omnibook';

interface LiveConciergeBannerProps {
  onLaunchChannel: (channel: ChannelKey) => void;
}

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function LiveConciergeBanner({ onLaunchChannel }: LiveConciergeBannerProps) {
  const [speaking, setSpeaking] = useState(false);

  function handleSpeakPreview() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onLaunchChannel('voice');
      return;
    }

    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(
      'Hi, thanks for calling OmniVoice Wellness! I can book your consultation with Sarah this Thursday at 2:30 PM and send an instant WhatsApp and email confirmation.'
    );
    utterance.rate = 1.02;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  return (
    <section className="w-full bg-background py-6">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <motion.div
          initial={false}
          whileInView={{ opacity: 1, transform: 'translateY(0px)' }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
          className="rc-pastel-peach-lavender flex flex-col items-center justify-between gap-8 rounded-3xl border border-[#EFE1E9] p-6 sm:p-8 lg:flex-row lg:px-12 lg:py-10"
        >
          <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:text-left">
            <div className="relative flex size-24 shrink-0 items-center justify-center rounded-full border-2 border-background bg-background shadow-md">
              {speaking && (
                <span className="absolute inset-0 animate-ping rounded-full border-2 border-brand-orange opacity-60 motion-reduce:animate-none" />
              )}
              <div className="rc-squircle-orange flex size-20 flex-col items-center justify-center rounded-full text-white">
                {speaking ? (
                  <div className="mb-1 flex h-5 items-end gap-1">
                    <span className="rc-eq-bar h-4 w-1 rounded-full bg-white" style={{ animationDelay: '0ms' }} />
                    <span className="rc-eq-bar h-5 w-1 rounded-full bg-white" style={{ animationDelay: '150ms' }} />
                    <span className="rc-eq-bar h-3 w-1 rounded-full bg-white" style={{ animationDelay: '300ms' }} />
                    <span className="rc-eq-bar h-5 w-1 rounded-full bg-white" style={{ animationDelay: '100ms' }} />
                  </div>
                ) : (
                  <Sparkles className="mb-0.5 size-6" />
                )}
                <span className="caption-3 tracking-wider">MAYA AI</span>
              </div>
              <Badge
                variant="default"
                className="caption-3 absolute -right-1 -bottom-1 bg-status-success text-white shadow-xs"
              >
                ONLINE
              </Badge>
            </div>

            <div className="max-w-xl">
              <Badge variant="warning" className="caption-3 mb-2 bg-background/90 uppercase">
                Live Concierge Experience
              </Badge>
              <h3 className="heading-4 text-foreground">
                Talk with Maya, our AI receptionist
              </h3>
              <p className="body-6 mt-1.5 text-muted-foreground sm:text-base">
                Hear how OmniVoice.chat handles real appointment booking, rescheduling, and WhatsApp
                reminders in natural conversation.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                <Button
                  type="button"
                  onClick={handleSpeakPreview}
                  className="button-sm rounded-full bg-on-surface text-white hover:bg-on-surface/90"
                >
                  {speaking ? (
                    <VolumeX data-icon="inline-start" className="text-brand-orange" />
                  ) : (
                    <Volume2 data-icon="inline-start" className="text-brand-orange" />
                  )}
                  <span>{speaking ? 'Stop voice preview' : 'Play voice greeting'}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onLaunchChannel('voice')}
                  className="button-sm rounded-full bg-background text-brand hover:bg-background/90"
                >
                  <PhoneCall data-icon="inline-start" />
                  <span>Open Voice Simulator</span>
                </Button>
              </div>
            </div>
          </div>

          <Card className="w-full min-w-[230px] rounded-2xl border-[#EFE1E9] p-4 text-center sm:w-auto">
            <CardContent className="p-0">
              <div className="caption-5 mb-2 tracking-wider text-muted-foreground uppercase">
                Instant Channel Test
              </div>
              <div className="font-mono text-base font-semibold text-foreground tabular-nums">
                omnivoice.chat
              </div>
              <p className="mt-1 mb-3 text-xs text-muted-foreground">
                Test WhatsApp, IG &amp; Web live
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => onLaunchChannel('whatsapp')}
                className="button-sm w-full rounded-full"
              >
                <MessageSquareText data-icon="inline-start" />
                <span>Test WhatsApp Booking</span>
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </section>
  );
}
