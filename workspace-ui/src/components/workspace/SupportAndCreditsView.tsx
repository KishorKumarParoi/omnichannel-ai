import { FormEvent, useState } from 'react';
import {
  Coins,
  Headphones,
  LifeBuoy,
  Mail,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { topupVapiCredits } from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardPillAction, BoardTrayCard } from './BoardSurface';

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
  const [tickets, setTickets] = useState<
    { id: string; subject: string; priority: string; status: string; createdAt: string }[]
  >([]);

  function handleSubmitTicket(e: FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      onShowToast('Please enter a subject and description for your support request.', 'info');
      return;
    }
    const newTicket = {
      id: `SUP-${Math.floor(1000 + Math.random() * 9000)}`,
      subject: subject.trim(),
      priority,
      status: 'Assigned to Forward Deployment Team',
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setTickets((prev) => [newTicket, ...prev]);
    setSubject('');
    setMessage('');
    onShowToast(`Support ticket ${newTicket.id} routed to AiSoln Engineering.`, 'success');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-foreground">
            Business Owner Support &amp; Forward Deployment Help
          </h2>
          <p className="text-sm text-muted-foreground">
            Direct engineering support for {workspace.name} — voice routing, WhatsApp/Meta OAuth, billing, and custom integrations.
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
            href="/#book"
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
          >
            Schedule Tech &amp; Business Meet →
          </a>
        </BoardInnerCard>

        <BoardInnerCard className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Mail className="h-4 w-4 text-brand" />
            Direct Email Escalation
          </div>
          <p className="text-xs text-muted-foreground">
            Reach kishor.ruet.cse@gmail.com, tasnim.works@gmail.com, or ibrahimsarkerraiyan@gmail.com.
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

      <BoardTrayCard className="p-5">
        <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <LifeBuoy className="h-4 w-4 text-brand" />
          Open a Support Ticket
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
          <Button type="submit" size="sm" className="gap-1.5">
            <Send className="h-3.5 w-3.5" />
            Submit Support Request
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
                  <span className="text-muted-foreground">{t.status} · {t.createdAt}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </BoardTrayCard>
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
  const [balanceCents, setBalanceCents] = useState<number>(
    workspace.voiceMinutesUsed > 0 ? 5000 : 0
  );
  const [selectedUsd, setSelectedUsd] = useState<number>(50);
  const [busy, setBusy] = useState(false);

  const grossCents = selectedUsd * 100;
  const platformFeeCents = Math.round(grossCents * 0.2);
  const netCreditsCents = grossCents - platformFeeCents;

  async function handleTopUp() {
    setBusy(true);
    const { data, source } = await topupVapiCredits(workspace.id, grossCents);
    const added = data?.netVapiCreditsCents ?? netCreditsCents;
    setBalanceCents((prev) => prev + added);
    setBusy(false);
    onShowToast(
      `Added $${(added / 100).toFixed(2)} net Vapi & AI credits ($${selectedUsd}.00 gross · 20% platform fee · ${source}).`,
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
            Manage Vapi voice minutes, WhatsApp/Telnyx messaging, and Claude AI credits for {workspace.name}.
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

      <div className="grid gap-4 md:grid-cols-3">
        <BoardInnerCard className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Available Credit Balance</div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            ${(balanceCents / 100).toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Prepaid Vapi + Omnichannel Messaging wallet
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Voice Minutes Used</div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            {workspace.voiceMinutesUsed} / {workspace.voiceMinutesLimit}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">Sub-500ms Vapi WebRTC &amp; PSTN</div>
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
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Coins className="h-4 w-4 text-brand" />
              Instant Credit Top-Up (80% Vapi Credits / 20% Platform Fee)
            </h3>
            <p className="text-xs text-muted-foreground">
              Connected to your main OmniVoice Vapi account with automatic 20% commission accounting.
            </p>
          </div>
          <Badge variant="outline">Prepaid Ledger</Badge>
        </div>

        <div className="flex flex-wrap gap-2">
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
        </div>

        <div className="grid gap-3 rounded-xl border bg-background/60 p-4 text-xs sm:grid-cols-3">
          <div>
            <span className="text-muted-foreground">Gross Payment</span>
            <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
              ${selectedUsd.toFixed(2)}
            </div>
          </div>
          <div>
            <span className="text-muted-foreground">Platform Commission (20%)</span>
            <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
              ${(platformFeeCents / 100).toFixed(2)}
            </div>
          </div>
          <div>
            <span className="text-muted-foreground">Net Vapi &amp; AI Credits (80%)</span>
            <div className="mt-0.5 font-mono text-sm font-bold text-brand">
              +${(netCreditsCents / 100).toFixed(2)}
            </div>
          </div>
        </div>

        <Button type="button" onClick={handleTopUp} disabled={busy} className="gap-1.5">
          <Plus className="h-4 w-4" />
          {busy ? 'Processing Top-Up...' : `Add $${(netCreditsCents / 100).toFixed(2)} Credits Now`}
        </Button>
      </BoardTrayCard>
    </div>
  );
}
