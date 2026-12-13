import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Coins,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  ShieldCheck,
  Star,
  Wallet,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getWorkspaceAuthHeaders, type PlanTier } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceTenant } from '../../types/workspace';

interface StripeElementsInstance {
  create: (
    type: string,
    opts?: Record<string, unknown>
  ) => {
    mount: (domTarget: HTMLElement | string) => void;
    destroy?: () => void;
  };
}

interface StripeClientInstance {
  elements: (opts: { clientSecret: string; appearance?: Record<string, unknown> }) => StripeElementsInstance;
  confirmSetup: (opts: {
    elements: StripeElementsInstance;
    redirect: 'if_required';
  }) => Promise<{
    error?: { message?: string };
    setupIntent?: {
      id: string;
      status: string;
      payment_method?: string | { id?: string };
    };
  }>;
}

declare global {
  interface Window {
    Stripe?: (publishableKey: string) => StripeClientInstance;
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
    solana?: {
      isPhantom?: boolean;
      connect: () => Promise<{ publicKey: { toString: () => string } }>;
    };
  }
}

type PaymentRailMode = 'card_trial' | 'crypto';
type CryptoRailKey = 'metamask' | 'phantom' | 'binance_pay' | 'redotpay';

interface CryptoOrderState {
  order_id: string;
  reference_code: string;
  amount_usd: number;
  amount_cents: number;
  rail: CryptoRailKey;
  network: string;
  network_name: string;
  chain_id_hex: string;
  token_symbol: string;
  token_contract: string;
  token_decimals: number;
  recipient: string;
}

function encodeErc20TransferData(recipient: string, amountUsd: number, decimals: number): string {
  const cleanAddr = recipient.replace(/^0x/i, '').toLowerCase().padStart(64, '0');
  const scale = BigInt(10) ** BigInt(decimals);
  const rawUnits = BigInt(Math.round(amountUsd * 100)) * (scale / BigInt(100));
  const amountHex = rawUnits.toString(16).padStart(64, '0');
  return `0xa9059cbb${cleanAddr}${amountHex}`;
}

const CRYPTO_NETWORK_OPTIONS: Record<CryptoRailKey, Array<{ network: string; token: string; label: string }>> = {
  metamask: [
    { network: 'polygon', token: 'USDT', label: 'Polygon USDT (~$0.01 gas · 0% fee)' },
    { network: 'polygon', token: 'USDC', label: 'Polygon USDC (~$0.01 gas · 0% fee)' },
    { network: 'base', token: 'USDC', label: 'Base USDC (~$0.01 gas · 0% fee)' },
    { network: 'bsc', token: 'USDT', label: 'BSC BEP-20 USDT (~$0.03 gas)' },
    { network: 'arbitrum', token: 'USDT', label: 'Arbitrum USDT (~$0.02 gas)' },
  ],
  phantom: [
    { network: 'solana', token: 'USDC', label: 'Solana USDC (Instant · 0% fee)' },
    { network: 'solana', token: 'USDT', label: 'Solana USDT (Instant · 0% fee)' },
  ],
  binance_pay: [
    { network: 'bsc', token: 'USDT', label: 'Binance Pay UID / BEP-20 USDT (0% fee)' },
    { network: 'trc20', token: 'USDT', label: 'Binance TRC-20 USDT (0% fee)' },
    { network: 'polygon', token: 'USDT', label: 'Binance Polygon USDT (0% fee)' },
  ],
  redotpay: [
    { network: 'trc20', token: 'USDT', label: 'RedotPay UID / TRC-20 USDT (0% fee)' },
    { network: 'bsc', token: 'USDT', label: 'RedotPay BEP-20 USDT (0% fee)' },
    { network: 'polygon', token: 'USDT', label: 'RedotPay Polygon USDT (0% fee)' },
  ],
};

interface TrialPlanOption {
  id: 'standard' | 'advanced' | 'premium';
  name: string;
  monthly_display: string;
  tagline: string;
  most_popular: boolean;
}

