import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { submitPayfastCheckout } from '@/lib/payfast';
import { isNativeApp } from '@/lib/capacitor';

const API = process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1';

interface SmsBundle {
  id: string;
  name: string;
  description: string | null;
  price: number;
  sms_credits: number;
  currency: string;
}

function getToken() {
  return typeof window !== 'undefined' ? localStorage.getItem('token') : null;
}

export default function SmsTopupPage() {
  const router = useRouter();
  const [balance, setBalance] = useState<number>(0);
  const [usedThisMonth, setUsedThisMonth] = useState<number>(0);
  const [bundles, setBundles] = useState<SmsBundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [nativeApp, setNativeApp] = useState(false);

  const loadData = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const [balRes, plansRes] = await Promise.all([
        fetch(`${API}/billing/sms-credits`, { headers }),
        fetch(`${API}/billing/plans`, { headers }),
      ]);
      if (balRes.ok) {
        const bJson = await balRes.json();
        setBalance(Number(bJson.data?.balance ?? bJson.data?.sms_credits ?? 0));
        setUsedThisMonth(Number(bJson.data?.used_this_month ?? bJson.data?.used_credits ?? 0));
      }
      if (plansRes.ok) {
        const pJson = await plansRes.json();
        setBundles(pJson.data?.sms_plans || []);
      }
    } catch (_) {}
    finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setNativeApp(isNativeApp());
    loadData();
  }, [loadData]);

  const handleBuyBundle = async (bundle: SmsBundle) => {
    const token = getToken();
    if (!token) {
      router.push('/auth/login');
      return;
    }
    setBuyingId(bundle.id);
    try {
      const res = await fetch(`${API}/billing/sms-credits/topup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ plan_id: bundle.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Could not initiate SMS credit purchase');
      }
      if (data.data?.paymentUrl && data.data?.paymentData) {
        submitPayfastCheckout(data.data.paymentUrl, data.data.paymentData);
      } else {
        throw new Error('Payment payload missing from server response');
      }
    } catch (err: any) {
      toast.error(err.message || 'Purchase failed');
      setBuyingId(null);
    }
  };

  const paymentStatus = router.query.status;

  return (
    <DashboardLayout title="Top Up SMS Credits" activePage="sms-credits">
      <div className="mb-6">
        <Link href="/account/subscription" className="text-sm text-[#8A6D1B] hover:underline">
          &larr; Back to Subscription &amp; Billing
        </Link>
        <p className="text-gray-500 text-sm mt-1">
          Purchase one-time SMS OTP credit bundles for South African signer verification.
        </p>
      </div>

      {paymentStatus === 'success' && (
        <div className="mb-6 bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-xl text-sm">
          Payment received! Your SMS credits are being added to your balance.
        </div>
      )}
      {paymentStatus === 'cancelled' && (
        <div className="mb-6 bg-yellow-50 border border-yellow-200 text-yellow-800 px-4 py-3 rounded-xl text-sm">
          SMS credit checkout was cancelled. No charges were made.
        </div>
      )}

      {/* Current balance */}
      <div className="bg-[#1a1a1a] text-white rounded-xl p-6 mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#D4A832] uppercase tracking-wider font-bold">Available Balance</p>
          <p className="text-4xl font-bold mt-1">
            {balance} <span className="text-lg font-normal text-gray-300">SMS credits</span>
          </p>
          <p className="text-xs text-gray-400 mt-1">{usedThisMonth} SMS credit(s) used this month</p>
        </div>
        <div className="w-12 h-12 rounded-xl bg-[#D4A832]/20 flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-[#D4A832]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
          </svg>
        </div>
      </div>

      {/* Bundles */}
      {loading ? (
        <div className="py-10 text-center text-sm text-gray-500">Loading SMS bundles...</div>
      ) : bundles.length === 0 ? (
        <div className="bg-white rounded-xl p-6 border border-gray-100 text-sm text-gray-500">
          No SMS bundles are currently available. Please contact support.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
          {bundles.map((bundle, idx) => {
            const rands = Number(bundle.price) / 100;
            const perSms = bundle.sms_credits > 0 ? rands / bundle.sms_credits : 0;
            const popular = idx === 1;
            return (
              <div
                key={bundle.id}
                className={`bg-white rounded-xl p-6 shadow-sm border-2 flex flex-col ${
                  popular ? 'border-[#D4A832]' : 'border-gray-100'
                }`}
              >
                {popular && (
                  <span className="self-start text-[11px] font-bold bg-[#D4A832]/15 text-[#8A6D1B] px-2.5 py-0.5 rounded-full mb-3">
                    Best Value
                  </span>
                )}
                <h3 className="text-xl font-bold text-gray-900">{bundle.sms_credits} SMS</h3>
                <p className="text-xs text-gray-400 mt-0.5">R{perSms.toFixed(2)} per SMS</p>
                <p className="text-3xl font-bold text-gray-900 mt-4 mb-2">R{rands.toFixed(0)}</p>
                <p className="text-xs text-gray-500 mb-6 flex-1">{bundle.description || 'Never expires. Instant activation via PayFast.'}</p>
                {nativeApp ? (
                  <p className="text-xs text-center text-gray-500 bg-gray-50 rounded-lg p-2.5">
                    SMS top-ups are managed via the web portal at sayina.co.za.
                  </p>
                ) : (
                  <button
                    onClick={() => handleBuyBundle(bundle)}
                    disabled={buyingId === bundle.id}
                    className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#D4A832] hover:bg-[#c49a28] text-[#1a1a1a] transition-colors disabled:opacity-50"
                  >
                    {buyingId === bundle.id ? 'Redirecting to PayFast...' : 'Buy with PayFast'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <p className="text-xs text-gray-400 text-center">
        Payments are processed securely in ZAR by PayFast. SMS OTP credits never expire.
      </p>
    </DashboardLayout>
  );
}
