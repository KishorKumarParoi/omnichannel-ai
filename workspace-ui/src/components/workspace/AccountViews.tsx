import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useUser } from '@clerk/react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Link2,
  Lock,
  Monitor,
  Plus,
  Settings2,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Unlink,
  Wallet,
} from 'lucide-react';
import {
  ADVANCED_FEATURES,
  calculateVoiceTopup,
  connectSocialProvider,
  createBillingCheckoutSession,
  createMcpToken,
  deleteOwnerPhone,
  disconnectSocialProvider,
  fetchWorkspaceSettingsProfile,
  formatPlanDisplayMeta,
  getPlatformBillingSummary,
  getSocialConnections,
  getWorkspaceAuthHeaders,
  listMcpTokens,
  listOwnerPhones,
  type McpTokenRecord,
  type OwnerPhoneRecord,
  PAID_PLAN_TIERS,
  type PaidPlanTier,
  type PaymentLinkSetup,
  type PlatformFeatureKey,
  type PlanTier,
  PREMIUM_FEATURES,
  registerOwnerPhone,
  revokeAllMcpTokens,
  revokeMcpToken,
  type SavedBillingPaymentMethod,
  savePaymentLinkSetup,
  saveWorkspaceSettingsProfile,
  type SocialConnectionStatus,
  type SocialProvider,
  STANDARD_FEATURES,
  topupVoiceCredits,
  updateMcpTokenPolicy,
  validateBillingCouponApi,
} from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { WorkspaceDialog } from './WorkspaceDialog';
import { FreeTrialCheckoutModal } from './FreeTrialCheckoutModal';
import { UsAchBillingAndInvoicesPanel } from './UsAchBillingAndInvoicesPanel';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { Badge } from '@/components/ui/badge';
import { CopyButton } from '@/components/ui/notchset/copy-button';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
} from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const TIMEZONE_OPTIONS = [
  { label: 'America/New_York (EST)', value: 'America/New_York (EST)' },
  { label: 'America/Los_Angeles (PST)', value: 'America/Los_Angeles (PST)' },
  { label: 'America/Chicago (CST)', value: 'America/Chicago (CST)' },
  { label: 'Europe/London (GMT)', value: 'Europe/London (GMT)' },
];

interface AccountViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
  onNavigate?: (section: WorkspaceSection) => void;
  autoOpenPlanModal?: boolean;
  onPlanModalAutoOpened?: () => void;
}

const MCP_SCOPE_OPTIONS = [
  'mcp:read',
  'mcp:write',
  'crm:read',
  'crm:write',
  'bookings:read',
  'bookings:write',
  'messaging:send',
  'knowledge:upload',
  '*',
];

