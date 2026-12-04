import { useState } from 'react';
import { PRICING_PLANS, type ApiKeyRecord, type PlanId, type SubscriptionState } from '../data/saasData';

interface ApiAndPricingSectionProps {
  apiKeys: ApiKeyRecord[];
  subscription: SubscriptionState;
  onSelectPlan: (planId: PlanId, billingCycle: 'monthly' | 'annual', paymentMethod: string) => Promise<void>;
  onCreateKey: (label: string) => Promise<void>;
}

export function ApiAndPricingSection({
  apiKeys,
  subscription,
  onSelectPlan,
  onCreateKey,
}: ApiAndPricingSectionProps) {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(subscription.billingCycle);
  const [codeLang, setCodeLang] = useState<'curl' | 'ts' | 'py'>('curl');
  const [copied, setCopied] = useState(false);
  const [checkoutPlan, setCheckoutPlan] = useState<PlanId | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('Visa •••• 4242');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const activeKey = apiKeys[0];
  const displayToken = activeKey?.token ?? 'aisoln_live_9f4a7c2e1b8d40f3a91e52c870d3b61a';

  const codeSnippets: Record<'curl' | 'ts' | 'py', string> = {
    curl: `curl -X POST https://omnivoice.chat/api/v1/calls/outbound \\
  -H "Authorization: Bearer ${displayToken}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "+16175550148",
    "vertical": "salon",
    "sync_whatsapp": true,
    "calendar_id": "primary"
  }'`,
    ts: `const res = await fetch('https://omnivoice.chat/api/v1/calls/outbound', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ${displayToken}',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    to: '+16175550148',
    vertical: 'salon',
    sync_whatsapp: true,
  }),
});
const booking = await res.json();`,
    py: `import httpx

resp = httpx.post(
    "https://omnivoice.chat/api/v1/calls/outbound",
    headers={"Authorization": f"Bearer ${displayToken}"},
    json={"to": "+16175550148", "vertical": "salon", "sync_whatsapp": True},
)
print(resp.json())`,
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleConfirmCheckout = async () => {
    if (!checkoutPlan) return;
    setIsSubmitting(true);
    try {
      await onSelectPlan(checkoutPlan, billingCycle, paymentMethod);
      setStatusBanner(`Activated ${checkoutPlan.toUpperCase()} (${billingCycle}) — API quota & seats updated.`);
      setCheckoutPlan(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section id="api-pricing" className="py-20 md:py-24 bg-surface-subtle border-y border-border-hairline">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Exposed API Key + Developer Selling Strip */}
        <div className="rounded-3xl bg-white border border-border-hairline p-6 md:p-10 shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="eyebrow text-cobalt">Developer API &amp; Selling Platform</p>
              <h2 className="h2 text-ink-primary">One API key for OmniVoice.chat &amp; all 10 verticals.</h2>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Embed AI voice receptionists, WhatsApp booking flows, and B2B lead capture directly into your
                customers&apos; apps. Pick a payment tier below to unlock production rate limits and team seats.
              </p>

              <div className="rounded-2xl bg-surface-subtle border border-border-hairline p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink-primary">
                    {activeKey?.label ?? 'OmniVoice Production Key'}
                  </span>
                  <span className="text-emerald-700 font-semibold">● Active</span>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg bg-white border border-border-hairline px-3 py-2 text-xs font-mono text-ink-primary">
                    {displayToken}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="shrink-0 rounded-lg bg-navy-deep hover:bg-navy-deep/90 text-white px-3 py-2 text-xs font-semibold cursor-pointer"
                  >
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-ink-muted">
                    Plan: <strong className="uppercase text-ink-primary">{subscription.planId}</strong> ·{' '}
                    {subscription.apiQuotaMonthly.toLocaleString()} calls/mo
                  </span>
                  <button
                    type="button"
                    onClick={() => onCreateKey(`Key #${apiKeys.length + 1}`)}
                    className="text-[11px] font-semibold text-cobalt hover:underline cursor-pointer"
                  >
                    + Generate New Key
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-2xl bg-slate-950 text-slate-100 p-5 border border-slate-800">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                <div className="flex gap-2">
                  {(['curl', 'ts', 'py'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setCodeLang(lang)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        codeLang === lang ? 'bg-cobalt text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {lang === 'curl' ? 'cURL' : lang === 'ts' ? 'TypeScript' : 'Python'}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-mono text-emerald-400">POST omnivoice.chat/api/v1</span>
              </div>
              <pre className="text-xs font-mono text-sky-200 overflow-x-auto leading-relaxed">
                <code>{codeSnippets[codeLang]}</code>
              </pre>
            </div>
          </div>
        </div>

        {/* 3 Payment Options */}
        <div>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <p className="eyebrow text-cobalt mb-2">3 Flexible Payment Options</p>
              <h2 className="h2 text-ink-primary">Choose your API &amp; B2B SaaS plan.</h2>
            </div>
            <div className="inline-flex items-center rounded-xl bg-white border border-border-hairline p-1">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  billingCycle === 'monthly' ? 'bg-navy-deep text-white' : 'text-ink-secondary'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  billingCycle === 'annual' ? 'bg-navy-deep text-white' : 'text-ink-secondary'
                }`}
              >
                Annual (Save 20%)
              </button>
            </div>
          </div>

          {statusBanner && (
            <div className="mb-6 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900 flex items-center justify-between">
              <span>{statusBanner}</span>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="text-xs font-semibold text-emerald-700 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {PRICING_PLANS.map((plan) => {
              const price = billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
              const isCurrent = subscription.planId === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`rounded-3xl p-7 border flex flex-col justify-between transition-all ${
                    plan.badge
                      ? 'bg-navy-deep text-white border-navy-deep shadow-lg'
                      : 'bg-white text-ink-primary border-border-hairline'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h3 className="text-xl font-semibold">{plan.name}</h3>
                      {plan.badge && (
                        <span className="rounded-full bg-cobalt text-white px-3 py-0.5 text-[11px] font-semibold">
                          {plan.badge}
                        </span>
                      )}
                    </div>
                    <p className={`text-sm mb-5 ${plan.badge ? 'text-slate-300' : 'text-ink-secondary'}`}>
                      {plan.tagline}
                    </p>
                    <div className="flex items-baseline gap-1 mb-2">
                      <span className="text-4xl font-bold">${price}</span>
                      <span className={`text-xs ${plan.badge ? 'text-slate-300' : 'text-ink-muted'}`}>/ month</span>
                    </div>
                    <div className={`text-xs font-medium mb-6 ${plan.badge ? 'text-sky-300' : 'text-cobalt'}`}>
                      {plan.apiQuotaLabel} · {plan.seatsLabel}
                    </div>

                    <ul className="space-y-2.5 text-sm mb-8">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <span className="text-emerald-400 font-bold">✓</span>
                          <span className={plan.badge ? 'text-slate-200' : 'text-ink-secondary'}>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCheckoutPlan(plan.id)}
                    className={`w-full rounded-xl py-3 px-4 text-sm font-semibold transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                        : plan.badge
                          ? 'bg-cobalt hover:bg-cobalt/90 text-white'
                          : 'bg-navy-deep hover:bg-navy-deep/90 text-white'
                    }`}
                  >
                    {isCurrent ? `Current Plan (${billingCycle})` : plan.ctaLabel}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Interactive Checkout Confirmation Modal */}
        {checkoutPlan && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm plan payment"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          >
            <div className="w-full max-w-md rounded-2xl bg-white border border-border-hairline p-6 shadow-2xl space-y-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-cobalt">AISOLN Billing</p>
                <h3 className="text-xl font-semibold text-ink-primary mt-1">
                  Activate {checkoutPlan.toUpperCase()} Plan
                </h3>
                <p className="text-sm text-ink-secondary mt-1">
                  Billing cycle: <strong>{billingCycle}</strong>. Updates your API quota and team seat limit
                  immediately.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-primary mb-1.5">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-xl border border-border-hairline px-3 py-2.5 text-sm text-ink-primary bg-white"
                >
                  <option value="Visa •••• 4242">Visa •••• 4242 (Default)</option>
                  <option value="Mastercard •••• 8819">Mastercard •••• 8819 (Corporate)</option>
                  <option value="ACH Direct Debit •••• 1004">ACH Direct Debit •••• 1004</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCheckoutPlan(null)}
                  className="rounded-xl border border-border-hairline px-4 py-2 text-sm font-semibold text-ink-secondary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleConfirmCheckout}
                  className="rounded-xl bg-cobalt hover:bg-cobalt/90 text-white px-5 py-2 text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting ? 'Activating...' : 'Confirm & Activate'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
