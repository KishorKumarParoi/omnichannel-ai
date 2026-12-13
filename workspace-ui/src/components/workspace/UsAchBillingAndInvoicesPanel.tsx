import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Landmark,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import { WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardPillAction, BoardTrayCard } from './BoardSurface';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface AchConfig {
  tenant_id: string;
  account_holder_name: string;
  bank_name: string;
  routing_number: string;
  account_number_last4: string;
  account_number_masked: string;
  account_type: string;
  swift_bic: string;
  memo_prefix: string;
  billing_email: string;
  company_name: string;
  auto_invoice_enabled: boolean;
  configured: boolean;
  updated_at: string;
}

interface BillingInvoiceRecord {
  id: string;
  invoice_number: string;
  customer_name: string;
  customer_email: string;
  plan_tier: string;
  checkout_type: string;
  payment_method: string;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  currency: string;
  promo_code: string;
  status: string;
  ach_reference_memo: string;
  payment_ref: string;
  issued_at: string;
  paid_at: string;
  due_at: string;
  html_url: string;
}

interface UsAchBillingAndInvoicesPanelProps {
  workspace: WorkspaceTenant;
  onShowToast: (msg: string, type?: ToastType) => void;
  onTierUnlocked?: (tier: string) => void;
}

function fmtUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function UsAchBillingAndInvoicesPanel({
  workspace,
  onShowToast,
  onTierUnlocked,
}: UsAchBillingAndInvoicesPanelProps) {
  const [loading, setLoading] = useState(true);
  const [savingAch, setSavingAch] = useState(false);
  const [creatingInv, setCreatingInv] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const [achConfig, setAchConfig] = useState<AchConfig | null>(null);
  const [invoices, setInvoices] = useState<BillingInvoiceRecord[]>([]);

  // ACH config form state
  const [holderName, setHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [routingNumber, setRoutingNumber] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountType, setAccountType] = useState('checking');
  const [memoPrefix, setMemoPrefix] = useState('OV-INV');
  const [billingEmail, setBillingEmail] = useState('billing@omnivoice.chat');
  const [companyName, setCompanyName] = useState('OmniVoice AI');

  // Generate ACH invoice form state
  const [invTier, setInvTier] = useState<'standard' | 'advanced' | 'premium'>('standard');
  const [invCustomerName, setInvCustomerName] = useState(workspace.name || '');
  const [invCustomerEmail, setInvCustomerEmail] = useState('');
  const [invPromoCode, setInvPromoCode] = useState('');

  const loadBillingAchAndInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/platform/billing/invoices?tenant_id=${encodeURIComponent(workspace.id)}`, {
        headers: getWorkspaceAuthHeaders(workspace.id, false),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const cfg = (data.ach_config || null) as AchConfig | null;
        setAchConfig(cfg);
        setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
        if (cfg) {
          setHolderName(cfg.account_holder_name || '');
          setBankName(cfg.bank_name || '');
          setRoutingNumber(cfg.routing_number || '');
          setAccountType(cfg.account_type || 'checking');
          setMemoPrefix(cfg.memo_prefix || 'OV-INV');
          setBillingEmail(cfg.billing_email || 'billing@omnivoice.chat');
          setCompanyName(cfg.company_name || 'OmniVoice AI');
        }
      }
    } catch {
      // Non-fatal on offline preview
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    loadBillingAchAndInvoices();
  }, [loadBillingAchAndInvoices]);

  const handleSaveAchConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAch(true);
    try {
      const res = await fetch('/api/platform/billing/ach-config', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          account_holder_name: holderName,
          bank_name: bankName,
          routing_number: routingNumber,
          account_number: accountNumber,
          account_type: accountType,
          memo_prefix: memoPrefix,
          billing_email: billingEmail,
          company_name: companyName,
          auto_invoice_enabled: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : 'Failed to save US ACH details');
      }
      setAchConfig(data.ach_config);
      setAccountNumber('');
      onShowToast('US ACH receiving bank details saved — all new invoices now include your ACH routing instructions!', 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not save US ACH config', 'warning');
    } finally {
      setSavingAch(false);
    }
  };

  const handleCreateAchInvoice = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingInv(true);
    try {
      const res = await fetch('/api/platform/billing/ach/checkout', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          plan_tier: invTier,
          checkout_type: 'subscription',
          customer_name: invCustomerName,
          customer_email: invCustomerEmail,
          promo_code: invPromoCode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : 'Could not generate ACH invoice');
      }
      if (data.invoice) {
        setInvoices((prev) => [data.invoice, ...prev]);
        onShowToast(
          `Invoice ${data.invoice.invoice_number} generated (${fmtUsd(data.invoice.total_cents)}) with ACH ref ${data.invoice.ach_reference_memo}`,
          'success'
        );
      }
      setInvPromoCode('');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to generate invoice', 'warning');
    } finally {
      setCreatingInv(false);
    }
  };

  const handleMarkPaid = async (inv: BillingInvoiceRecord) => {
    setMarkingId(inv.id);
    try {
      const res = await fetch(`/api/platform/billing/invoices/${encodeURIComponent(inv.id)}/mark-paid`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({ tenant_id: workspace.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : 'Failed to mark invoice paid');
      }
      setInvoices((prev) => prev.map((item) => (item.id === inv.id ? data.invoice : item)));
      onShowToast(`Invoice ${inv.invoice_number} marked PAID and ${inv.plan_tier.toUpperCase()} tier unlocked!`, 'success');
      onTierUnlocked?.(inv.plan_tier);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not settle invoice', 'warning');
    } finally {
      setMarkingId(null);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onShowToast(`${label} copied!`, 'success');
    } catch {
      onShowToast(`Copy failed — select ${label} manually.`, 'info');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* US ACH Receiving Account Setup */}
        <BoardTrayCard
          title="US ACH Bank Receiving Account"
          description="Receive SaaS payments directly into your US ACH account (Payoneer, Wise, Mercury, or US Bank) with auto-invoices"
          icon={Landmark}
          iconTone="success"
          action={
            <Badge variant={achConfig?.configured ? 'success' : 'warning'} className="font-mono text-[10px]">
              {achConfig?.configured ? `ACH Ready (${achConfig.account_number_masked})` : 'Setup Required'}
            </Badge>
          }
        >
          <BoardInnerCard>
            <form onSubmit={handleSaveAchConfig} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="ach-holder">Account Holder Name</FieldLabel>
                  <Input
                    id="ach-holder"
                    required
                    placeholder="Kishor Kumar Paroi"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ach-bank">US Bank Name</FieldLabel>
                  <Input
                    id="ach-bank"
                    required
                    placeholder="First Century Bank / Community Federal"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="ach-routing">ABA Routing # (9 digits)</FieldLabel>
                  <Input
                    id="ach-routing"
                    required
                    maxLength={9}
                    placeholder="026073150"
                    value={routingNumber}
                    onChange={(e) => setRoutingNumber(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ach-account">
                    Account # {achConfig?.account_number_masked ? `(${achConfig.account_number_masked})` : ''}
                  </FieldLabel>
                  <Input
                    id="ach-account"
                    required={!achConfig?.account_number_last4}
                    placeholder={achConfig?.account_number_masked || 'Enter account number'}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 17))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ach-type">Account Type</FieldLabel>
                  <Select value={accountType} onValueChange={(v) => setAccountType(v || 'checking')}>
                    <SelectTrigger id="ach-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="checking">Checking</SelectItem>
                        <SelectItem value="savings">Savings</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="ach-company">Invoice Company Name</FieldLabel>
                  <Input
                    id="ach-company"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ach-email">Billing Email</FieldLabel>
                  <Input
                    id="ach-email"
                    type="email"
                    value={billingEmail}
                    onChange={(e) => setBillingEmail(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ach-prefix">Invoice Memo Prefix</FieldLabel>
                  <Input
                    id="ach-prefix"
                    value={memoPrefix}
                    onChange={(e) => setMemoPrefix(e.target.value)}
                  />
                </Field>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-muted-foreground">
                  Account number is masked after save; routing details appear on every PDF invoice.
                </span>
                <BoardPillAction type="submit" variant="primary" size="sm" disabled={savingAch}>
                  {savingAch ? 'Saving...' : 'Save US ACH Account'}
                </BoardPillAction>
              </div>
            </form>
          </BoardInnerCard>
        </BoardTrayCard>

        {/* Generate US ACH Payment & Automatic Invoice */}
        <BoardTrayCard
          title="Generate ACH Payment & Auto-Invoice"
          description="Create an instant numbered invoice with coupon support and printable PDF receipt"
          icon={Building2}
          iconTone="info"
        >
          <BoardInnerCard>
            <form onSubmit={handleCreateAchInvoice} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="inv-tier">Subscription Plan Tier</FieldLabel>
                  <Select
                    value={invTier}
                    onValueChange={(v) => setInvTier(v as 'standard' | 'advanced' | 'premium')}
                  >
                    <SelectTrigger id="inv-tier" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="standard">Basic / Standard — $24/mo (200 min)</SelectItem>
                        <SelectItem value="advanced">Plus / Advanced — $66/mo (600 min)</SelectItem>
                        <SelectItem value="premium">Premium — $166/mo (1,500 min)</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="inv-coupon">Discount Coupon (Optional)</FieldLabel>
                  <Input
                    id="inv-coupon"
                    placeholder="e.g. LAUNCH20"
                    value={invPromoCode}
                    onChange={(e) => setInvPromoCode(e.target.value.toUpperCase())}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="inv-cust-name">Billed To (Name / Company)</FieldLabel>
                  <Input
                    id="inv-cust-name"
                    placeholder="Customer or Business Name"
                    value={invCustomerName}
                    onChange={(e) => setInvCustomerName(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="inv-cust-email">Customer Email</FieldLabel>
                  <Input
                    id="inv-cust-email"
                    type="email"
                    placeholder="client@company.com"
                    value={invCustomerEmail}
                    onChange={(e) => setInvCustomerEmail(e.target.value)}
                  />
                </Field>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-muted-foreground">
                  Auto-generates print-to-PDF HTML invoice + unique US ACH transfer memo.
                </span>
                <Button type="submit" size="sm" disabled={creatingInv} className="gap-1.5">
                  {creatingInv ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Generate Invoice
                </Button>
              </div>
            </form>
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* Live Automatic Invoices List */}
      <BoardTrayCard
        title="Automatic Invoices & US ACH Receipts"
        description="Every subscription checkout, ACH transfer, and crypto payment automatically generates a printable PDF invoice"
        icon={FileText}
        iconTone="info"
        action={
          <Button size="sm" variant="outline" onClick={loadBillingAchAndInvoices} disabled={loading} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      >
        <BoardInnerCard>
          {invoices.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              No automatic invoices generated yet. Click <strong>Generate Invoice</strong> above or complete any checkout to create one.
            </p>
          ) : (
            <div className="space-y-2.5">
              {invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 p-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold">{inv.invoice_number}</span>
                      <Badge
                        variant={inv.status === 'paid' ? 'success' : 'warning'}
                        className="font-mono text-[10px]"
                      >
                        {inv.status.replace('_', ' ').toUpperCase()}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] uppercase">
                        {inv.plan_tier}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {inv.payment_method.replace('_', ' ').toUpperCase()}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>{inv.customer_name || 'Workspace Owner'}</span>
                      <span>Issued {inv.issued_at.slice(0, 10)}</span>
                      {inv.ach_reference_memo && (
                        <button
                          type="button"
                          onClick={() => handleCopy(inv.ach_reference_memo, 'ACH Memo')}
                          className="inline-flex items-center gap-1 font-mono text-foreground hover:underline"
                        >
                          Memo: {inv.ach_reference_memo}
                          <Copy className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <div className="font-mono text-sm font-bold tabular-nums">{fmtUsd(inv.total_cents)}</div>
                      {inv.discount_cents > 0 && (
                        <div className="text-[11px] text-emerald-600">
                          Saved {fmtUsd(inv.discount_cents)} ({inv.promo_code})
                        </div>
                      )}
                    </div>

                    {inv.status !== 'paid' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={markingId === inv.id}
                        onClick={() => handleMarkPaid(inv)}
                        className="h-8 gap-1 text-xs"
                      >
                        {markingId === inv.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                        Mark Paid
                      </Button>
                    )}

                    <a
                      href={inv.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-accent"
                    >
                      PDF / Print
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </BoardInnerCard>
      </BoardTrayCard>
    </div>
  );
}
