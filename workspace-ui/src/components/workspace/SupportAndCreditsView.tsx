import { FormEvent, useEffect, useState } from 'react';
import {
  Bot,
  Coins,
  Headphones,
  LifeBuoy,
  Mail,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  createBillingCheckoutSession,
  createSupportTicket,
  fetchSupportChatHistory,
  getPlatformBillingSummary,
  getWorkspaceAuthHeaders,
  listSupportTickets,
  scrubVendorLabel,
  sendSupportAiChat,
  type SupportTicketRecord,
  topupVoiceCredits,
} from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardPillAction, BoardTrayCard } from './BoardSurface';

interface SupportChatMessage {
  id: string;
  sender: 'owner' | 'ai' | 'system';
  text: string;
  time: string;
}

export function SupportView({
  workspace,
  onNavigate,
  onShowToast,
}: {
  workspace: WorkspaceTenant;
  onNavigate: (section: WorkspaceSection) => void;
  onShowToast: (message: string, type?: ToastType) => void;
}) {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<'Normal' | 'Urgent'>('Normal');
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);

  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [escalatedToHuman, setEscalatedToHuman] = useState(false);
  const [chatMessages, setChatMessages] = useState<SupportChatMessage[]>([
    {
      id: 'sup-ai-welcome',
      sender: 'ai',
      text: `Hi! I'm your 24/7 OmniVoice Support AI for ${workspace.name}. Ask about voice routing, phone numbers, social OAuth, or billing — or click "Hand Off to Human" anytime.`,
      time: 'Online',
    },
  ]);

  useEffect(() => {
    let active = true;
    listSupportTickets(workspace.id).then(({ data, source }) => {
      if (!active || source !== 'live') return;
      setTickets(data);
    });
    fetchSupportChatHistory(workspace.id).then((history) => {
      if (!active || history.length === 0) return;
      const mapped: SupportChatMessage[] = history.map((m) => ({
        id: m.id,
        sender: m.sender === 'user' ? 'owner' : 'ai',
        text: scrubVendorLabel(m.message),
        time: m.created_at ? new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Synced',
      }));
      setChatMessages(mapped);
      if (history.some((m) => m.handoff_requested)) {
        setEscalatedToHuman(true);
      }
    });
    return () => {
      active = false;
    };
  }, [workspace.id]);

  async function handleSubmitTicket(e: FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      onShowToast('Please enter a subject and description for your support request.', 'info');
      return;
    }
    setSubmittingTicket(true);
    const { data, source } = await createSupportTicket(workspace.id, {
      subject: subject.trim(),
      message: message.trim(),
      priority,
      email: workspace.businessEmail,
    });
    setTickets((prev) => [data, ...prev]);
    setSubject('');
    setMessage('');
    setSubmittingTicket(false);
    onShowToast(
      `Support ticket ${data.id} emailed & assigned to ${data.assignedAgent} (${source}).`,
      'success'
    );
  }

  async function handleSendAiChat(e: FormEvent) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setChatMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'owner', text, time: nowLabel },
    ]);
    setChatInput('');
    setChatBusy(true);
    const { data } = await sendSupportAiChat(workspace.id, { message: text });
    setChatMessages((prev) => [
      ...prev,
      {
        id: `ai-${Date.now()}`,
        sender: 'ai',
        text: data.reply,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    if (data.escalated) setEscalatedToHuman(true);
    setChatBusy(false);
  }

  async function handleHumanHandoff() {
    setChatBusy(true);
    const { data, source } = await sendSupportAiChat(workspace.id, {
      message: 'Please escalate my support session to a live human specialist.',
      requestHumanHandoff: true,
    });
    setEscalatedToHuman(true);
    setChatMessages((prev) => [
      ...prev,
      {
        id: `sys-${Date.now()}`,
        sender: 'system',
        text: data.reply,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setChatBusy(false);
    onShowToast(`Handed off to human support specialist (${source}).`, 'success');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-foreground">
            Business Owner Support &amp; 24/7 Help Desk
          </h2>
          <p className="text-sm text-muted-foreground">
            Email specialist routing and 24/7 real-time AI support with instant human handoff for {workspace.name}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="success" className="gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" />
            24/7 SLA Active
          </Badge>
          <BoardPillAction
            variant="ghost"
            size="sm"
            leadingIcon={Sparkles}
            onClick={() => onNavigate('exec-assistant')}
          >
            Ask AI Exec Assistant
          </BoardPillAction>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <BoardInnerCard className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Headphones className="h-4 w-4 text-brand" />
            Live Engineering Desk
          </div>
          <p className="text-xs text-muted-foreground">
            Book a live Google Meet walkthrough with our Tech &amp; Business team anytime.
          </p>
          <a
            href="/#book-appointment"
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
          >
            Schedule Tech &amp; Business Meet →
          </a>
        </BoardInnerCard>

        <BoardInnerCard className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Mail className="h-4 w-4 text-brand" />
            Email Escalation Routing
          </div>
          <p className="text-xs text-muted-foreground">
            Tickets dispatch directly to our assigned support &amp; onboarding engineers with workspace diagnostics.
          </p>
          <span className="text-xs font-mono text-muted-foreground">Response SLA: &lt; 2 hours</span>
        </BoardInnerCard>

        <BoardInnerCard className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <MessageSquare className="h-4 w-4 text-brand" />
            WhatsApp Executive Channel
          </div>
          <p className="text-xs text-muted-foreground">
            Send voice or WhatsApp commands directly to manage bookings, reports, and staff.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="text-xs font-semibold text-brand hover:underline"
          >
            Configure Connected Channels →
          </button>
        </BoardInnerCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Email Support Ticket Dispatch */}
        <BoardTrayCard className="p-5 lg:col-span-6">
          <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <LifeBuoy className="h-4 w-4 text-brand" />
            Open an Email Support Ticket
          </h3>
          <form onSubmit={handleSubmitTicket} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                className="sm:col-span-2"
                placeholder="Subject (e.g., Connect WhatsApp Business sender or custom domain)"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm text-foreground"
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'Normal' | 'Urgent')}
              >
                <option value="Normal">Priority: Normal</option>
                <option value="Urgent">Priority: Urgent</option>
              </select>
            </div>
            <Textarea
              rows={3}
              placeholder="Describe what you need help setting up or troubleshooting..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={submittingTicket} className="gap-1.5">
              <Send className="h-3.5 w-3.5" />
              {submittingTicket ? 'Dispatching...' : 'Submit & Email Specialist'}
            </Button>
          </form>

          {tickets.length > 0 && (
            <div className="mt-5 space-y-2 border-t pt-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Recent Tickets
              </div>
              {tickets.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background/60 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-foreground">{t.id}</span> ·{' '}
                    <span className="font-medium text-foreground">{t.subject}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={t.priority === 'Urgent' ? 'destructive' : 'secondary'}>
                      {t.priority}
                    </Badge>
                    <span className="text-muted-foreground">
                      {t.assignedAgent} · {t.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </BoardTrayCard>

        {/* 24/7 AI Support Chat with Human Handoff */}
        <BoardTrayCard className="p-5 lg:col-span-6 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Bot className="h-4 w-4 text-brand" />
              24/7 AI Support Agent
            </h3>
            <div className="flex items-center gap-2">
              {escalatedToHuman && (
                <Badge variant="warning" className="font-mono text-[10px]">
                  Human Specialist Joined
                </Badge>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={chatBusy || escalatedToHuman}
                onClick={() => void handleHumanHandoff()}
                className="gap-1"
              >
                <UserCheck className="size-3.5" />
                {escalatedToHuman ? 'Escalated' : 'Hand Off to Human'}
              </Button>
            </div>
          </div>

          <div className="flex max-h-64 flex-col gap-2 overflow-y-auto rounded-xl border bg-background/60 p-3 text-xs">
            {chatMessages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border p-2.5 ${
                  m.sender === 'owner'
                    ? 'ml-6 border-brand/30 bg-accent/40'
                    : m.sender === 'system'
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : 'mr-6 border-border bg-muted/50'
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {m.sender === 'owner'
                      ? 'You'
                      : m.sender === 'system'
                        ? 'Human Escalation'
                        : 'OmniVoice 24/7 AI'}
                  </span>
                  <span>{m.time}</span>
                </div>
                <p className="leading-relaxed text-foreground">{m.text}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleSendAiChat} className="flex gap-2">
            <Input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask 24/7 AI support anything..."
              className="text-xs"
            />
            <Button type="submit" size="sm" disabled={chatBusy || !chatInput.trim()}>
              <Send className="mr-1 size-3.5" />
              {chatBusy ? 'Sending...' : 'Send'}
            </Button>
          </form>
        </BoardTrayCard>
      </div>
    </div>
  );
}

export function CreditsView({
  workspace,
  onNavigate,
  onShowToast,
}: {
  workspace: WorkspaceTenant;
  onNavigate: (section: WorkspaceSection) => void;
  onShowToast: (message: string, type?: ToastType) => void;
}) {
  const [balanceCents, setBalanceCents] = useState<number>(0);
  const [selectedUsd, setSelectedUsd] = useState<number>(100);
  const [promoCode, setPromoCode] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [costBreakdownRows, setCostBreakdownRows] = useState<
    Array<{ provider: string; cost_usd: number; share_pct?: number }>
  >([]);
  const [liveTotalMinutes, setLiveTotalMinutes] = useState<number | null>(null);
  const [liveTotalCostUsd, setLiveTotalCostUsd] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    getPlatformBillingSummary(workspace.id).then(({ data, source }) => {
      if (!active || source !== 'live') return;
      setBalanceCents(data.voiceBalanceCents);
    });
    fetch(`/api/voice/cost-report?tenant_id=${encodeURIComponent(workspace.id)}&period_days=30`, {
      headers: getWorkspaceAuthHeaders(workspace.id),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((cJson) => {
        if (!active || !cJson?.totals) return;
        setLiveTotalMinutes(Number(cJson.totals.total_minutes ?? 0));
        setLiveTotalCostUsd(Number(cJson.totals.total_cost_usd ?? 0));
        if (Array.isArray(cJson.by_provider)) {
          setCostBreakdownRows(cJson.by_provider);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [workspace.id]);

  const discountPct =
    promoCode.trim().toUpperCase() === 'FOUNDER25'
      ? 25
      : promoCode.trim().toUpperCase() === 'OMNI20'
        ? 20
        : promoCode.trim().toUpperCase() === 'STANDARD15'
          ? 15
          : promoCode.trim().toUpperCase() === 'WELCOME10'
            ? 10
            : 0;
  const grossCents = selectedUsd * 100;
  const chargedCents = Math.round(grossCents * ((100 - discountPct) / 100));
  const platformFeeCents = Math.round(grossCents * 0.2);
  const netCreditsCents = grossCents - platformFeeCents;
  const estCostPerMin = 0.14;
  const displayMinutesUsed =
    liveTotalMinutes !== null && liveTotalMinutes > 0
      ? liveTotalMinutes
      : workspace.voiceMinutesUsed;
  const usedVoiceSpendUsd =
    liveTotalCostUsd !== null && liveTotalCostUsd > 0
      ? liveTotalCostUsd.toFixed(2)
      : (displayMinutesUsed * estCostPerMin).toFixed(2);

  async function handleTopUp() {
    setBusy(true);
    const checkout = await createBillingCheckoutSession({
      tenantId: workspace.id,
      topupCents: chargedCents,
      promoCode: promoCode.trim() || undefined,
    });
    if (checkout.data.mode === 'stripe' && checkout.data.checkoutUrl) {
      window.open(checkout.data.checkoutUrl, '_blank', 'noopener,noreferrer');
      setBusy(false);
      onShowToast('Opened Stripe Checkout to complete your credit top-up.', 'info');
      return;
    }
    const { data, source } = await topupVoiceCredits(
      workspace.id,
      grossCents,
      promoCode.trim() || undefined
    );
    const added = data?.netVoiceCreditsCents ?? netCreditsCents;
    setBalanceCents((prev) => prev + added);
    setBusy(false);
    onShowToast(
      `Added $${(added / 100).toFixed(2)} net Voice & AI credits ($${(chargedCents / 100).toFixed(2)} charged · 20% platform fee · ${source}).`,
      'success'
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-foreground">
            AI &amp; Voice Credits (Prepaid Wallet)
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage OmniVoice voice minutes, WhatsApp messaging, and AI agent credits for {workspace.name}.
          </p>
        </div>
        <BoardPillAction
          variant="ghost"
          size="sm"
          leadingIcon={Zap}
          onClick={() => onNavigate('billing')}
        >
          Full Subscription &amp; Invoices
        </BoardPillAction>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <BoardInnerCard className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Available Credit Balance</div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            ${(balanceCents / 100).toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Prepaid Voice + Omnichannel wallet
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Voice Minutes Used</div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            {displayMinutesUsed} / {workspace.voiceMinutesLimit}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">Sub-500ms WebRTC &amp; Cloud Voice</div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Usage Cost Breakdown</div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            ${usedVoiceSpendUsd}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {costBreakdownRows.length > 0
              ? costBreakdownRows
                  .slice(0, 2)
                  .map((r) => `${scrubVendorLabel(r.provider, 'Voice Engine')}: $${Number(r.cost_usd ?? 0).toFixed(2)}`)
                  .join(' · ')
              : `Est. $${estCostPerMin.toFixed(2)}/min all-in`}
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="text-xs font-medium text-muted-foreground">API &amp; Agent Calls</div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            {workspace.apiUsageCount.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Plan: {workspace.planName}
          </div>
        </BoardInnerCard>
      </div>

      <BoardTrayCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Coins className="h-4 w-4 text-brand" />
              Instant Credit Top-Up (80% Voice Credits / 20% Platform Fee)
            </h3>
            <p className="text-xs text-muted-foreground">
              Connected to your central OmniVoice billing account with automatic promo discount &amp; transparent fee breakdown.
            </p>
          </div>
          <Badge variant="outline">Prepaid Ledger</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[25, 50, 100, 250, 500].map((amt) => (
            <Button
              key={amt}
              type="button"
              size="sm"
              variant={selectedUsd === amt ? 'default' : 'outline'}
              onClick={() => setSelectedUsd(amt)}
            >
              ${amt}
            </Button>
          ))}
          <Input
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value)}
            placeholder="Promo code (OMNI20 / WELCOME10)"
            className="h-8 w-56 text-xs"
          />
        </div>

        <div className="grid gap-3 rounded-xl border bg-background/60 p-4 text-xs sm:grid-cols-4">
          <div>
            <span className="text-muted-foreground">Credit Face Value</span>
            <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
              ${selectedUsd.toFixed(2)}
            </div>
          </div>
          <div>
            <span className="text-muted-foreground">
              Charged {discountPct > 0 ? `(-${discountPct}% Promo)` : '(No Promo)'}
            </span>
            <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
              ${(chargedCents / 100).toFixed(2)}
            </div>
          </div>
          <div>
            <span className="text-muted-foreground">Platform Fee (20%)</span>
            <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
              ${(platformFeeCents / 100).toFixed(2)}
            </div>
          </div>
          <div>
            <span className="text-muted-foreground">Net Voice &amp; AI Credits (80%)</span>
            <div className="mt-0.5 font-mono text-sm font-bold text-brand">
              +${(netCreditsCents / 100).toFixed(2)}
            </div>
          </div>
        </div>

        <Button type="button" onClick={() => void handleTopUp()} disabled={busy} className="gap-1.5">
          <Plus className="h-4 w-4" />
          {busy ? 'Processing Top-Up...' : `Add $${(netCreditsCents / 100).toFixed(2)} Credits Now`}
        </Button>
      </BoardTrayCard>
    </div>
  );
}
