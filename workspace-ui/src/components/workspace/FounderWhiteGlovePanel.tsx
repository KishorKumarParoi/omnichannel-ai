import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Copy,
  Gift,
  Loader2,
  LogIn,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardTrayCard } from './BoardSurface';

export interface CustomerAccountSummary {
  tenant_id: string;
  workspace_name: string;
  customer_email: string;
  phone_number: string;
  plan_tier: string;
  source: string;
  created_at: string;
}

export interface ImpersonationSessionInfo {
  audit_id: string;
  impersonation_token: string;
  founder_email: string;
  target_tenant_id: string;
  target_workspace_name: string;
  target_customer_email: string;
  expires_at: string;
}

interface PremiumTrialLinkRecord {
  token: string;
  share_url: string;
  target_email: string;
  target_tenant_id: string;
  plan_tier: string;
  duration_minutes: number;
  max_uses: number;
  uses_count: number;
  note: string;
  status: string;
  remaining_minutes: number;
  created_at: string;
  expires_at: string;
  redeemed_by_email: string;
}

interface FounderWhiteGlovePanelProps {
  workspace: WorkspaceTenant;
  onNavigate?: (section: WorkspaceSection) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
  onStartImpersonation?: (session: ImpersonationSessionInfo) => void;
}

export function FounderWhiteGlovePanel({
  workspace,
  onNavigate,
  onShowToast,
  onStartImpersonation,
}: FounderWhiteGlovePanelProps) {
  const [customers, setCustomers] = useState<CustomerAccountSummary[]>([]);
  const [trialLinks, setTrialLinks] = useState<PremiumTrialLinkRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [impersonatingId, setImpersonatingId] = useState<string | null>(null);
  const [manualTenantId, setManualTenantId] = useState('');
  const [manualEmail, setManualEmail] = useState('');

  // 1-Hour Premium Trial Link generator form
  const [trialEmail, setTrialEmail] = useState('');
  const [trialDuration, setTrialDuration] = useState('60');
  const [trialMaxUses, setTrialMaxUses] = useState('1');
  const [trialNote, setTrialNote] = useState('1-Hour Premium Feature Testing');
  const [creatingLink, setCreatingLink] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const headers = getWorkspaceAuthHeaders(workspace.id, false);
      const [custRes, linksRes] = await Promise.all([
        fetch(`/api/workspace/founder/customers?q=${encodeURIComponent(search)}`, { headers }),
        fetch('/api/workspace/founder/trial-links', { headers }),
      ]);
      const custData = await custRes.json().catch(() => null);
      const linksData = await linksRes.json().catch(() => null);
      if (custRes.ok && Array.isArray(custData?.customers)) {
        setCustomers(custData.customers);
      }
      if (linksRes.ok && Array.isArray(linksData?.links)) {
        setTrialLinks(linksData.links);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  }, [workspace.id, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleImpersonate = async (targetTenantId: string, customerEmail = '', workspaceName = '') => {
    if (!targetTenantId.trim()) {
      onShowToast('Enter or select a customer workspace ID.', 'warning');
      return;
    }
    setImpersonatingId(targetTenantId);
    try {
      const res = await fetch('/api/workspace/founder/impersonate', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          target_tenant_id: targetTenantId.trim(),
          target_customer_email: customerEmail.trim(),
          target_workspace_name: workspaceName.trim() || targetTenantId.trim(),
          reason: 'Founder white-glove AI voice agent & workspace setup',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : 'Could not start customer session');
      }
      onStartImpersonation?.(data as ImpersonationSessionInfo);
      onShowToast(
        `Support Mode Active: Logged into ${data.target_workspace_name} (${data.target_tenant_id}). You can now create AI voice agents on their behalf!`,
        'success'
      );
      onNavigate?.('agents');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Impersonation failed', 'warning');
    } finally {
      setImpersonatingId(null);
    }
  };

  const handleCreateTrialLink = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingLink(true);
    try {
      const res = await fetch('/api/workspace/founder/trial-links', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          target_email: trialEmail.trim(),
          plan_tier: 'premium',
          duration_minutes: Number(trialDuration) || 60,
          max_uses: Number(trialMaxUses) || 1,
          note: trialNote.trim() || '1-Hour Premium Feature Testing',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : 'Failed to generate trial link');
      }
      if (data?.link) {
        setTrialLinks((prev) => [data.link, ...prev]);
        try {
          await navigator.clipboard.writeText(data.link.share_url);
          onShowToast(
            `1-Hour Premium link generated & copied! Valid for ${data.link.duration_minutes} minutes.`,
            'success'
          );
        } catch {
          onShowToast('1-Hour Premium testing link generated! Click Copy Link below.', 'success');
        }
        setTrialEmail('');
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not create trial link', 'warning');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      onShowToast('Premium testing link copied to clipboard!', 'success');
    } catch {
      onShowToast('Copy failed — select link manually.', 'info');
    }
  };

  const handleRevokeLink = async (token: string) => {
    try {
      const res = await fetch(`/api/workspace/founder/trial-links/${encodeURIComponent(token)}/revoke`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
      });
      if (res.ok) {
        setTrialLinks((prev) => prev.map((l) => (l.token === token ? { ...l, status: 'revoked' } : l)));
        onShowToast('Trial link revoked.', 'info');
      }
    } catch {
      onShowToast('Could not revoke link.', 'warning');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      {/* 1. Audited White-Glove Customer Login & AI Voice Agent Setup */}
      <BoardTrayCard
        title="White-Glove Customer Login (Setup on Behalf)"
        description="Audited support impersonation: log into any customer workspace to create their AI Voice Agent & complete setup"
        icon={Users}
        iconTone="warning"
        action={
          <Button size="sm" variant="outline" onClick={loadData} disabled={loading} className="h-8 gap-1.5 text-xs">
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      >
        <BoardInnerCard className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer email or workspace ID..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          {/* Direct Tenant ID / Email Quick Login */}
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-dashed border-border bg-muted/30 p-2.5 sm:grid-cols-[1fr_1fr_auto]">
            <Input
              value={manualTenantId}
              onChange={(e) => setManualTenantId(e.target.value)}
              placeholder="Customer org_... or tenant ID"
              className="h-8 text-xs"
            />
            <Input
              value={manualEmail}
              onChange={(e) => setManualEmail(e.target.value)}
              placeholder="Customer email (optional)"
              className="h-8 text-xs"
            />
            <Button
              size="sm"
              className="h-8 gap-1 text-xs"
              disabled={!manualTenantId.trim() || impersonatingId !== null}
              onClick={() => handleImpersonate(manualTenantId, manualEmail, manualEmail || manualTenantId)}
            >
              <LogIn className="size-3.5" />
              Log In
            </Button>
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {customers.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No customer accounts found yet. Enter any customer org/tenant ID above to start an audited setup session.
              </p>
            ) : (
              customers.map((c) => (
                <div
                  key={c.tenant_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-foreground">{c.workspace_name}</span>
                      <Badge variant="outline" className="font-mono text-[10px] uppercase">
                        {c.plan_tier}
                      </Badge>
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                      {c.customer_email || c.tenant_id}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 gap-1 text-xs"
                    disabled={impersonatingId === c.tenant_id}
                    onClick={() => handleImpersonate(c.tenant_id, c.customer_email, c.workspace_name)}
                  >
                    {impersonatingId === c.tenant_id ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <LogIn className="size-3" />
                    )}
                    Setup AI Agent
                  </Button>
                </div>
              ))
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldAlert className="size-3.5 text-amber-500 shrink-0" />
            Every support login is signed, time-limited (2h), and recorded in the Founder audit log.
          </div>
        </BoardInnerCard>
      </BoardTrayCard>

      {/* 2. 1-Hour Premium Feature Testing Link Generator */}
      <BoardTrayCard
        title="1-Hour Premium Testing Upgrade Links"
        description="Generate a shareable link valid for 1 hour so prospects can test all Premium features instantly"
        icon={Gift}
        iconTone="purple"
      >
        <BoardInnerCard className="space-y-4 p-4">
          <form onSubmit={handleCreateTrialLink} className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="trial-email" className="text-xs">
                  Customer Email (Optional lock)
                </Label>
                <Input
                  id="trial-email"
                  type="email"
                  placeholder="Anyone with link (or specific email)"
                  value={trialEmail}
                  onChange={(e) => setTrialEmail(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="trial-duration" className="text-xs">
                    Valid For
                  </Label>
                  <Select value={trialDuration} onValueChange={(v) => setTrialDuration(v || '60')}>
                    <SelectTrigger id="trial-duration" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="30">30 minutes</SelectItem>
                        <SelectItem value="60">1 hour (60m)</SelectItem>
                        <SelectItem value="120">2 hours</SelectItem>
                        <SelectItem value="1440">24 hours</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="trial-uses" className="text-xs">
                    Max Uses
                  </Label>
                  <Input
                    id="trial-uses"
                    type="number"
                    min={1}
                    max={50}
                    value={trialMaxUses}
                    onChange={(e) => setTrialMaxUses(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={trialNote}
                onChange={(e) => setTrialNote(e.target.value)}
                placeholder="Note (e.g. Demo call with Acme Dental)"
                className="h-8 flex-1 text-xs"
              />
              <Button type="submit" size="sm" disabled={creatingLink} className="h-8 gap-1.5 text-xs">
                {creatingLink ? <Loader2 className="size-3.5 animate-spin" /> : <Clock className="size-3.5" />}
                Generate 1-Hr Link
              </Button>
            </div>
          </form>

          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {trialLinks.length === 0 ? (
              <p className="py-3 text-center text-xs text-muted-foreground">
                No Premium trial links generated yet. Click <strong>Generate 1-Hr Link</strong> above to create one.
              </p>
            ) : (
              trialLinks.map((l) => (
                <div
                  key={l.token}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={l.status === 'active' ? 'success' : l.status === 'redeemed' ? 'info' : 'secondary'}
                        className="font-mono text-[10px] uppercase"
                      >
                        {l.status}
                      </Badge>
                      <span className="font-medium text-foreground">{l.note || '1-Hr Premium'}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {l.uses_count}/{l.max_uses} used · {l.remaining_minutes}m left
                      </span>
                    </div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground">
                      {l.target_email ? `For: ${l.target_email} · ` : ''}
                      {l.share_url}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 px-2 text-xs"
                      onClick={() => handleCopyUrl(l.share_url)}
                    >
                      <Copy className="size-3" />
                      Copy
                    </Button>
                    {l.status === 'active' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-destructive hover:text-destructive"
                        onClick={() => handleRevokeLink(l.token)}
                        title="Revoke link"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </BoardInnerCard>
      </BoardTrayCard>
    </div>
  );
}
