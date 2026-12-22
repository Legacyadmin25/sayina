import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { submitPayfastCheckout } from '@/lib/payfast';
import { isNativeApp } from '@/lib/capacitor';

const API = process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1';

interface Plan {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  billing_cycle: string;
  envelope_limit: number;
  sms_credits: number;
  custom_branding: boolean;
  remove_watermark: boolean;
  api_access: boolean;
  priority_support: boolean;
  is_custom?: boolean;
}

interface Subscription {
  id: string;
  plan_id: string;
  plan_name: string;
  status: string;
  price: number;
  envelope_limit: number;
  sms_credits: number;
  envelopes_used?: number;
  sms_balance?: number;
  next_billing_date?: string | null;
  payfast_token?: string | null;
}

interface Transaction {
  id: string;
  type: string;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
}

function getToken() {
  return typeof window !== 'undefined' ? localStorage.getItem('token') : null;
}

function planFeatures(plan: Plan): string[] {
  if (plan.is_custom || plan.billing_cycle === 'custom') {
    return [
      'High-volume custom limits',
      'Custom SMS OTP bundles',
      'Dedicated onboarding & SLA',
      'Account manager',
    ];
  }
  const items = [
    `${plan.envelope_limit} documents/month`,
    `${plan.sms_credits} SMS OTP credits/month`,
    plan.remove_watermark ? 'No Sayina watermark' : 'Sayina watermark included',
  ];
  if (plan.custom_branding) items.push('Custom branding');
  if (plan.api_access) items.push('API access & advanced reports');
  if (plan.priority_support) items.push('Priority support');
  else items.push('Email support');
  return items;
}

