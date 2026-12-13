import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Copy,
  CreditCard,
  DollarSign,
  FileSpreadsheet,
  Layers,
  Package,
  Percent,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Volume2,
} from 'lucide-react';
import {
  createEnterprisePaymentLink,
  type EnterpriseBrandContext,
  type EnterpriseErpOverview,
  type EnterprisePaymentsSummary,
  type EnterpriseSheetsAudit,
  type EnterpriseVoiceSquad,
  generateEnterpriseAuditReport,
  getEnterpriseBrandContext,
  getEnterpriseErpOverview,
  getEnterprisePayments,
  getEnterpriseSheetsAudit,
  getEnterpriseVoiceSquad,
  reconcileEnterpriseInvoice,
  restockInventoryItem,
  syncEnterpriseSheets,
  updateEnterpriseBrandContext,
} from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { WorkspaceTenant } from '../../types/workspace';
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
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

interface EnterpriseSuiteViewProps {
  workspace: WorkspaceTenant;
  onShowToast: (msg: string, type?: ToastType) => void;
}

function formatCents(cents: number | undefined | null): string {
  const safe = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  return `$${(safe / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const VOICE_TONES: EnterpriseBrandContext['tone'][] = [
  'Warm Luxury',
  'Crisp Clinical',
  'Friendly Neighborhood',
  'Bilingual Concierge',
];

export function EnterpriseSuiteView({ workspace, onShowToast }: EnterpriseSuiteViewProps) {
  const [activeTab, setActiveTab] = useState('payments');

  // 1. Payment Receiving
  const [payments, setPayments] = useState<EnterprisePaymentsSummary | null>(null);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkEmail, setLinkEmail] = useState('');
  const [linkAmountDollars, setLinkAmountDollars] = useState('75');
  const [creatingLink, setCreatingLink] = useState(false);

  // 2. Sheets Checking
  const [sheetsAudit, setSheetsAudit] = useState<EnterpriseSheetsAudit | null>(null);
  const [syncingSheets, setSyncingSheets] = useState(false);

  // 3. ERP & Inventory
  const [erp, setErp] = useState<EnterpriseErpOverview | null>(null);

  // 4. Custom Brand Voices & AI Context Feed
  const [brandCtx, setBrandCtx] = useState<EnterpriseBrandContext | null>(null);
  const [syncingBrand, setSyncingBrand] = useState(false);

  // 5. Voice Call Squad & Minute Tracker
  const [squad, setSquad] = useState<EnterpriseVoiceSquad | null>(null);
  const [generatingAudit, setGeneratingAudit] = useState(false);
  const [loadingSuite, setLoadingSuite] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadSuiteData = useCallback(async () => {
    setLoadingSuite(true);
    setLoadError(null);
    const tid = workspace.id;
    try {
      const [payRes, sheetRes, erpRes, brandRes, squadRes] = await Promise.all([
        getEnterprisePayments(tid),
        getEnterpriseSheetsAudit(tid),
        getEnterpriseErpOverview(tid),
        getEnterpriseBrandContext(tid),
        getEnterpriseVoiceSquad(tid),
      ]);
      setPayments(payRes.data);
      setSheetsAudit(sheetRes.data);
      setErp(erpRes.data);
      setBrandCtx(brandRes.data);
      setSquad(squadRes.data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Enterprise Suite telemetry.');
    } finally {
      setLoadingSuite(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    void loadSuiteData();
  }, [loadSuiteData]);

  async function handleCreatePaymentLink(e: FormEvent) {
    e.preventDefault();
    const amountNum = Number(linkAmountDollars);
    if (!linkTitle.trim() || !linkEmail.trim() || !Number.isFinite(amountNum) || amountNum <= 0) {
      onShowToast('Enter a valid title, customer email, and dollar amount.', 'warning');
      return;
    }
    setCreatingLink(true);
    const { data, source } = await createEnterprisePaymentLink(workspace.id, {
      title: linkTitle.trim(),
      customerEmail: linkEmail.trim(),
      amountCents: Math.round(amountNum * 100),
    });
    setPayments((prev) =>
      prev ? { ...prev, paymentLinks: [data, ...prev.paymentLinks] } : prev
    );
    setLinkTitle('');
    setLinkEmail('');
    setCreatingLink(false);
    onShowToast(`Payment link created (${source}).`, 'success');
  }

  async function handleCopyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      onShowToast('Payment link copied to clipboard.', 'success');
    } catch {
      onShowToast(`Link ready: ${url}`, 'info');
    }
  }

  async function handleReconcileInvoice(invoiceId: string) {
    const { source } = await reconcileEnterpriseInvoice(workspace.id, invoiceId);
    setPayments((prev) => {
      if (!prev) return prev;
      const target = (prev.invoices ?? []).find((inv) => inv.id === invoiceId);
      const delta = target && target.status === 'Pending' ? target.amountCents : 0;
      return {
        ...prev,
        totalReconciledCents: prev.totalReconciledCents + delta,
        pendingCents: Math.max(0, prev.pendingCents - delta),
        invoices: (prev.invoices ?? []).map((inv) =>
          inv.id === invoiceId ? { ...inv, status: 'Paid' } : inv
        ),
      };
    });
    onShowToast(`Reconciled invoice ${invoiceId} (${source}).`, 'success');
  }

  async function handleSyncSheets() {
    setSyncingSheets(true);
    const { data, source } = await syncEnterpriseSheets(workspace.id);
    setSheetsAudit(data);
    setSyncingSheets(false);
    onShowToast(
      `Google Sheets synced: ${data.rowsChecked} rows checked, ${data.discrepancyCount} discrepancies (${source}).`,
      'success'
    );
  }

  async function handleRestock(itemId: string) {
    const { source } = await restockInventoryItem(workspace.id, itemId, 10);
    setErp((prev) =>
      prev
        ? {
            ...prev,
            inventory: (prev.inventory ?? []).map((item) =>
              item.id === itemId ? { ...item, stockQty: item.stockQty + 10 } : item
            ),
          }
        : prev
    );
    onShowToast(`Restocked +10 units (${source}).`, 'success');
  }

  async function handleSaveBrandContext(e: FormEvent) {
    e.preventDefault();
    if (!brandCtx) return;
    setSyncingBrand(true);
    const { data, source } = await updateEnterpriseBrandContext(workspace.id, {
      voiceName: brandCtx.voiceName,
      tone: brandCtx.tone,
      greetingStyle: brandCtx.greetingStyle,
      forbiddenPhrases: brandCtx.forbiddenPhrases,
      structuredContextJson: brandCtx.structuredContextJson,
    });
    setBrandCtx(data);
    setSyncingBrand(false);
    onShowToast(
      `Brand voice & context synced to Claude, Codex, and Antigravity (${source}).`,
      'success'
    );
  }

  async function handleGenerateAuditReport() {
    setGeneratingAudit(true);
    const { data, source } = await generateEnterpriseAuditReport(workspace.id);
    setSquad((prev) => (prev ? { ...prev, latestAuditReport: data } : prev));
    setGeneratingAudit(false);
    onShowToast(`Automated Voice Squad audit report generated (${source}).`, 'success');
  }

  const minutesUsed = squad?.minutesUsed ?? 0;
  const minutesLimit = Math.max(1, squad?.minutesLimit ?? 5000);
  const minutesPct = squad ? Math.min(100, Math.round((minutesUsed / minutesLimit) * 100)) : 0;

  const monthlyFinancials = erp?.monthlyFinancials;
  const paymentInsights = payments?.insights;
  const paymentLinks = Array.isArray(payments?.paymentLinks) ? payments.paymentLinks : [];
  const invoices = Array.isArray(payments?.invoices) ? payments.invoices : [];
  const sheetRows = Array.isArray(sheetsAudit?.rows) ? sheetsAudit.rows : [];
  const inventoryItems = Array.isArray(erp?.inventory) ? erp.inventory : [];
  const staffCommissions = Array.isArray(erp?.staffCommissions) ? erp.staffCommissions : [];
  const syncedTargets = Array.isArray(brandCtx?.syncedTargets) ? brandCtx.syncedTargets : [];
  const squadMembers = Array.isArray(squad?.members) ? squad.members : [];

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Business Owner & Enterprise Suite"
        badge={
          <Badge variant="outline" className="font-mono text-[10px]">
            /api/enterprise/*
          </Badge>
        }
        description={`Unified payments, revenue collection insights, Google Sheets reconciliation, ERP & inventory, AI context sync (Claude / Codex / Antigravity), and Voice Squad for ${workspace.name}.`}
        actions={
          <BoardPillAction
            variant="secondary"
            size="sm"
            leadingIcon={RefreshCw}
            disabled={loadingSuite}
            onClick={() => void loadSuiteData()}
          >
            {loadingSuite ? 'Refreshing...' : 'Refresh Suite'}
          </BoardPillAction>
        }
      />

      {loadError && (
        <BoardInnerCard className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 bg-destructive/5 p-4 text-xs">
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={() => void loadSuiteData()}>
            Retry
          </Button>
        </BoardInnerCard>
      )}

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Reconciled Revenue</span>
            <DollarSign className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            {payments ? formatCents(payments.totalReconciledCents) : '—'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            Pending: {payments ? formatCents(payments.pendingCents) : '—'}
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Sheets Discrepancies</span>
            <FileSpreadsheet className="size-4 text-brand" />
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            {sheetsAudit ? (sheetsAudit.discrepancyCount ?? 0) : '—'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            {sheetsAudit ? `${sheetsAudit.rowsChecked ?? 0} rows audited` : 'Loading...'}
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Monthly Net Profit</span>
            <TrendingUp className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            {monthlyFinancials ? formatCents(monthlyFinancials.netProfitCents) : '—'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            {monthlyFinancials ? `${monthlyFinancials.month} · ${(monthlyFinancials.marginPct ?? 0).toFixed(1)}% margin` : 'Loading...'}
          </div>
        </BoardInnerCard>

        <BoardInnerCard className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Voice Minutes Used</span>
            <Bot className="size-4 text-brand" />
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-foreground">
            {squad ? `${minutesUsed.toLocaleString()} / ${minutesLimit.toLocaleString()}` : '—'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            {squad ? `${squad.activeCalls ?? 0} active calls · ${minutesPct}% quota` : 'Loading...'}
          </div>
        </BoardInnerCard>
      </div>

      {/* Revenue Collection & Enterprise Business Insights */}
      <BoardTrayCard
        title="Revenue Collection & Enterprise Business Insights"
        description="MRR run-rate, invoice collection efficiency, net margin, overdue queue, and payout breakdown"
        icon={Percent}
        iconTone="success"
        bodyVariant="tray"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <BoardInnerCard className="p-3.5 text-xs">
            <div className="text-muted-foreground">Monthly Recurring (MRR)</div>
            <div className="mt-1 font-mono text-lg font-bold text-foreground tabular-nums">
              {paymentInsights ? formatCents(paymentInsights.mrrCents) : '—'}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-emerald-600">
              Active tenant collection
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3.5 text-xs">
            <div className="text-muted-foreground">Collection Rate</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-600 tabular-nums">
              {paymentInsights ? `${(paymentInsights.collectionRatePct ?? 0).toFixed(1)}%` : '—'}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              Paid vs. invoiced ratio
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3.5 text-xs">
            <div className="text-muted-foreground">Net Margin</div>
            <div className="mt-1 font-mono text-lg font-bold text-brand tabular-nums">
              {monthlyFinancials
                ? `${(monthlyFinancials.marginPct ?? paymentInsights?.netMarginPct ?? 0).toFixed(1)}%`
                : '—'}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              After COGS, payroll &amp; voice
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3.5 text-xs">
            <div className="text-muted-foreground">Overdue / Pending Invoices</div>
            <div className="mt-1 font-mono text-lg font-bold text-amber-600 tabular-nums">
              {paymentInsights ? paymentInsights.overdueInvoicesCount : '—'}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {payments ? `${formatCents(payments.pendingCents)} awaiting payout` : 'Loading...'}
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3.5 text-xs">
            <div className="text-muted-foreground">Net Owner Payout</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-600 tabular-nums">
              {paymentInsights ? formatCents(paymentInsights.netPayoutCents) : '—'}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              Fees:{' '}
              {paymentInsights
                ? formatCents((paymentInsights.platformFeeCents ?? 0) + (paymentInsights.stripeFeeCents ?? 0))
                : '—'}
            </div>
          </BoardInnerCard>
        </div>
      </BoardTrayCard>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="payments" className="gap-1.5 text-xs">
            <CreditCard className="size-3.5" />
            Payment Receiving
          </TabsTrigger>
          <TabsTrigger value="sheets" className="gap-1.5 text-xs">
            <FileSpreadsheet className="size-3.5" />
            Sheets Checking
          </TabsTrigger>
          <TabsTrigger value="erp" className="gap-1.5 text-xs">
            <Package className="size-3.5" />
            ERP &amp; Inventory
          </TabsTrigger>
          <TabsTrigger value="brand-voice" className="gap-1.5 text-xs">
            <Volume2 className="size-3.5" />
            Brand Voices &amp; AI Context
          </TabsTrigger>
          <TabsTrigger value="voice-squad" className="gap-1.5 text-xs">
            <Layers className="size-3.5" />
            Voice Squad &amp; Minutes
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Payment Receiving */}
        <TabsContent value="payments" className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <BoardTrayCard
            title="Create Customer Payment Link"
            description="Generate instant Stripe / OmniVoice Pay checkout links for deposits & packages"
            icon={CreditCard}
            iconTone="success"
            bodyVariant="tray"
            className="lg:col-span-5"
          >
            <BoardInnerCard className="p-4">
              <form onSubmit={handleCreatePaymentLink} className="text-xs">
                <FieldGroup className="gap-3">
                  <Field>
                    <FieldLabel htmlFor="ent-link-title">Service / Memo</FieldLabel>
                    <Input
                      id="ent-link-title"
                      required
                      value={linkTitle}
                      onChange={(e) => setLinkTitle(e.target.value)}
                      placeholder="Balayage Deposit"
                    />
                  </Field>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="ent-link-email">Customer Email</FieldLabel>
                      <Input
                        id="ent-link-email"
                        type="email"
                        required
                        value={linkEmail}
                        onChange={(e) => setLinkEmail(e.target.value)}
                        placeholder="client@example.com"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ent-link-amt">Amount (USD)</FieldLabel>
                      <Input
                        id="ent-link-amt"
                        type="number"
                        min={1}
                        required
                        value={linkAmountDollars}
                        onChange={(e) => setLinkAmountDollars(e.target.value)}
                      />
                    </Field>
                  </div>
                  <BoardPillAction
                    type="submit"
                    variant="primary"
                    size="sm"
                    leadingIcon={Sparkles}
                    disabled={creatingLink}
                  >
                    {creatingLink ? 'Creating...' : 'Create Payment Link'}
                  </BoardPillAction>
                </FieldGroup>
              </form>
            </BoardInnerCard>

            <div className="mt-3 flex flex-col gap-2">
              {paymentLinks.map((link) => (
                <BoardInnerCard
                  key={link.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-semibold text-foreground">
                      <span className="truncate">{link.title}</span>
                      <Badge
                        variant={link.status === 'Paid' ? 'success' : 'secondary'}
                        className="font-mono text-[10px]"
                      >
                        {link.status}
                      </Badge>
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                      {formatCents(link.amountCents)} · {link.customerEmail}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => handleCopyUrl(link.url)}
                  >
                    <Copy className="mr-1 size-3" />
                    Copy
                  </Button>
                </BoardInnerCard>
              ))}
            </div>
          </BoardTrayCard>

          <BoardTrayCard
            title="Invoices & Revenue Reconciliation"
            description="Track paid and pending invoices across Stripe, OmniVoice Pay, and POS"
            icon={DollarSign}
            iconTone="info"
            bodyVariant="tray"
            className="lg:col-span-7"
          >
            <div className="flex flex-col gap-2">
              {invoices.map((inv) => (
                <BoardInnerCard
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {inv.id}
                      </Badge>
                      <span className="font-semibold text-foreground">{inv.customerName}</span>
                      <span className="text-muted-foreground">· {inv.service}</span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                      {formatCents(inv.amountCents)} · {inv.channel} · Due {inv.dueDate}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={inv.status === 'Paid' ? 'success' : 'warning'}
                      className="font-mono text-[10px]"
                    >
                      {inv.status}
                    </Badge>
                    {inv.status === 'Pending' && (
                      <BoardPillAction
                        variant="primary"
                        size="xs"
                        leadingIcon={CheckCircle2}
                        onClick={() => handleReconcileInvoice(inv.id)}
                      >
                        Reconcile
                      </BoardPillAction>
                    )}
                  </div>
                </BoardInnerCard>
              ))}
            </div>
          </BoardTrayCard>
        </TabsContent>

        {/* TAB 2: Sheets Checking */}
        <TabsContent value="sheets" className="mt-4">
          <BoardTrayCard
            title="Google Sheets Revenue & Row Checker"
            description={
              sheetsAudit
                ? `${sheetsAudit.sheetTitle} · Last synced ${sheetsAudit.lastSyncedAt}`
                : 'Loading spreadsheet audit...'
            }
            icon={FileSpreadsheet}
            iconTone="info"
            bodyVariant="tray"
            action={
              <BoardPillAction
                variant="primary"
                size="xs"
                leadingIcon={RefreshCw}
                disabled={syncingSheets}
                onClick={handleSyncSheets}
              >
                {syncingSheets ? 'Syncing...' : 'Sync Google Sheets'}
              </BoardPillAction>
            }
          >
            {sheetsAudit && (
              <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">Rows Checked</div>
                  <div className="mt-0.5 font-mono text-base font-bold">
                    {sheetsAudit.rowsChecked}
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">Sheet Reported</div>
                  <div className="mt-0.5 font-mono text-base font-bold">
                    {formatCents(sheetsAudit.reportedRevenueCents)}
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">DB Matched</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-emerald-600">
                    {formatCents(sheetsAudit.matchedRevenueCents)}
                  </div>
                </BoardInnerCard>
              </div>
            )}

            <div className="flex flex-col gap-2">
              {sheetRows.map((row) => (
                <BoardInnerCard
                  key={row.rowNumber}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Row #{row.rowNumber}
                      </Badge>
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {row.bookingToken}
                      </Badge>
                      <span className="font-semibold text-foreground">{row.customerName}</span>
                    </div>
                    <div className="mt-1 text-muted-foreground">{row.note}</div>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px]">
                    <span>Sheet: {formatCents(row.sheetAmountCents)}</span>
                    <span>DB: {formatCents(row.dbAmountCents)}</span>
                    <Badge
                      variant={row.status === 'Matched' ? 'success' : 'destructive'}
                      className="text-[10px]"
                    >
                      {row.status}
                    </Badge>
                  </div>
                </BoardInnerCard>
              ))}
            </div>
          </BoardTrayCard>
        </TabsContent>

        {/* TAB 3: ERP & Inventory */}
        <TabsContent value="erp" className="mt-4 flex flex-col gap-5">
          {monthlyFinancials && (
            <BoardTrayCard
              title={`Monthly Profit vs. Cost (${monthlyFinancials.month})`}
              description="Automated P&L rollup across service revenue, inventory COGS, commissions, and voice/telephony usage"
              icon={TrendingUp}
              iconTone="success"
              bodyVariant="tray"
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">Gross Revenue</div>
                  <div className="mt-1 font-mono text-base font-bold">
                    {formatCents(monthlyFinancials.revenueCents)}
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">Supplies COGS</div>
                  <div className="mt-1 font-mono text-base font-bold text-amber-600">
                    -{formatCents(monthlyFinancials.cogsCents)}
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">Staff Payroll</div>
                  <div className="mt-1 font-mono text-base font-bold text-amber-600">
                    -{formatCents(monthlyFinancials.payrollCents)}
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">Voice &amp; Telephony</div>
                  <div className="mt-1 font-mono text-base font-bold text-amber-600">
                    -{formatCents(monthlyFinancials.voiceCostCents)}
                  </div>
                </BoardInnerCard>
                <BoardInnerCard className="p-3 text-xs">
                  <div className="text-muted-foreground">Net Profit</div>
                  <div className="mt-1 font-mono text-base font-bold text-emerald-600">
                    {formatCents(monthlyFinancials.netProfitCents)}
                  </div>
                </BoardInnerCard>
              </div>
            </BoardTrayCard>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <BoardTrayCard
              title="Inventory &amp; Stock Levels"
              description="Monitor workspace inventory and trigger one-click vendor restocks"
              icon={Package}
              iconTone="warning"
              bodyVariant="tray"
              className="lg:col-span-6"
            >
              <div className="flex flex-col gap-2">
                {inventoryItems.map((item) => {
                  const low = item.stockQty <= item.reorderThreshold;
                  return (
                    <BoardInnerCard
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {item.sku}
                          </Badge>
                          <span className="font-semibold text-foreground">{item.name}</span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                          {item.category} · Unit Cost {formatCents(item.unitCostCents)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={low ? 'destructive' : 'success'}
                          className="font-mono text-[10px]"
                        >
                          {item.stockQty} left {low ? '(Low)' : ''}
                        </Badge>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => handleRestock(item.id)}
                        >
                          +10 Restock
                        </Button>
                      </div>
                    </BoardInnerCard>
                  );
                })}
              </div>
            </BoardTrayCard>

            <BoardTrayCard
              title="Staff Commissions"
              description="Calculated per-team-member commission payouts from completed bookings"
              icon={Users}
              iconTone="purple"
              bodyVariant="tray"
              className="lg:col-span-6"
            >
              <div className="flex flex-col gap-2">
                {staffCommissions.map((st) => (
                  <BoardInnerCard
                    key={st.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-foreground">
                        {st.stylistName}{' '}
                        <span className="font-normal text-muted-foreground">· {st.role}</span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                        {st.bookingsCount} bookings · Gross {formatCents(st.grossRevenueCents)} ·{' '}
                        {st.commissionRatePct}% rate
                      </div>
                    </div>
                    <Badge variant="secondary" className="font-mono text-xs font-bold">
                      Payout: {formatCents(st.payoutCents)}
                    </Badge>
                  </BoardInnerCard>
                ))}
              </div>
            </BoardTrayCard>
          </div>
        </TabsContent>

        {/* TAB 4: Custom Brand Voices & AI Context Feed */}
        <TabsContent value="brand-voice" className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <BoardTrayCard
            title="Custom Brand Voice & Structured Context"
            description="Configure receptionist tone and sync business context across Claude, Codex, and Antigravity"
            icon={Volume2}
            iconTone="purple"
            bodyVariant="tray"
            className="lg:col-span-7"
          >
            {brandCtx && (
              <BoardInnerCard className="p-4">
                <form onSubmit={handleSaveBrandContext} className="text-xs">
                  <FieldGroup className="gap-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="ent-voice-name">Voice Profile</FieldLabel>
                        <Input
                          id="ent-voice-name"
                          value={brandCtx.voiceName}
                          onChange={(e) =>
                            setBrandCtx((prev) =>
                              prev ? { ...prev, voiceName: e.target.value } : prev
                            )
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel>Brand Tone</FieldLabel>
                        <Select
                          value={brandCtx.tone}
                          onValueChange={(v) => {
                            if (v) {
                              setBrandCtx((prev) =>
                                prev
                                  ? { ...prev, tone: v as EnterpriseBrandContext['tone'] }
                                  : prev
                              );
                            }
                          }}
                        >
                          <SelectTrigger className="w-full text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {VOICE_TONES.map((t) => (
                                <SelectItem key={t} value={t}>
                                  {t}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>
                    <Field>
                      <FieldLabel htmlFor="ent-greeting">Greeting Style</FieldLabel>
                      <Input
                        id="ent-greeting"
                        value={brandCtx.greetingStyle}
                        onChange={(e) =>
                          setBrandCtx((prev) =>
                            prev ? { ...prev, greetingStyle: e.target.value } : prev
                          )
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ent-ctx-json">
                        Structured AI Context Feed (JSON)
                      </FieldLabel>
                      <Textarea
                        id="ent-ctx-json"
                        rows={6}
                        className="font-mono text-[11px]"
                        value={brandCtx.structuredContextJson}
                        onChange={(e) =>
                          setBrandCtx((prev) =>
                            prev ? { ...prev, structuredContextJson: e.target.value } : prev
                          )
                        }
                      />
                    </Field>
                    <BoardPillAction
                      type="submit"
                      variant="primary"
                      size="sm"
                      leadingIcon={RefreshCw}
                      disabled={syncingBrand}
                    >
                      {syncingBrand
                        ? 'Syncing...'
                        : 'Save & Sync to Claude, Codex & Antigravity'}
                    </BoardPillAction>
                  </FieldGroup>
                </form>
              </BoardInnerCard>
            )}
          </BoardTrayCard>

          <BoardTrayCard
            title="AI Platform Sync Status"
            description="Live context parity across engineering & concierge agents"
            icon={ShieldCheck}
            iconTone="success"
            bodyVariant="tray"
            className="lg:col-span-5"
          >
            <div className="flex flex-col gap-2.5">
              {syncedTargets.map((target) => (
                <BoardInnerCard
                  key={target.target}
                  className="flex items-center justify-between gap-3 p-4 text-xs"
                >
                  <div>
                    <div className="font-semibold text-foreground">{target.target}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      {target.lastSyncedAt} · {target.checksum}
                    </div>
                  </div>
                  <Badge variant="success" className="font-mono text-[10px]">
                    {target.status}
                  </Badge>
                </BoardInnerCard>
              ))}
            </div>
          </BoardTrayCard>
        </TabsContent>

        {/* TAB 5: Voice Call Squad & Minute Tracker */}
        <TabsContent value="voice-squad" className="mt-4 flex flex-col gap-5">
          {squad && (
            <>
              <BoardTrayCard
                title={squad.squadName}
                description="Call-minute usage meter, active squad agents, and one-click automated audit report"
                icon={Layers}
                iconTone="info"
                bodyVariant="tray"
                action={
                  <BoardPillAction
                    variant="primary"
                    size="xs"
                    leadingIcon={Sparkles}
                    disabled={generatingAudit}
                    onClick={handleGenerateAuditReport}
                  >
                    {generatingAudit ? 'Generating...' : 'Generate Audit Report'}
                  </BoardPillAction>
                }
              >
                <BoardInnerCard className="mb-3 p-4 text-xs">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-semibold text-foreground">
                      Monthly Voice Minute Tracker
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {minutesUsed.toLocaleString()} / {minutesLimit.toLocaleString()}{' '}
                      mins ({minutesPct}%)
                    </span>
                  </div>
                  <Progress value={minutesPct} className="h-2.5" />
                </BoardInnerCard>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {squadMembers.map((m) => (
                    <BoardInnerCard key={m.id} className="flex flex-col gap-2 p-4 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{m.name}</span>
                        <Badge
                          variant={m.status === 'Online' ? 'success' : 'secondary'}
                          className="font-mono text-[10px]"
                        >
                          {m.status}
                        </Badge>
                      </div>
                      <div className="text-muted-foreground">{m.role}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {m.model}
                      </div>
                      <div className="mt-auto flex items-center justify-between border-t pt-2 font-mono text-[11px]">
                        <span>{m.callsHandledToday} calls today</span>
                        <span>{m.avgLatencyMs}ms</span>
                      </div>
                    </BoardInnerCard>
                  ))}
                </div>
              </BoardTrayCard>

              {squad.latestAuditReport && (
                <BoardTrayCard
                  title={`Automated Squad Audit Report (${squad.latestAuditReport.generatedAt})`}
                  description={`AI Resolution: ${squad.latestAuditReport.resolutionRatePct}% · Avg Handle Time: ${squad.latestAuditReport.avgHandleTimeSec}s`}
                  icon={CheckCircle2}
                  iconTone="success"
                  bodyVariant="tray"
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <BoardInnerCard className="p-4 text-xs">
                      <div className="mb-2 font-semibold text-foreground">Top Call Intents</div>
                      <ul className="flex flex-col gap-1.5 text-muted-foreground">
                        {(squad.latestAuditReport.topIntents ?? []).length > 0 ? (
                          (squad.latestAuditReport.topIntents ?? []).map((intent) => (
                            <li key={intent}>• {intent}</li>
                          ))
                        ) : (
                          <li className="italic">No call intents recorded yet.</li>
                        )}
                      </ul>
                    </BoardInnerCard>
                    <BoardInnerCard className="p-4 text-xs">
                      <div className="mb-2 font-semibold text-foreground">
                        Recommended Owner Actions
                      </div>
                      <ul className="flex flex-col gap-1.5 text-muted-foreground">
                        {(squad.latestAuditReport.recommendations ?? []).length > 0 ? (
                          (squad.latestAuditReport.recommendations ?? []).map((rec) => (
                            <li key={rec}>• {rec}</li>
                          ))
                        ) : (
                          <li className="italic">No recommendations yet.</li>
                        )}
                      </ul>
                    </BoardInnerCard>
                  </div>
                </BoardTrayCard>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
