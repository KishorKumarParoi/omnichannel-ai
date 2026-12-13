import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { syncProjectNamecheapDns, verifyProjectDomainDns } from '../../data/apiClient';
import type {
  ProjectDnsRecord,
  ProjectDnsVerificationResult,
  WorkspaceProject,
} from '../../types/workspace';

const TWO_PART_TLDS = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au', 'edu.au',
  'co.nz', 'co.jp', 'ne.jp', 'or.jp',
  'com.br', 'com.mx', 'co.in', 'org.in',
  'com.sg', 'com.hk', 'co.za', 'com.bd',
]);

export function buildNamecheapDnsRecords(domain: string, slug: string): ProjectDnsRecord[] {
  const clean = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');
  if (!clean || !clean.includes('.')) return [];
  const parts = clean.split('.').filter(Boolean);
  if (parts.length < 2) return [];

  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  let tld = parts[parts.length - 1];
  let sld = parts[parts.length - 2];
  let subParts = parts.slice(0, -2);
  if (parts.length >= 3 && TWO_PART_TLDS.has(lastTwo)) {
    tld = lastTwo;
    sld = parts[parts.length - 3];
    subParts = parts.slice(0, -3);
  }
  const hostLabel = subParts.length > 0 ? subParts.join('.') : '@';
  const rootDomain = `${sld}.${tld}`;

  if (hostLabel === '@') {
    return [
      { type: 'A', host: '@', fqdn: rootDomain, value: '76.76.21.21', ttl: 'Automatic' },
      { type: 'CNAME', host: 'www', fqdn: `www.${rootDomain}`, value: 'cname.omnivoice.chat', ttl: 'Automatic' },
      {
        type: 'TXT',
        host: '_omnivoice-verify',
        fqdn: `_omnivoice-verify.${rootDomain}`,
        value: `ov-site=${slug}`,
        ttl: 'Automatic',
      },
    ];
  }
  const txtHost = hostLabel === 'www' ? '_omnivoice-verify' : `_omnivoice-verify.${hostLabel}`;
  return [
    { type: 'CNAME', host: hostLabel, fqdn: clean, value: 'cname.omnivoice.chat', ttl: 'Automatic' },
    {
      type: 'TXT',
      host: txtHost,
      fqdn: `${txtHost}.${rootDomain}`,
      value: `ov-site=${slug}`,
      ttl: 'Automatic',
    },
  ];
}

interface NamecheapAdvancedDnsPanelProps {
  tenantId: string;
  projectId?: string;
  customDomain: string;
  slug: string;
  domainVerified?: boolean;
  onProjectUpdated?: (project: WorkspaceProject) => void;
  onVerificationComplete?: (result: ProjectDnsVerificationResult) => void;
  onShowToast: (msg: string) => void;
}

