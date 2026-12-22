import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';

interface HeaderProps {
  activePage?: 'features' | 'pricing' | 'compliance' | 'contact';
}

export function Header({ activePage }: HeaderProps) {
  const [open, setOpen] = useState(false);

  const links = [
    { href: '/features', label: 'Features', key: 'features' },
    { href: '/pricing', label: 'Pricing', key: 'pricing' },
    { href: '/compliance', label: 'Compliance', key: 'compliance' },
    { href: '/contact', label: 'Contact', key: 'contact' },
  ];

  return (
    <header className="bg-[#141414]/95 backdrop-blur-md border-b border-white/10 fixed w-full z-30">
      <div className="container mx-auto px-4 py-3 flex justify-between items-center max-w-6xl">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setOpen(false)}>
          <Image src="/sayina-logo.png" alt="Sayina" width={36} height={36} className="rounded-full" />
          <span className="text-xl font-bold text-white tracking-wide">Sayina</span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-7">
          {links.map((l) => (
            <Link
              key={l.key}
              href={l.href}
              className={
                activePage === l.key
                  ? 'text-[#D4A832] font-semibold text-sm'
                  : 'text-gray-300 hover:text-white text-sm font-medium transition-colors'
              }
            >
              {l.label}
            </Link>
          ))}
        </nav>

        {/* Desktop auth buttons */}
        <div className="hidden md:flex items-center gap-3">
          <Link
            href="/auth/login"
            className="text-gray-200 hover:text-white font-medium text-sm px-3 py-2 transition-colors"
          >
            Log In
          </Link>
          <Link
            href="/auth/signup"
            className="bg-[#D4A832] hover:bg-[#c49a28] text-[#141414] px-4 py-2 rounded-lg text-sm font-bold transition-colors shadow-sm"
          >
            Start Free
          </Link>
        </div>

        {/* Mobile hamburger */}
        <button
          type="button"
          className="md:hidden p-2 rounded-lg text-gray-200 hover:bg-white/10 transition-colors"
          onClick={() => setOpen(!open)}
          aria-label="Toggle menu"
        >
          {open ? (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          ) : (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          )}
        </button>
      </div>

      {/* Mobile dropdown */}
      {open && (
        <div className="md:hidden bg-[#1a1a1a] border-t border-white/10 shadow-xl">
          <nav className="flex flex-col px-4 py-2">
            {links.map((l) => (
              <Link
                key={l.key}
                href={l.href}
                className={`py-3 text-base border-b border-white/5 ${
                  activePage === l.key
                    ? 'text-[#D4A832] font-semibold'
                    : 'text-gray-200 hover:text-white'
                }`}
                onClick={() => setOpen(false)}
              >
                {l.label}
              </Link>
            ))}
            <div className="flex flex-col gap-3 py-4">
              <Link
                href="/auth/login"
                className="text-center text-white font-medium py-2.5 text-base border border-white/20 rounded-lg hover:bg-white/10"
                onClick={() => setOpen(false)}
              >
                Log In
              </Link>
              <Link
                href="/auth/signup"
                className="text-center bg-[#D4A832] text-[#141414] py-3 rounded-lg hover:bg-[#c49a28] font-bold text-base"
                onClick={() => setOpen(false)}
              >
                Start Free — 5 Docs/Mo
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