const DEFAULT_TRIAL_PLANS: TrialPlanOption[] = [
  {
    id: 'standard',
    name: 'Standard Plan',
    monthly_display: '$149/month',
    tagline: 'Core AI Receptionist & Omnichannel Booking',
    most_popular: false,
  },
  {
    id: 'advanced',
    name: 'Advanced Plan',
    monthly_display: '$299/month',
    tagline: 'Full Multi-Agent Business OS & Team Suite',
    most_popular: false,
  },
  {
    id: 'premium',
    name: 'Premium Plan',
    monthly_display: '$599/month',
    tagline: 'Dedicated Enterprise Telephony SLA & Priority Scale',
    most_popular: true,
  },
];

function detectCardBrand(digits: string): string {
  if (digits.startsWith('4')) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'mastercard';
  if (/^3[47]/.test(digits)) return 'amex';
  if (digits.startsWith('6')) return 'discover';
  return 'card';
}

function formatCardInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function loadStripeJs(): Promise<((pk: string) => StripeClientInstance) | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.Stripe) return Promise.resolve(window.Stripe);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://js.stripe.com/v3/"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Stripe ?? null), { once: true });
      existing.addEventListener('error', () => resolve(null), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://js.stripe.com/v3/';
    script.async = true;
    script.onload = () => resolve(window.Stripe ?? null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });
}

export interface FreeTrialActivatedPayload {
  planTier: PlanTier;
  trialExpiresAt: string;
  cardBrand: string;
  cardLast4: string;
  subscriptionId: string;
  mode: string;
}

