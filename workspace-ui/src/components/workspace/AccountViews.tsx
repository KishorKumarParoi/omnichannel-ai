import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Check,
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
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlink,
  Wallet,
} from 'lucide-react';
import {
  ADVANCED_FEATURES,
  calculateVapiTopup,
  connectSocialProvider,
  disconnectSocialProvider,
  getPlatformBillingSummary,
  getSocialConnections,
  type PaymentLinkSetup,
  type PlatformFeatureKey,
  type PlanTier,
  savePaymentLinkSetup,
  type SocialConnectionStatus,
  type SocialProvider,
  STANDARD_FEATURES,
  topupVapiCredits,
  updatePlatformEntitlement,
} from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { ApiKeyItem, WorkspaceTenant } from '../../types/workspace';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { Badge } from '@/components/ui/badge';
import { CopyButton } from '@/components/ui/notchset/copy-button';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
}

export function ApiKeysView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
}: AccountViewProps) {
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [keyLabel, setKeyLabel] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyItem | null>(null);

  const usagePct = Math.min(
    100,
    Math.round((workspace.apiUsageCount / Math.max(1, workspace.apiUsageLimit)) * 100)
  );

  const toggleReveal = useCallback((id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleCopy = useCallback(
    (keyItem: ApiKeyItem) => {
      const demoValue = `${keyItem.prefix}_demo_sample_token_only`;
      navigator.clipboard?.writeText(demoValue).catch(() => {});
      onShowToast(`Copied demo key (${keyItem.label}) to clipboard.`, 'success');
    },
    [onShowToast]
  );

  const apiKeyColumns = useMemo<ColumnDef<ApiKeyItem>[]>(
    () => [
      {
        id: 'label',
        accessorKey: 'label',
        header: 'Label',
        cell: ({ row }) => (
          <span
            title={row.original.label}
            className="block max-w-[220px] truncate font-semibold text-foreground"
          >
            {row.original.label}
          </span>
        ),
      },
      {
        id: 'maskedKey',
        accessorKey: 'maskedKey',
        header: 'Token (Demo)',
        enableSorting: false,
        cell: ({ row }) => {
          const revealed = !!revealedIds[row.original.id];
          return (
            <span className="font-mono text-[11px] whitespace-nowrap text-foreground">
              {revealed ? `${row.original.prefix}_sample_demo_token` : row.original.maskedKey}
            </span>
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
        id: 'lastUsed',
        accessorKey: 'lastUsed',
        header: 'Last Used',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground">
            {row.original.lastUsed}
          </span>
        ),
      },
      {
        id: 'requests30d',
        accessorKey: 'requests30d',
        header: '30d Requests',
        cell: ({ row }) => (
          <span className="font-mono text-foreground tabular-nums">
            {row.original.requests30d.toLocaleString()}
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
        cell: ({ row }) => {
          const revealed = !!revealedIds[row.original.id];
          return (
            <div className="flex justify-end gap-1.5 whitespace-nowrap">
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={() => toggleReveal(row.original.id)}
                aria-label={revealed ? `Hide key ${row.original.label}` : `Show key ${row.original.label}`}
                title={revealed ? 'Hide key' : 'Show key'}
                className="text-muted-foreground hover:text-foreground"
              >
                {revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={() => handleCopy(row.original)}
                aria-label={`Copy demo key ${row.original.label}`}
                title="Copy demo key"
                className="text-muted-foreground hover:text-brand"
              >
                <Copy aria-hidden="true" />
              </Button>
              {row.original.status === 'Active' && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setRevokeTarget(row.original)}
                  aria-label={`Revoke key ${row.original.label}`}
                  title="Revoke key"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [handleCopy, revealedIds, toggleReveal]
  );

  function handleGenerateKey(e: FormEvent) {
    e.preventDefault();
    if (!keyLabel.trim()) return;
    const suffix = Math.random().toString(36).slice(2, 6);
    const prefix = `omni_demo_${suffix}`;
    const newItem: ApiKeyItem = {
      id: `key-${Date.now()}`,
      label: `${keyLabel.trim()} (Demo)`,
      maskedKey: `${prefix}_••••••••••••${suffix}`,
      prefix,
      createdAt: 'Nov 25, 2026',
      lastUsed: 'Never',
      status: 'Active',
      requests30d: 0,
    };

    onUpdateWorkspace((prev) => ({
      ...prev,
      apiKeys: [newItem, ...prev.apiKeys],
    }));

    setCreateOpen(false);
    setKeyLabel('');
    onShowToast(`Demo API key "${newItem.label}" generated.`, 'success');
  }

  function handleConfirmRevoke() {
    if (!revokeTarget) return;
    onUpdateWorkspace((prev) => ({
      ...prev,
      apiKeys: prev.apiKeys.map((k) =>
        k.id === revokeTarget.id ? { ...k, status: 'Revoked' } : k
      ),
    }));
    onShowToast(`Revoked demo key "${revokeTarget.label}".`, 'info');
    setRevokeTarget(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="API Keys & Infrastructure Access"
        description={`Connect ${workspace.name} to Omnichat’s hosted AI receptionist and telephony endpoints using workspace-scoped demo tokens.`}
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={Plus}
            onClick={() => setCreateOpen(true)}
          >
            Generate New Key
          </BoardPillAction>
        }
      />

      {/* API Status & Usage Card */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <BoardTrayCard
          title="API Gateway Status"
          description="99.98% uptime"
          icon={KeyRound}
          iconTone="success"
          bodyVariant="tray"
        >
          <BoardInnerCard className="p-3">
            <CopyButton
              value="https://api.omnichat.demo/v2"
              label="GATEWAY BASE URL"
              footnote="WORKSPACE SCOPED REST + WEBHOOKS"
              onCopy={() => onShowToast('Copied API gateway URL.', 'success')}
              className="w-full"
            />
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title={`Monthly API Request Quota (${workspace.planName})`}
          description="Demo keys only — no external production credentials are stored or transmitted."
          icon={Sparkles}
          iconTone="info"
          bodyVariant="tray"
          className="md:col-span-2"
        >
          <BoardInnerCard className="flex flex-col gap-2.5 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">Requests Used</span>
              <span className="font-mono font-bold text-text-primary tabular-nums">
                <AnimatedNumber value={workspace.apiUsageCount} /> /{' '}
                {workspace.apiUsageLimit.toLocaleString()} (<AnimatedNumber value={usagePct} suffix="%" />)
              </span>
            </div>
            <Progress value={usagePct} />
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* Keys Table */}
      <BoardTrayCard
        title={`Workspace API Keys (${workspace.apiKeys.length})`}
        description="Prefix: omni_demo_*"
        icon={KeyRound}
        iconTone="purple"
        bodyVariant="flush"
      >
        {workspace.apiKeys.length === 0 ? (
          <div className="p-6">
            <Empty className="border-0 py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <KeyRound aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No API keys generated yet</EmptyTitle>
                <EmptyDescription>
                  Create a non-functional demo token to preview workspace API integration.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <BoardDataTable
            ariaLabel="Workspace API Keys"
            data={workspace.apiKeys}
            columns={apiKeyColumns}
            getRowId={(row) => row.id}
            pageSize={8}
            initialSorting={[{ id: 'requests30d', desc: true }]}
            itemLabel="keys"
            minWidthClassName="min-w-[760px]"
          />
        )}
      </BoardTrayCard>

      {/* Generate Key Modal */}
      <WorkspaceDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Generate Workspace Demo Key"
        icon={<KeyRound className="size-4 text-brand" />}
      >
        <form onSubmit={handleGenerateKey} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="api-key-label">Key Label</FieldLabel>
              <Input
                id="api-key-label"
                type="text"
                required
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder="e.g., Mindbody Calendar Bridge"
              />
            </Field>
            <Alert variant="info">
              <AlertDescription className="text-[11px]">
                Generates a non-functional mock token prefixed with <span className="font-mono">omni_demo_</span> for prototype demonstration.
              </AlertDescription>
            </Alert>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Generate Key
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
        title="Revoke Demo API Key?"
        icon={<ShieldAlert className="size-5 text-destructive" />}
        description={
          revokeTarget
            ? `Revoking ${revokeTarget.label} immediately marks this token inactive in the workspace.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setRevokeTarget(null)}>
            Keep Active
          </Button>
          <Button type="button" variant="destructive" size="sm" onClick={handleConfirmRevoke}>
            Revoke Key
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
}: AccountViewProps) {
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [planTier, setPlanTier] = useState<PlanTier>('advanced');
  const [vapiBalanceCents, setVapiBalanceCents] = useState(16000);
  const [topupDollars, setTopupDollars] = useState('100');
  const [toppingUp, setToppingUp] = useState(false);
  const [paymentSetup, setPaymentSetup] = useState<PaymentLinkSetup>({
    clickhouseEnabled: true,
    clickhouseDsnMasked: 'https://ch-prod.omnivoice.chat:8443/analytics',
    paymentProvider: 'clickhouse_pay',
    paymentLinkUrl: 'https://pay.omnivoice.chat/t/lumina-topup',
    webhookSecretConfigured: true,
  });
  const [savingPayment, setSavingPayment] = useState(false);

  useEffect(() => {
    let active = true;
    getPlatformBillingSummary(workspace.id).then(({ data }) => {
      if (!active) return;
      setPlanTier(data.tier);
      setVapiBalanceCents(data.vapiBalanceCents);
      setPaymentSetup(data.paymentSetup);
    });
    return () => {
      active = false;
    };
  }, [workspace.id]);

  const parsedDollars = Math.max(0, Number.parseFloat(topupDollars) || 0);
  const topupBreakdown = useMemo(
    () => calculateVapiTopup(Math.round(parsedDollars * 100)),
    [parsedDollars]
  );

  async function handleSwitchTier(nextTier: PlanTier) {
    const { data, source } = await updatePlatformEntitlement(workspace.id, nextTier);
    setPlanTier(data.tier);
    onUpdateWorkspace((prev) => ({
      ...prev,
      planName: nextTier === 'advanced' ? 'Advanced Suite' : 'Standard Core',
      planPrice: nextTier === 'advanced' ? '$299 / mo' : '$149 / mo',
    }));
    onShowToast(
      `Switched to ${nextTier === 'advanced' ? 'Advanced' : 'Standard'} plan (${source}).`,
      'success'
    );
  }

  async function handleVapiTopup() {
    if (topupBreakdown.grossCents <= 0) {
      onShowToast('Enter a positive USD amount to top up Vapi credits.', 'warning');
      return;
    }
    setToppingUp(true);
    const { data, source } = await topupVapiCredits(workspace.id, topupBreakdown.grossCents);
    setVapiBalanceCents((prev) => prev + data.netVapiCreditsCents);
    setToppingUp(false);
    onShowToast(
      `Added $${(data.netVapiCreditsCents / 100).toFixed(2)} net Vapi credit (20% platform fee: $${(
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
    onShowToast(`ClickHouse & payment link settings saved (${source}).`, 'success');
  }

  const apiPct = Math.min(
    100,
    Math.round((workspace.apiUsageCount / Math.max(1, workspace.apiUsageLimit)) * 100)
  );
  const voicePct = Math.min(
    100,
    Math.round((workspace.voiceMinutesUsed / Math.max(1, workspace.voiceMinutesLimit)) * 100)
  );

  const PLANS = [
    {
      name: 'Starter API',
      price: '$149 / mo',
      apiLimit: 25000,
      voiceLimit: 1500,
      desc: '1 auto-assigned phone line, WhatsApp & Web AI concierge.',
    },
    {
      name: 'Growth API Platform',
      price: '$299 / mo',
      apiLimit: 100000,
      voiceLimit: 5000,
      desc: 'Multi-agent routing, CRM, team RBAC, and marketing automation.',
    },
    {
      name: 'Enterprise API Cluster',
      price: '$699 / mo',
      apiLimit: 250000,
      voiceLimit: 12000,
      desc: 'Dedicated telephony SLA, multi-location sync, and priority support.',
    },
  ];

  function handleSelectPlan(plan: (typeof PLANS)[number]) {
    onUpdateWorkspace((prev) => ({
      ...prev,
      planName: plan.name,
      planPrice: plan.price,
      subscriptionStatus: 'Active',
      apiUsageLimit: plan.apiLimit,
      voiceMinutesLimit: plan.voiceLimit,
      invoices: [
        {
          id: `INV-${Date.now().toString().slice(-4)}`,
          date: 'Nov 25, 2026',
          amount: plan.price.replace(' / mo', '.00'),
          plan: plan.name,
          status: 'Paid',
        },
        ...prev.invoices,
      ],
    }));
    setUpgradeOpen(false);
    onShowToast(`Workspace subscription switched to ${plan.name}.`, 'success');
  }

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Subscription & Billing"
        description={`Manage API subscription capacity, voice minute limits, and workspace invoices for ${workspace.name}.`}
        actions={
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={Sparkles}
            onClick={() => setUpgradeOpen(true)}
          >
            Change / Upgrade Plan
          </BoardPillAction>
        }
      />

      {/* Plan Summary & Payment Method */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title={workspace.planName}
          description={`${workspace.planPrice} · Renews Dec 01, 2026`}
          icon={Sparkles}
          iconTone="info"
          action={
            <Badge variant="success" className="font-mono">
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
          title="Payment Method (Placeholder)"
          description="Default workspace billing instrument"
          icon={CreditCard}
          iconTone="purple"
          bodyVariant="tray"
          footer={
            <BoardPillAction
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() =>
                onShowToast('Demo billing portal: no real card processing enabled.', 'info')
              }
            >
              Update Billing Details
            </BoardPillAction>
          }
          className="lg:col-span-5"
        >
          <BoardInnerCard className="flex items-center justify-between gap-2 text-xs">
            <div>
              <div className="font-semibold text-text-primary">Corporate Visa •••• 4242</div>
              <div className="font-mono text-[11px] text-text-secondary [overflow-wrap:anywhere]">
                Expires 09/2028 · Billing Email: {workspace.businessEmail}
              </div>
            </div>
            <Badge variant="info" className="shrink-0 font-mono text-[10px]">
              Default
            </Badge>
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* Standard vs Advanced Plan Selector with Feature Gating */}
      <BoardTrayCard
        title="Plan Tier & Feature Gating"
        description="Switch between Standard and Advanced plans to unlock team collaboration, Jira, creative helpers, and scheduling"
        icon={Layers}
        iconTone="info"
        bodyVariant="tray"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(['standard', 'advanced'] as const).map((tier) => {
            const isSelected = planTier === tier;
            const features = tier === 'advanced' ? ADVANCED_FEATURES : STANDARD_FEATURES;
            return (
              <BoardInnerCard
                key={tier}
                className={
                  isSelected
                    ? 'flex flex-col justify-between gap-4 border-brand bg-accent/25 p-4'
                    : 'flex flex-col justify-between gap-4 p-4'
                }
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-display text-sm font-bold text-foreground">
                        {tier === 'advanced' ? 'Advanced Plan' : 'Standard Plan'}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {tier === 'advanced' ? '$299 / mo · Full Suite' : '$149 / mo · Core Receptionist'}
                      </div>
                    </div>
                    <Badge variant={isSelected ? 'success' : 'secondary'} className="font-mono text-[10px]">
                      {isSelected ? 'Active Tier' : 'Available'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {FEATURE_GATE_LABELS.map((feat) => {
                      const enabled = features[feat.key];
                      return (
                        <Badge
                          key={feat.key}
                          variant={enabled ? 'info' : 'outline'}
                          className="font-mono text-[10px]"
                        >
                          {enabled ? '✓ ' : '🔒 '}
                          {feat.label}
                        </Badge>
                      );
                    })}
                  </div>
                </div>
                <BoardPillAction
                  variant={isSelected ? 'secondary' : 'primary'}
                  size="sm"
                  disabled={isSelected}
                  onClick={() => handleSwitchTier(tier)}
                >
                  {isSelected
                    ? 'Current Plan'
                    : tier === 'advanced'
                      ? 'Upgrade to Advanced'
                      : 'Switch to Standard'}
                </BoardPillAction>
              </BoardInnerCard>
            );
          })}
        </div>
      </BoardTrayCard>

      {/* Vapi Credit Top-Up Calculator & ClickHouse/Payment Link Setup */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title="Vapi Credit Top-Up (20% / 80% Split)"
          description="Prepaid voice credit calculator with 20% platform commission and 80% net Vapi credit"
          icon={Wallet}
          iconTone="success"
          action={
            <Badge variant="success" className="font-mono tabular-nums">
              Balance: ${(vapiBalanceCents / 100).toFixed(2)}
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
            <Field>
              <FieldLabel htmlFor="vapi-topup-usd">Top-Up Amount (USD)</FieldLabel>
              <Input
                id="vapi-topup-usd"
                type="number"
                min={5}
                step={5}
                value={topupDollars}
                onChange={(e) => setTopupDollars(e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/40 p-3 text-xs">
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">Gross Charge</div>
                <div className="font-mono font-bold text-foreground tabular-nums">
                  ${(topupBreakdown.grossCents / 100).toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">Platform (20%)</div>
                <div className="font-mono font-bold text-amber-600 tabular-nums">
                  ${(topupBreakdown.commissionCents / 100).toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground uppercase">Net Vapi (80%)</div>
                <div className="font-mono font-bold text-status-success tabular-nums">
                  ${(topupBreakdown.netVapiCreditsCents / 100).toFixed(2)}
                </div>
              </div>
            </div>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Wallet}
              disabled={toppingUp}
              onClick={handleVapiTopup}
            >
              {toppingUp ? 'Processing Top-Up...' : 'Add Vapi Credits'}
            </BoardPillAction>
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="ClickHouse & Payment Link Setup"
          description="Configure metered ClickHouse ledger sync and customer/tenant payment link"
          icon={Database}
          iconTone="purple"
          bodyVariant="tray"
          className="lg:col-span-6"
        >
          <BoardInnerCard className="p-4">
            <form onSubmit={handleSavePaymentSetup} className="flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                <div>
                  <div className="font-semibold text-foreground">ClickHouse Billing Telemetry</div>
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
                      <SelectItem value="clickhouse_pay">ClickHouse Pay + Ledger</SelectItem>
                      <SelectItem value="stripe">Stripe Checkout Link</SelectItem>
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
                    onClick={() =>
                      onShowToast(`Downloaded simulated receipt ${row.original.id}.pdf`, 'info')
                    }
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

      {/* Upgrade Plan Modal */}
      <WorkspaceDialog
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        maxWidthClass="sm:max-w-2xl"
        title="Select Workspace API Subscription"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {PLANS.map((plan) => {
            const isCurrent = workspace.planName === plan.name;
            return (
              <Card
                key={plan.name}
                className={
                  isCurrent
                    ? 'border-brand bg-accent/30'
                    : 'bg-muted/30'
                }
              >
                <CardContent className="flex h-full flex-col justify-between gap-4 p-4">
                  <div className="flex flex-col gap-1.5">
                    <div className="font-display text-sm font-bold text-foreground">
                      {plan.name}
                    </div>
                    <div className="font-mono text-lg font-bold text-brand">
                      {plan.price}
                    </div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {plan.desc}
                    </p>
                    <div className="flex flex-col gap-1 pt-2 font-mono text-[10px] text-foreground">
                      <div>• {plan.apiLimit.toLocaleString()} API req/mo</div>
                      <div>• {plan.voiceLimit.toLocaleString()} voice mins</div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isCurrent ? 'secondary' : 'default'}
                    disabled={isCurrent}
                    onClick={() => handleSelectPlan(plan)}
                    className="w-full"
                  >
                    {isCurrent ? 'Current Plan' : 'Select Plan'}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </WorkspaceDialog>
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
  const [oauthBusyProvider, setOauthBusyProvider] = useState<SocialProvider | null>(null);

  useEffect(() => {
    let active = true;
    getSocialConnections(workspace.id).then(({ data }) => {
      if (!active) return;
      const list = Array.isArray(data)
        ? data
        : Array.isArray((data as unknown as { connections?: SocialConnectionStatus[] })?.connections)
          ? (data as unknown as { connections: SocialConnectionStatus[] }).connections
          : [];
      setSocialConnections(list);
    });
    return () => {
      active = false;
    };
  }, [workspace.id]);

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
      setSocialConnections((prev) =>
        prev.map((item) => (item.provider === conn.provider ? data.connection : item))
      );
      onShowToast(`Connected ${conn.label} via OAuth (${source}).`, 'success');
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

  function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    onUpdateWorkspace((prev) => ({
      ...prev,
      name: name.trim() || prev.name,
      industry: industry.trim() || prev.industry,
      businessEmail: email.trim() || prev.businessEmail,
      contactPhone: phone.trim() || prev.contactPhone,
      timezone,
      companyBio: bio,
    }));
    onShowToast('Business workspace profile saved.', 'success');
  }

  function handlePasswordUpdate(e: FormEvent) {
    e.preventDefault();
    if (!currentPw || !newPw) return;
    setCurrentPw('');
    setNewPw('');
    onShowToast('Password updated for demo operator session.', 'success');
  }

  function handleRevokeSession(sessionId: string) {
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
                  <BoardPillAction type="submit" variant="primary" size="sm" className="w-full">
                    Update Password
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
            {workspace.activeSessions.map((ses) => (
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
