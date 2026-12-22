import { useState } from 'react';
import Head from 'next/head';
import Image from 'next/image';
import Link from 'next/link';
import { Header } from '@/components/layout/Header';

const DEMO_FONTS = [
  { id: 'dancing', label: 'Classic', family: '"Dancing Script", cursive' },
  { id: 'great-vibes', label: 'Executive', family: '"Great Vibes", cursive' },
  { id: 'allura', label: 'Formal', family: '"Allura", cursive' },
  { id: 'caveat', label: 'Natural', family: '"Caveat", cursive' },
  { id: 'sacramento', label: 'Modern', family: '"Sacramento", cursive' },
  { id: 'pacifico', label: 'Bold', family: '"Pacifico", cursive' },
];

const DEMO_INKS = [
  { id: 'navy', label: 'Navy', hex: '#1e3a5f' },
  { id: 'black', label: 'Black', hex: '#111827' },
  { id: 'blue', label: 'Blue', hex: '#1d4ed8' },
];

const PLANS = [
  { name: 'Free', price: 'R0', period: '/mo', summary: '5 envelopes · 5 SMS OTPs', cta: 'Start Free', href: '/auth/signup', featured: false },
  { name: 'Starter', price: 'R150', period: '/mo', summary: '20 envelopes · 30 SMS OTPs · No watermark', cta: 'Choose Starter', href: '/auth/signup', featured: false },
  { name: 'Basic', price: 'R350', period: '/mo', summary: '50 envelopes · 100 SMS OTPs · Branding & Bulk', cta: 'Choose Basic', href: '/auth/signup', featured: true },
  { name: 'Professional', price: 'R750', period: '/mo', summary: '200 envelopes · 300 SMS OTPs · Priority Support', cta: 'Choose Pro', href: '/auth/signup', featured: false },
  { name: 'Enterprise', price: 'Custom', period: '', summary: 'High-volume teams · Dedicated onboarding', cta: 'Contact Sales', href: '/contact', featured: false },
];

const FAQS = [
  {
    q: 'Are Sayina signatures legally binding in South Africa?',
    a: 'Yes. Sayina follows the Electronic Communications and Transactions (ECT) Act 25 of 2002 (s13) and POPIA. Every completed envelope captures signer consent, IP address, OTP verification, timestamps, pre/post SHA-256 hashes, and generates a downloadable Certificate of Completion.',
  },
  {
    q: 'Do my clients need a Sayina account to sign?',
    a: 'No. Your clients simply click the secure signing link you send via Email or WhatsApp, verify their identity with a 6-digit SMS or Email OTP, sign from any phone or computer, and automatically receive the signed PDF copy.',
  },
  {
    q: 'Can I pay in Rands without a credit card in USD?',
    a: 'Yes. All Sayina plans and SMS OTP bundles are billed in South African Rands (ZAR) through PayFast — supporting instant EFT, Debit/Credit cards, and SnapScan with zero exchange-rate surprises.',
  },
  {
    q: 'How does AI Auto-Detect work on scanned forms?',
    a: 'Upload any PDF or Word document — including scanned joining forms — and click AI Detect. Sayina locates blank text lines, checkboxes, dates, initials, and signature spaces automatically without storing your documents on third-party AI servers.',
  },
  {
    q: 'Can I reuse forms I send every day?',
    a: 'Yes. Save any document together with all its placed fields as a Reusable Template. Next time, pick the template, type your client’s name and WhatsApp/email, and send in under 10 seconds.',
  },
];