export function NamecheapAdvancedDnsPanel({
  tenantId,
  projectId,
  customDomain,
  slug,
  domainVerified = false,
  onProjectUpdated,
  onVerificationComplete,
  onShowToast,
}: NamecheapAdvancedDnsPanelProps) {
  const [verifying, setVerifying] = useState(false);
  const [syncingApi, setSyncingApi] = useState(false);
  const [showApiForm, setShowApiForm] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [verification, setVerification] = useState<ProjectDnsVerificationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [apiUser, setApiUser] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clientIp, setClientIp] = useState('');

  const cleanDomain = customDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');

  const expectedRecords = useMemo(
    () => buildNamecheapDnsRecords(cleanDomain, slug || 'my-site'),
    [cleanDomain, slug]
  );

  const displayRecords: ProjectDnsRecord[] =
    verification && verification.domain === cleanDomain && verification.records.length > 0
      ? verification.records
      : expectedRecords;

  const isVerified =
    verification && verification.domain === cleanDomain
      ? verification.routing_verified
      : domainVerified;

  function copyValue(key: string, text: string) {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    onShowToast(`Copied ${text}`);
  }

  async function handleVerifyLiveDns() {
    if (!cleanDomain || !cleanDomain.includes('.')) {
      onShowToast('Enter a valid custom domain first (e.g. book.mybrand.com).');
      return;
    }
    if (!projectId) {
      onShowToast('Save or bind the project first so OmniVoice can verify DNS for it.');
      return;
    }
    setVerifying(true);
    setErrorMsg(null);
    try {
      const res = await verifyProjectDomainDns({
        tenant_id: tenantId,
        project_id: projectId,
        custom_domain: cleanDomain,
      });
      setVerification(res);
      if (res.project && onProjectUpdated) {
        onProjectUpdated(res.project);
      }
      if (onVerificationComplete) {
        onVerificationComplete(res);
      }
      if (res.all_verified) {
        onShowToast(`All Namecheap DNS records verified for ${res.domain}!`);
      } else if (res.routing_verified) {
        onShowToast(`Routing DNS verified for ${res.domain} (TXT verification pending).`);
      } else {
        onShowToast(`DNS not pointing to OmniVoice yet — check record status below.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'DNS verification failed';
      setErrorMsg(msg);
      onShowToast(msg);
    } finally {
      setVerifying(false);
    }
  }

  async function handleNamecheapApiPush() {
    if (!cleanDomain || !cleanDomain.includes('.')) {
      onShowToast('Enter a valid custom domain first.');
      return;
    }
    if (!projectId) {
      onShowToast('Save or bind the project first.');
      return;
    }
    setSyncingApi(true);
    setErrorMsg(null);
    try {
      const res = await syncProjectNamecheapDns({
        tenant_id: tenantId,
        project_id: projectId,
        custom_domain: cleanDomain,
        api_user: apiUser.trim(),
        api_key: apiKey.trim(),
        username: apiUser.trim(),
        client_ip: clientIp.trim(),
      });
      setVerification(res);
      if (res.project && onProjectUpdated) {
        onProjectUpdated(res.project);
      }
      if (onVerificationComplete) {
        onVerificationComplete(res);
      }
      onShowToast(
        `Pushed ${res.synced_count ?? expectedRecords.length} Namecheap Advanced DNS records (preserved ${res.preserved_count ?? 0} existing records).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Namecheap API push failed';
      setErrorMsg(msg);
      onShowToast(msg);
    } finally {
      setSyncingApi(false);
    }
  }

  if (!cleanDomain || !cleanDomain.includes('.')) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-muted/20 p-3 text-[11px] text-muted-foreground">
        Enter your custom domain above (e.g. <span className="font-mono text-foreground">book.mybrand.com</span> or{' '}
        <span className="font-mono text-foreground">mybrand.com</span>) to generate exact Namecheap Advanced DNS records and run live DNS verification.
      </div>
    );
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <ShieldCheck className="size-4 text-primary" />
          Namecheap Advanced DNS Setup
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant={isVerified ? 'success' : 'warning'} className="text-[10px]">
            {isVerified ? 'DNS Verified Live' : 'Pending DNS Propagation'}
          </Badge>
          <a
            href={`https://ap.www.namecheap.com/domains/domaincontrolpanel/${encodeURIComponent(cleanDomain)}/advancedns`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted"
          >
            Open Namecheap DNS
            <ExternalLink className="size-2.5" />
          </a>
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        In Namecheap: <span className="font-medium text-foreground">Domain List → Manage → Advanced DNS → Add New Record</span>.
        Enter only the <span className="font-medium text-foreground">Host</span> value shown below (Namecheap appends{' '}
        <span className="font-mono text-foreground">.{cleanDomain.split('.').slice(-2).join('.')}</span> automatically).
      </p>

      <div className="overflow-x-auto rounded-lg border border-border bg-background">
        <table className="w-full text-left text-[11px]">
          <thead className="border-b border-border bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-2.5 py-1.5">Type</th>
              <th className="px-2.5 py-1.5">Host</th>
              <th className="px-2.5 py-1.5">Value</th>
              <th className="px-2.5 py-1.5">TTL</th>
              <th className="px-2.5 py-1.5">Live Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {displayRecords.map((rec, idx) => {
              const hostKey = `host-${idx}`;
              const valKey = `val-${idx}`;
              return (
                <tr key={`${rec.type}-${rec.host}-${idx}`} className="align-top">
                  <td className="px-2.5 py-2 font-mono font-semibold text-foreground">
                    {rec.type} Record
                  </td>
                  <td className="px-2.5 py-2">
                    <div className="flex items-center gap-1">
                      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                        {rec.host}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyValue(hostKey, rec.host)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Copy Host"
                      >
                        {copiedKey === hostKey ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                      </button>
                    </div>
                  </td>
                  <td className="px-2.5 py-2">
                    <div className="flex items-center gap-1">
                      <code className="max-w-[190px] truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                        {rec.value}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyValue(valKey, rec.value)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Copy Value"
                      >
                        {copiedKey === valKey ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                      </button>
                    </div>
                    {rec.observed_values && rec.observed_values.length > 0 && rec.status !== 'verified' && (
                      <div className="mt-1 font-mono text-[10px] text-amber-600 dark:text-amber-400">
                        Observed: {rec.observed_values.join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="px-2.5 py-2 font-mono text-[10px] text-muted-foreground">
                    {rec.ttl || 'Automatic'}
                  </td>
                  <td className="px-2.5 py-2">
                    {rec.status === 'verified' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-3" />
                        Verified
                      </span>
                    ) : rec.status === 'mismatch' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="size-3" />
                        Mismatch
                      </span>
                    ) : rec.status === 'missing' || rec.status === 'error' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                        <XCircle className="size-3" />
                        {rec.status === 'error' ? 'Error' : 'Missing'}
                      </span>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">Not checked</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          size="xs"
          onClick={handleVerifyLiveDns}
          disabled={verifying || !projectId}
        >
          {verifying ? (
            <Loader2 className="mr-1 size-3 animate-spin" />
          ) : (
            <RefreshCw className="mr-1 size-3" />
          )}
          Verify Live DNS
        </Button>

        <button
          type="button"
          onClick={() => setShowApiForm((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
        >
          <KeyRound className="size-3" />
          Auto-Push via Namecheap API
          {showApiForm ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
        </button>
      </div>

      {showApiForm && (
        <div className="space-y-2 rounded-lg border border-border bg-background p-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-foreground">Namecheap API Credentials (Optional)</span>
            <a
              href="https://ap.www.namecheap.com/settings/tools/apiaccess/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline"
            >
              Get API Key
              <ExternalLink className="size-2.5" />
            </a>
          </div>
          <p className="text-[10px] text-muted-foreground">
            Preserves your existing MX &amp; verification records while upserting OmniVoice A/CNAME/TXT hosts. Keys are sent directly to Namecheap and never saved.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="nc-api-user" className="text-[10px]">API User</Label>
              <Input
                id="nc-api-user"
                value={apiUser}
                onChange={(e) => setApiUser(e.target.value)}
                placeholder="namecheap_user"
                className="h-7 font-mono text-[11px]"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="nc-api-key" className="text-[10px]">API Key</Label>
              <Input
                id="nc-api-key"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="••••••••••••••••"
                className="h-7 font-mono text-[11px]"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="nc-client-ip" className="text-[10px]">Whitelisted Client IP</Label>
              <Input
                id="nc-client-ip"
                value={clientIp}
                onChange={(e) => setClientIp(e.target.value)}
                placeholder="203.0.113.10"
                className="h-7 font-mono text-[11px]"
              />
            </div>
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={handleNamecheapApiPush}
            disabled={syncingApi || !projectId}
          >
            {syncingApi ? <Loader2 className="mr-1 size-3 animate-spin" /> : null}
            Push Records to Namecheap Advanced DNS
          </Button>
        </div>
      )}
    </div>
  );
}
