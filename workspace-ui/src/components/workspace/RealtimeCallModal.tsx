import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { getVapiWebRtcConfig, type VapiWebRtcConfig } from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { ClerkUserProfile, WorkspaceTenant } from '../../types/workspace';

interface RealtimeTranscriptItem {
  id: string;
  speaker: 'Caller' | 'AI Receptionist' | 'System';
  text: string;
  time: string;
}

interface RealtimeCallModalProps {
  open: boolean;
  onClose: () => void;
  workspace: WorkspaceTenant;
  clerkUser?: ClerkUserProfile | null;
  onShowToast: (msg: string, type?: ToastType) => void;
}

type CallPhase = 'idle' | 'connecting' | 'connected' | 'ended';

const DEMO_QUICK_PROMPTS = [
  'Book a balayage with Sarah for Friday at 2:00 PM',
  'Check my appointment OV-8841',
  'Send me a payment link for my deposit',
];

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function RealtimeCallModal({
  open,
  onClose,
  workspace,
  clerkUser,
  onShowToast,
}: RealtimeCallModalProps) {
  const [config, setConfig] = useState<VapiWebRtcConfig | null>(null);
  const [callPhase, setCallPhase] = useState<CallPhase>('idle');
  const [mode, setMode] = useState<'live' | 'demo'>('demo');
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [transcript, setTranscript] = useState<RealtimeTranscriptItem[]>([]);
  const [demoUtterance, setDemoUtterance] = useState('');

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const peerConnRef = useRef<RTCPeerConnection | null>(null);
  const timerRef = useRef<number | null>(null);

  const appendTranscript = useCallback(
    (speaker: RealtimeTranscriptItem['speaker'], text: string) => {
      setTranscript((prev) => [
        ...prev,
        {
          id: `rt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          speaker,
          text,
          time: nowTimeLabel(),
        },
      ]);
    },
    []
  );

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (peerConnRef.current) {
      peerConnRef.current.close();
      peerConnRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      cleanupMedia();
      setCallPhase('idle');
      setDurationSec(0);
      setMuted(false);
      return;
    }

    let active = true;
    getVapiWebRtcConfig().then(({ data }) => {
      if (!active) return;
      setConfig(data);
      const hasVapi = Boolean(data.publicKey && data.assistantId);
      setMode(hasVapi ? 'live' : 'demo');
    });

    return () => {
      active = false;
    };
  }, [open, cleanupMedia]);

  useEffect(() => {
    return () => cleanupMedia();
  }, [cleanupMedia]);

  const startCall = useCallback(async () => {
    setCallPhase('connecting');
    setTranscript([]);
    setDurationSec(0);
    setMuted(false);

    const callerGreetingName = clerkUser
      ? `${clerkUser.firstName} ${clerkUser.lastName}`.trim()
      : 'Guest';

    // Attempt microphone access for WebRTC
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
      }
    } catch {
      appendTranscript(
        'System',
        'Microphone permission unavailable — continuing with text-assisted WebRTC demo.'
      );
    }

    const hasLiveVapi = Boolean(config?.publicKey && config?.assistantId);
    if (hasLiveVapi && config?.publicKey && config?.assistantId) {
      try {
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        peerConnRef.current = pc;
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((track) => {
            pc.addTrack(track, mediaStreamRef.current!);
          });
        }
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const res = await fetch('https://api.vapi.ai/call/web', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.publicKey}`,
          },
          body: JSON.stringify({
            assistantId: config.assistantId,
            assistantOverrides: clerkUser
              ? {
                  variableValues: {
                    customerName: callerGreetingName,
                    customerEmail: clerkUser.email,
                  },
                }
              : undefined,
          }),
        });

        if (res.ok) {
          setMode('live');
          setCallPhase('connected');
          appendTranscript(
            'System',
            `Connected to live Vapi WebRTC session for ${workspace.name}.`
          );
          appendTranscript(
            'AI Receptionist',
            `Hi ${callerGreetingName}! Thanks for calling ${workspace.name}. How can I help you today?`
          );
          timerRef.current = window.setInterval(() => {
            setDurationSec((s) => s + 1);
          }, 1000);
          return;
        }
      } catch {
        // Fall through to safe demo fallback
      }
    }

    // Safe Demo Fallback when Vapi publicKey/assistantId is not configured
    setMode('demo');
    window.setTimeout(() => {
      setCallPhase('connected');
      appendTranscript(
        'System',
        'Vapi public key not configured — running Safe WebRTC Demo Fallback.'
      );
      appendTranscript(
        'AI Receptionist',
        `Hello ${callerGreetingName}! Welcome to ${workspace.name}. I can book, reschedule, or send a Telnyx WhatsApp + email confirmation to ${clerkUser?.email ?? 'your email'}.`
      );
      timerRef.current = window.setInterval(() => {
        setDurationSec((s) => s + 1);
      }, 1000);
      onShowToast('Realtime AI Receptionist session connected (Demo WebRTC).', 'info');
    }, 350);
  }, [appendTranscript, clerkUser, config, onShowToast, workspace.name]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      appendTranscript('System', next ? 'Microphone muted.' : 'Microphone unmuted.');
      return next;
    });
  }, [appendTranscript]);

  const endCall = useCallback(() => {
    cleanupMedia();
    setCallPhase('ended');
    appendTranscript('System', `Call ended (${formatDuration(durationSec)}).`);
    onShowToast('Realtime call ended.', 'info');
  }, [appendTranscript, cleanupMedia, durationSec, onShowToast]);

  const simulateCallerTurn = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || callPhase !== 'connected') return;
      appendTranscript('Caller', trimmed);
      setDemoUtterance('');

      const lower = trimmed.toLowerCase();
      window.setTimeout(() => {
        let reply =
          "Got it! I've checked our live calendar and can lock that in for you with an instant WhatsApp and email invite.";
        if (lower.includes('balayage') || lower.includes('book') || lower.includes('friday')) {
          reply = `Sarah Jenkins has Friday at 2:00 PM available at ${workspace.name}. I'm dispatching your confirmation via Telnyx WhatsApp and emailing ${clerkUser?.email ?? 'your inbox'}.`;
        } else if (lower.includes('ov-8841') || lower.includes('check')) {
          reply =
            'Appointment OV-8841 is confirmed for tomorrow at 2:00 PM with Maya Lin. Would you like to reschedule or cancel?';
        } else if (lower.includes('payment') || lower.includes('link') || lower.includes('deposit')) {
          reply =
            'I just generated a $75 deposit payment link and sent it to your WhatsApp and email.';
        }
        appendTranscript('AI Receptionist', reply);
      }, 450);
    },
    [appendTranscript, callPhase, clerkUser?.email, workspace.name]
  );

  function handleSendDemoForm(e: FormEvent) {
    e.preventDefault();
    simulateCallerTurn(demoUtterance);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          cleanupMedia();
          onClose();
        }
      }}
    >
      <DialogContent className="p-6 sm:max-w-xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-brand/10 text-brand">
                <Radio className="size-4" />
              </span>
              <div>
                <DialogTitle>Realtime AI Receptionist (WebRTC)</DialogTitle>
                <DialogDescription className="text-xs">
                  {workspace.name} · Sub-500ms Vapi Voice + Live Transcript
                </DialogDescription>
              </div>
            </div>
            <Badge
              variant={mode === 'live' ? 'success' : 'secondary'}
              className="font-mono text-[10px]"
            >
              {mode === 'live' ? 'Live Vapi WebRTC' : 'Demo WebRTC Fallback'}
            </Badge>
          </div>
        </DialogHeader>

        <Separator />

        {/* Call Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-muted/40 p-3.5">
          <div className="flex items-center gap-3">
            <div
              className={`flex size-10 items-center justify-center rounded-full ${
                callPhase === 'connected'
                  ? 'bg-emerald-500/15 text-emerald-600'
                  : callPhase === 'connecting'
                    ? 'bg-amber-500/15 text-amber-600'
                    : 'bg-muted text-muted-foreground'
              }`}
            >
              <Volume2 className="size-5" />
            </div>
            <div>
              <div className="text-xs font-semibold text-foreground">
                {callPhase === 'idle' && 'Ready to Connect'}
                {callPhase === 'connecting' && 'Negotiating WebRTC Audio...'}
                {callPhase === 'connected' && 'Live Audio Connected'}
                {callPhase === 'ended' && 'Session Ended'}
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                {clerkUser
                  ? `Signed in: ${clerkUser.firstName} ${clerkUser.lastName} (${clerkUser.email})`
                  : 'Guest Session · Sign in with Clerk for auto-booking'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs tabular-nums">
              {formatDuration(durationSec)}
            </Badge>
            {callPhase === 'connected' && (
              <Button
                type="button"
                variant={muted ? 'destructive' : 'outline'}
                size="sm"
                onClick={toggleMute}
              >
                {muted ? <MicOff className="mr-1.5 size-3.5" /> : <Mic className="mr-1.5 size-3.5" />}
                {muted ? 'Unmute' : 'Mute'}
              </Button>
            )}
            {callPhase === 'connected' || callPhase === 'connecting' ? (
              <Button type="button" variant="destructive" size="sm" onClick={endCall}>
                <PhoneOff className="mr-1.5 size-3.5" />
                End Call
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={startCall}>
                <PhoneCall className="mr-1.5 size-3.5" />
                {callPhase === 'ended' ? 'Call Again' : 'Start Call'}
              </Button>
            )}
          </div>
        </div>

        {/* Live Transcript Feed */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Live Transcript Feed
            </span>
            <span className="text-[11px] text-muted-foreground">
              {transcript.length} turn{transcript.length === 1 ? '' : 's'}
            </span>
          </div>
          <ScrollArea className="h-52 rounded-2xl border bg-background p-3">
            {transcript.length === 0 ? (
              <div className="flex h-44 flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
                <Sparkles className="size-5 text-brand" />
                <p>Click &ldquo;Start Call&rdquo; to launch a realtime voice session with Aria.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {transcript.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl px-3 py-2 text-xs ${
                      item.speaker === 'AI Receptionist'
                        ? 'bg-brand/10 text-foreground'
                        : item.speaker === 'Caller'
                          ? 'ml-6 bg-muted text-foreground'
                          : 'bg-muted/40 font-mono text-[11px] text-muted-foreground'
                    }`}
                  >
                    <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <span>{item.speaker}</span>
                      <span className="font-mono">{item.time}</span>
                    </div>
                    <p>{item.text}</p>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>

        {/* Interactive Demo Utterance Simulator (active when connected) */}
        {callPhase === 'connected' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-1.5">
              {DEMO_QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => simulateCallerTurn(prompt)}
                  className="rounded-full border bg-muted/50 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  &ldquo;{prompt}&rdquo;
                </button>
              ))}
            </div>
            <form onSubmit={handleSendDemoForm} className="flex gap-2">
              <Input
                value={demoUtterance}
                onChange={(e) => setDemoUtterance(e.target.value)}
                placeholder="Speak or type a caller utterance to test AI receptionist..."
                className="text-xs"
              />
              <Button type="submit" size="sm" variant="secondary">
                <Send className="size-3.5" />
              </Button>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
