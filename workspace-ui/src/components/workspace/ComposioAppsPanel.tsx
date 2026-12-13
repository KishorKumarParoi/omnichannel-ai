import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Play,
  PlugZap,
  RefreshCw,
  Search,
  Unlink,
  Webhook,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { WorkspaceTenant } from '../../types/workspace';

interface ToolkitStatusItem {
  slug: string;
  name: string;
  is_connected: boolean;
  connected_account_id?: string;
  status: string;
}

interface CatalogToolkitItem {
  slug: string;
  name: string;
  description?: string;
}

interface ComposioAppsPanelProps {
  workspace: WorkspaceTenant;
  onShowToast: (msg: string) => void;
}

const TOOLKIT_LABELS: Record<string, string> = {
  gmail: 'Gmail',
  googlecalendar: 'Google Calendar',
  highlevel_location: 'GoHighLevel',
  zoho: 'Zoho CRM',
  whatsapp: 'WhatsApp',
  github: 'GitHub',
  slack: 'Slack',
  notion: 'Notion',
  hubspot: 'HubSpot',
  linear: 'Linear',
  googlesheets: 'Google Sheets',
  facebook: 'Facebook',
  reddit: 'Reddit',
  youtube: 'YouTube',
};

const QUICK_TOOL_PRESETS = [
  { label: 'Reddit Profile', slug: 'REDDIT_GET_REDDIT_USER_ABOUT', args: '{"username": "spez"}' },
  { label: 'Gmail Recent', slug: 'GMAIL_FETCH_EMAILS', args: '{"max_results": 3}' },
  { label: 'Calendar Events', slug: 'GOOGLECALENDAR_FIND_EVENT', args: '{}' },
  { label: 'GitHub Me', slug: 'GITHUB_GET_THE_AUTHENTICATED_USER', args: '{}' },
];