export function FreeTrialCheckoutModal({
  open,
  onOpenChange,
  workspace,
  defaultPlan = 'premium',
  onActivated,
  onShowToast,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: WorkspaceTenant;
  defaultPlan?: 'standard' | 'advanced' | 'premium';
  onActivated: (res: FreeTrialActivatedPayload) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [plans, setPlans] = useState<TrialPlanOption[]>(DEFAULT_TRIAL_PLANS);
  const [selectedPlan, setSelectedPlan] = useState<'standard' | 'advanced' | 'premium'>(
    defaultPlan
  );

  // Step 1: Your info
  const [fullName, setFullName] = useState(workspace.name || '');
  const [email, setEmail] = useState(workspace.businessEmail || '');
  const [phone, setPhone] = useState(workspace.contactPhone || '');
  const [companyName, setCompanyName] = useState(workspace.name || '');

  // Step 2: Dodo MoR + Stripe SetupIntent + fallback card + 0%-fee Crypto
  const [paymentMode, setPaymentMode] = useState<PaymentRailMode>('card_trial');
  const [dodoConfigured, setDodoConfigured] = useState(false);
  const [dodoEnvironment, setDodoEnvironment] = useState('test_mode');
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [stripePublishableKey, setStripePublishableKey] = useState('');
  const [setupIntentId, setSetupIntentId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [preparingIntent, setPreparingIntent] = useState(false);
  const [activating, setActivating] = useState(false);
  const [formError, setFormError] = useState('');

  // Crypto state
  const [cryptoRail, setCryptoRail] = useState<CryptoRailKey>('metamask');
  const [cryptoNetwork, setCryptoNetwork] = useState('polygon');
  const [cryptoToken, setCryptoToken] = useState('USDT');
  const [cryptoOrder, setCryptoOrder] = useState<CryptoOrderState | null>(null);
  const [creatingCryptoOrder, setCreatingCryptoOrder] = useState(false);
  const [connectedWallet, setConnectedWallet] = useState('');
  const [cryptoTxHash, setCryptoTxHash] = useState('');
  const [verifyingCrypto, setVerifyingCrypto] = useState(false);
  const [cryptoStatusNote, setCryptoStatusNote] = useState('');

  // Fallback card inputs (used when Dodo/Stripe keys aren't set yet)
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');

  const stripeMountRef = useRef<HTMLDivElement | null>(null);
  const stripeClientRef = useRef<StripeClientInstance | null>(null);
  const stripeElementsRef = useRef<StripeElementsInstance | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedPlan(defaultPlan);
    setFullName((prev) => prev || workspace.name || '');
    setEmail((prev) => prev || workspace.businessEmail || '');
    setPhone((prev) => prev || workspace.contactPhone || '');
    setCompanyName((prev) => prev || workspace.name || '');
    setFormError('');
    setCryptoStatusNote('');

    fetch('/api/platform/billing/payment-config', {
      headers: getWorkspaceAuthHeaders(workspace.id),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!json) return;
        setStripeConfigured(Boolean(json.stripe_configured));
        setStripePublishableKey(String(json.publishable_key ?? ''));
        const dodo = (json.dodo ?? {}) as Record<string, unknown>;
        setDodoConfigured(Boolean(dodo.configured));
        setDodoEnvironment(String(dodo.environment ?? 'test_mode'));
        if (Array.isArray(json.plans) && json.plans.length > 0) {
          setPlans(
            json.plans.map((p: Record<string, unknown>) => ({
              id: (String(p.id ?? 'premium') as 'standard' | 'advanced' | 'premium'),
              name: `${String(p.name ?? 'Plan')} Plan`,
              monthly_display: String(p.monthly_display ?? '$149/month'),
              tagline: String(p.tagline ?? ''),
              most_popular: Boolean(p.most_popular),
            }))
          );
        }
      })
      .catch(() => {});
  }, [defaultPlan, open, workspace.businessEmail, workspace.contactPhone, workspace.id, workspace.name]);

  useEffect(() => {
    if (!open || step !== 2 || !stripeConfigured || !stripePublishableKey || !clientSecret) {
      return;
    }
    let cancelled = false;
    let mountedEl: { mount: (domTarget: HTMLElement | string) => void; destroy?: () => void } | null =
      null;

    void loadStripeJs().then((StripeFactory) => {
      if (cancelled || !StripeFactory || !stripeMountRef.current) return;
      const stripe = StripeFactory(stripePublishableKey);
      const elements = stripe.elements({
        clientSecret,
        appearance: { theme: 'stripe' },
      });
      const paymentEl = elements.create('payment', {
        layout: 'tabs',
      });
      paymentEl.mount(stripeMountRef.current);
      stripeClientRef.current = stripe;
      stripeElementsRef.current = elements;
      mountedEl = paymentEl;
    });

    return () => {
      cancelled = true;
      mountedEl?.destroy?.();
      stripeElementsRef.current = null;
    };
  }, [clientSecret, open, step, stripeConfigured, stripePublishableKey]);

  async function handleContinueToStep2(e: FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFormError('Enter a valid work email address.');
      return;
    }
    setFormError('');
    setPreparingIntent(true);
    try {
      const res = await fetch('/api/platform/billing/trial/setup-intent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getWorkspaceAuthHeaders(workspace.id),
        },
        body: JSON.stringify({
          tenant_id: workspace.id,
          full_name: fullName.trim() || companyName.trim(),
          email: cleanEmail,
          phone: phone.trim(),
          company_name: companyName.trim() || workspace.name,
          plan_tier: selectedPlan,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setFormError(String(json.detail ?? 'Could not initialize payment setup.'));
        return;
      }
      setSetupIntentId(String(json.setup_intent_id ?? ''));
      setClientSecret(String(json.client_secret ?? ''));
      setCustomerId(String(json.customer_id ?? ''));
      setStep(2);
    } catch {
      setFormError('Network error initializing trial checkout.');
    } finally {
      setPreparingIntent(false);
    }
  }

  async function createOrRefreshCryptoOrder(
    rail: CryptoRailKey,
    network: string,
    token: string,
    walletAddr = connectedWallet
  ): Promise<CryptoOrderState | null> {
    setCreatingCryptoOrder(true);
    setFormError('');
    try {
      const res = await fetch('/api/platform/billing/crypto/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getWorkspaceAuthHeaders(workspace.id),
        },
        body: JSON.stringify({
          tenant_id: workspace.id,
          plan_tier: selectedPlan,
          rail,
          network,
          token_symbol: token,
          payer_email: email.trim(),
          payer_wallet: walletAddr,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setFormError(String(json.detail ?? 'Could not create crypto payment order.'));
        return null;
      }
      const nextOrder: CryptoOrderState = {
        order_id: String(json.order_id ?? ''),
        reference_code: String(json.reference_code ?? ''),
        amount_usd: Number(json.amount_usd ?? 0),
        amount_cents: Number(json.amount_cents ?? 0),
        rail: (String(json.rail ?? rail) as CryptoRailKey),
        network: String(json.network ?? network),
        network_name: String(json.network_name ?? network),
        chain_id_hex: String(json.chain_id_hex ?? ''),
        token_symbol: String(json.token_symbol ?? token),
        token_contract: String(json.token_contract ?? ''),
        token_decimals: Number(json.token_decimals ?? 6),
        recipient: String(json.recipient ?? ''),
      };
      setCryptoOrder(nextOrder);
      return nextOrder;
    } catch {
      setFormError('Network error creating crypto order.');
      return null;
    } finally {
      setCreatingCryptoOrder(false);
    }
  }

  async function submitCryptoVerification(
    orderId: string,
    txHash: string,
    rail: CryptoRailKey,
    network: string,
    walletAddr = connectedWallet
  ) {
    setVerifyingCrypto(true);
    setFormError('');
    setCryptoStatusNote('');
    try {
      const res = await fetch('/api/platform/billing/crypto/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getWorkspaceAuthHeaders(workspace.id),
        },
        body: JSON.stringify({
          tenant_id: workspace.id,
          order_id: orderId,
          tx_hash: txHash.trim(),
          rail,
          network,
          payer_wallet: walletAddr,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setFormError(String(json.detail ?? 'Transaction verification failed.'));
        return;
      }
      if (Boolean(json.verified)) {
        onActivated({
          planTier: (String(json.plan_tier ?? selectedPlan) as PlanTier),
          trialExpiresAt: '',
          cardBrand: `${rail.toUpperCase()} (${network})`,
          cardLast4: txHash.trim().slice(-4),
          subscriptionId: orderId,
          mode: `crypto_${rail}`,
        });
        onShowToast(String(json.message ?? '0%-fee crypto payment verified!'), 'success');
        setStep(1);
        onOpenChange(false);
        return;
      }
      const note = String(json.message ?? 'Transfer recorded; awaiting confirmation.');
      setCryptoStatusNote(note);
      onShowToast(note, 'success');
    } catch {
      setFormError('Network error verifying crypto transaction.');
    } finally {
      setVerifyingCrypto(false);
    }
  }

  async function handleMetaMaskPay() {
    setFormError('');
    if (!window.ethereum) {
      setFormError('MetaMask extension not detected. Install MetaMask or paste your tx hash below.');
      return;
    }
    try {
      const accounts = (await window.ethereum.request({ method: 'eth_requestAccounts' })) as string[];
      const fromAddr = accounts?.[0] ?? '';
      if (!fromAddr) {
        setFormError('Connect a MetaMask account to continue.');
        return;
      }
      setConnectedWallet(fromAddr);
      const order =
        cryptoOrder && cryptoOrder.rail === 'metamask' && cryptoOrder.network === cryptoNetwork
          ? cryptoOrder
          : await createOrRefreshCryptoOrder('metamask', cryptoNetwork, cryptoToken, fromAddr);
      if (!order) return;
      if (!order.recipient || !order.recipient.startsWith('0x')) {
        setFormError('Owner receiving EVM wallet (CRYPTO_EVM_WALLET) is not configured yet.');
        return;
      }
      if (order.chain_id_hex) {
        try {
          await window.ethereum.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: order.chain_id_hex }],
          });
        } catch {
          // User may approve network switch manually
        }
      }
      const txHash = (await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: fromAddr,
            to: order.token_contract,
            data: encodeErc20TransferData(order.recipient, order.amount_usd, order.token_decimals),
          },
        ],
      })) as string;
      if (txHash) {
        setCryptoTxHash(txHash);
        await submitCryptoVerification(order.order_id, txHash, 'metamask', order.network, fromAddr);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'MetaMask transfer cancelled.';
      setFormError(msg);
    }
  }

  async function handlePhantomConnect() {
    setFormError('');
    if (!window.solana) {
      setFormError('Phantom wallet not detected. Install Phantom or paste your Solana signature below.');
      return;
    }
    try {
      const resp = await window.solana.connect();
      const pubKey = resp?.publicKey?.toString?.() ?? '';
      setConnectedWallet(pubKey);
      await createOrRefreshCryptoOrder('phantom', 'solana', cryptoToken, pubKey);
      onShowToast('Phantom wallet connected. Send USDC/USDT and paste signature to verify.', 'success');
    } catch {
      setFormError('Phantom connection cancelled.');
    }
  }

  async function handleDodoCheckout() {
    setFormError('');
    setActivating(true);
    try {
      const res = await fetch('/api/platform/billing/dodo/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getWorkspaceAuthHeaders(workspace.id),
        },
        body: JSON.stringify({
          tenant_id: workspace.id,
          plan_tier: selectedPlan,
          full_name: fullName.trim() || companyName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          company_name: companyName.trim() || workspace.name,
          return_url: window.location.href,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setFormError(String(json.detail ?? 'Could not create Dodo checkout session.'));
        return;
      }
      const checkoutUrl = String(json.checkout_url ?? '');
      if (checkoutUrl) {
        window.open(checkoutUrl, '_blank', 'noopener,noreferrer');
        onShowToast('Opened Dodo Payments secure 14-day free trial checkout.', 'success');
        return;
      }
      setFormError(String(json.message ?? 'Dodo Payments keys are not configured yet.'));
    } catch {
      setFormError('Network error starting Dodo Payments checkout.');
    } finally {
      setActivating(false);
    }
  }

  async function handleStartFreeTrial(e: FormEvent) {
    e.preventDefault();
    if (paymentMode === 'crypto') {
      if (cryptoOrder && cryptoTxHash.trim().length >= 8) {
        await submitCryptoVerification(
          cryptoOrder.order_id,
          cryptoTxHash,
          cryptoRail,
          cryptoOrder.network
        );
      } else {
        await createOrRefreshCryptoOrder(cryptoRail, cryptoNetwork, cryptoToken);
      }
      return;
    }
    if (dodoConfigured) {
      await handleDodoCheckout();
      return;
    }
    setFormError('');
    setActivating(true);
    try {
      let confirmedSetupId = setupIntentId;
      let confirmedPmId = '';
      let cardBrand = 'visa';
      let cardLast4 = '4242';
      let expMonth = 12;
      let expYear = 2029;

      if (stripeConfigured && stripeClientRef.current && stripeElementsRef.current) {
        const result = await stripeClientRef.current.confirmSetup({
          elements: stripeElementsRef.current,
          redirect: 'if_required',
        });
        if (result.error) {
          setFormError(result.error.message || 'Card verification failed. Check your card details.');
          return;
        }
        if (result.setupIntent) {
          confirmedSetupId = result.setupIntent.id;
          confirmedPmId =
            typeof result.setupIntent.payment_method === 'string'
              ? result.setupIntent.payment_method
              : String(result.setupIntent.payment_method?.id ?? '');
        }
      } else {
        const digits = cardNumber.replace(/\D/g, '');
        if (digits.length < 13 || digits.length > 19) {
          setFormError('Enter a valid card number (13–19 digits).');
          return;
        }
        const [mmStr, yyStr] = cardExpiry.split('/').map((s) => s.trim());
        const parsedM = Number(mmStr);
        const parsedY = yyStr && yyStr.length === 2 ? 2000 + Number(yyStr) : Number(yyStr);
        if (!parsedM || parsedM < 1 || parsedM > 12 || !parsedY || parsedY < 2025) {
          setFormError('Enter a valid expiration date (MM/YY).');
          return;
        }
        if (cardCvc.replace(/\D/g, '').length < 3) {
          setFormError('Enter a valid 3 or 4 digit CVC.');
          return;
        }
        cardBrand = detectCardBrand(digits);
        cardLast4 = digits.slice(-4);
        expMonth = parsedM;
        expYear = parsedY;
      }

      const res = await fetch('/api/platform/billing/trial/activate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getWorkspaceAuthHeaders(workspace.id),
        },
        body: JSON.stringify({
          tenant_id: workspace.id,
          plan_tier: selectedPlan,
          full_name: fullName.trim() || companyName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          company_name: companyName.trim() || workspace.name,
          setup_intent_id: confirmedSetupId,
          payment_method_id: confirmedPmId,
          customer_id: customerId,
          card_brand: cardBrand,
          card_last4: cardLast4,
          card_exp_month: expMonth,
          card_exp_year: expYear,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setFormError(String(json.detail ?? 'Failed to start 14-day free trial.'));
        return;
      }

      const pm = (json.payment_method ?? {}) as Record<string, unknown>;
      onActivated({
        planTier: (String(json.plan_tier ?? selectedPlan) as PlanTier),
        trialExpiresAt: String(json.trial_expires_at ?? ''),
        cardBrand: String(pm.brand ?? cardBrand),
        cardLast4: String(pm.last4 ?? cardLast4),
        subscriptionId: String(json.subscription_id ?? ''),
        mode: String(json.mode ?? 'sandbox_preview'),
      });
      onShowToast(
        `14-day ${String(json.plan_name ?? selectedPlan)} free trial activated ($0 charged today).`,
        'success'
      );
      setStep(1);
      onOpenChange(false);
    } catch {
      setFormError('Network error completing trial activation.');
    } finally {
      setActivating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto p-6">
        <DialogHeader className="text-center sm:text-center">
          <DialogTitle className="text-xl font-bold tracking-tight">
            Start your 14-day free trial
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Full access now, $0 for 14 days
          </DialogDescription>
        </DialogHeader>

        {/* Two-step bar */}
        <div className="grid grid-cols-2 border-b border-border text-center text-xs">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`pb-2.5 transition-colors ${
              step === 1
                ? 'border-b-2 border-blue-600 font-semibold text-blue-600'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <div className="text-[10px]">Step 1</div>
            <div>Your info</div>
          </button>
          <button
            type="button"
            onClick={() => {
              if (email.trim().includes('@')) setStep(2);
            }}
            className={`pb-2.5 transition-colors ${
              step === 2
                ? 'border-b-2 border-blue-600 font-semibold text-blue-600'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <div className="text-[10px]">Step 2</div>
            <div>Pick a plan</div>
          </button>
        </div>

        {step === 1 ? (
          <form onSubmit={handleContinueToStep2} className="flex flex-col gap-3 pt-1 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="trial-full-name">Full Name</Label>
                <Input
                  id="trial-full-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Kishor Kumar Paroi"
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="trial-email">Work Email</Label>
                <Input
                  id="trial-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@company.com"
                  className="h-9 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="trial-company">Business / Workspace</Label>
                <Input
                  id="trial-company"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Acme Clinic"
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="trial-phone">Phone Number</Label>
                <Input
                  id="trial-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 555 019 9999"
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {formError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                {formError}
              </div>
            )}

            <Button
              type="submit"
              disabled={preparingIntent}
              className="mt-1 h-10 w-full bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {preparingIntent && <Loader2 className="mr-2 size-4 animate-spin" />}
              {preparingIntent ? 'Preparing Secure Checkout...' : 'Next: Pick a plan'}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleStartFreeTrial} className="flex flex-col gap-3.5 text-xs">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              Back
            </button>

            <div>
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                <span>Plan</span>
                <span>After your free trial</span>
              </div>
              <div className="space-y-2.5">
                {plans.map((plan) => {
                  const selected = selectedPlan === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlan(plan.id)}
                      className={`relative flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-all ${
                        selected
                          ? 'border-blue-600 bg-blue-500/5 ring-2 ring-blue-600/20'
                          : 'border-border hover:border-blue-500/40'
                      }`}
                    >
                      {plan.most_popular && (
                        <span className="absolute -top-2.5 left-3 inline-flex items-center gap-1 rounded-full bg-orange-500 px-2 py-0.5 text-[9px] font-bold tracking-wide text-white uppercase shadow-xs">
                          <Star className="size-2.5 fill-white" />
                          Most Popular
                        </span>
                      )}
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex size-4 items-center justify-center rounded-full border ${
                            selected ? 'border-blue-600' : 'border-muted-foreground/50'
                          }`}
                        >
                          {selected && <span className="size-2.5 rounded-full bg-blue-600" />}
                        </span>
                        <div>
                          <div className="font-semibold text-foreground">{plan.name}</div>
                          <div className="text-[10px] text-muted-foreground">{plan.tagline}</div>
                        </div>
                      </div>
                      <span className="font-bold text-foreground">{plan.monthly_display}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Payment Rail Switcher: Dodo Card Trial vs 0%-Fee Direct Crypto */}
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-1">
              <button
                type="button"
                onClick={() => {
                  setPaymentMode('card_trial');
                  setFormError('');
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[11px] font-semibold transition-all ${
                  paymentMode === 'card_trial'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <CreditCard className="size-3.5 text-blue-600" />
                Card Trial (Dodo · $0 today)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentMode('crypto');
                  setFormError('');
                  if (!cryptoOrder) {
                    void createOrRefreshCryptoOrder(cryptoRail, cryptoNetwork, cryptoToken);
                  }
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[11px] font-semibold transition-all ${
                  paymentMode === 'crypto'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Coins className="size-3.5 text-emerald-600" />
                Crypto (0% Fee)
              </button>
            </div>

            {paymentMode === 'card_trial' ? (
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/25 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-foreground">
                    Card details:{' '}
                    <span className="text-blue-600">You won&apos;t be charged today.</span>
                  </div>
                  {dodoConfigured ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-600/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-600">
                      <ShieldCheck className="size-3" /> Dodo Payments MoR ({dodoEnvironment === 'live_mode' ? 'Live' : 'Test'})
                    </span>
                  ) : stripeConfigured ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-600/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-600">
                      <ShieldCheck className="size-3" /> Stripe Live + Link
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-600">
                      <Lock className="size-3" /> Dodo / Trial Setup
                    </span>
                  )}
                </div>

                {dodoConfigured ? (
                  <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 p-3 text-[11px] text-muted-foreground">
                    <div className="font-semibold text-foreground">
                      Hosted Global Checkout via Dodo Payments (Merchant of Record)
                    </div>
                    <div className="mt-1">
                      Supports Visa, Mastercard, Apple Pay, Google Pay, and global local wallets with automatic VAT/tax handling. Click below to start your 14-day free trial ($0 due today).
                    </div>
                  </div>
                ) : stripeConfigured && clientSecret ? (
                  <div ref={stripeMountRef} className="min-h-[44px] rounded-lg bg-background p-2" />
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <CreditCard className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                      <Input
                        aria-label="Card number"
                        inputMode="numeric"
                        value={cardNumber}
                        onChange={(e) => setCardNumber(formatCardInput(e.target.value))}
                        placeholder="1234 5678 9012 3456"
                        className="h-9 pl-9 font-mono text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        aria-label="Expiration date"
                        inputMode="numeric"
                        maxLength={5}
                        value={cardExpiry}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
                          setCardExpiry(raw.length > 2 ? `${raw.slice(0, 2)}/${raw.slice(2)}` : raw);
                        }}
                        placeholder="MM/YY"
                        className="h-9 font-mono text-xs"
                      />
                      <Input
                        aria-label="Security code"
                        inputMode="numeric"
                        type="password"
                        maxLength={4}
                        value={cardCvc}
                        onChange={(e) => setCardCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="CVC"
                        className="h-9 font-mono text-xs"
                      />
                    </div>
                  </div>
                )}

                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  No charge for 14 days. We&apos;ll remind you 3 days before your trial ends. Cancel
                  anytime.
                </p>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-foreground">
                    Direct Wallet &amp; Exchange Pay
                  </div>
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-600/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-500">
                    0% PLATFORM FEE · NO MIDDLEMAN
                  </span>
                </div>

                {/* Crypto sub-rails */}
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(
                    [
                      { id: 'metamask', label: 'MetaMask' },
                      { id: 'phantom', label: 'Phantom' },
                      { id: 'binance_pay', label: 'Binance Pay' },
                      { id: 'redotpay', label: 'RedotPay' },
                    ] as const
                  ).map((item) => {
                    const active = cryptoRail === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          const firstOpt = CRYPTO_NETWORK_OPTIONS[item.id][0];
                          setCryptoRail(item.id);
                          setCryptoNetwork(firstOpt.network);
                          setCryptoToken(firstOpt.token);
                          setCryptoStatusNote('');
                          void createOrRefreshCryptoOrder(item.id, firstOpt.network, firstOpt.token);
                        }}
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-all ${
                          active
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-400'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {/* Network & stablecoin selector */}
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Network &amp; Stablecoin</Label>
                  <select
                    value={`${cryptoNetwork}:${cryptoToken}`}
                    onChange={(e) => {
                      const [net, tok] = e.target.value.split(':');
                      setCryptoNetwork(net);
                      setCryptoToken(tok);
                      void createOrRefreshCryptoOrder(cryptoRail, net, tok);
                    }}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                  >
                    {CRYPTO_NETWORK_OPTIONS[cryptoRail].map((opt) => (
                      <option key={`${opt.network}:${opt.token}`} value={`${opt.network}:${opt.token}`}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Recipient wallet / UID box */}
                {creatingCryptoOrder ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Creating 0%-fee payment order...
                  </div>
                ) : cryptoOrder ? (
                  <div className="space-y-2 rounded-lg border border-border bg-background/80 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Exact Amount ({cryptoOrder.network_name})</span>
                      <span className="font-mono font-bold text-foreground">
                        ${cryptoOrder.amount_usd.toFixed(2)} {cryptoOrder.token_symbol}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">
                        {cryptoRail === 'binance_pay'
                          ? 'Binance Pay ID / Address'
                          : cryptoRail === 'redotpay'
                            ? 'RedotPay ID / Address'
                            : 'Receiving Wallet'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <code className="max-w-[180px] truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                          {cryptoOrder.recipient || 'Set CRYPTO_* env var in Vercel'}
                        </code>
                        {cryptoOrder.recipient && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(cryptoOrder.recipient);
                              onShowToast('Receiving address/UID copied.', 'success');
                            }}
                            className="rounded border border-border p-1 hover:bg-muted"
                            title="Copy recipient"
                          >
                            <Copy className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>Order Ref: {cryptoOrder.reference_code}</span>
                      {connectedWallet && (
                        <span className="truncate font-mono text-emerald-500">
                          Wallet: {connectedWallet.slice(0, 6)}...{connectedWallet.slice(-4)}
                        </span>
                      )}
                    </div>
                  </div>
                ) : null}

                {cryptoRail === 'metamask' && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleMetaMaskPay}
                    disabled={verifyingCrypto || creatingCryptoOrder}
                    className="h-9 w-full border border-orange-500/40 bg-orange-500/15 text-xs font-semibold text-orange-400 hover:bg-orange-500/25"
                  >
                    <Wallet className="mr-1.5 size-3.5" />
                    Pay directly with MetaMask ({cryptoToken} · 0% fee)
                  </Button>
                )}

                {cryptoRail === 'phantom' && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handlePhantomConnect}
                    disabled={verifyingCrypto || creatingCryptoOrder}
                    className="h-9 w-full border border-purple-500/40 bg-purple-500/15 text-xs font-semibold text-purple-400 hover:bg-purple-500/25"
                  >
                    <Wallet className="mr-1.5 size-3.5" />
                    Connect Phantom Wallet (Solana {cryptoToken})
                  </Button>
                )}

                <div className="space-y-1">
                  <Label htmlFor="crypto-tx-hash" className="text-[10px] text-muted-foreground">
                    {cryptoRail === 'binance_pay' || cryptoRail === 'redotpay'
                      ? 'Transaction Hash or Binance / RedotPay Order ID'
                      : 'Transaction Hash / Solana Signature'}
                  </Label>
                  <Input
                    id="crypto-tx-hash"
                    value={cryptoTxHash}
                    onChange={(e) => setCryptoTxHash(e.target.value)}
                    placeholder={
                      cryptoRail === 'metamask'
                        ? '0x... transaction hash'
                        : cryptoRail === 'phantom'
                          ? 'Solana tx signature...'
                          : 'Paste TxHash or Order ID...'
                    }
                    className="h-9 font-mono text-xs"
                  />
                </div>

                {cryptoStatusNote && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-400">
                    {cryptoStatusNote}
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              By proceeding, you agree to OmniVoice&apos;s{' '}
              <a
                href="/terms-of-service"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-600 underline"
              >
                Terms of Service
              </a>
              ,{' '}
              <a
                href="/privacy-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-600 underline"
              >
                Privacy Policy
              </a>
              , and{' '}
              <a
                href="/refund-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-600 underline"
              >
                Refund Policy
              </a>
              .
            </p>

            {formError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                {formError}
              </div>
            )}

            <Button
              type="submit"
              disabled={activating || verifyingCrypto}
              className="h-11 w-full bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {activating || verifyingCrypto ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : paymentMode === 'crypto' ? (
                <Coins className="mr-2 size-4" />
              ) : dodoConfigured ? (
                <ExternalLink className="mr-2 size-4" />
              ) : (
                <CheckCircle2 className="mr-2 size-4" />
              )}
              {paymentMode === 'crypto'
                ? verifyingCrypto
                  ? 'Verifying On-Chain Payment...'
                  : cryptoTxHash.trim().length >= 8
                    ? 'Verify 0%-Fee Crypto Payment'
                    : 'Generate / Refresh Crypto Payment Order'
                : dodoConfigured
                  ? activating
                    ? 'Opening Dodo Payments...'
                    : 'Continue with Dodo Payments · $0 today'
                  : activating
                    ? 'Activating 14-Day Free Trial...'
                    : 'Start free trial · $0 today'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