export function ApiKeysView({
  workspace,
  onShowToast,
}: AccountViewProps) {
  const [tokens, setTokens] = useState<McpTokenRecord[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [tokenLabel, setTokenLabel] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['mcp:read', 'mcp:write']);
  const [createRpm, setCreateRpm] = useState(60);
  const [createDaily, setCreateDaily] = useState(5000);
  const [creating, setCreating] = useState(false);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<McpTokenRecord | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<McpTokenRecord | null>(null);
  const [revokeAllOpen, setRevokeAllOpen] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);
  const [editingPolicyToken, setEditingPolicyToken] = useState<McpTokenRecord | null>(null);
  const [editScopes, setEditScopes] = useState<string[]>([]);
  const [editRpm, setEditRpm] = useState(60);
  const [editDaily, setEditDaily] = useState(5000);
  const [savingPolicy, setSavingPolicy] = useState(false);

  useEffect(() => {
    let active = true;
    listMcpTokens(workspace.id).then(({ data, source }) => {
      if (!active) return;
      if (source === 'live' && data.length > 0) {
        setTokens(data);
      } else {
        setTokens(
          workspace.apiKeys.map((k) => ({
            id: k.id,
            label: k.label,
            maskedToken: k.maskedKey,
            prefix: 'ov_live',
            scopes: ['mcp:read', 'mcp:write'],
            rateLimitRpm: 60,
            rateLimitDaily: 5000,
            requestsUsedToday: 0,
            requestsRemainingToday: 5000,
            createdAt: k.createdAt,
            lastUsed: k.lastUsed,
            status: k.status,
          }))
        );
      }
    });
    return () => {
      active = false;
    };
  }, [workspace.apiKeys, workspace.id]);

  const usagePct = Math.min(
    100,
    Math.round((workspace.apiUsageCount / Math.max(1, workspace.apiUsageLimit)) * 100)
  );

  function toggleScope(scope: string) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  type McpClientFormat = 'claude' | 'claude_desktop' | 'codex' | 'antigravity' | 'bootstrap';

  function buildMcpSnippet(client: McpClientFormat, tokenValue = 'ov_live_YOUR_TOKEN') {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://omnivoice.chat';
    const endpoint = `${origin}/api/mcp`;
    const slug =
      workspace.id
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'workspace';

    if (client === 'codex') {
      return [
        '[mcp_servers.omnivoice]',
        `url = "${endpoint}"`,
        'bearer_token_env_var = "OMNIVOICE_MCP_TOKEN"',
        `http_headers = { "X-Workspace-ID" = "${workspace.id}" }`,
        `# export OMNIVOICE_MCP_TOKEN="${tokenValue}"`,
      ].join('\n');
    }

    if (client === 'antigravity') {
      return JSON.stringify(
        {
          mcpServers: {
            omnivoice: {
              serverUrl: endpoint,
              headers: {
                Authorization: `Bearer ${tokenValue}`,
                'X-Workspace-ID': workspace.id,
              },
            },
          },
        },
        null,
        2
      );
    }

    if (client === 'claude_desktop') {
      return JSON.stringify(
        {
          mcpServers: {
            omnivoice: {
              command: 'npx',
              args: [
                '-y',
                'mcp-remote',
                endpoint,
                '--header',
                `Authorization: Bearer ${tokenValue}`,
                '--header',
                `X-Workspace-ID: ${workspace.id}`,
              ],
            },
          },
        },
        null,
        2
      );
    }

    if (client === 'bootstrap') {
      return [
        `export OMNIVOICE_TENANT_ID="${workspace.id}"`,
        `export OMNIVOICE_MCP_TOKEN="${tokenValue}"`,
        `export CLAUDE_CONFIG_DIR="$HOME/.claude-owners/${slug}"`,
        `export CODEX_HOME="$HOME/.codex-owners/${slug}"`,
        `export ANTIGRAVITY_OWNER_WORKSPACE="$HOME/omnivoice-owners/${slug}"`,
      ].join('\n');
    }

    return JSON.stringify(
      {
        mcpServers: {
          omnivoice: {
            type: 'http',
            url: endpoint,
            headers: {
              Authorization: `Bearer ${tokenValue}`,
              'X-Workspace-ID': workspace.id,
            },
          },
        },
      },
      null,
      2
    );
  }

  function handleCopyMcpConfig(client: McpClientFormat, labelText?: string) {
    const tokenVal = newlyCreatedToken?.rawToken ?? 'ov_live_YOUR_TOKEN';
    const snippet = buildMcpSnippet(client, tokenVal);
    navigator.clipboard?.writeText(snippet).catch(() => {});
    onShowToast(`Copied OmniVoice config for ${labelText ?? client.toUpperCase()}.`, 'success');
  }

  const tokenColumns = useMemo<ColumnDef<McpTokenRecord>[]>(
    () => [
      {
        id: 'label',
        accessorKey: 'label',
        header: 'Token Label',
        cell: ({ row }) => (
          <span
            title={row.original.label}
            className="block max-w-[200px] truncate font-semibold text-foreground"
          >
            {row.original.label}
          </span>
        ),
      },
      {
        id: 'maskedToken',
        accessorKey: 'maskedToken',
        header: 'Token',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-foreground">
            {row.original.maskedToken}
          </span>
        ),
      },
      {
        id: 'scopes',
        enableSorting: false,
        header: 'Scopes',
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.scopes.map((s) => (
              <Badge key={s} variant="outline" className="font-mono text-[10px]">
                {s}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        id: 'rateLimit',
        header: 'Rate Limit & Quota Left',
        enableSorting: false,
        cell: ({ row }) => {
          const rpm = row.original.rateLimitRpm || 60;
          const daily = row.original.rateLimitDaily || 5000;
          const remaining = row.original.requestsRemainingToday ?? daily;
          const pct = Math.min(100, Math.round(((daily - remaining) / Math.max(1, daily)) * 100));
          return (
            <div className="min-w-[155px] space-y-1 text-[10px]">
              <div className="flex items-center justify-between gap-2 font-mono text-foreground">
                <span>
                  {remaining.toLocaleString()}/{daily.toLocaleString()} left
                </span>
                <span className="text-muted-foreground">{rpm} rpm</span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full ${pct >= 90 ? 'bg-destructive' : pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                  style={{ width: `${Math.max(3, pct)}%` }}
                />
              </div>
            </div>
          );
        },
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: 'Created',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground">
            {row.original.createdAt}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === 'Active' ? 'success' : 'destructive'}
            className="font-mono"
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="block text-right">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1.5 whitespace-nowrap">
            {row.original.status === 'Active' && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => openEditPolicy(row.original)}
                >
                  <Settings2 className="mr-1 size-3" aria-hidden="true" />
                  Policy
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setRevokeTarget(row.original)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="mr-1 size-3" aria-hidden="true" />
                  Revoke
                </Button>
              </>
            )}
          </div>
        ),
      },
    ],
    []
  );

  function openEditPolicy(tok: McpTokenRecord) {
    setEditingPolicyToken(tok);
    setEditScopes(tok.scopes.length > 0 ? tok.scopes : ['mcp:read']);
    setEditRpm(tok.rateLimitRpm || 60);
    setEditDaily(tok.rateLimitDaily || 5000);
  }

  function toggleEditScope(scope: string) {
    setEditScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function handleSavePolicy(e: FormEvent) {
    e.preventDefault();
    if (!editingPolicyToken) return;
    setSavingPolicy(true);
    const nextScopes = editScopes.length > 0 ? editScopes : ['mcp:read'];
    const rpm = Math.max(1, Number(editRpm) || 60);
    const daily = Math.max(10, Number(editDaily) || 5000);
    const { source } = await updateMcpTokenPolicy(workspace.id, editingPolicyToken.id, {
      scopes: nextScopes,
      rate_limit_rpm: rpm,
      rate_limit_daily: daily,
    });
    setTokens((prev) =>
      prev.map((k) =>
        k.id === editingPolicyToken.id
          ? {
              ...k,
              scopes: nextScopes,
              rateLimitRpm: rpm,
              rateLimitDaily: daily,
              requestsRemainingToday: Math.max(0, daily - (k.requestsUsedToday || 0)),
            }
          : k
      )
    );
    setSavingPolicy(false);
    setEditingPolicyToken(null);
    onShowToast(
      `Updated scopes & rate limits (${rpm} rpm / ${daily} day) for "${editingPolicyToken.label}" (${source}).`,
      'success'
    );
  }

  async function handleGenerateToken(e: FormEvent) {
    e.preventDefault();
    if (!tokenLabel.trim()) return;
    setCreating(true);
    const { data, source } = await createMcpToken(workspace.id, {
      label: tokenLabel.trim(),
      scopes: selectedScopes.length > 0 ? selectedScopes : ['mcp:read'],
      rate_limit_rpm: Math.max(1, Number(createRpm) || 60),
      rate_limit_daily: Math.max(10, Number(createDaily) || 5000),
    });
    setTokens((prev) => [data, ...prev]);
    setNewlyCreatedToken(data);
    setCreating(false);
    setCreateOpen(false);
    setTokenLabel('');
    onShowToast(`MCP token "${data.label}" generated (${source}). Copy it now — shown once.`, 'success');
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    const { source } = await revokeMcpToken(workspace.id, revokeTarget.id);
    setTokens((prev) =>
      prev.map((k) => (k.id === revokeTarget.id ? { ...k, status: 'Revoked' } : k))
    );
    onShowToast(`Instantly revoked token "${revokeTarget.label}" (${source}).`, 'info');
    setRevokeTarget(null);
  }

  async function handleConfirmRevokeAll() {
    setRevokingAll(true);
    const { data, source } = await revokeAllMcpTokens(workspace.id);
    setTokens((prev) => prev.map((k) => ({ ...k, status: 'Revoked' })));
    setRevokingAll(false);
    setRevokeAllOpen(false);
    onShowToast(
      `Instantly revoked ${data.revoked_count || 'all active'} organization tokens (${source}).`,
      'warning'
    );
  }

  const activeTokenCount = tokens.filter((t) => t.status === 'Active').length;

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="MCP & Integration Tokens"
        description={`Issue scoped ov_live_* organization tokens with per-minute & daily rate limits and instant kill-switch revocation for Claude, Codex, Antigravity, Gemini, or external APIs.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeTokenCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRevokeAllOpen(true)}
                className="border-destructive/40 text-destructive hover:bg-destructive/10"
              >
                <ShieldAlert className="mr-1.5 size-3.5" aria-hidden="true" />
                Revoke All ({activeTokenCount})
              </Button>
            )}
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Plus}
              onClick={() => setCreateOpen(true)}
            >
              Create MCP Token
            </BoardPillAction>
          </div>
        }
      />

      {newlyCreatedToken?.rawToken && (
        <Alert variant="success">
          <KeyRound aria-hidden="true" />
          <AlertTitle>Save Your New MCP Token Now (Shown Once)</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>
              Token for <strong>{newlyCreatedToken.label}</strong>:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-lg border bg-background px-3 py-1.5 font-mono text-xs font-bold text-foreground">
                {newlyCreatedToken.rawToken}
              </code>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  navigator.clipboard?.writeText(newlyCreatedToken.rawToken || '').catch(() => {});
                  onShowToast('Copied live MCP token to clipboard.', 'success');
                }}
              >
                <Copy className="mr-1 size-3" />
                Copy Token
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {/* MCP Endpoint & Client Configs */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <BoardTrayCard
          title="OmniVoice MCP Endpoint"
          description="JSON-RPC 2.0 · Tenant-Isolated"
          icon={KeyRound}
          iconTone="success"
          bodyVariant="tray"
        >
          <BoardInnerCard className="flex flex-col gap-2 p-3">
            <CopyButton
              value="https://omnivoice.chat/api/mcp"
              label="MCP SERVER URL"
              footnote="BEARER ov_live_* SCOPED"
              onCopy={() => onShowToast('Copied OmniVoice MCP endpoint URL.', 'success')}
              className="w-full"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Button type="button" size="xs" variant="outline" onClick={() => handleCopyMcpConfig('claude', 'Claude Code (.mcp.json)')}>
                Claude Code
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => handleCopyMcpConfig('claude_desktop', 'Claude Desktop')}>
                Claude Desktop
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => handleCopyMcpConfig('codex', 'Codex TOML')}>
                Codex TOML
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => handleCopyMcpConfig('antigravity', 'Antigravity')}>
                Antigravity
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => handleCopyMcpConfig('bootstrap', 'Isolation Env')}>
                Isolation Env
              </Button>
            </div>
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title={`Monthly Request Quota (${workspace.planName})`}
          description="Everything in your dashboard runs centrally — tokens are only needed for external MCP clients."
          icon={Sparkles}
          iconTone="info"
          bodyVariant="tray"
          className="md:col-span-2"
        >
          <BoardInnerCard className="flex flex-col gap-2.5 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">API &amp; MCP Requests Used</span>
              <span className="font-mono font-bold text-text-primary tabular-nums">
                <AnimatedNumber value={workspace.apiUsageCount} /> /{' '}
                {workspace.apiUsageLimit.toLocaleString()} (<AnimatedNumber value={usagePct} suffix="%" />)
              </span>
            </div>
            <Progress value={usagePct} />
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* Tokens Table */}
      <BoardTrayCard
        title={`Workspace MCP Tokens (${tokens.length})`}
        description="Prefix: ov_live_* · Scoped per tenant"
        icon={KeyRound}
        iconTone="purple"
        bodyVariant="flush"
      >
        {tokens.length === 0 ? (
          <div className="p-6">
            <Empty className="border-0 py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <KeyRound aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No MCP tokens created yet</EmptyTitle>
                <EmptyDescription>
                  Create an ov_live_* token to connect Claude, Codex, or Antigravity to {workspace.name}.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <BoardDataTable
            ariaLabel="Workspace MCP Tokens"
            data={tokens}
            columns={tokenColumns}
            getRowId={(row) => row.id}
            pageSize={8}
            itemLabel="tokens"
            minWidthClassName="min-w-[760px]"
          />
        )}
      </BoardTrayCard>

      {/* Create MCP Token Modal */}
      <WorkspaceDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create MCP Integration Token"
        icon={<KeyRound className="size-4 text-brand" />}
      >
        <form onSubmit={handleGenerateToken} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="mcp-token-label">Client / Agent Label</FieldLabel>
              <Input
                id="mcp-token-label"
                type="text"
                required
                value={tokenLabel}
                onChange={(e) => setTokenLabel(e.target.value)}
                placeholder="e.g., Claude Desktop — Jarvis Personal Agent"
              />
            </Field>
            <Field>
              <FieldLabel>Token Scopes</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {MCP_SCOPE_OPTIONS.map((sc) => {
                  const active = selectedScopes.includes(sc);
                  return (
                    <Button
                      key={sc}
                      type="button"
                      size="xs"
                      variant={active ? 'default' : 'outline'}
                      onClick={() => toggleScope(sc)}
                    >
                      {active ? '✓ ' : ''}
                      {sc}
                    </Button>
                  );
                })}
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-2.5">
              <Field>
                <FieldLabel htmlFor="mcp-create-rpm">Rate Limit (Req / Min)</FieldLabel>
                <Input
                  id="mcp-create-rpm"
                  type="number"
                  min={1}
                  max={10000}
                  value={createRpm}
                  onChange={(e) => setCreateRpm(Number(e.target.value) || 60)}
                  className="font-mono"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="mcp-create-daily">Daily Quota Cap</FieldLabel>
                <Input
                  id="mcp-create-daily"
                  type="number"
                  min={10}
                  max={5000000}
                  value={createDaily}
                  onChange={(e) => setCreateDaily(Number(e.target.value) || 5000)}
                  className="font-mono"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={creating}>
                {creating ? 'Generating...' : 'Generate ov_live_ Token'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>

      {/* Revoke Confirmation AlertDialog */}
      <WorkspaceDialog
        open={!!revokeTarget}
        onClose={() => setRevokeTarget(null)}
        role="alertdialog"
        maxWidthClass="max-w-sm"
        title="Revoke MCP Token?"
        icon={<ShieldAlert className="size-5 text-destructive" />}
        description={
          revokeTarget
            ? `Revoking ${revokeTarget.label} immediately disconnects any external agent using this token.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setRevokeTarget(null)}>
            Keep Active
          </Button>
          <Button type="button" variant="destructive" size="sm" onClick={() => void handleConfirmRevoke()}>
            Revoke Token
          </Button>
        </div>
      </WorkspaceDialog>

      {/* Edit Scopes & Rate Limits Dialog */}
      <WorkspaceDialog
        open={!!editingPolicyToken}
        onClose={() => setEditingPolicyToken(null)}
        title={`Configure Token Policy — ${editingPolicyToken?.label ?? ''}`}
        icon={<Settings2 className="size-4 text-brand" />}
      >
        <form onSubmit={handleSavePolicy} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel>Scoped Access Permissions</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {MCP_SCOPE_OPTIONS.map((sc) => {
                  const active = editScopes.includes(sc);
                  return (
                    <Button
                      key={sc}
                      type="button"
                      size="xs"
                      variant={active ? 'default' : 'outline'}
                      onClick={() => toggleEditScope(sc)}
                    >
                      {active ? '✓ ' : ''}
                      {sc}
                    </Button>
                  );
                })}
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-2.5">
              <Field>
                <FieldLabel htmlFor="mcp-edit-rpm">Rate Limit (Req / Min)</FieldLabel>
                <Input
                  id="mcp-edit-rpm"
                  type="number"
                  min={1}
                  max={10000}
                  value={editRpm}
                  onChange={(e) => setEditRpm(Number(e.target.value) || 60)}
                  className="font-mono"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="mcp-edit-daily">Daily Quota Cap</FieldLabel>
                <Input
                  id="mcp-edit-daily"
                  type="number"
                  min={10}
                  max={5000000}
                  value={editDaily}
                  onChange={(e) => setEditDaily(Number(e.target.value) || 5000)}
                  className="font-mono"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingPolicyToken(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingPolicy}>
                {savingPolicy ? 'Saving...' : 'Save Policy & Limits'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>

      {/* Emergency Kill-Switch AlertDialog */}
      <WorkspaceDialog
        open={revokeAllOpen}
        onClose={() => setRevokeAllOpen(false)}
        role="alertdialog"
        maxWidthClass="max-w-sm"
        title="Revoke ALL Active Organization Tokens?"
        icon={<ShieldAlert className="size-5 text-destructive" />}
        description={`This immediately invalidates all ${activeTokenCount} active tokens across ${workspace.name}.`}
      >
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setRevokeAllOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={revokingAll}
            onClick={() => void handleConfirmRevokeAll()}
          >
            {revokingAll ? 'Revoking All...' : 'Revoke All Immediately'}
          </Button>
        </div>
      </WorkspaceDialog>
    </div>
  );
}

const FEATURE_GATE_LABELS: { key: PlatformFeatureKey; label: string }[] = [
  { key: 'crm', label: 'CRM' },
  { key: 'jira', label: 'Jira Kanban' },
  { key: 'team_invites', label: 'Team Invites' },
  { key: 'photoshop_helper', label: 'Photoshop Helper' },
  { key: 'video_editor', label: 'Video Helper' },
  { key: 'post_scheduling', label: 'Post Scheduling' },
  { key: 'ai_exec_assistant', label: 'AI Exec Assistant' },
];