export function ComposioAppsPanel({ workspace, onShowToast }: ComposioAppsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [toolkits, setToolkits] = useState<ToolkitStatusItem[]>([]);
  const [connectingSlug, setConnectingSlug] = useState<string | null>(null);
  const [lastConnectLink, setLastConnectLink] = useState<{ slug: string; url: string } | null>(null);

  // Search any of 1,000+ platforms
  const [platformQuery, setPlatformQuery] = useState('');
  const [searchingCatalog, setSearchingCatalog] = useState(false);
  const [catalogResults, setCatalogResults] = useState<CatalogToolkitItem[]>([]);

  // Zapier / n8n Webhook quick connect
  const [webhookProvider, setWebhookProvider] = useState<'zapier' | 'n8n'>('zapier');
  const [webhookTargetUrl, setWebhookTargetUrl] = useState('');
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [inboundEndpoints, setInboundEndpoints] = useState<Record<string, string>>({});

  // Tool runner
  const [toolSlug, setToolSlug] = useState('GMAIL_FETCH_EMAILS');
  const [toolArgs, setToolArgs] = useState('{"max_results": 3}');
  const [executing, setExecuting] = useState(false);
  const [toolOutput, setToolOutput] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, extRes] = await Promise.all([
        fetch(`/api/composio/status?tenant_id=${encodeURIComponent(workspace.id)}`, {
          headers: getWorkspaceAuthHeaders(workspace.id),
        }),
        fetch(`/api/webhooks/ext/config?tenant_id=${encodeURIComponent(workspace.id)}`, {
          headers: getWorkspaceAuthHeaders(workspace.id),
        }).catch(() => null),
      ]);
      if (statusRes.ok) {
        const data = await statusRes.json();
        setConfigured(Boolean(data.configured));
        setSessionId(String(data.session_id || ''));
        setToolkits(Array.isArray(data.toolkits) ? data.toolkits : []);
      }
      if (extRes && extRes.ok) {
        const ext = await extRes.json();
        setInboundEndpoints(ext.inbound_endpoints || {});
      }
    } catch {
      // ignore offline preview
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function handleConnect(slug: string) {
    const clean = slug.trim().toLowerCase();
    if (!clean) return;
    setConnectingSlug(clean);
    try {
      const res = await fetch(
        `/api/composio/connect?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            toolkit: clean,
            callback_url: typeof window !== 'undefined' ? window.location.href : '',
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.redirect_url) {
        onShowToast(data.detail || `Could not generate connect link for ${clean}.`);
        return;
      }
      setLastConnectLink({ slug: clean, url: String(data.redirect_url) });
      window.open(String(data.redirect_url), '_blank', 'noopener,noreferrer');
      onShowToast(`Opened ${TOOLKIT_LABELS[clean] || clean} OAuth link. Finish sign-in then click Refresh.`);
    } finally {
      setConnectingSlug(null);
    }
  }

  async function handleDisconnect(tk: ToolkitStatusItem) {
    if (!tk.connected_account_id) return;
    setConnectingSlug(tk.slug);
    try {
      const res = await fetch(
        `/api/composio/accounts/${encodeURIComponent(tk.connected_account_id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'DELETE',
          headers: getWorkspaceAuthHeaders(workspace.id),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(err.detail || `Failed to disconnect ${tk.slug}.`);
        return;
      }
      onShowToast(`Disconnected ${TOOLKIT_LABELS[tk.slug] || tk.slug} only (other apps intact).`);
      await loadStatus();
    } finally {
      setConnectingSlug(null);
    }
  }

  async function handleSearchCatalog() {
    if (!platformQuery.trim()) return;
    setSearchingCatalog(true);
    try {
      const res = await fetch(
        `/api/composio/toolkits?tenant_id=${encodeURIComponent(workspace.id)}&q=${encodeURIComponent(platformQuery.trim())}&limit=12`,
        { headers: getWorkspaceAuthHeaders(workspace.id) }
      );
      const data = await res.json().catch(() => ({}));
      setCatalogResults(Array.isArray(data.toolkits) ? data.toolkits : []);
      if (Array.isArray(data.toolkits) && data.toolkits.length === 0) {
        onShowToast(`No direct OAuth app matched "${platformQuery.trim()}". Use Zapier/n8n Webhooks below or enter an exact slug.`);
      }
    } finally {
      setSearchingCatalog(false);
    }
  }

  async function handleConnectWebhookAutomation() {
    if (!webhookTargetUrl.trim().startsWith('http')) {
      onShowToast('Paste your Zapier Catch Hook or n8n Webhook URL (https://...).');
      return;
    }
    setSavingWebhook(true);
    try {
      const res = await fetch(
        `/api/webhooks/ext/outbound?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            name: `${webhookProvider.toUpperCase()} Automation`,
            provider: webhookProvider,
            target_url: webhookTargetUrl.trim(),
            events: ['booking.created', 'lead.synced', 'call.completed'],
          }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(err.detail || `Could not save ${webhookProvider} webhook.`);
        return;
      }
      setWebhookTargetUrl('');
      onShowToast(`Connected ${webhookProvider.toUpperCase()} outbound webhook cleanly!`);
    } finally {
      setSavingWebhook(false);
    }
  }

  async function handleRunTool() {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = toolArgs.trim() ? JSON.parse(toolArgs) : {};
    } catch {
      onShowToast('Arguments must be valid JSON.');
      return;
    }
    setExecuting(true);
    setToolOutput('');
    try {
      const res = await fetch(
        `/api/composio/execute?tenant_id=${encodeURIComponent(workspace.id)}`,
        {
          method: 'POST',
          headers: getWorkspaceAuthHeaders(workspace.id, true),
          body: JSON.stringify({
            tool_slug: toolSlug.trim(),
            arguments: parsedArgs,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      setToolOutput(JSON.stringify(data, null, 2));
      onShowToast(
        res.ok ? `Executed ${toolSlug.trim()} (${data.result_type || 'done'}).` : data.detail || 'Tool call failed.'
      );
    } finally {
      setExecuting(false);
    }
  }

  return (
    <Card className="border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/80">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <PlugZap className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Customer App Connectors (Gmail, Calendar, GoHighLevel, Zapier, n8n &amp; 1,000+ Apps)
          </CardTitle>
          <CardDescription className="text-xs">
            Tenant-scoped Composio v3.1 session ({sessionId || `omnivoice_${workspace.id}`}) + per-org Zapier/n8n webhooks.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={configured ? 'default' : 'outline'} className="font-mono text-[10px]">
            {configured ? 'Live Ready' : 'Needs COMPOSIO_API_KEY'}
          </Badge>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadStatus()} disabled={loading}>
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {toolkits.map((tk) => (
            <div
              key={tk.slug}
              className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs dark:border-zinc-800"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-semibold">{TOOLKIT_LABELS[tk.slug] || tk.name}</span>
                {tk.is_connected ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <Badge variant="outline" className="text-[9px]">
                    Off
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  className="flex-1"
                  variant={tk.is_connected ? 'outline' : 'default'}
                  disabled={!configured || connectingSlug === tk.slug}
                  onClick={() => void handleConnect(tk.slug)}
                >
                  {connectingSlug === tk.slug ? (
                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                  ) : (
                    <ExternalLink className="mr-1 h-3 w-3" />
                  )}
                  {tk.is_connected ? 'Reconnect' : 'Connect'}
                </Button>
                {tk.is_connected && tk.connected_account_id && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    title={`Disconnect ${TOOLKIT_LABELS[tk.slug] || tk.slug} only`}
                    disabled={connectingSlug === tk.slug}
                    onClick={() => void handleDisconnect(tk)}
                  >
                    <Unlink className="h-3 w-3 text-rose-500" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>

        {lastConnectLink && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs">
            <span>
              Finish <strong>{TOOLKIT_LABELS[lastConnectLink.slug] || lastConnectLink.slug}</strong> sign-in:
            </span>
            <a
              href={lastConnectLink.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-indigo-600 underline dark:text-indigo-400"
            >
              Open Connect Link <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {/* Search & Connect ANY of 1,000+ Platforms + Zapier / n8n */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
            <Label className="text-xs font-semibold">Connect Any Other Platform (1,000+ Apps)</Label>
            <div className="flex gap-2">
              <Input
                value={platformQuery}
                onChange={(e) => setPlatformQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSearchCatalog();
                }}
                placeholder="Search Shopify, Stripe, Jira, Salesforce, Calendly..."
                className="h-8 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!configured || searchingCatalog}
                onClick={() => void handleSearchCatalog()}
              >
                {searchingCatalog ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              </Button>
            </div>
            {catalogResults.length > 0 && (
              <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-auto pt-1">
                {catalogResults.map((item) => (
                  <button
                    key={item.slug}
                    type="button"
                    onClick={() => void handleConnect(item.slug)}
                    className="flex items-center justify-between rounded border px-2 py-1 text-left text-[11px] hover:bg-slate-50 dark:hover:bg-zinc-900"
                  >
                    <span className="truncate font-medium">{item.name}</span>
                    <ExternalLink className="ml-1 h-3 w-3 shrink-0 text-indigo-500" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-1.5 text-xs font-semibold">
                <Webhook className="h-3.5 w-3.5 text-indigo-500" />
                Connect Zapier / n8n Webhook
              </Label>
              <div className="flex gap-1">
                {(['zapier', 'n8n'] as const).map((p) => (
                  <Button
                    key={p}
                    type="button"
                    size="xs"
                    variant={webhookProvider === p ? 'default' : 'outline'}
                    onClick={() => setWebhookProvider(p)}
                  >
                    {p}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Input
                value={webhookTargetUrl}
                onChange={(e) => setWebhookTargetUrl(e.target.value)}
                placeholder={
                  webhookProvider === 'zapier'
                    ? 'https://hooks.zapier.com/hooks/catch/...'
                    : 'https://n8n.yourdomain.com/webhook/...'
                }
                className="h-8 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                disabled={savingWebhook}
                onClick={() => void handleConnectWebhookAutomation()}
              >
                {savingWebhook ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Link'}
              </Button>
            </div>
            {inboundEndpoints.bookings && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(inboundEndpoints.bookings).catch(() => {});
                  onShowToast('Copied OmniVoice Inbound Booking Webhook URL.');
                }}
                className="flex w-full items-center justify-between rounded bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600 dark:bg-zinc-900 dark:text-zinc-400"
              >
                <span className="truncate">Inbound Bookings: {inboundEndpoints.bookings}</span>
                <Copy className="ml-1 h-3 w-3 shrink-0" />
              </button>
            )}
          </div>
        </div>

        {/* Live Tool Runner */}
        <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label className="text-xs font-semibold">Test First Real Tool Call</Label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TOOL_PRESETS.map((p) => (
                <Button
                  key={p.slug}
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setToolSlug(p.slug);
                    setToolArgs(p.args);
                  }}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <Input
              value={toolSlug}
              onChange={(e) => setToolSlug(e.target.value)}
              placeholder="GMAIL_FETCH_EMAILS"
              className="h-8 font-mono text-xs sm:col-span-5"
            />
            <Textarea
              value={toolArgs}
              onChange={(e) => setToolArgs(e.target.value)}
              rows={1}
              placeholder='{"max_results": 3}'
              className="min-h-8 font-mono text-xs sm:col-span-5"
            />
            <Button
              type="button"
              size="sm"
              disabled={!configured || executing}
              onClick={() => void handleRunTool()}
              className="sm:col-span-2"
            >
              {executing ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1 h-3.5 w-3.5" />}
              Run Tool
            </Button>
          </div>
          {toolOutput && (
            <pre className="max-h-48 overflow-auto rounded border bg-slate-50 p-2 font-mono text-[11px] dark:bg-zinc-900">
              {toolOutput}
            </pre>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
