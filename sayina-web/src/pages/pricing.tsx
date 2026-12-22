import Head from 'next/head';
import Link from 'next/link';
import { Header } from '@/components/layout/Header';

const tiers = [
  {
    name: 'Free',
    price: 'R0',
    period: 'forever',
    envelopes: '5 documents/mo · 5 SMS credits',
    features: [
      'Email & OTP signing',
      'Certificate of Completion',
      'Tamper-evident SHA-256 hash',
      'Sayina watermark on signed PDFs',
    ],
    cta: 'Start Free',
    href: '/auth/signup',
    highlight: false,
  },
  {
    name: 'Starter',
    price: 'R150',
    period: 'per month',
    envelopes: '20 documents/mo · 30 SMS credits',
    features: [
      'Everything in Free',
      'No Sayina watermark',
      'Automated reminders',
      'Email support',
    ],
    cta: 'Get Started',
    href: '/auth/signup',
    highlight: false,
  },
  {
    name: 'Basic',
    price: 'R350',
    period: 'per month',
    envelopes: '50 documents/mo · 100 SMS credits',
    features: [
      'Everything in Starter',
      'Custom branding',
      'Document templates',
      'Bulk sending',
    ],
    cta: 'Get Started',
    href: '/auth/signup',
    highlight: false,
  },
  {
    name: 'Professional',
    price: 'R750',
    period: 'per month',
    envelopes: '200 documents/mo · 300 SMS credits',
    features: [
      'Everything in Basic',
      'API access',
      'Advanced reports & analytics',
      'Priority support',
    ],
    cta: 'Get Started',
    href: '/auth/signup',
    highlight: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    period: 'tailored to your team',
    envelopes: 'High-volume custom limits',
    features: [
      'Everything in Professional',
      'Custom SMS & document volumes',
      'Dedicated onboarding & SLA',
      'Direct account manager',
    ],
    cta: 'Contact Sales',
    href: '/contact',
    highlight: false,
  },
];

export default function Pricing() {
  return (
    <>
      <Head>
        <title>Pricing - Sayina E-Signature</title>
        <meta name="description" content="Simple, transparent ZAR pricing for South African businesses." />
        <meta key="og:title" property="og:title" content="Simple ZAR Pricing — Sayina E-Signature" />
        <meta
          key="og:description"
          property="og:description"
          content="Start free with 5 documents per month. Paid plans from R150/mo billed in Rands via PayFast."
        />
        <meta key="twitter:title" name="twitter:title" content="Simple ZAR Pricing — Sayina E-Signature" />
        <meta
          key="twitter:description"
          name="twitter:description"
          content="Start free with 5 documents per month. Paid plans from R150/mo billed in Rands via PayFast."
        />
      </Head>

      <Header activePage="pricing" />

      <main className="pt-24 pb-20">
        <section className="bg-gradient-to-b from-primary-50 to-white py-16">
          <div className="container mx-auto px-4 text-center">
            <h1 className="text-4xl font-bold text-secondary-900 mb-4">Simple, Transparent ZAR Pricing</h1>
            <p className="text-lg text-secondary-600 max-w-2xl mx-auto">
              Start free with 5 documents per month. No hidden fees. Cancel anytime. Built for South African businesses.
            </p>
          </div>
        </section>

        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="grid md:grid-cols-2 lg:grid-cols-5 gap-5">
              {tiers.map((tier) => (
                <div
                  key={tier.name}
                  className={`rounded-xl p-6 border-2 flex flex-col ${
                    tier.highlight
                      ? 'border-[#D4A832] bg-[#FEF8E2]/40 shadow-lg'
                      : 'border-secondary-200 bg-white'
                  }`}
                >
                  {tier.highlight && (
                    <div className="text-xs font-bold text-[#8A6D1B] uppercase tracking-wide mb-2">Most Popular</div>
                  )}
                  <h2 className="text-xl font-bold text-secondary-900 mb-1">{tier.name}</h2>
                  <div className="text-3xl font-bold text-[#D4A832] mb-1">{tier.price}</div>
                  <div className="text-xs text-secondary-500 mb-4">{tier.period}</div>
                  <div className="text-xs font-semibold text-secondary-700 mb-4">{tier.envelopes}</div>
                  <ul className="space-y-2 mb-6 flex-1">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-xs text-secondary-600">
                        <span className="text-green-600 mt-0.5 font-bold">✓</span> {f}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={tier.href}
                    className={`text-center py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors ${
                      tier.highlight
                        ? 'bg-[#D4A832] text-[#1a1a1a] hover:bg-[#c49a28]'
                        : 'border border-[#D4A832] text-[#8A6D1B] hover:bg-[#FEF8E2]'
                    }`}
                  >
                    {tier.cta}
                  </Link>
                </div>
              ))}
            </div>
            <p className="text-center text-secondary-500 mt-8 text-sm">
              All prices are in South African Rand (ZAR) and exclude VAT. Need more SMS OTP credits? Top up anytime from your account.
            </p>
          </div>
        </section>
      </main>

      <footer className="bg-secondary-900 text-white py-8">
        <div className="container mx-auto px-4 text-center text-secondary-400 text-sm">
          <p>&copy; {new Date().getFullYear()} Sayina — A LegacyBit Technologies product. All rights reserved.</p>
        </div>
      </footer>
    </>
  );
}
