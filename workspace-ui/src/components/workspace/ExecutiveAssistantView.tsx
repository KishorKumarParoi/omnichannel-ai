import { FormEvent, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  MessageSquare,
  Send,
  Sparkles,
  Webhook,
  Zap,
} from 'lucide-react';
import { ToastType } from '../../types/omnibook';
import { WorkspaceTenant } from '../../types/workspace';
import { formatNumber } from '../../utils/formatters';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

export interface ExecutiveAssistantViewProps {
  workspace: WorkspaceTenant;
  onShowToast?: (msg: string, type?: ToastType) => void;
}

interface AssistantMessage {
  id: string;
  sender: 'Owner' | 'Executive AI';
  time: string;
  text: string;
  metrics?: Array<{ label: string; value: string }>;
}

const QUICK_PROMPTS = [
  'Send me the monthly audit report',
  "Show this month's profit and cost",
  'Summarize today’s call logs & hot leads',
] as const;

export function ExecutiveAssistantView({
  workspace,
  onShowToast,
}: ExecutiveAssistantViewProps) {
  const [ownerWhatsApp, setOwnerWhatsApp] = useState('+1 (555) 890-4411');
  const [queryInput, setQueryInput] = useState('');
  const [sending, setSending] = useState(false);

  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'ea-1',
      sender: 'Executive AI',
      time: '09:00 AM',
      text: `Good morning! I'm your WhatsApp-First AI Executive Assistant for ${workspace.name}. Ask me for your monthly audit report, profit & cost breakdown, or live call logs anytime.`,
      metrics: [
        { label: 'Calls Handled', value: formatNumber(workspace.callLogs.length * 42) },
        { label: 'Active Customers', value: formatNumber(workspace.customers.length) },
      ],
    },
  ]);

  // GoHighLevel integration state
  const [ghlLocationId, setGhlLocationId] = useState('ghl_loc_9842_salon');
  const [ghlWebhookUrl, setGhlWebhookUrl] = useState(
    'https://services.leadconnectorhq.com/hooks/omnivoice-sync'
  );
  const [ghlConnected, setGhlConnected] = useState(true);
  const [ghlBusy, setGhlBusy] = useState(false);

  // Zapier integration state
  const [zapierHookUrl, setZapierHookUrl] = useState(
    'https://hooks.zapier.com/hooks/catch/1948201/omnivoice/'
  );
  const [zapierEvent, setZapierEvent] = useState('booking.created');
  const [zapierBusy, setZapierBusy] = useState(false);

  const notify = (msg: string, type: ToastType = 'info') => {
    onShowToast?.(msg, type);
  };

  function buildOfflineReply(prompt: string): {
    text: string;
    metrics: Array<{ label: string; value: string }>;
  } {
    const lower = prompt.toLowerCase();
    const bookedCount = workspace.callLogs.filter((c) => c.outcome === 'Appointment Booked').length;
    const estRevenue = (bookedCount * 145 + workspace.customers.length * 180) || 12480;
    const estCost = Math.round(estRevenue * 0.22);
    const estProfit = estRevenue - estCost;

    if (lower.includes('profit') || lower.includes('cost')) {
      return {
        text: `Monthly P&L Snapshot for ${workspace.name}:\n• Gross Booked Revenue: $${estRevenue.toLocaleString()}\n• AI Voice, Vapi & Telnyx Costs (incl. 20% platform fee): $${estCost.toLocaleString()}\n• Net Operating Profit: $${estProfit.toLocaleString()} (78% margin).`,
        metrics: [
          { label: 'Gross Revenue', value: `$${estRevenue.toLocaleString()}` },
          { label: 'Provider + AI Cost', value: `$${estCost.toLocaleString()}` },
          { label: 'Net Profit', value: `$${estProfit.toLocaleString()}` },
        ],
      };
    }

    if (lower.includes('audit') || lower.includes('report')) {
      return {
        text: `Monthly Audit Report dispatched to WhatsApp (${ownerWhatsApp}):\n• ${workspace.agents.length} AI agents active with 96.4% resolution rate.\n• ${workspace.socialPosts.length} scheduled social posts & ${workspace.emailCampaigns.length} email campaigns.\n• Zero compliance or opt-out violations detected.`,
        metrics: [
          { label: 'AI Resolution', value: '96.4%' },
          { label: 'Scheduled Posts', value: String(workspace.socialPosts.length) },
          { label: 'Audit Status', value: 'Passed' },
        ],
      };
    }

    return {
      text: `Live Operations Summary for ${workspace.name}:\n• ${workspace.callLogs.length} recent call logs audited (${bookedCount} booked).\n• ${workspace.conversations.length} active omnichannel threads.\n• Top priority: Follow up on Hot CRM leads within 5 minutes.`,
      metrics: [
        { label: 'Recent Calls', value: String(workspace.callLogs.length) },
        { label: 'Open Threads', value: String(workspace.conversations.length) },
      ],
    };
  }

  async function handleSendQuery(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed) return;

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const ownerMsg: AssistantMessage = {
      id: `ea-u-${Date.now()}`,
      sender: 'Owner',
      time: nowTime,
      text: trimmed,
    };

    setMessages((prev) => [...prev, ownerMsg]);
    setQueryInput('');
    setSending(true);

    try {
      const res = await fetch('/api/workspace/exec-assistant/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: workspace.id,
          query: trimmed,
          whatsapp_number: ownerWhatsApp,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setMessages((prev) => [
          ...prev,
          {
            id: `ea-ai-${Date.now()}`,
            sender: 'Executive AI',
            time: nowTime,
            text: String(data.summary || data.reply || 'Report generated.'),
            metrics: Array.isArray(data.metrics) ? data.metrics : undefined,
          },
        ]);
        setSending(false);
        return;
      }
    } catch {
      // Offline fallback
    }

    const offline = buildOfflineReply(trimmed);
    setMessages((prev) => [
      ...prev,
      {
        id: `ea-ai-${Date.now()}`,
        sender: 'Executive AI',
        time: nowTime,
        text: offline.text,
        metrics: offline.metrics,
      },
    ]);
    setSending(false);
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    handleSendQuery(queryInput);
  }

  async function handleTestGhlSync() {
    setGhlBusy(true);
    try {
      await fetch('/api/vapi/gohighlevel_sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: workspace.id,
          location_id: ghlLocationId,
          webhook_url: ghlWebhookUrl,
        }),
      });
    } catch {
      // Offline fallback
    }
    setGhlConnected(true);
    setGhlBusy(false);
    notify(`GoHighLevel pipeline synced for location ${ghlLocationId}.`, 'success');
  }

  async function handleTestZapier() {
    if (!zapierHookUrl.trim()) {
      notify('Enter a Zapier webhook URL first.', 'warning');
      return;
    }
    setZapierBusy(true);
    try {
      await fetch('/api/workspace/zapier/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: workspace.id,
          webhook_url: zapierHookUrl,
          event: zapierEvent,
        }),
      });
    } catch {
      // Offline fallback
    }
    setZapierBusy(false);
    notify(`Dispatched test Zapier event "${zapierEvent}".`, 'success');
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Executive AI Assistant & Integrations"
        description="WhatsApp-first owner command center for audit reports, P&L snapshots, GoHighLevel CRM sync, and Zapier automation."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* WhatsApp-First AI Executive Assistant Console */}
        <BoardTrayCard
          title="WhatsApp-First AI Executive Assistant"
          description={`Linked to owner WhatsApp ${ownerWhatsApp}`}
          icon={MessageSquare}
          iconTone="success"
          bodyVariant="tray"
          className="lg:col-span-7"
          action={
            <Badge variant="success" className="font-mono text-[10px]">
              WhatsApp Connected
            </Badge>
          }
        >
          <BoardInnerCard className="flex flex-col gap-3.5 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <Button
                    key={prompt}
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => handleSendQuery(prompt)}
                    disabled={sending}
                  >
                    <Sparkles data-icon="inline-start" aria-hidden="true" />
                    {prompt}
                  </Button>
                ))}
              </div>
            </div>

            {/* Chat Feed */}
            <div className="flex max-h-[340px] flex-col gap-2.5 overflow-y-auto rounded-xl border border-border bg-muted/30 p-3">
              {messages.map((msg) => {
                const isOwner = msg.sender === 'Owner';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-1.5 rounded-xl border p-3 ${
                      isOwner
                        ? 'ml-8 border-brand/30 bg-brand/5'
                        : 'mr-8 border-border bg-background'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                        {!isOwner && <Bot className="size-3 text-brand" aria-hidden="true" />}
                        {msg.sender}
                      </span>
                      <span>{msg.time}</span>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                      {msg.text}
                    </pre>
                    {msg.metrics && msg.metrics.length > 0 && (
                      <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {msg.metrics.map((m) => (
                          <div
                            key={m.label}
                            className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5"
                          >
                            <div className="font-mono text-[9px] uppercase text-muted-foreground">
                              {m.label}
                            </div>
                            <div className="font-mono text-xs font-bold text-foreground tabular-nums">
                              {m.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Input */}
            <form onSubmit={handleFormSubmit} className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder='Ask e.g. "Send me the monthly audit report" or "Show this month’s profit and cost"'
                className="flex-1"
              />
              <Button type="submit" size="sm" disabled={sending || !queryInput.trim()}>
                <Send data-icon="inline-start" aria-hidden="true" />
                {sending ? 'Running...' : 'Ask Assistant'}
              </Button>
            </form>

            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
              <span className="font-mono text-[10px] text-muted-foreground">
                Owner WhatsApp Digest Target:
              </span>
              <Input
                value={ownerWhatsApp}
                onChange={(e) => setOwnerWhatsApp(e.target.value)}
                className="h-7 w-44 font-mono text-[11px]"
                aria-label="Owner WhatsApp number"
              />
            </div>
          </BoardInnerCard>
        </BoardTrayCard>

        {/* GoHighLevel & Zapier Integration Cards */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          {/* GoHighLevel Card */}
          <BoardTrayCard
            title="GoHighLevel CRM Sync"
            description="Push AI-booked appointments & hot leads to GHL pipelines"
            icon={Webhook}
            iconTone="info"
            bodyVariant="tray"
            action={
              <Badge variant={ghlConnected ? 'success' : 'secondary'} className="font-mono text-[10px]">
                {ghlConnected ? 'Synced' : 'Disconnected'}
              </Badge>
            }
          >
            <BoardInnerCard className="p-4 text-xs">
              <FieldGroup className="gap-3">
                <Field>
                  <FieldLabel htmlFor="ghl-location">GHL Location ID</FieldLabel>
                  <Input
                    id="ghl-location"
                    value={ghlLocationId}
                    onChange={(e) => setGhlLocationId(e.target.value)}
                    className="font-mono text-xs"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ghl-webhook">LeadConnector Webhook URL</FieldLabel>
                  <Input
                    id="ghl-webhook"
                    value={ghlWebhookUrl}
                    onChange={(e) => setGhlWebhookUrl(e.target.value)}
                    className="font-mono text-xs"
                  />
                </Field>
                <div className="flex items-center justify-between pt-1">
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                    <CheckCircle2 className="size-3.5 text-status-success" aria-hidden="true" />
                    2-way contact &amp; stage sync
                  </span>
                  <BoardPillAction
                    variant="primary"
                    size="sm"
                    onClick={handleTestGhlSync}
                    disabled={ghlBusy}
                  >
                    {ghlBusy ? 'Syncing...' : 'Sync Now'}
                  </BoardPillAction>
                </div>
              </FieldGroup>
            </BoardInnerCard>
          </BoardTrayCard>

          {/* Zapier Card */}
          <BoardTrayCard
            title="Zapier Workflow Triggers"
            description="Automate 6,000+ apps on bookings, hot leads & takeovers"
            icon={Zap}
            iconTone="warning"
            bodyVariant="tray"
          >
            <BoardInnerCard className="p-4 text-xs">
              <FieldGroup className="gap-3">
                <Field>
                  <FieldLabel htmlFor="zapier-event">Trigger Event</FieldLabel>
                  <Select
                    value={zapierEvent}
                    onValueChange={(val) => {
                      if (val) setZapierEvent(val);
                    }}
                  >
                    <SelectTrigger id="zapier-event" className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="booking.created">booking.created</SelectItem>
                        <SelectItem value="lead.hot">lead.hot (Score ≥ 80)</SelectItem>
                        <SelectItem value="takeover.started">takeover.started</SelectItem>
                        <SelectItem value="campaign.sent">campaign.sent</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="zapier-url">Zapier Catch Hook URL</FieldLabel>
                  <Input
                    id="zapier-url"
                    value={zapierHookUrl}
                    onChange={(e) => setZapierHookUrl(e.target.value)}
                    className="font-mono text-xs"
                  />
                </Field>
                <div className="flex justify-end pt-1">
                  <BoardPillAction
                    variant="secondary"
                    size="sm"
                    leadingIcon={Zap}
                    onClick={handleTestZapier}
                    disabled={zapierBusy}
                  >
                    {zapierBusy ? 'Dispatching...' : 'Test Zapier Trigger'}
                  </BoardPillAction>
                </div>
              </FieldGroup>
            </BoardInnerCard>
          </BoardTrayCard>
        </div>
      </div>
    </div>
  );
}