export default function SubscriptionPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkingOutPlanId, setCheckingOutPlanId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [nativeApp, setNativeApp] = useState(false);

  const [promoCode, setPromoCode] = useState('');
  const [promoStatus, setPromoStatus] = useState<{ type: 'success' | 'error' | 'info' | null; message: string }>({
    type: null,
    message: '',
  });
  const [promoLoading, setPromoLoading] = useState(false);

  const fetchBillingData = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const [plansRes, subRes, txRes] = await Promise.all([
        fetch(`${API}/billing/plans`, { headers }),
        fetch(`${API}/billing/subscription`, { headers }),
        fetch(`${API}/billing/transactions`, { headers }),
      ]);

      if (plansRes.ok) {
        const pJson = await plansRes.json();
        setPlans(pJson.data?.subscription_plans || []);
      }
      if (subRes.ok) {
        const sJson = await subRes.json();
        setSubscription(sJson.data?.subscription || null);
      }
      if (txRes.ok) {
        const tJson = await txRes.json();
        const txList = tJson.data?.transactions || tJson.data || [];
        setTransactions(Array.isArray(txList) ? txList : []);
      }
    } catch (_) {
      // Keep UI graceful if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setNativeApp(isNativeApp());
    const pending = localStorage.getItem('sayina_pending_promo');
    if (pending) setPromoCode(pending);
    fetchBillingData();
  }, [fetchBillingData]);

  const handleCheckout = async (plan: Plan) => {
    const token = getToken();
    if (!token) {
      router.push('/auth/login');
      return;
    }
    setCheckingOutPlanId(plan.id);
    try {
      const res = await fetch(`${API}/billing/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ planId: plan.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Could not start PayFast checkout');
      }
      if (data.data?.paymentUrl && data.data?.paymentData) {
        submitPayfastCheckout(data.data.paymentUrl, data.data.paymentData);
      } else {
        throw new Error('Payment payload missing from server response');
      }
    } catch (err: any) {
      toast.error(err.message || 'Checkout failed');
      setCheckingOutPlanId(null);
    }
  };

  const handleCancelSubscription = async () => {
    if (!window.confirm('Are you sure you want to cancel your active subscription?')) return;
    const token = getToken();
    if (!token) return;
    setCancelling(true);
    try {
      const res = await fetch(`${API}/billing/subscription/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to cancel subscription');
      toast.success('Subscription cancelled');
      await fetchBillingData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to cancel subscription');
    } finally {
      setCancelling(false);
    }
  };

  const handleApplyPromo = async () => {
    if (!promoCode.trim()) return;
    setPromoLoading(true);
    setPromoStatus({ type: null, message: '' });
    try {
      const token = getToken();
      const res = await fetch(`${API}/billing/promo/apply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: promoCode.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        localStorage.removeItem('sayina_pending_promo');
        setPromoStatus({ type: 'success', message: data.message });
        setPromoCode('');
        await fetchBillingData();
      } else {
        setPromoStatus({ type: 'error', message: data.message || 'Invalid promo code.' });
      }
    } catch {
      setPromoStatus({ type: 'error', message: 'Network error. Please try again.' });
    } finally {
      setPromoLoading(false);
    }
  };

  const paymentStatus = router.query.status;
  const used = subscription?.envelopes_used ?? 0;
  const limit = subscription?.envelope_limit ?? 0;
  const pct = limit > 0 && limit < 999999 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return (
    <DashboardLayout title="Subscription & Billing" activePage="billing">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/account" className="text-sm text-[#8A6D1B] hover:underline">
            &larr; Back to Account
          </Link>
          <p className="text-gray-500 text-sm mt-1">Manage your Sayina plan, SMS credits, and PayFast billing history.</p>
        </div>
        <Link
          href="/account/sms-topup"
          className="px-4 py-2 rounded-lg text-sm font-semibold border border-[#D4A832] text-[#8A6D1B] hover:bg-[#FEF8E2] transition-colors"
        >
          Top Up SMS Credits
        </Link>
      </div>

      {paymentStatus === 'success' && (
        <div className="mb-6 bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-xl text-sm">
          Thank you! Your PayFast payment is being confirmed. Your plan and credits will update shortly.
        </div>
      )}
      {paymentStatus === 'cancelled' && (
        <div className="mb-6 bg-yellow-50 border border-yellow-200 text-yellow-800 px-4 py-3 rounded-xl text-sm">
          Your PayFast checkout was cancelled. No charges were made.
        </div>
      )}

      {/* Current Subscription Summary */}
      {subscription && (
        <div className="mb-8 bg-[#1a1a1a] text-white rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wider text-[#D4A832] font-bold">
              Current Plan ({subscription.status})
            </p>
            <h2 className="text-2xl font-bold">{subscription.plan_name}</h2>
            <p className="text-sm text-gray-300">
              {limit >= 999999 ? `${used} documents used this month` : `${used} of ${limit} documents used this month`}
              {' · '}
              {subscription.sms_balance ?? subscription.sms_credits} SMS credits available
            </p>
            {limit > 0 && limit < 999999 && (
              <div className="w-64 max-w-full h-2 bg-white/20 rounded-full mt-2">
                <div className="h-2 bg-[#D4A832] rounded-full" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
          {subscription.payfast_token && subscription.status === 'active' && (
            <button
              onClick={handleCancelSubscription}
              disabled={cancelling}
              className="px-4 py-2 rounded-lg text-sm border border-red-400/60 text-red-300 hover:bg-red-500/20 transition-colors disabled:opacity-50"
            >
              {cancelling ? 'Cancelling...' : 'Cancel Subscription'}
            </button>
          )}
        </div>
      )}

      {/* Plans Grid */}
      {loading ? (
        <div className="py-12 text-center text-gray-500 text-sm">Loading plans...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-10">
          {plans.map((plan) => {
            const isCurrent = subscription?.plan_id === plan.id;
            const isCustom = Boolean(plan.is_custom || plan.billing_cycle === 'custom');
            const isFree = !isCustom && Number(plan.price) <= 0;

            return (
              <div
                key={plan.id}
                className={`bg-white rounded-xl p-5 shadow-sm border-2 flex flex-col ${
                  isCurrent ? 'border-[#D4A832]' : 'border-transparent'
                }`}
              >
                {isCurrent && (
                  <span className="self-start text-[11px] font-bold bg-[#D4A832]/15 text-[#8A6D1B] px-2.5 py-0.5 rounded-full mb-3">
                    Current Plan
                  </span>
                )}
                <h3 className="text-lg font-bold text-gray-900">{plan.name}</h3>
                <div className="mt-2 mb-4">
                  {isCustom ? (
                    <span className="text-2xl font-bold text-[#D4A832]">Custom</span>
                  ) : (
                    <>
                      <span className="text-2xl font-bold text-gray-900">
                        R{(Number(plan.price) / 100).toFixed(0)}
                      </span>
                      <span className="text-gray-400 text-xs">/month</span>
                    </>
                  )}
                </div>
                <ul className="space-y-2 mb-5 flex-1">
                  {planFeatures(plan).map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-gray-600">
                      <span className="text-green-600 font-bold">✓</span>
                      {f}
                    </li>
                  ))}
                </ul>

                {isCurrent ? (
                  <button
                    disabled
                    className="w-full py-2.5 rounded-lg text-xs font-semibold bg-gray-100 text-gray-400 cursor-default"
                  >
                    Current Plan
                  </button>
                ) : isCustom ? (
                  <Link
                    href="/contact"
                    className="w-full py-2.5 rounded-lg text-xs font-semibold text-center border border-[#D4A832] text-[#8A6D1B] hover:bg-[#FEF8E2] transition-colors"
                  >
                    Contact Sales
                  </Link>
                ) : isFree ? (
                  <button
                    disabled
                    className="w-full py-2.5 rounded-lg text-xs font-semibold bg-gray-100 text-gray-500 cursor-default"
                  >
                    Free Tier
                  </button>
                ) : nativeApp ? (
                  <p className="text-[11px] text-center text-gray-500 bg-gray-50 rounded-lg p-2">
                    Manage upgrades at sayina.co.za
                  </p>
                ) : (
                  <button
                    onClick={() => handleCheckout(plan)}
                    disabled={checkingOutPlanId === plan.id}
                    className="w-full py-2.5 rounded-lg text-xs font-semibold bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] transition-colors disabled:opacity-50"
                  >
                    {checkingOutPlanId === plan.id ? 'Redirecting to PayFast...' : 'Upgrade with PayFast'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Promo Code Redemption */}
      <div className="mb-8 bg-white rounded-xl p-6 shadow-sm border border-gray-100">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-lg">🎟️</span>
          <h3 className="font-bold text-gray-900 text-sm">Have a promo code?</h3>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          Enter your early-access or partner code below to activate complimentary plan access.
        </p>
        <div className="flex gap-2 max-w-sm">
          <input
            type="text"
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && handleApplyPromo()}
            placeholder="e.g. LAUNCH2026"
            className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
          />
          <button
            onClick={handleApplyPromo}
            disabled={promoLoading || !promoCode.trim()}
            className="bg-[#D4A832] hover:bg-[#c49a28] disabled:opacity-50 text-[#1a1a1a] font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
          >
            {promoLoading ? 'Applying...' : 'Apply'}
          </button>
        </div>
        {promoStatus.type && (
          <p
            className={`mt-3 text-xs px-3 py-2 rounded-lg ${
              promoStatus.type === 'success'
                ? 'bg-green-50 text-green-700 border border-green-200'
                : promoStatus.type === 'error'
                ? 'bg-red-50 text-red-600 border border-red-200'
                : 'bg-[#D4A832]/10 text-[#8a6d1b] border border-[#D4A832]/20'
            }`}
          >
            {promoStatus.message}
          </p>
        )}
      </div>

      {/* Transaction History */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
        <h3 className="font-bold text-gray-900 text-sm mb-4">Billing &amp; Transaction History</h3>
        {transactions.length === 0 ? (
          <p className="text-xs text-gray-400">No transactions recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-xs text-gray-500 uppercase">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-4 text-gray-600 whitespace-nowrap">
                      {new Date(tx.created_at).toLocaleDateString('en-ZA', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-2.5 pr-4 text-gray-800 capitalize">
                      {(tx.type || 'payment').replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-gray-900 whitespace-nowrap">
                      R{(Number(tx.amount) / 100).toFixed(2)}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full capitalize ${
                          tx.status === 'completed'
                            ? 'bg-green-100 text-green-700'
                            : tx.status === 'pending'
                            ? 'bg-yellow-100 text-yellow-700'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