export function BillingView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
  onNavigate,
  autoOpenPlanModal,
  onPlanModalAutoOpened,
}: AccountViewProps) {
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [trialModalOpen, setTrialModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState<'plans' | 'checkout' | 'completed'>('plans');
  const [selectedModalTier, setSelectedModalTier] = useState<PaidPlanTier>('standard');
  const [planTier, setPlanTier] = useState<PlanTier>(workspace.planTier ?? 'free');
  const [isTrialActive, setIsTrialActive] = useState(workspace.subscriptionStatus === 'Trial');
  const [trialRemainingSeconds, setTrialRemainingSeconds] = useState(
    workspace.trialRemainingSeconds ?? 0
  );
  const [trialExpired, setTrialExpired] = useState(Boolean(workspace.trialExpired));
  const [requestedTier, setRequestedTier] = useState<PaidPlanTier | ''>(
    workspace.requestedTier ?? ''
  );
  const [paymentReceipt, setPaymentReceipt] = useState<{
    sessionId: string;
    tier: PaidPlanTier;
    grossCents: number;
    discountCents: number;
    discountPct: number;
    amountCents: number;
    promoCode: string;
    cardLabel: string;
    paidAt: string;
  } | null>(null);

  const [voiceBalanceCents, setVoiceBalanceCents] = useState(0);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual');
  const [topupDollars, setTopupDollars] = useState('100');
  const [promoCode, setPromoCode] = useState('');
  const [toppingUp, setToppingUp] = useState(false);
  const [checkoutBusyTier, setCheckoutBusyTier] = useState<PaidPlanTier | null>(null);
  const [paymentSetup, setPaymentSetup] = useState<PaymentLinkSetup>({
    clickhouseEnabled: false,
    clickhouseDsnMasked: '',
    paymentProvider: 'stripe',
    paymentLinkUrl: '',
    webhookSecretConfigured: false,
  });
  const [savingPayment, setSavingPayment] = useState(false);
  const [savedCard, setSavedCard] = useState<SavedBillingPaymentMethod | null>(null);
  const [showAddCardForm, setShowAddCardForm] = useState(false);

  // Payment method connection form state (inside Plan Modal)
  const [cardholderName, setCardholderName] = useState(workspace.name || '');
  const [billingEmail, setBillingEmail] = useState(workspace.businessEmail || '');
  const [cardBrand, setCardBrand] = useState<'visa' | 'mastercard' | 'amex'>('visa');
  const [cardNumberInput, setCardNumberInput] = useState('');
  const [cardExpMonth, setCardExpMonth] = useState('12');
  const [cardExpYear, setCardExpYear] = useState('2028');
  const [connectingCard, setConnectingCard] = useState(false);

  // Discount coupon state (ONLY visible after payment method is connected!)
  const [modalCouponInput, setModalCouponInput] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    promoCode: string;
    discountPct: number;
    discountCents: number;
    netChargeCents: number;
    message: string;
  } | null>(null);
  const [couponError, setCouponError] = useState('');

  useEffect(() => {
    if (autoOpenPlanModal) {
      setModalStep('plans');
      setUpgradeOpen(true);
      onPlanModalAutoOpened?.();
    }
  }, [autoOpenPlanModal, onPlanModalAutoOpened]);

  useEffect(() => {
    if (workspace.planTier) {
      setPlanTier(workspace.planTier);
    }
    setIsTrialActive(workspace.subscriptionStatus === 'Trial');
    if (typeof workspace.trialRemainingSeconds === 'number') {
      setTrialRemainingSeconds(workspace.trialRemainingSeconds);
    }
    if (workspace.trialExpired !== undefined) {
      setTrialExpired(Boolean(workspace.trialExpired));
    }
    if (workspace.requestedTier) {
      setRequestedTier(workspace.requestedTier);
    }
  }, [
    workspace.planTier,
    workspace.subscriptionStatus,
    workspace.trialRemainingSeconds,
    workspace.trialExpired,
    workspace.requestedTier,
  ]);

  const { user: billingClerkUser } = useUser();
  const isFounderBillingAccount =
    (billingClerkUser?.primaryEmailAddress?.emailAddress || '').trim().toLowerCase() ===
      'kishor.ruet.cse@gmail.com' || workspace.id === 'org_3NDgic1J1wgbalBcsUxzP3MMkgd';

  useEffect(() => {
    let active = true;
    getPlatformBillingSummary(workspace.id).then(({ data }) => {
      if (!active) return;
      const effectiveTier: PlanTier = isFounderBillingAccount ? 'premium' : data.tier;
      const effectiveTrialActive = isFounderBillingAccount ? false : data.isTrialActive;
      const effectiveTrialExpired = isFounderBillingAccount ? false : data.trialExpired;
      setPlanTier(effectiveTier);
      setIsTrialActive(effectiveTrialActive);
      setTrialRemainingSeconds(isFounderBillingAccount ? 0 : data.trialRemainingSeconds);
      setTrialExpired(effectiveTrialExpired);
      if (data.requestedTier || isFounderBillingAccount) {
        setRequestedTier(isFounderBillingAccount ? 'premium' : data.requestedTier);
      }
      if (data.paymentMethod) {
        setSavedCard(data.paymentMethod);
      }
      setVoiceBalanceCents(data.voiceBalanceCents);
      setPaymentSetup(data.paymentSetup);
      const meta = formatPlanDisplayMeta(effectiveTier, effectiveTrialActive);
      onUpdateWorkspace((prev) => ({
        ...prev,
        planTier: effectiveTier,
        planName: meta.planName,
        planPrice: meta.planPrice,
        subscriptionStatus: meta.subscriptionStatus,
        apiUsageLimit: meta.apiUsageLimit,
        voiceMinutesLimit: meta.voiceMinutesLimit,
        trialExpiresAt: isFounderBillingAccount ? '' : data.trialExpiresAt,
        trialRemainingSeconds: isFounderBillingAccount ? 0 : data.trialRemainingSeconds,
        trialExpired: effectiveTrialExpired,
        referenceCode: data.referenceCode,
        requestedTier: isFounderBillingAccount ? 'premium' : data.requestedTier,
        hasPaymentMethod: isFounderBillingAccount ? true : data.hasPaymentMethod,
      }));
    });
    fetch(`/api/platform/billing/invoices?tenant_id=${encodeURIComponent(workspace.id)}`, {
      headers: getWorkspaceAuthHeaders(workspace.id),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((invJson) => {
        if (!active || !invJson || !Array.isArray(invJson.invoices)) return;
        const mappedInvoices = (invJson.invoices as Array<Record<string, unknown>>).map((inv) => ({
          id: String(inv.invoice_number || inv.id || ''),
          date: String(inv.created_at || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
          plan: String(inv.description || inv.plan_tier || 'Subscription'),
          amount: `$${(Number(inv.amount_cents || 0) / 100).toFixed(2)}`,
          status: (String(inv.status || 'paid').toLowerCase() === 'paid' ? 'Paid' : 'Pending') as
            | 'Paid'
            | 'Pending',
        }));
        onUpdateWorkspace((prev) => ({ ...prev, invoices: mappedInvoices }));
      })
      .catch(() => {});
    fetch(`/api/provisioning/payment-methods?tenant_id=${encodeURIComponent(workspace.id)}`, {
      headers: getWorkspaceAuthHeaders(workspace.id),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((pmJson) => {
        if (!active || !pmJson || !Array.isArray(pmJson.payment_methods)) return;
        const first =
          pmJson.payment_methods.find((m: { is_default?: boolean }) => m.is_default) ??
          pmJson.payment_methods[0];
        if (first) setSavedCard(first);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id]);

  const selectedTierDetail = useMemo(
    () => PAID_PLAN_TIERS.find((p) => p.tier === selectedModalTier) ?? PAID_PLAN_TIERS[0],
    [selectedModalTier]
  );

  const activeRequestedTierDetail = useMemo(() => {
    const target =
      requestedTier ||
      (!isTrialActive && (planTier === 'standard' || planTier === 'advanced' || planTier === 'premium')
        ? planTier
        : '');
    return target ? PAID_PLAN_TIERS.find((p) => p.tier === target) ?? null : null;
  }, [requestedTier, planTier, isTrialActive]);

  function openPlanModal(initialTier?: PaidPlanTier) {
    setAppliedCoupon(null);
    setModalCouponInput('');
    setCouponError('');
    setShowAddCardForm(false);
    if (initialTier) {
      setSelectedModalTier(initialTier);
      setModalStep('checkout');
    } else {
      setModalStep('plans');
    }
    setUpgradeOpen(true);
  }

  function handleChooseTierInModal(tier: PaidPlanTier) {
    setSelectedModalTier(tier);
    setAppliedCoupon(null);
    setModalCouponInput('');
    setCouponError('');
    setShowAddCardForm(false);
    setModalStep('checkout');
  }

  async function handleConnectPaymentMethod(e: FormEvent) {
    e.preventDefault();
    const digits = cardNumberInput.replace(/\D/g, '');
    const last4 = digits.length >= 4 ? digits.slice(-4) : '';
    if (!last4) {
      onShowToast('Enter a valid card number (or last 4 digits) to connect your payment method.', 'warning');
      return;
    }
    const expM = Math.min(12, Math.max(1, Number.parseInt(cardExpMonth, 10) || 12));
    const expY = Math.max(2025, Number.parseInt(cardExpYear, 10) || 2028);
    setConnectingCard(true);
    try {
      const res = await fetch('/api/provisioning/payment-methods', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          brand: cardBrand,
          last4,
          exp_month: expM,
          exp_year: expY,
          billing_email: billingEmail.trim() || workspace.businessEmail || 'billing@omnivoice.chat',
          cardholder_name: cardholderName.trim() || workspace.name || 'Workspace Owner',
          is_default: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        payment_method?: SavedBillingPaymentMethod;
        detail?: string;
      };
      if (!res.ok || !json.payment_method) {
        onShowToast(json.detail || 'Could not save payment method. Please check card details.', 'warning');
        return;
      }
      setSavedCard(json.payment_method);
      setShowAddCardForm(false);
      setCardNumberInput('');
      onUpdateWorkspace((prev) => ({ ...prev, hasPaymentMethod: true }));
      onShowToast(
        `Payment method connected (${json.payment_method.brand.toUpperCase()} •••• ${json.payment_method.last4}). Discount coupon option is now unlocked!`,
        'success'
      );
    } catch {
      onShowToast('Network error while connecting payment method.', 'warning');
    } finally {
      setConnectingCard(false);
    }
  }

  async function handleApplyModalCoupon() {
    if (!savedCard) {
      setCouponError('Please connect a payment method first before applying a discount coupon.');
      return;
    }
    const code = modalCouponInput.trim().toUpperCase();
    if (!code) {
      setAppliedCoupon(null);
      setCouponError('');
      return;
    }
    setValidatingCoupon(true);
    setCouponError('');
    try {
      const quote = await validateBillingCouponApi(workspace.id, selectedModalTier, code);
      if (quote.ok && quote.valid) {
        setAppliedCoupon({
          promoCode: quote.promoCode,
          discountPct: quote.discountPct,
          discountCents: quote.discountCents,
          netChargeCents: quote.netChargeCents,
          message: quote.message,
        });
        onShowToast(quote.message, 'success');
      } else {
        setAppliedCoupon(null);
        setCouponError(quote.message || 'Invalid coupon code.');
      }
    } finally {
      setValidatingCoupon(false);
    }
  }

  async function handleCompleteTierPayment() {
    if (!savedCard) {
      onShowToast('Please connect a payment method before completing your upgrade.', 'warning');
      return;
    }
    const nextTier = selectedModalTier;
    const planInfo = selectedTierDetail;
    setCheckoutBusyTier(nextTier);
    try {
      const checkout = await createBillingCheckoutSession({
        tenantId: workspace.id,
        planTier: nextTier,
        promoCode: appliedCoupon?.promoCode || undefined,
        paymentMethodId: savedCard.id,
        requirePaymentMethod: true,
      });

      if (!checkout.data.ok) {
        onShowToast(
          checkout.data.error || 'Payment failed. Please verify your payment method and try again.',
          'warning'
        );
        return;
      }

      if (checkout.data.mode === 'stripe' && checkout.data.checkoutUrl) {
        window.open(checkout.data.checkoutUrl, '_blank', 'noopener,noreferrer');
        onShowToast(`Opened Stripe Checkout for ${planInfo.name}.`, 'info');
        return;
      }

      if (!checkout.data.paymentCompleted) {
        onShowToast('Payment is still pending confirmation. Your tier will activate once confirmed.', 'info');
        return;
      }

      const paidMeta = formatPlanDisplayMeta(nextTier, false);
      const amountFormatted = `$${(checkout.data.amountCents / 100).toFixed(2)}`;
      const cardLabel = `${savedCard.brand.toUpperCase()} •••• ${savedCard.last4}`;
      const paidAt = new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      });

      setPlanTier(nextTier);
      setIsTrialActive(false);
      setTrialRemainingSeconds(0);
      setTrialExpired(false);
      setRequestedTier(nextTier);
      setPaymentReceipt({
        sessionId: checkout.data.sessionId,
        tier: nextTier,
        grossCents: checkout.data.grossAmountCents,
        discountCents: checkout.data.discountCents,
        discountPct: checkout.data.discountPct,
        amountCents: checkout.data.amountCents,
        promoCode: checkout.data.promoCode,
        cardLabel,
        paidAt,
      });

      onUpdateWorkspace((prev) => ({
        ...prev,
        planTier: nextTier,
        planName: paidMeta.planName,
        planPrice: paidMeta.planPrice,
        subscriptionStatus: 'Active',
        apiUsageLimit: paidMeta.apiUsageLimit,
        voiceMinutesLimit: paidMeta.voiceMinutesLimit,
        trialExpiresAt: '',
        trialRemainingSeconds: 0,
        trialExpired: false,
        requestedTier: nextTier,
        hasPaymentMethod: true,
        invoices: [
          {
            id: `INV-${checkout.data.sessionId.slice(-6).toUpperCase()}`,
            date: paidAt,
            amount: amountFormatted,
            plan: checkout.data.promoCode
              ? `${planInfo.name} (${checkout.data.promoCode} -${checkout.data.discountPct}%)`
              : planInfo.name,
            status: 'Paid',
          },
          ...prev.invoices,
        ],
      }));

      setModalStep('completed');
      onShowToast(
        `Payment complete! ${planInfo.name} is now active${checkout.data.promoCode ? ` (${checkout.data.discountPct}% coupon applied)` : ''}.`,
        'success'
      );
    } finally {
      setCheckoutBusyTier(null);
    }
  }

  const parsedDollars = Math.max(0, Number.parseFloat(topupDollars) || 0);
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
  const topupBreakdown = useMemo(
    () => calculateVoiceTopup(Math.round(parsedDollars * 100)),
    [parsedDollars]
  );

  async function handleVoiceTopup() {
    if (topupBreakdown.grossCents <= 0) {
      onShowToast('Enter a positive USD amount to top up Voice & AI credits.', 'warning');
      return;
    }
    setToppingUp(true);
    const { data, source } = await topupVoiceCredits(
      workspace.id,
      topupBreakdown.grossCents,
      promoCode.trim() || undefined
    );
    setVoiceBalanceCents((prev) => prev + data.netVoiceCreditsCents);
    setToppingUp(false);
    onShowToast(
      `Added $${(data.netVoiceCreditsCents / 100).toFixed(2)} net Voice & AI credit (20% platform fee: $${(
        data.commissionCents / 100
      ).toFixed(2)}) [${source}].`,
      'success'
    );
  }

  async function handleSavePaymentSetup(e: FormEvent) {
    e.preventDefault();
    setSavingPayment(true);
    const { data, source } = await savePaymentLinkSetup(workspace.id, paymentSetup);
    setPaymentSetup(data);
    setSavingPayment(false);
    onShowToast(`Analytics & payment link settings saved (${source}).`, 'success');
  }

  const apiPct = Math.min(
    100,
    Math.round((workspace.apiUsageCount / Math.max(1, workspace.apiUsageLimit)) * 100)
  );
  const voicePct = Math.min(
    100,
    Math.round((workspace.voiceMinutesUsed / Math.max(1, workspace.voiceMinutesLimit)) * 100)
  );

  const formattedTrialCountdown = `${String(Math.floor(trialRemainingSeconds / 60)).padStart(2, '0')}:${String(
    trialRemainingSeconds % 60
  ).padStart(2, '0')}`;

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Subscription & Billing"
        description={`Manage your active plan, connect payment methods, apply discount coupons, and unlock Standard, Advanced, or Premium tiers for ${workspace.name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <BoardPillAction
              variant="secondary"
              size="sm"
              leadingIcon={CreditCard}
              onClick={() => setTrialModalOpen(true)}
            >
              Start 14-Day Free Trial ($0 today)
            </BoardPillAction>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Sparkles}
              onClick={() => openPlanModal()}
            >
              View Plans &amp; Upgrade
            </BoardPillAction>
          </div>
        }
      />

      {isTrialActive && trialRemainingSeconds > 0 && (
        <Alert className="border-amber-500/40 bg-amber-500/10">
          <Clock className="h-4 w-4 text-amber-600" />
          <AlertTitle className="flex items-center justify-between gap-2 text-sm">
            <span>10-Minute Free Premium Tier Trial Active</span>
            <Badge variant="warning" className="font-mono text-xs tabular-nums">
              {formattedTrialCountdown} remaining
            </Badge>
          </AlertTitle>
          <AlertDescription className="text-xs text-muted-foreground">
            Your approved reference code unlocked the Premium Tier free for 10 minutes. After the timer ends, your Active Plan automatically returns to the Free Tier unless you connect a payment method and upgrade.
          </AlertDescription>
        </Alert>
      )}

      {trialExpired && planTier === 'free' && (
        <Alert className="border-brand/30 bg-brand/5">
          <Sparkles className="h-4 w-4 text-brand" />
          <AlertTitle className="text-sm">10-Minute Premium Free Trial Ended — Active Plan: Free Tier</AlertTitle>
          <AlertDescription className="text-xs text-muted-foreground">
            Your workspace is now on the Free Tier. Open the plan comparison modal and connect a payment method to upgrade to Standard, Advanced, or Premium (with discount coupon support once your card is connected).
          </AlertDescription>
        </Alert>
      )}

      {/* Active Plan Summary & Connected Payment Method */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title={`Active Plan: ${workspace.planName}`}
          description={
            isTrialActive
              ? `${workspace.planPrice} · ${formattedTrialCountdown} left before switching to Free Tier`
              : planTier === 'free'
                ? '$0 / mo · Connect a payment method to upgrade to Standard, Advanced, or Premium'
                : `${workspace.planPrice} · Active Subscription`
          }
          icon={Sparkles}
          iconTone={planTier === 'free' ? 'warning' : 'info'}
          action={
            <Badge
              variant={
                workspace.subscriptionStatus === 'Trial'
                  ? 'warning'
                  : workspace.subscriptionStatus === 'Free'
                    ? 'secondary'
                    : 'success'
              }
              className="font-mono"
            >
              {workspace.subscriptionStatus}
            </Badge>
          }
          bodyVariant="tray"
          bodyClassName="flex flex-col gap-2"
          className="lg:col-span-7"
        >
          <BoardInnerCard className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-text-primary">API Request Usage</span>
              <span className="font-mono text-text-secondary tabular-nums">
                {workspace.apiUsageCount.toLocaleString()} /{' '}
                {workspace.apiUsageLimit.toLocaleString()} ({apiPct}%)
              </span>
            </div>
            <Progress value={apiPct} />
          </BoardInnerCard>

          <BoardInnerCard className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-text-primary">AI Voice Minutes</span>
              <span className="font-mono text-text-secondary tabular-nums">
                {workspace.voiceMinutesUsed.toLocaleString()} /{' '}
                {workspace.voiceMinutesLimit.toLocaleString()} mins ({voicePct}%)
              </span>
            </div>
            <Progress
              value={voicePct}
              className="[&_[data-slot=progress-indicator]]:bg-status-success"
            />
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="Connected Payment Method"
          description="Required to upgrade to Standard, Advanced, or Premium and unlock discount coupons"
          icon={CreditCard}
          iconTone="purple"
          bodyVariant="tray"
          footer={
            <BoardPillAction
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => openPlanModal(planTier === 'free' ? 'standard' : undefined)}
            >
              {savedCard ? 'Upgrade Plan / Apply Coupon' : 'Connect Payment Method & Upgrade'}
            </BoardPillAction>
          }
          className="lg:col-span-5"
        >
          <BoardInnerCard className="flex items-center justify-between gap-2 text-xs">
            <div>
              <div className="font-semibold text-text-primary">
                {savedCard
                  ? `${savedCard.brand.toUpperCase()} •••• ${savedCard.last4}`
                  : 'No payment method connected yet'}
              </div>
              <div className="font-mono text-[11px] text-text-secondary [overflow-wrap:anywhere]">
                {savedCard
                  ? `Expires ${String(savedCard.exp_month).padStart(2, '0')}/${savedCard.exp_year} · ${savedCard.billing_email || workspace.businessEmail}`
                  : 'Connect a card in the Upgrade Modal to unlock coupons & tier activation'}
              </div>
            </div>
            <Badge variant={savedCard ? 'success' : 'warning'} className="shrink-0 font-mono text-[10px]">
              {savedCard ? 'Connected' : 'Not Connected'}
            </Badge>
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* Requested Tier Section (shown once payment is completed for Standard, Advanced, or Premium) */}
      {activeRequestedTierDetail && (
        <div data-testid="requested-tier-section">
          <BoardTrayCard
            title={`Active Requested Tier — ${activeRequestedTierDetail.name}`}
            description={`${activeRequestedTierDetail.price} · ${activeRequestedTierDetail.tagline}`}
            icon={CheckCircle2}
            iconTone="success"
            action={
              <Badge variant="success" className="font-mono text-xs">
                Unlocked &amp; Active
              </Badge>
            }
            bodyVariant="tray"
          >
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <BoardInnerCard className="flex flex-col gap-3 p-4 lg:col-span-7">
                <div className="text-xs font-semibold text-foreground uppercase tracking-wider">
                  Unlocked {activeRequestedTierDetail.shortName} Tier Facilities
                </div>
                <ul className="space-y-2 text-xs text-foreground">
                  {activeRequestedTierDetail.facilities.map((facility) => (
                    <li key={facility} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-success" />
                      <span>{facility}</span>
                    </li>
                  ))}
                </ul>
                {onNavigate && activeRequestedTierDetail.unlockedModules.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {activeRequestedTierDetail.unlockedModules.map((mod) => (
                      <Button
                        key={mod.section}
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => onNavigate(mod.section)}
                      >
                        Open {mod.label}
                        <ArrowRight className="ml-1 h-3 w-3" />
                      </Button>
                    ))}
                  </div>
                )}
              </BoardInnerCard>

              <BoardInnerCard className="flex flex-col justify-between gap-3 p-4 lg:col-span-5 text-xs">
                <div className="space-y-2">
                  <div className="font-semibold text-foreground uppercase tracking-wider">
                    Tier Activation &amp; Payment Summary
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Requested Tier</span>
                    <span className="font-semibold text-foreground">{activeRequestedTierDetail.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Voice Allowance</span>
                    <span className="font-mono font-semibold text-foreground">
                      {activeRequestedTierDetail.voiceLimit.toLocaleString()} mins / mo
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">API Quota</span>
                    <span className="font-mono font-semibold text-foreground">
                      {activeRequestedTierDetail.apiLimit.toLocaleString()} reqs / mo
                    </span>
                  </div>
                  {savedCard && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Payment Method</span>
                      <span className="font-mono text-foreground">
                        {savedCard.brand.toUpperCase()} •••• {savedCard.last4}
                      </span>
                    </div>
                  )}
                  {paymentReceipt && paymentReceipt.tier === activeRequestedTierDetail.tier && (
                    <>
                      {paymentReceipt.promoCode && (
                        <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                          <span>Discount Coupon ({paymentReceipt.promoCode})</span>
                          <span className="font-mono font-semibold">
                            -${(paymentReceipt.discountCents / 100).toFixed(2)} ({paymentReceipt.discountPct}% off)
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between border-t pt-2 font-semibold">
                        <span>Total Paid</span>
                        <span className="font-mono text-foreground">
                          ${(paymentReceipt.amountCents / 100).toFixed(2)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
                <BoardPillAction
                  variant="secondary"
                  size="sm"
                  onClick={() => openPlanModal()}
                >
                  Compare or Switch Plan Tier
                </BoardPillAction>
              </BoardInnerCard>
            </div>
          </BoardTrayCard>
        </div>
      )}

      {/* Manage Subscription — Minute-Based Pricing with Monthly / Annual (Save 2 months) */}
      <div className="rounded-2xl border bg-card p-5 sm:p-6 shadow-xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-xl font-semibold tracking-tight text-foreground">
              Manage subscription
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#9b1c1c] px-3 py-1 text-[10px] font-bold tracking-wider text-white uppercase shadow-xs">
              <span className="h-2 w-2 rounded-full border border-amber-200 bg-amber-300" />
              SPECIAL OFFER · SAVE 2 MONTHS
            </span>
          </div>

          <div
            role="group"
            aria-label="Billing cycle"
            className="inline-flex items-center rounded-xl bg-muted p-1 text-xs font-medium"
          >
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`rounded-lg px-3.5 py-1.5 transition-all ${
                billingCycle === 'monthly'
                  ? 'bg-background text-foreground shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`rounded-lg px-3.5 py-1.5 transition-all ${
                billingCycle === 'annual'
                  ? 'bg-background text-foreground shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Annual (Save 2 months)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {PAID_PLAN_TIERS.map((plan) => {
            const isSelected = !isTrialActive && planTier === plan.tier;
            const displayPrice =
              billingCycle === 'annual' ? plan.annualMonthlyPrice : plan.price;
            return (
              <div
                key={plan.tier}
                className={`flex flex-col justify-between rounded-2xl border bg-background transition-all ${
                  isSelected
                    ? 'border-brand ring-1 ring-brand/30 shadow-sm'
                    : plan.featured
                      ? 'border-foreground/20 shadow-sm'
                      : 'border-border'
                }`}
              >
                <div>
                  {/* Top Pricing Block */}
                  <div className="space-y-3 p-6">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display text-lg font-semibold text-foreground">
                          {plan.name}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {plan.tagline}
                        </div>
                      </div>
                      {isSelected && (
                        <Badge variant="success" className="font-mono text-[10px] shrink-0">
                          Active
                        </Badge>
                      )}
                    </div>

                    <div className="pt-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-display text-3xl font-bold tracking-tight text-foreground">
                          {displayPrice}
                        </span>
                        <span className="text-xs text-muted-foreground">+ tax</span>
                      </div>

                      {billingCycle === 'annual' ? (
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="line-through">{plan.price}</span>
                          <span>·</span>
                          <span className="font-medium text-foreground/80">
                            {plan.annualSavePerMonth}
                          </span>
                        </div>
                      ) : (
                        <div className="mt-1 text-xs text-muted-foreground">
                          Billed monthly · Switch to Annual to {plan.annualSavePerMonth.toLowerCase()}
                        </div>
                      )}

                      <div className="mt-1 text-xs text-muted-foreground">
                        {plan.overagePerMin}
                      </div>
                    </div>
                  </div>

                  {/* Clean Divider + Minute-Model Feature Checklist */}
                  <div className="border-t px-6 py-5">
                    <ul className="space-y-3 text-[13px] text-foreground">
                      {plan.facilities.map((item) => (
                        <li key={item} className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="leading-snug">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="p-6 pt-2">
                  <Button
                    type="button"
                    size="default"
                    variant={
                      isSelected
                        ? 'secondary'
                        : plan.featured
                          ? 'default'
                          : 'outline'
                    }
                    disabled={isSelected}
                    onClick={() => openPlanModal(plan.tier)}
                    className={`w-full rounded-xl font-semibold ${
                      !isSelected && plan.featured
                        ? 'bg-foreground text-background hover:bg-foreground/90'
                        : ''
                    }`}
                  >
                    {isSelected ? 'Current Plan' : 'Subscribe'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Voice Credit Top-Up Calculator & Payment Link Setup */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title="Voice & AI Credit Top-Up (20% / 80% Split)"
          description="Prepaid voice minute & AI credit calculator with promo discounts and transparent platform fee"
          icon={Wallet}
          iconTone="success"
          action={
            <Badge variant="success" className="font-mono tabular-nums">
              Balance: ${(voiceBalanceCents / 100).toFixed(2)}
            </Badge>
          }
          bodyVariant="tray"
          className="lg:col-span-6"
        >
          <BoardInnerCard className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap gap-1.5">
              {['50', '100', '250', '500'].map((amt) => (
                <Button
                  key={amt}
                  type="button"
                  size="xs"
                  variant={topupDollars === amt ? 'default' : 'outline'}
                  onClick={() => setTopupDollars(amt)}
                >
                  ${amt}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="voice-topup-usd">Top-Up Amount (USD)</FieldLabel>
                <Input
                  id="voice-topup-usd"
                  type="number"
                  min={5}
                  step={5}
                  value={topupDollars}
                  onChange={(e) => setTopupDollars(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="voice-promo-code">Promo Code (e.g. OMNI20)</FieldLabel>
                <Input
                  id="voice-promo-code"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder="OMNI20 or WELCOME10"
                />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/40 p-3 text-xs">
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">
                  Gross {discountPct > 0 ? `(-${discountPct}%)` : 'Charge'}
                </div>
                <div className="font-mono font-bold text-foreground tabular-nums">
                  ${((topupBreakdown.grossCents * (100 - discountPct)) / 10000).toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">Platform (20%)</div>
                <div className="font-mono font-bold text-amber-600 tabular-nums">
                  ${(topupBreakdown.commissionCents / 100).toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">Net Voice (80%)</div>
                <div className="font-mono font-bold text-status-success tabular-nums">
                  ${(topupBreakdown.netVoiceCreditsCents / 100).toFixed(2)}
                </div>
              </div>
            </div>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Wallet}
              disabled={toppingUp}
              onClick={() => void handleVoiceTopup()}
            >
              {toppingUp ? 'Processing Top-Up...' : 'Add Voice & AI Credits'}
            </BoardPillAction>
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="OmniVoice Analytics &amp; Payment Link Setup"
          description="Configure metered analytics ledger sync and Stripe customer/tenant payment link"
          icon={Database}
          iconTone="purple"
          bodyVariant="tray"
          className="lg:col-span-6"
        >
          <BoardInnerCard className="p-4">
            <form onSubmit={handleSavePaymentSetup} className="flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                <div>
                  <div className="font-semibold text-foreground">Metered Billing Telemetry</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {paymentSetup.clickhouseDsnMasked}
                  </div>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant={paymentSetup.clickhouseEnabled ? 'default' : 'outline'}
                  onClick={() =>
                    setPaymentSetup((prev) => ({
                      ...prev,
                      clickhouseEnabled: !prev.clickhouseEnabled,
                    }))
                  }
                >
                  {paymentSetup.clickhouseEnabled ? 'Enabled' : 'Disabled'}
                </Button>
              </div>

              <Field>
                <FieldLabel htmlFor="payment-provider">Payment Provider</FieldLabel>
                <Select
                  value={paymentSetup.paymentProvider}
                  onValueChange={(val) => {
                    if (val === 'stripe' || val === 'clickhouse_pay' || val === 'custom_link') {
                      setPaymentSetup((prev) => ({ ...prev, paymentProvider: val }));
                    }
                  }}
                >
                  <SelectTrigger id="payment-provider" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="stripe">Stripe Checkout Link</SelectItem>
                      <SelectItem value="clickhouse_pay">OmniVoice Pay + Ledger</SelectItem>
                      <SelectItem value="custom_link">Custom Payment Link</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="payment-link-url">Hosted Payment Link URL</FieldLabel>
                <Input
                  id="payment-link-url"
                  type="url"
                  value={paymentSetup.paymentLinkUrl}
                  onChange={(e) =>
                    setPaymentSetup((prev) => ({ ...prev, paymentLinkUrl: e.target.value }))
                  }
                />
              </Field>

              <div className="flex items-center justify-between pt-1">
                <Badge variant={paymentSetup.webhookSecretConfigured ? 'success' : 'warning'} className="font-mono text-[10px]">
                  {paymentSetup.webhookSecretConfigured ? 'Webhook Verified' : 'Secret Pending'}
                </Badge>
                <BoardPillAction type="submit" variant="primary" size="sm" disabled={savingPayment}>
                  {savingPayment ? 'Saving...' : 'Save Payment Setup'}
                </BoardPillAction>
              </div>
            </form>
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* US ACH Bank Receiving & Automatic PDF Invoices */}
      <UsAchBillingAndInvoicesPanel
        workspace={workspace}
        onShowToast={onShowToast}
        onTierUnlocked={(tier) => {
          onUpdateWorkspace((prev) => ({ ...prev, planTier: tier as PlanTier }));
        }}
      />

      {/* Invoices Table */}
      <BoardTrayCard
        title="Billing History & Invoices"
        description="Monthly subscription receipts and payment status"
        icon={CreditCard}
        iconTone="success"
        bodyVariant="flush"
      >
        <BoardDataTable
          ariaLabel="Billing History and Invoices"
          data={workspace.invoices}
          columns={[
            {
              id: 'id',
              accessorKey: 'id',
              header: 'Invoice',
              cell: ({ row }) => (
                <span className="font-mono font-semibold text-foreground">
                  {row.original.id}
                </span>
              ),
            },
            {
              id: 'date',
              accessorKey: 'date',
              header: 'Date',
              cell: ({ row }) => (
                <span className="font-mono text-muted-foreground">{row.original.date}</span>
              ),
            },
            {
              id: 'plan',
              accessorKey: 'plan',
              header: 'Plan',
              cell: ({ row }) => <span className="text-foreground">{row.original.plan}</span>,
            },
            {
              id: 'amount',
              accessorKey: 'amount',
              header: 'Amount',
              cell: ({ row }) => (
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {row.original.amount}
                </span>
              ),
            },
            {
              id: 'status',
              accessorKey: 'status',
              header: 'Status',
              cell: ({ row }) => (
                <Badge variant="success" className="font-mono">
                  {row.original.status}
                </Badge>
              ),
            },
            {
              id: 'pdf',
              header: () => <span className="block text-right">PDF</span>,
              enableSorting: false,
              cell: ({ row }) => (
                <div className="flex justify-end">
                  <BoardPillAction
                    variant="secondary"
                    size="xs"
                    leadingIcon={Download}
                    onClick={() => {
                      const receipt = [
                        `OmniVoice Invoice Receipt`,
                        `Workspace: ${workspace.name} (${workspace.id})`,
                        `Invoice ID: ${row.original.id}`,
                        `Date: ${row.original.date}`,
                        `Plan: ${row.original.plan}`,
                        `Amount: ${row.original.amount}`,
                        `Status: ${row.original.status}`,
                      ].join('\n');
                      const blob = new Blob([receipt], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${row.original.id}-receipt.txt`;
                      a.click();
                      URL.revokeObjectURL(url);
                      onShowToast(`Downloaded receipt ${row.original.id}-receipt.txt`, 'info');
                    }}
                  >
                    Download
                  </BoardPillAction>
                </div>
              ),
            },
          ]}
          getRowId={(row) => row.id}
          pageSize={6}
          itemLabel="invoices"
          minWidthClassName="min-w-[640px]"
        />
      </BoardTrayCard>

      {/* 3-Tier Plan Comparison, Payment Method, Coupon & Requested Tier Modal */}
      <WorkspaceDialog
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        maxWidthClass="sm:max-w-4xl"
        title={
          modalStep === 'plans'
            ? 'Choose Your OmniVoice Plan — Standard, Advanced & Premium'
            : modalStep === 'checkout'
              ? `Upgrade to ${selectedTierDetail.name} (${selectedTierDetail.price})`
              : `${selectedTierDetail.name} Activated — Payment Complete`
        }
      >
        {modalStep === 'plans' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#9b1c1c] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
                  SPECIAL OFFER
                </span>
                <span className="text-xs text-muted-foreground">
                  Minute-based plans · Connect payment method to unlock coupons
                </span>
              </div>
              <div className="inline-flex items-center rounded-lg bg-muted p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`rounded-md px-2.5 py-1 transition-all ${
                    billingCycle === 'monthly'
                      ? 'bg-background text-foreground shadow-xs font-semibold'
                      : 'text-muted-foreground'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('annual')}
                  className={`rounded-md px-2.5 py-1 transition-all ${
                    billingCycle === 'annual'
                      ? 'bg-background text-foreground shadow-xs font-semibold'
                      : 'text-muted-foreground'
                  }`}
                >
                  Annual (Save 2 months)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {PAID_PLAN_TIERS.map((plan) => {
                const isCurrent = !isTrialActive && planTier === plan.tier;
                const displayPrice =
                  billingCycle === 'annual' ? plan.annualMonthlyPrice : plan.price;
                return (
                  <Card
                    key={plan.tier}
                    className={
                      isCurrent
                        ? 'border-brand bg-accent/25'
                        : plan.featured
                          ? 'border-foreground/25 bg-card'
                          : 'bg-card'
                    }
                  >
                    <CardContent className="flex h-full flex-col justify-between gap-4 p-4">
                      <div className="flex flex-col gap-2">
                        <div>
                          <div className="font-display text-base font-semibold text-foreground">
                            {plan.name}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {plan.tagline}
                          </div>
                        </div>
                        <div className="pt-1">
                          <div className="flex items-baseline gap-1">
                            <span className="font-display text-2xl font-bold text-foreground">
                              {displayPrice}
                            </span>
                            <span className="text-[11px] text-muted-foreground">+ tax</span>
                          </div>
                          {billingCycle === 'annual' && (
                            <div className="text-[11px] text-muted-foreground">
                              <span className="line-through">{plan.price}</span> · {plan.annualSavePerMonth}
                            </div>
                          )}
                          <div className="text-[11px] text-muted-foreground">
                            {plan.overagePerMin}
                          </div>
                        </div>
                        <div className="border-t pt-3">
                          <ul className="space-y-2 text-xs text-foreground">
                            {plan.facilities.map((fac) => (
                              <li key={fac} className="flex items-start gap-2">
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                <span>{fac}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={isCurrent ? 'secondary' : plan.featured ? 'default' : 'outline'}
                        disabled={isCurrent}
                        onClick={() => handleChooseTierInModal(plan.tier)}
                        className={`w-full rounded-lg font-semibold ${
                          !isCurrent && plan.featured
                            ? 'bg-foreground text-background hover:bg-foreground/90'
                            : ''
                        }`}
                      >
                        {isCurrent ? 'Current Plan' : 'Subscribe'}
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {modalStep === 'checkout' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/40 p-3">
              <div>
                <div className="text-xs font-semibold text-foreground">
                  Requested Tier: {selectedTierDetail.name} ({selectedTierDetail.price})
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {selectedTierDetail.tagline} · Up to {selectedTierDetail.maxOrganizations} orgs · {selectedTierDetail.voiceLimit.toLocaleString()} voice mins &amp; {selectedTierDetail.apiLimit.toLocaleString()} API reqs/mo
                </div>
              </div>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setModalStep('plans')}
              >
                <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                Back to 3 Plans
              </Button>
            </div>

            {/* Step 1: Connect Payment Method */}
            <div className="rounded-xl border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-brand" />
                  <span className="text-xs font-semibold text-foreground">
                    Step 1: Payment Method
                  </span>
                </div>
                <Badge variant={savedCard ? 'success' : 'warning'} className="font-mono text-[10px]">
                  {savedCard ? 'Connected' : 'Required First'}
                </Badge>
              </div>

              {savedCard && !showAddCardForm ? (
                <div className="flex items-center justify-between rounded-lg border bg-emerald-500/5 border-emerald-500/30 px-3 py-2.5 text-xs">
                  <div>
                    <div className="font-semibold text-foreground">
                      {savedCard.brand.toUpperCase()} •••• {savedCard.last4}
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      Expires {String(savedCard.exp_month).padStart(2, '0')}/{savedCard.exp_year} · {savedCard.billing_email || workspace.businessEmail}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setShowAddCardForm(true)}
                  >
                    Use Another Card
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleConnectPaymentMethod} className="space-y-3">
                  <p className="text-[11px] text-muted-foreground">
                    Connect your payment method to upgrade to {selectedTierDetail.name} and unlock the discount coupon option.
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="pm-cardholder">Cardholder Name</FieldLabel>
                      <Input
                        id="pm-cardholder"
                        required
                        value={cardholderName}
                        onChange={(e) => setCardholderName(e.target.value)}
                        placeholder="Alex Rivera"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="pm-billing-email">Billing Email</FieldLabel>
                      <Input
                        id="pm-billing-email"
                        type="email"
                        required
                        value={billingEmail}
                        onChange={(e) => setBillingEmail(e.target.value)}
                        placeholder="owner@company.com"
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <Field className="sm:col-span-3">
                      <FieldLabel htmlFor="pm-brand">Brand</FieldLabel>
                      <Select
                        value={cardBrand}
                        onValueChange={(val) => {
                          if (val === 'visa' || val === 'mastercard' || val === 'amex') {
                            setCardBrand(val);
                          }
                        }}
                      >
                        <SelectTrigger id="pm-brand" className="w-full text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="visa">Visa</SelectItem>
                            <SelectItem value="mastercard">Mastercard</SelectItem>
                            <SelectItem value="amex">Amex</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field className="sm:col-span-5">
                      <FieldLabel htmlFor="pm-card-number">Card Number (or Last 4)</FieldLabel>
                      <Input
                        id="pm-card-number"
                        required
                        value={cardNumberInput}
                        onChange={(e) => setCardNumberInput(e.target.value)}
                        placeholder="4242 4242 4242 4242"
                        className="font-mono"
                      />
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel htmlFor="pm-exp-month">MM</FieldLabel>
                      <Input
                        id="pm-exp-month"
                        required
                        value={cardExpMonth}
                        onChange={(e) => setCardExpMonth(e.target.value)}
                        placeholder="12"
                        className="font-mono"
                      />
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel htmlFor="pm-exp-year">YYYY</FieldLabel>
                      <Input
                        id="pm-exp-year"
                        required
                        value={cardExpYear}
                        onChange={(e) => setCardExpYear(e.target.value)}
                        placeholder="2028"
                        className="font-mono"
                      />
                    </Field>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    {savedCard && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowAddCardForm(false)}
                      >
                        Cancel
                      </Button>
                    )}
                    <Button type="submit" size="sm" disabled={connectingCard}>
                      <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                      {connectingCard ? 'Connecting...' : 'Connect Payment Method'}
                    </Button>
                  </div>
                </form>
              )}
            </div>

            {/* Step 2: Discount Coupon Option — ONLY shown after Payment Method is Connected */}
            {savedCard && !showAddCardForm && (
              <div
                data-testid="discount-coupon-section"
                className="rounded-xl border border-brand/30 bg-brand/5 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Tag className="h-4 w-4 text-brand" />
                    <span className="text-xs font-semibold text-foreground">
                      Step 2: Discount Coupon (Unlocked)
                    </span>
                  </div>
                  <Badge variant="info" className="font-mono text-[10px]">
                    Optional Discount
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    type="text"
                    value={modalCouponInput}
                    onChange={(e) => {
                      setModalCouponInput(e.target.value.toUpperCase());
                      setCouponError('');
                    }}
                    placeholder="Enter discount coupon (e.g. WELCOME10, STANDARD15, OMNI20, FOUNDER25)"
                    className="h-9 text-xs font-mono uppercase"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={validatingCoupon || !modalCouponInput.trim()}
                    onClick={() => void handleApplyModalCoupon()}
                  >
                    {validatingCoupon ? 'Applying...' : 'Apply Coupon'}
                  </Button>
                </div>

                {appliedCoupon && (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
                    <span>{appliedCoupon.message}</span>
                    <button
                      type="button"
                      className="text-[11px] underline"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setModalCouponInput('');
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}

                {couponError && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                    {couponError}
                  </div>
                )}

                {/* Order Total & Complete Payment */}
                <div className="rounded-lg border bg-background p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{selectedTierDetail.name} (Monthly)</span>
                    <span className="font-mono text-foreground">
                      ${(selectedTierDetail.monthlyCents / 100).toFixed(2)}
                    </span>
                  </div>
                  {appliedCoupon && (
                    <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                      <span>Discount ({appliedCoupon.promoCode} · {appliedCoupon.discountPct}% off)</span>
                      <span className="font-mono">
                        -${(appliedCoupon.discountCents / 100).toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t pt-2 font-semibold text-foreground">
                    <span>Total Due Now</span>
                    <span className="font-mono text-sm text-brand">
                      $
                      {(
                        (appliedCoupon
                          ? appliedCoupon.netChargeCents
                          : selectedTierDetail.monthlyCents) / 100
                      ).toFixed(2)}
                    </span>
                  </div>
                </div>

                <Button
                  type="button"
                  className="w-full"
                  disabled={checkoutBusyTier === selectedModalTier}
                  onClick={() => void handleCompleteTierPayment()}
                >
                  {checkoutBusyTier === selectedModalTier
                    ? 'Processing Payment...'
                    : `Complete Payment & Activate ${selectedTierDetail.name}`}
                </Button>
              </div>
            )}
          </div>
        )}

        {modalStep === 'completed' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5" />
                <span>Payment Complete! Your Requested {selectedTierDetail.name} is Active.</span>
              </div>
              <p className="text-xs text-muted-foreground">
                All facilities for the {selectedTierDetail.name} have been unlocked for {workspace.name}.
              </p>
              {paymentReceipt && (
                <div className="grid grid-cols-2 gap-2 pt-2 text-xs sm:grid-cols-4">
                  <div className="rounded-lg border bg-background/70 p-2">
                    <div className="text-[10px] text-muted-foreground uppercase">Plan</div>
                    <div className="font-semibold text-foreground">{selectedTierDetail.shortName}</div>
                  </div>
                  <div className="rounded-lg border bg-background/70 p-2">
                    <div className="text-[10px] text-muted-foreground uppercase">Amount Paid</div>
                    <div className="font-mono font-semibold text-foreground">
                      ${(paymentReceipt.amountCents / 100).toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/70 p-2">
                    <div className="text-[10px] text-muted-foreground uppercase">Coupon</div>
                    <div className="font-mono text-foreground">
                      {paymentReceipt.promoCode || 'None'}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/70 p-2">
                    <div className="text-[10px] text-muted-foreground uppercase">Card</div>
                    <div className="font-mono text-foreground">{paymentReceipt.cardLabel}</div>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border bg-muted/30 p-4 space-y-2">
              <div className="text-xs font-semibold text-foreground uppercase tracking-wider">
                {selectedTierDetail.shortName} Tier Facilities Now Unlocked
              </div>
              <ul className="space-y-1.5 text-xs text-foreground">
                {selectedTierDetail.facilities.map((fac) => (
                  <li key={fac} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{fac}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                onClick={() => setUpgradeOpen(false)}
              >
                View Requested {selectedTierDetail.shortName} Tier Section
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </WorkspaceDialog>

      <FreeTrialCheckoutModal
        open={trialModalOpen}
        onOpenChange={setTrialModalOpen}
        workspace={workspace}
        onShowToast={onShowToast}
        onActivated={(activated) => {
          setPlanTier(activated.planTier);
          setIsTrialActive(true);
          setTrialExpired(false);
          setTrialRemainingSeconds(14 * 86400);
          setSavedCard({
            id: activated.subscriptionId,
            brand: activated.cardBrand,
            last4: activated.cardLast4,
            exp_month: 12,
            exp_year: 2029,
            billing_email: workspace.businessEmail || '',
            cardholder_name: workspace.name || '',
            is_default: true,
          });
          onUpdateWorkspace((prev) => ({
            ...prev,
            planTier: activated.planTier,
            subscriptionStatus: 'Trial',
            trialExpiresAt: activated.trialExpiresAt,
            trialRemainingSeconds: 14 * 86400,
            trialExpired: false,
          }));
        }}
      />
    </div>
  );
}

export function SettingsView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
}: AccountViewProps) {
  const [name, setName] = useState(workspace.name);
  const [industry, setIndustry] = useState(workspace.industry);
  const [email, setEmail] = useState(workspace.businessEmail);
  const [phone, setPhone] = useState(workspace.contactPhone);
  const [timezone, setTimezone] = useState(workspace.timezone);
  const [bio, setBio] = useState(workspace.companyBio);

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [socialConnections, setSocialConnections] = useState<SocialConnectionStatus[]>([]);
  const { user: settingsClerkUser } = useUser();
  const [savingProfile, setSavingProfile] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [clerkSessions, setClerkSessions] = useState<
    Array<{ id: string; device: string; location: string; lastSeen: string; current: boolean; revoke?: () => Promise<unknown> }>
  >([]);
  const [oauthBusyProvider, setOauthBusyProvider] = useState<SocialProvider | null>(null);
  const [ownerPhones, setOwnerPhones] = useState<OwnerPhoneRecord[]>([]);
  const [ownerPhoneInput, setOwnerPhoneInput] = useState('');
  const [ownerNameInput, setOwnerNameInput] = useState('');
  const [ownerAgentProvider, setOwnerAgentProvider] = useState<'claude' | 'codex' | 'antigravity'>('claude');
  const [savingOwnerPhone, setSavingOwnerPhone] = useState(false);

  useEffect(() => {
    let active = true;
    fetchWorkspaceSettingsProfile(workspace.id).then((saved) => {
      if (!active || !saved || !saved.configured) return;
      if (saved.business_name) setName(saved.business_name);
      if (saved.industry) setIndustry(saved.industry);
      if (saved.owner_email) setEmail(saved.owner_email);
      if (saved.owner_phone) setPhone(saved.owner_phone);
      if (saved.timezone) setTimezone(saved.timezone);
      const savedBio = String((saved.notifications as Record<string, unknown>)?.company_bio ?? '');
      if (savedBio) setBio(savedBio);
      onUpdateWorkspace((prev) => ({
        ...prev,
        name: saved.business_name || prev.name,
        industry: saved.industry || prev.industry,
        businessEmail: saved.owner_email || prev.businessEmail,
        contactPhone: saved.owner_phone || prev.contactPhone,
        timezone: saved.timezone || prev.timezone,
        companyBio: savedBio || prev.companyBio,
      }));
    });
    if (settingsClerkUser && typeof settingsClerkUser.getSessions === 'function') {
      settingsClerkUser
        .getSessions()
        .then((list) => {
          if (!active || !Array.isArray(list)) return;
          setClerkSessions(
            list.map((s) => {
              const act = s.latestActivity;
              const device = [act?.browserName, act?.deviceType].filter(Boolean).join(' · ') || 'Authenticated Browser';
              const location = [act?.city, act?.country].filter(Boolean).join(', ') || act?.ipAddress || 'Verified Session';
              const lastSeen = s.lastActiveAt ? new Date(s.lastActiveAt).toLocaleString() : 'Active';
              return {
                id: s.id,
                device,
                location,
                lastSeen,
                current: s.status === 'active' && list[0]?.id === s.id,
                revoke: typeof s.revoke === 'function' ? () => s.revoke() : undefined,
              };
            })
          );
        })
        .catch(() => {});
    }
    getSocialConnections(workspace.id).then(({ data }) => {
      if (!active) return;
      const list = Array.isArray(data)
        ? data
        : Array.isArray((data as unknown as { connections?: SocialConnectionStatus[] })?.connections)
          ? (data as unknown as { connections: SocialConnectionStatus[] }).connections
          : [];
      setSocialConnections(list);
    });
    listOwnerPhones(workspace.id).then(({ data, source }) => {
      if (!active || source !== 'live') return;
      setOwnerPhones(data);
    });
    return () => {
      active = false;
    };
  }, [workspace.id, settingsClerkUser]);

  async function handleRegisterOwnerPhone(e: FormEvent) {
    e.preventDefault();
    if (!ownerPhoneInput.trim()) {
      onShowToast('Enter your personal WhatsApp number in E.164 format (e.g. +14155550101).', 'warning');
      return;
    }
    setSavingOwnerPhone(true);
    const { data, source } = await registerOwnerPhone(workspace.id, {
      phoneNumber: ownerPhoneInput.trim(),
      label: ownerNameInput.trim() || 'Business Owner',
      provider: ownerAgentProvider,
    });
    setOwnerPhones((prev) => [data, ...prev.filter((p) => p.id !== data.id)]);
    setOwnerPhoneInput('');
    setOwnerNameInput('');
    setSavingOwnerPhone(false);
    onShowToast(
      `Registered ${data.phoneNumber} for Jarvis Personal Agent routing (${source}).`,
      'success'
    );
  }

  async function handleDeleteOwnerPhone(phoneId: string) {
    const { source } = await deleteOwnerPhone(workspace.id, phoneId);
    setOwnerPhones((prev) => prev.filter((p) => p.id !== phoneId));
    onShowToast(`Removed owner WhatsApp routing number (${source}).`, 'info');
  }

  async function handleToggleSocial(conn: SocialConnectionStatus) {
    setOauthBusyProvider(conn.provider);
    if (conn.connected) {
      const { source } = await disconnectSocialProvider(workspace.id, conn.provider);
      setSocialConnections((prev) =>
        prev.map((item) =>
          item.provider === conn.provider
            ? { ...item, connected: false, accountName: undefined, handle: undefined }
            : item
        )
      );
      onShowToast(`Disconnected ${conn.label} (${source}).`, 'info');
    } else {
      const { data, source } = await connectSocialProvider(workspace.id, conn.provider);
      if (data.authUrl && !data.connection.connected) {
        window.open(data.authUrl, '_blank', 'noopener,noreferrer');
        onShowToast(`Opened ${conn.label} OAuth authorization window.`, 'info');
      } else {
        setSocialConnections((prev) =>
          prev.map((item) => (item.provider === conn.provider ? data.connection : item))
        );
        const refreshed = await getSocialConnections(workspace.id);
        if (refreshed.source === 'live' && refreshed.data.length > 0) {
          setSocialConnections(refreshed.data);
        }
        onShowToast(`Connected ${conn.label} via OAuth (${source}).`, 'success');
      }
    }
    setOauthBusyProvider(null);
  }

  const timezoneItems = useMemo(() => {
    const items = [...TIMEZONE_OPTIONS];
    if (timezone && !items.some((i) => i.value === timezone)) {
      items.unshift({ label: timezone, value: timezone });
    }
    return items;
  }, [timezone]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const nextName = name.trim() || workspace.name;
    const nextIndustry = industry.trim() || workspace.industry;
    const nextEmail = email.trim() || workspace.businessEmail;
    const nextPhone = phone.trim() || workspace.contactPhone;
    setSavingProfile(true);
    const result = await saveWorkspaceSettingsProfile(workspace.id, {
      business_name: nextName,
      industry: nextIndustry,
      owner_email: nextEmail,
      owner_phone: nextPhone,
      timezone,
      notifications: { company_bio: bio },
    });
    setSavingProfile(false);
    if (!result.ok) {
      onShowToast(result.error || 'Failed to persist workspace settings.', 'warning');
      return;
    }
    onUpdateWorkspace((prev) => ({
      ...prev,
      name: nextName,
      industry: nextIndustry,
      businessEmail: nextEmail,
      contactPhone: nextPhone,
      timezone,
      companyBio: bio,
    }));
    onShowToast('Business workspace profile persisted to database.', 'success');
  }

  async function handlePasswordUpdate(e: FormEvent) {
    e.preventDefault();
    if (!currentPw || !newPw) return;
    if (newPw.length < 10) {
      onShowToast('New password must be at least 10 characters.', 'warning');
      return;
    }
    if (!settingsClerkUser || typeof settingsClerkUser.updatePassword !== 'function') {
      onShowToast('Sign in with an authenticated account to update your password.', 'warning');
      return;
    }
    setUpdatingPassword(true);
    try {
      await settingsClerkUser.updatePassword({
        currentPassword: currentPw,
        newPassword: newPw,
        signOutOfOtherSessions: false,
      });
      setCurrentPw('');
      setNewPw('');
      onShowToast('Account password updated securely via Clerk.', 'success');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not update password. If you sign in with Google/OAuth, manage credentials in your Clerk account menu.';
      onShowToast(msg, 'warning');
    } finally {
      setUpdatingPassword(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    const liveMatch = clerkSessions.find((s) => s.id === sessionId);
    if (liveMatch?.revoke) {
      try {
        await liveMatch.revoke();
        setClerkSessions((prev) => prev.filter((s) => s.id !== sessionId));
        onShowToast('Clerk device session revoked.', 'success');
        return;
      } catch {
        onShowToast('Failed to revoke Clerk session.', 'warning');
        return;
      }
    }
    onUpdateWorkspace((prev) => ({
      ...prev,
      activeSessions: prev.activeSessions.filter((s) => s.id !== sessionId),
    }));
    onShowToast('Device session terminated.', 'info');
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Workspace & Account Settings"
        description="Configure business details, timezone, security credentials, and active browser sessions."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Business Profile Form */}
        <BoardTrayCard
          title="Business Profile"
          description="Organization identity, contact channels & receptionist prompt context"
          bodyVariant="tray"
          className="lg:col-span-7"
        >
          <BoardInnerCard className="p-4">
            <form onSubmit={handleSaveProfile} className="text-xs">
              <FieldGroup className="gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="settings-name">Business / Practice Name</FieldLabel>
                    <Input
                      id="settings-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="settings-industry">Industry</FieldLabel>
                    <Input
                      id="settings-industry"
                      type="text"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="settings-email">Operations Email</FieldLabel>
                    <Input
                      id="settings-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="settings-phone">Primary Contact Phone</FieldLabel>
                    <Input
                      id="settings-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </Field>
                </div>

                <Field>
                  <FieldLabel htmlFor="settings-timezone">Workspace Timezone</FieldLabel>
                  <Select
                    items={timezoneItems}
                    value={timezone}
                    onValueChange={(val) => {
                      if (val) setTimezone(val);
                    }}
                  >
                    <SelectTrigger id="settings-timezone" className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {timezoneItems.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel htmlFor="settings-bio">Business Receptionist Context</FieldLabel>
                  <Textarea
                    id="settings-bio"
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                  />
                </Field>

                <div className="flex justify-end">
                  <BoardPillAction type="submit" variant="primary" size="sm" leadingIcon={Check}>
                    Save Profile
                  </BoardPillAction>
                </div>
              </FieldGroup>
            </form>
          </BoardInnerCard>
        </BoardTrayCard>

        {/* Security & Sessions */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          <BoardTrayCard
            title="Account Security"
            icon={Lock}
            iconTone="info"
            bodyVariant="tray"
          >
            <BoardInnerCard className="p-4">
              <form onSubmit={handlePasswordUpdate} className="text-xs">
                <FieldGroup className="gap-3">
                  <Field>
                    <FieldLabel htmlFor="settings-current-pw">Current Password</FieldLabel>
                    <Input
                      id="settings-current-pw"
                      type="password"
                      required
                      value={currentPw}
                      onChange={(e) => setCurrentPw(e.target.value)}
                      placeholder="••••••••••••"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="settings-new-pw">New Password</FieldLabel>
                    <Input
                      id="settings-new-pw"
                      type="password"
                      required
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      placeholder="Minimum 10 characters"
                    />
                  </Field>
                  <BoardPillAction
                    type="submit"
                    variant="primary"
                    size="sm"
                    className="w-full"
                    disabled={updatingPassword}
                  >
                    {updatingPassword ? 'Updating Password...' : 'Update Password'}
                  </BoardPillAction>
                </FieldGroup>
              </form>
            </BoardInnerCard>
          </BoardTrayCard>

          <BoardTrayCard
            title="Active Sessions"
            description="Authenticated operator browsers"
            icon={Monitor}
            iconTone="success"
            bodyVariant="tray"
            bodyClassName="flex flex-col gap-2"
          >
            {(clerkSessions.length > 0 ? clerkSessions : workspace.activeSessions).map((ses) => (
              <BoardInnerCard
                key={ses.id}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-text-primary">{ses.device}</div>
                  <div className="font-mono text-[10px] text-text-secondary">
                    {ses.location} · {ses.lastSeen}
                  </div>
                </div>
                {ses.current ? (
                  <Badge variant="success" className="font-mono text-[10px]">
                    Current
                  </Badge>
                ) : (
                  <BoardPillAction
                    variant="danger-ghost"
                    size="xs"
                    onClick={() => handleRevokeSession(ses.id)}
                  >
                    Revoke
                  </BoardPillAction>
                )}
              </BoardInnerCard>
            ))}
          </BoardTrayCard>
        </div>
      </div>

      {/* Owner Personal WhatsApp Number (Jarvis Personal Agent Routing) */}
      <BoardTrayCard
        title="Owner Personal WhatsApp Number (Jarvis Personal Agent)"
        description="Verified owner numbers route exclusively to your Jarvis-style Personal Agent for live sales/ops commands and outbound customer messaging. Customer numbers route strictly to customer AI agents & CRM."
        icon={Sparkles}
        iconTone="purple"
        bodyVariant="tray"
        bodyClassName="flex flex-col gap-3"
      >
        <BoardInnerCard className="p-4">
          <form onSubmit={handleRegisterOwnerPhone} className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="owner-wa-phone">Personal WhatsApp (E.164)</FieldLabel>
              <Input
                id="owner-wa-phone"
                type="tel"
                required
                value={ownerPhoneInput}
                onChange={(e) => setOwnerPhoneInput(e.target.value)}
                placeholder="+14155550101"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="owner-wa-name">Owner Name</FieldLabel>
              <Input
                id="owner-wa-name"
                value={ownerNameInput}
                onChange={(e) => setOwnerNameInput(e.target.value)}
                placeholder="Alex Morgan"
              />
            </Field>
            <Field>
              <FieldLabel>Personal Agent Provider</FieldLabel>
              <Select
                value={ownerAgentProvider}
                onValueChange={(v) => {
                  if (v === 'claude' || v === 'codex' || v === 'antigravity') {
                    setOwnerAgentProvider(v);
                  }
                }}
              >
                <SelectTrigger className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="claude">Claude (Jarvis Ops)</SelectItem>
                    <SelectItem value="codex">Codex (Jarvis Ops)</SelectItem>
                    <SelectItem value="antigravity">Antigravity (Jarvis Ops)</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <div className="flex items-end">
              <Button type="submit" size="sm" disabled={savingOwnerPhone} className="w-full">
                {savingOwnerPhone ? 'Registering...' : 'Register Owner Number'}
              </Button>
            </div>
          </form>
        </BoardInnerCard>

        {ownerPhones.length > 0 && (
          <div className="flex flex-col gap-2">
            {ownerPhones.map((op) => (
              <BoardInnerCard
                key={op.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-foreground">{op.phoneNumber}</span>
                  <span className="text-muted-foreground">· {op.label}</span>
                  <Badge variant="success" className="font-mono text-[10px]">
                    Jarvis ({op.provider})
                  </Badge>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void handleDeleteOwnerPhone(op.id)}
                  className="text-destructive"
                >
                  Remove
                </Button>
              </BoardInnerCard>
            ))}
          </div>
        )}
      </BoardTrayCard>

      {/* API-Native Social OAuth Connections */}
      <BoardTrayCard
        title="API-Native Social OAuth Connections"
        description="Connect or disconnect Facebook, Instagram, WhatsApp Business, LinkedIn, and X (Twitter) directly for this tenant"
        icon={Link2}
        iconTone="info"
        bodyVariant="tray"
        bodyClassName="flex flex-col gap-2"
      >
        {socialConnections.map((conn) => (
          <BoardInnerCard
            key={conn.provider}
            className="flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">{conn.label}</span>
                <Badge
                  variant={conn.connected ? 'success' : 'secondary'}
                  className="font-mono text-[10px]"
                >
                  {conn.connected ? 'Connected' : 'Not Connected'}
                </Badge>
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                {(() => {
                  const scopeText = Array.isArray(conn.scopes)
                    ? conn.scopes.join(', ')
                    : String(conn.scopes ?? 'standard');
                  return conn.connected
                    ? `${conn.accountName ?? conn.label} (${conn.handle ?? 'active'}) · Scopes: ${scopeText}`
                    : `Required scopes: ${scopeText}`;
                })()}
              </div>
            </div>
            <BoardPillAction
              variant={conn.connected ? 'danger-ghost' : 'primary'}
              size="xs"
              leadingIcon={conn.connected ? Unlink : Link2}
              disabled={oauthBusyProvider === conn.provider}
              onClick={() => handleToggleSocial(conn)}
            >
              {oauthBusyProvider === conn.provider
                ? 'Working...'
                : conn.connected
                  ? 'Disconnect'
                  : 'Connect OAuth'}
            </BoardPillAction>
          </BoardInnerCard>
        ))}
      </BoardTrayCard>
    </div>
  );
}