export default function Home() {
  const [demoName, setDemoName] = useState('Jacques Surendorff');
  const [demoFont, setDemoFont] = useState(DEMO_FONTS[0]);
  const [demoInk, setDemoInk] = useState(DEMO_INKS[0].hex);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <>
      <Head>
        <title>Sayina — South African E-Signature Platform (ECT Act &amp; POPIA)</title>
        <meta
          name="description"
          content="Sign and send legally binding documents in South Africa. ZAR pricing via PayFast, WhatsApp sharing, SMS OTP, AI field auto-detection, and ECT Act Certificates of Completion."
        />
      </Head>

      <Header />

      <main className="bg-white">
        {/* ── Executive Charcoal & Gold Hero + Live Signature Try-Out ── */}
        <section className="relative bg-[#141414] text-white pt-28 pb-20 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-0 w-[520px] h-[520px] rounded-full opacity-20 blur-3xl"
            style={{ background: 'radial-gradient(circle, #D4A832 0%, transparent 70%)' }}
          />
          <div className="container mx-auto px-4 max-w-6xl relative z-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              {/* Left Copy */}
              <div className="lg:col-span-7">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-[#D4A832]/40 text-[#D4A832] text-xs font-semibold tracking-wide mb-6">
                  <span>🇿🇦 Proudly South African</span>
                  <span className="text-white/30">•</span>
                  <span>ECT Act &amp; POPIA Compliant</span>
                </div>

                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight tracking-tight mb-5">
                  Get Documents Signed in{' '}
                  <span className="text-[#D4A832]">Minutes</span>, Not Days.
                </h1>

                <p className="text-base sm:text-lg text-gray-300 leading-relaxed max-w-xl mb-8">
                  The South African alternative to DocuSign — billed in <strong>Rands via PayFast</strong>.
                  Auto-detect form fields with AI, share signing links on <strong>WhatsApp</strong>,
                  verify signers with <strong>SMS OTP</strong>, and seal every PDF with a tamper-evident Certificate of Completion.
                </p>

                <div className="flex flex-col sm:flex-row gap-3 mb-7">
                  <Link
                    href="/auth/signup"
                    className="inline-flex items-center justify-center px-7 py-3.5 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold text-base shadow-lg transition-colors"
                  >
                    Start Free — 5 Docs/Mo
                  </Link>
                  <Link
                    href="/pricing"
                    className="inline-flex items-center justify-center px-7 py-3.5 rounded-lg border border-white/25 hover:border-white/50 text-white font-semibold text-base transition-colors"
                  >
                    View ZAR Pricing
                  </Link>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-gray-400">
                  <span className="flex items-center gap-1.5"><span className="text-green-400">✓</span> No credit card required</span>
                  <span className="flex items-center gap-1.5"><span className="text-green-400">✓</span> Clients don&apos;t need an account</span>
                  <span className="flex items-center gap-1.5"><span className="text-green-400">✓</span> Works on web, phone &amp; PWA</span>
                </div>
              </div>

              {/* Right Interactive Live Signature Try-Out */}
              <div className="lg:col-span-5">
                <div className="bg-white text-gray-900 rounded-2xl shadow-2xl border border-[#D4A832]/40 overflow-hidden">
                  <div className="bg-[#1a1a1a] px-5 py-3 flex items-center justify-between border-b border-[#D4A832]/40">
                    <span className="text-xs font-bold uppercase tracking-widest text-[#D4A832]">Try Your Signature Live</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-green-400 font-medium">
                      <span className="w-2 h-2 rounded-full bg-green-400" />
                      ECT Act Ready
                    </span>
                  </div>

                  <div className="p-5 space-y-4">
                    <div>
                      <label htmlFor="hero-sig-name" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                        Type your name
                      </label>
                      <input
                        id="hero-sig-name"
                        type="text"
                        value={demoName}
                        onChange={(e) => setDemoName(e.target.value)}
                        placeholder="Type your full name..."
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A832]"
                      />
                    </div>

                    {/* Preview Paper Sheet */}
                    <div className="bg-gray-50 border-2 border-dashed border-[#D4A832]/60 rounded-xl px-4 py-5 text-center relative">
                      <p className="text-[10px] uppercase tracking-widest text-gray-400 mb-2">
                        Electronic Signature Preview
                      </p>
                      <div
                        className="text-4xl min-h-[52px] flex items-center justify-center truncate select-none px-2"
                        style={{ fontFamily: demoFont.family, color: demoInk }}
                      >
                        {demoName.trim() || 'Your Signature'}
                      </div>
                      <div className="mt-3 pt-2 border-t border-gray-200 flex items-center justify-between text-[10px] text-gray-500">
                        <span>Signed via Sayina</span>
                        <span className="font-mono">SHA-256 Verified</span>
                      </div>
                    </div>

                    {/* Font Pills */}
                    <div className="flex flex-wrap gap-1.5">
                      {DEMO_FONTS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setDemoFont(f)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                            demoFont.id === f.id
                              ? 'bg-[#FEF8E2] border-[#D4A832] text-[#1a1a1a]'
                              : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    {/* Ink Selector + Instant CTA */}
                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-500">Ink:</span>
                        {DEMO_INKS.map((ink) => (
                          <button
                            key={ink.id}
                            type="button"
                            onClick={() => setDemoInk(ink.hex)}
                            title={ink.label}
                            className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
                              demoInk === ink.hex ? 'border-[#D4A832] scale-110' : 'border-gray-300'
                            }`}
                            style={{ backgroundColor: ink.hex }}
                          />
                        ))}
                      </div>
                      <Link
                        href="/auth/signup"
                        className="text-xs font-bold text-[#8A6D1B] hover:text-[#1a1a1a] underline"
                      >
                        Use on a real PDF →
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 3-Step Visual Walkthrough ── */}
        <section className="py-20 bg-gray-50 border-b border-gray-100">
          <div className="container mx-auto px-4 max-w-6xl">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <p className="text-xs font-bold uppercase tracking-widest text-[#8A6D1B] mb-2">How It Works</p>
              <h2 className="text-3xl font-bold text-gray-900">From Upload to Signed PDF in 3 Steps</h2>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                {
                  step: '01',
                  title: 'Upload PDF or Word Form',
                  desc: 'Drop any contract, lease, or scanned joining form. Save repeat forms as reusable templates with all fields pre-placed.',
                },
                {
                  step: '02',
                  title: 'AI Auto-Detects Blank Fields',
                  desc: 'Click ✨ AI Detect to mark empty text lines, dates, checkboxes, initials, and signature spaces automatically — or drag rapidly in Multi mode.',
                },
                {
                  step: '03',
                  title: 'Send via Email or WhatsApp',
                  desc: 'Signers verify with SMS or Email OTP, pick from 6 signature fonts (or draw/upload), and everyone receives the sealed PDF + ECT Act Certificate.',
                },
              ].map((item) => (
                <div key={item.step} className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
                  <div className="w-10 h-10 rounded-lg bg-[#141414] text-[#D4A832] font-bold text-sm flex items-center justify-center mb-4">
                    {item.step}
                  </div>
                  <h3 className="text-lg font-bold text-gray-900 mb-2">{item.title}</h3>
                  <p className="text-sm text-gray-600 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Sayina vs DocuSign Comparison ── */}
        <section className="py-20 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-12">
              <p className="text-xs font-bold uppercase tracking-widest text-[#8A6D1B] mb-2">Built for South Africa</p>
              <h2 className="text-3xl font-bold text-gray-900">Why Switch from USD E-Signature Tools?</h2>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-gray-200 shadow-sm">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#141414] text-white text-sm">
                    <th className="px-5 py-4 font-semibold">Feature</th>
                    <th className="px-5 py-4 font-bold text-[#D4A832]">Sayina (ZAR)</th>
                    <th className="px-5 py-4 font-medium text-gray-400">Typical Global Tools (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-sm">
                  {[
                    ['Monthly Starting Price', 'Free (R0) · Paid from R150/mo', '~$10–$45/mo (USD exchange fees)'],
                    ['Payment Method', 'PayFast (EFT, Card, SnapScan)', 'International credit card only'],
                    ['WhatsApp Link Sharing', '✓ Built-in one-click share', 'Manual copy/paste'],
                    ['SA SMS OTP Verification', '✓ Included & ZAR top-ups', 'Expensive add-on / extra fees'],
                    ['AI Field Auto-Detection', '✓ Scan PDFs & forms in seconds', 'Enterprise tier only'],
                    ['ECT Act & POPIA Audit Certificate', '✓ Included on every plan', 'Generic US/EU templates'],
                  ].map(([feature, sayina, other]) => (
                    <tr key={feature} className="hover:bg-gray-50">
                      <td className="px-5 py-3.5 font-medium text-gray-900">{feature}</td>
                      <td className="px-5 py-3.5 font-semibold text-green-700">{sayina}</td>
                      <td className="px-5 py-3.5 text-gray-500">{other}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* ── SA Industry Use Cases ── */}
        <section className="py-20 bg-gray-50 border-y border-gray-100">
          <div className="container mx-auto px-4 max-w-6xl">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <p className="text-xs font-bold uppercase tracking-widest text-[#8A6D1B] mb-2">Use Cases</p>
              <h2 className="text-3xl font-bold text-gray-900">Built for Everyday South African Paperwork</h2>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                { icon: '🛡️', title: 'Funeral & Insurance', desc: 'Joining forms, policy schedules, beneficiary updates, and claims sent straight to WhatsApp.' },
                { icon: '🏠', title: 'Property & Leases', desc: 'Rental agreements, mandates, and inspection sheets signed fast on mobile.' },
                { icon: '👥', title: 'HR & Onboarding', desc: 'Employment contracts, NDAs, and leave forms with reusable templates.' },
                { icon: '⚖️', title: 'Brokers & FSPs', desc: 'FICA declarations, transfer letters, and consent forms with full SHA-256 audit trails.' },
              ].map((u) => (
                <div key={u.title} className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
                  <div className="text-2xl mb-3">{u.icon}</div>
                  <h3 className="font-bold text-gray-900 mb-1.5">{u.title}</h3>
                  <p className="text-sm text-gray-600 leading-relaxed">{u.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Inline ZAR Pricing Preview ── */}
        <section className="py-20 bg-white">
          <div className="container mx-auto px-4 max-w-6xl">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <p className="text-xs font-bold uppercase tracking-widest text-[#8A6D1B] mb-2">Transparent Pricing</p>
              <h2 className="text-3xl font-bold text-gray-900">Simple ZAR Plans That Scale With You</h2>
              <p className="text-sm text-gray-500 mt-2">Billed monthly in Rands via PayFast. Cancel anytime.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {PLANS.map((plan) => (
                <div
                  key={plan.name}
                  className={`rounded-2xl p-5 flex flex-col border ${
                    plan.featured
                      ? 'bg-[#141414] text-white border-[#D4A832] shadow-lg'
                      : 'bg-white text-gray-900 border-gray-200 shadow-sm'
                  }`}
                >
                  {plan.featured && (
                    <span className="self-start text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#D4A832] text-[#141414] mb-2">
                      Most Popular
                    </span>
                  )}
                  <h3 className="font-bold text-lg">{plan.name}</h3>
                  <div className="mt-2 mb-3">
                    <span className="text-3xl font-bold">{plan.price}</span>
                    {plan.period && (
                      <span className={plan.featured ? 'text-gray-400 text-sm' : 'text-gray-500 text-sm'}>
                        {plan.period}
                      </span>
                    )}
                  </div>
                  <p className={`text-xs mb-5 flex-1 ${plan.featured ? 'text-gray-300' : 'text-gray-500'}`}>
                    {plan.summary}
                  </p>
                  <Link
                    href={plan.href}
                    className={`w-full text-center py-2.5 rounded-lg text-sm font-bold transition-colors ${
                      plan.featured
                        ? 'bg-[#D4A832] hover:bg-[#c49a28] text-[#141414]'
                        : 'bg-gray-100 hover:bg-[#FEF8E2] text-gray-900 border border-gray-200'
                    }`}
                  >
                    {plan.cta}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── FAQ Accordion ── */}
        <section className="py-20 bg-gray-50 border-t border-gray-100">
          <div className="container mx-auto px-4 max-w-3xl">
            <div className="text-center mb-10">
              <p className="text-xs font-bold uppercase tracking-widest text-[#8A6D1B] mb-2">FAQ</p>
              <h2 className="text-3xl font-bold text-gray-900">Frequently Asked Questions</h2>
            </div>

            <div className="space-y-3">
              {FAQS.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={faq.q} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-gray-900 text-sm cursor-pointer hover:bg-gray-50"
                    >
                      <span>{faq.q}</span>
                      <span className="text-[#D4A832] font-bold text-lg shrink-0">{isOpen ? '−' : '+'}</span>
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-sm text-gray-600 leading-relaxed border-t border-gray-100 pt-3">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── Executive CTA Banner ── */}
        <section className="py-16 bg-[#141414] border-t-4 border-[#D4A832]">
          <div className="container mx-auto px-4 max-w-4xl text-center text-white">
            <h2 className="text-3xl font-bold mb-4">Ready to Send Your First Document Free?</h2>
            <p className="text-gray-300 text-base max-w-xl mx-auto mb-8">
              Create your Sayina account in under a minute — includes 5 free envelopes and 5 free SMS OTP credits.
            </p>
            <div className="flex flex-col sm:flex-row justify-center gap-3">
              <Link
                href="/auth/signup"
                className="px-8 py-3.5 rounded-lg bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] font-bold text-base transition-colors"
              >
                Create Free Account
              </Link>
              <Link
                href="/contact"
                className="px-8 py-3.5 rounded-lg border border-white/25 hover:border-white/50 text-white font-semibold text-base transition-colors"
              >
                Talk to Sales
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#0e0e0e] text-white py-12 border-t border-white/10">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Image src="/sayina-logo.png" alt="Sayina Logo" width={32} height={32} className="rounded-full" />
                <span className="text-xl font-bold">Sayina</span>
              </div>
              <p className="text-sm text-gray-400">
                A proudly South African e-signature platform by LegacyBit Technologies (Pty) Ltd.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#D4A832] mb-3">Product</h3>
              <ul className="space-y-2 text-sm">
                <li><Link href="/features" className="text-gray-400 hover:text-white">Features</Link></li>
                <li><Link href="/pricing" className="text-gray-400 hover:text-white">Pricing</Link></li>
                <li><Link href="/auth/signup" className="text-gray-400 hover:text-white">Start Free</Link></li>
                <li><Link href="/auth/login" className="text-gray-400 hover:text-white">Log In</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#D4A832] mb-3">Trust</h3>
              <ul className="space-y-2 text-sm">
                <li><Link href="/compliance" className="text-gray-400 hover:text-white">ECT Act &amp; POPIA</Link></li>
                <li><Link href="/security" className="text-gray-400 hover:text-white">Security</Link></li>
                <li><Link href="/privacy" className="text-gray-400 hover:text-white">Privacy Policy</Link></li>
                <li><Link href="/legal" className="text-gray-400 hover:text-white">Terms of Service</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#D4A832] mb-3">Support</h3>
              <ul className="space-y-2 text-sm">
                <li><Link href="/contact" className="text-gray-400 hover:text-white">Contact Us</Link></li>
                <li><Link href="/docs" className="text-gray-400 hover:text-white">Documentation</Link></li>
                <li><Link href="/about" className="text-gray-400 hover:text-white">About</Link></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-white/10 mt-10 pt-6 text-center text-xs text-gray-500">
            <p>&copy; {new Date().getFullYear()} Sayina &bull; LegacyBit Technologies (Pty) Ltd. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </>
  );
}
